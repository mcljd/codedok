-- CodedOK — let the scheduled reminder jobs authenticate with a secret that
-- lives only in the Vault.
--
-- The jobs used to send the service-role key as a Bearer token and the edge
-- functions compared it with their own SUPABASE_SERVICE_ROLE_KEY. With the
-- project's newer API keys those two no longer match, so every run was
-- refused (403). Now:
--   * a random secret is generated inside the database and stored in the
--     Vault as 'cron_secret' — nobody ever sees or types it;
--   * the jobs send it as x-cron-secret;
--   * the functions ask verify_cron_secret() whether it matches.
-- Also schedules the reminder-email job (0015), which was never live.
--
-- Idempotent — safe to re-run.

do $$ begin
  if not exists (select 1 from vault.secrets where name = 'cron_secret') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'cron_secret');
  end if;
end $$;

create or replace function public.verify_cron_secret(p_secret text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(length(p_secret) >= 32 and exists (
    select 1 from vault.decrypted_secrets s
    where s.name = 'cron_secret' and s.decrypted_secret = p_secret
  ), false);
$$;
revoke all on function public.verify_cron_secret(text) from public, anon, authenticated;
grant execute on function public.verify_cron_secret(text) to service_role;

do $$
declare
  cmd_push text := $job$
  select net.http_post(
    url := 'https://zftoqqrqsxctehltebad.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1)),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
  $job$;
  cmd_mail text := $job$
  select net.http_post(
    url := 'https://zftoqqrqsxctehltebad.supabase.co/functions/v1/send-reminder-emails',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret' limit 1)),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
  $job$;
  jid bigint;
begin
  select jobid into jid from cron.job where jobname = 'codedok-send-reminders';
  if jid is null then perform cron.schedule('codedok-send-reminders', '0 8 * * *', cmd_push);
  else perform cron.alter_job(jid, command := cmd_push); end if;

  select jobid into jid from cron.job where jobname = 'codedok-send-reminder-emails';
  if jid is null then perform cron.schedule('codedok-send-reminder-emails', '5 8 * * *', cmd_mail);
  else perform cron.alter_job(jid, command := cmd_mail); end if;
end $$;
