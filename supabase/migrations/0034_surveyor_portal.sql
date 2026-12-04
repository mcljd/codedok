-- 0034 — Surveyor portal (codedok.com/surveyor)
--
-- Until now a surveyor could read a granted boat's certificates and equipment,
-- raise a deficiency and open an inspection, but:
--   * the inspection table had no place for results, an outcome or a
--     signature, so a signed inspection never reached the owner;
--   * crew, crew qualifications and the owner's organisation name were not
--     readable;
--   * a surveyor could not add a certificate or mark a deficiency resolved.
--
-- This adds the missing columns and the narrowest policies that cover them.
-- Everything is scoped to current_surveyor_vessel_ids(): the boats whose owner
-- granted this surveyor access and has not revoked it. Safe to run twice.

-- ─── 1. Inspections: results, outcome and sign-off ───────────────────────────
alter table public.inspections
  add column if not exists status             text not null default 'in_progress',
  add column if not exists results            jsonb not null default '{}'::jsonb,
  add column if not exists outcome            text,
  add column if not exists summary            text,
  add column if not exists signed_at          timestamptz,
  add column if not exists signed_by_name     text,
  add column if not exists signed_by_role     text,
  add column if not exists signed_by_user_id  text,
  add column if not exists signature_data_url text,
  add column if not exists document_hash      text;

update public.inspections
   set status = 'signed', signed_at = coalesce(signed_at, completed_at), summary = coalesce(summary, notes)
 where completed_at is not null and status = 'in_progress';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'inspections_outcome_chk') then
    alter table public.inspections add constraint inspections_outcome_chk
      check (outcome is null or outcome in ('pass', 'conditions', 'fail'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inspections_status_chk') then
    alter table public.inspections add constraint inspections_status_chk
      check (status in ('in_progress', 'signed'));
  end if;
  -- A drawn signature is a small PNG. Refuse anything large enough to be abuse.
  if not exists (select 1 from pg_constraint where conname = 'inspections_signature_size_chk') then
    alter table public.inspections add constraint inspections_signature_size_chk
      check (signature_data_url is null or length(signature_data_url) < 400000);
  end if;
end $$;

-- An inspection belongs to the surveyor who opened it, and once signed it is a
-- record: nobody signed in through the app or the portal can alter what was
-- found or who signed it. (Support, using the service role, still can.)
create or replace function public.guard_inspection()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
  me_id    text;
  is_org   boolean;
begin
  if jwt_role is null or jwt_role = 'service_role' then return new; end if;
  select id into me_id from public.current_user_row() limit 1;
  is_org := new.vessel_id in (select v.id from public.vessels v where v.org_id in (select public.current_user_org_ids()));

  if tg_op = 'INSERT' then
    -- A surveyor opens inspections in their own name only.
    if not is_org then new.surveyor_user_id := me_id; end if;
    return new;
  end if;

  new.vessel_id := old.vessel_id;
  if old.status = 'signed' then
    new.status             := old.status;
    new.results            := old.results;
    new.outcome            := old.outcome;
    new.summary            := old.summary;
    new.notes              := old.notes;
    new.started_at         := old.started_at;
    new.completed_at       := old.completed_at;
    new.signed_at          := old.signed_at;
    new.signed_by_name     := old.signed_by_name;
    new.signed_by_role     := old.signed_by_role;
    new.signed_by_user_id  := old.signed_by_user_id;
    new.signature_data_url := old.signature_data_url;
    new.document_hash      := old.document_hash;
    new.surveyor_user_id   := old.surveyor_user_id;
    return new;
  end if;
  if not is_org then
    -- Another surveyor's draft is not yours to change.
    if old.surveyor_user_id is distinct from me_id then
      raise exception 'this inspection belongs to another surveyor' using errcode = '42501';
    end if;
    new.surveyor_user_id := old.surveyor_user_id;
    if new.status = 'signed' then new.signed_by_user_id := me_id; end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_inspection_trg on public.inspections;
create trigger guard_inspection_trg
  before insert or update on public.inspections
  for each row execute function public.guard_inspection();

-- ─── 2. Deficiencies: fuller record, and a surveyor can close one ────────────
alter table public.deficiencies
  add column if not exists category      text,
  add column if not exists code_ref      text,
  add column if not exists notes         text,
  add column if not exists raised_by     text,
  add column if not exists inspection_id text;

drop policy if exists "deficiencies surveyor update" on public.deficiencies;
create policy "deficiencies surveyor update"
  on public.deficiencies for update
  using (vessel_id in (select public.current_surveyor_vessel_ids()))
  with check (vessel_id in (select public.current_surveyor_vessel_ids()));

-- ─── 3. Certificates: a surveyor can add one, marked as theirs ───────────────
alter table public.certs
  add column if not exists issued_by_user_id text;

drop policy if exists "certs surveyor insert" on public.certs;
create policy "certs surveyor insert"
  on public.certs for insert
  with check (
    vessel_id in (select public.current_surveyor_vessel_ids())
    and issued_by_user_id in (select id from public.current_user_row())
  );

drop policy if exists "cert-files surveyor insert" on storage.objects;
create policy "cert-files surveyor insert"
  on storage.objects for insert
  with check (
    bucket_id = 'cert-files'
    and (storage.foldername(name))[1] in (select public.current_surveyor_vessel_ids())
  );

-- ─── 4. Crew, their qualifications, and the owner's name: read only ──────────
drop policy if exists "crew surveyor read" on public.crew;
create policy "crew surveyor read"
  on public.crew for select
  using (vessel_ids && array(select public.current_surveyor_vessel_ids()));

drop policy if exists "crew_certs surveyor read" on public.crew_certs;
create policy "crew_certs surveyor read"
  on public.crew_certs for select
  using (person_id in (
    select c.id from public.crew c
    where c.vessel_ids && array(select public.current_surveyor_vessel_ids())
  ));

drop policy if exists "orgs surveyor read" on public.organizations;
create policy "orgs surveyor read"
  on public.organizations for select
  using (id in (
    select v.org_id from public.vessels v
    where v.id in (select public.current_surveyor_vessel_ids())
  ));

-- ─── 5. Safety Management System: review, not rewrite ────────────────────────
alter table public.sms_documents
  add column if not exists surveyor_review jsonb;

-- A granted surveyor records a review (accepted, or changes requested, with
-- comments). The document's wording stays the owner's.
create or replace function public.guard_sms_surveyor()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  jwt_role text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role';
begin
  if jwt_role is null or jwt_role = 'service_role' then return new; end if;
  -- Org members manage their own documents normally.
  if old.org_id in (select public.current_user_org_ids()) then return new; end if;
  new.org_id                 := old.org_id;
  new.vessel_id              := old.vessel_id;
  new.type                   := old.type;
  new.title                  := old.title;
  new.body                   := old.body;
  new.sections               := old.sections;
  new.version                := old.version;
  new.file_url               := old.file_url;
  new.edit_log               := old.edit_log;
  new.share_token            := old.share_token;
  new.share_token_expires_at := old.share_token_expires_at;
  new.acknowledgements       := old.acknowledgements;
  new.deleted_at             := old.deleted_at;
  return new;
end;
$$;

comment on column public.sms_documents.surveyor_review is
  'Latest surveyor review: { outcome: accepted|changes, comments, by, name, at }';
comment on column public.inspections.results is
  'Checklist results keyed by item: { "cert:coding": { v: pass|fail|na, note } }';

-- ─── 6. Surveyor branding and a public link for owners ───────────────────────
-- A surveyor may choose a short link name (users.surveyor->>'slug'). One name,
-- one surveyor.
create unique index if not exists users_surveyor_slug_uidx
  on public.users ((lower(surveyor ->> 'slug')))
  where coalesce(surveyor ->> 'slug', '') <> '';

-- What an owner sees when they open a surveyor's link, before anyone signs in.
-- Only what the surveyor chose to publish by setting a link name: business
-- name, logo, colour, and the email owners should invite.
create or replace function public.surveyor_brand(p_slug text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'name',      u.name,
    'email',     u.email,
    'company',   u.surveyor ->> 'company',
    'authority', u.surveyor ->> 'authority',
    'color',     u.surveyor -> 'brand' ->> 'color',
    'logo_url',  u.surveyor -> 'brand' ->> 'logo_url',
    'tagline',   u.surveyor -> 'brand' ->> 'tagline'
  )
  from public.users u
  where u.kind = 'surveyor'
    and u.deleted_at is null
    and length(coalesce(p_slug, '')) between 3 and 40
    and lower(u.surveyor ->> 'slug') = lower(p_slug)
  limit 1;
$$;
revoke all on function public.surveyor_brand(text) from public;
grant execute on function public.surveyor_brand(text) to anon, authenticated;
