// CodedOK — surveyor portal (codedok.com/surveyor).
//
// A surveyor signs in here on a laptop or tablet and gets three things:
//   1. My boats      — every boat whose owner invited them
//   2. One boat      — its certificates, equipment, crew, deficiencies and
//                      Safety Management System on a single page
//   3. Inspect       — the Code checklist, with what is on record shown
//                      beside each item, ending in a signed result
//
// It talks to the same Supabase project as the app. Row-level security
// decides what a surveyor can read and write; this page holds no secrets.
// Add ?demo to the address to look around with sample boats and no account.
(function () {
  'use strict';

  var DEMO = /[?&]demo\b/.test(location.search);
  var APP = document.getElementById('app');
  var MODAL = document.getElementById('modal-root');

  // ── Small helpers ─────────────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function rid(p) { return p + '_' + Math.random().toString(36).slice(2, 12); }
  function today() { var d = new Date(); d.setHours(0, 0, 0, 0); return d; }
  function isoDate(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function days(iso) {
    if (!iso) return Infinity;
    var d = new Date(String(iso).slice(0, 10) + 'T00:00:00');
    if (isNaN(d.getTime())) return Infinity;
    return Math.round((d - today()) / 86400000);
  }
  function fmt(iso) {
    if (!iso) return '—';
    var d = new Date(iso);
    return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }
  // Red is overdue, amber is within 60 days, green is in date.
  function tone(d) { return d === Infinity ? 'ok' : d < 0 ? 'rd' : d <= 60 ? 'am' : 'ok'; }
  function pill(d) {
    if (d === Infinity) return '<span class="pill ok">No expiry</span>';
    if (d < 0) return '<span class="pill rd">' + Math.abs(d) + ' day' + (d === -1 ? '' : 's') + ' late</span>';
    if (d === 0) return '<span class="pill am">Due today</span>';
    if (d <= 60) return '<span class="pill am">' + d + ' day' + (d === 1 ? '' : 's') + ' left</span>';
    return '<span class="pill ok">In date</span>';
  }
  function toast(msg, bad) {
    var t = document.getElementById('toast');
    t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
    clearTimeout(toast._t); toast._t = setTimeout(function () { t.className = ''; }, 3200);
  }
  function friendly(err, fallback) {
    var m = String((err && err.message) || err || '');
    if (/Invalid login credentials/i.test(m)) return 'That email and password do not match.';
    if (/already registered|already been registered/i.test(m)) return 'There is already an account with that email. Sign in instead.';
    if (/Failed to fetch|NetworkError|load failed/i.test(m)) return 'No connection. Check your internet and try again.';
    if (/row-level security|permission denied|42501/i.test(m)) return 'You do not have access to do that on this boat.';
    if (/invitation was sent to/i.test(m)) return m.charAt(0).toUpperCase() + m.slice(1) + '.';
    if (/invitation expired/i.test(m)) return 'That invitation has expired. Ask the owner to send a new one.';
    if (/invitation not found/i.test(m)) return 'That invitation link is not valid. Ask the owner to send a new one.';
    return fallback || 'Something went wrong. Please try again.';
  }

  // ── Branding ──────────────────────────────────────────────────────────
  // One portal for every surveyor. Each chooses a logo, a colour and a link
  // name; the portal and the reports they sign take on that look.
  var SLUG = (/[?&]s=([a-z0-9-]{3,40})\b/i.exec(location.search) || [])[1] || null;
  function brandOf(me) {
    var sv = (me && me.surveyor) || {}, b = sv.brand || {};
    return { company: sv.company || '', color: b.color || '', logo: b.logo_url || '', tagline: b.tagline || '', slug: sv.slug || '' };
  }
  function rgb(hex) { var m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return null; var n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  function lum(c) { var a = c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]; }
  function hex(c) { return '#' + c.map(function (v) { return ('0' + Math.round(v).toString(16)).slice(-2); }).join(''); }
  // White text sits on the brand colour, so darken a pale choice until it reads.
  function readable(color) {
    var c = rgb(color); if (!c) return null;
    for (var i = 0; i < 40 && 1.05 / (lum(c) + 0.05) < 4.5; i++) c = c.map(function (v) { return v * 0.94; });
    return c;
  }
  function applyBrand(b) {
    var st = document.documentElement.style, c = b && readable(b.color);
    if (!c) { st.removeProperty('--sea'); st.removeProperty('--sea-d'); st.removeProperty('--ink'); st.removeProperty('--ink2'); return; }
    st.setProperty('--sea', hex(c)); st.setProperty('--sea-d', hex(c.map(function (v) { return v * 0.85; })));
    st.setProperty('--ink', hex(c.map(function (v) { return v * 0.42; }))); st.setProperty('--ink2', hex(c.map(function (v) { return v * 0.6; })));
  }
  function brandMark(b, lg) {
    if (b && b.logo) return '<img class="brand-logo' + (lg ? ' lg' : '') + '" src="' + esc(b.logo) + '" alt="">' + (b.company ? '<span>' + esc(b.company) + '</span>' : '');
    if (b && b.company && b.color) return '<span>' + esc(b.company) + '</span>';
    return '<span class="brand-mark" aria-hidden="true">✓</span><span>CodedOK</span><em>for surveyors</em>';
  }
  function branded(b) { return !!(b && (b.logo || (b.company && b.color))); }
  function publicLink(slug) { return 'https://codedok.com/surveyor/?s=' + slug; }

  // ── What is loaded ────────────────────────────────────────────────────
  var S = { me: null, boats: [], certs: [], equipment: [], crew: [], crewCerts: [], defs: [], inspections: [], sms: [], orgs: [], owners: [], missing: [] };

  function boat(id) { return S.boats.filter(function (b) { return b.id === id; })[0] || null; }
  function forBoat(list, id) { return list.filter(function (x) { return x.vessel_id === id; }); }
  function crewFor(id) { return S.crew.filter(function (p) { return (p.vessel_ids || []).indexOf(id) >= 0; }); }
  function ownerName(b) {
    var o = S.orgs.filter(function (x) { return x.id === b.org_id; })[0];
    return (o && o.name) || '';
  }
  function codeLabel(b) {
    var C = window.Codes;
    try {
      var wb = C.codeFor(b) === 'workboat';
      return (wb ? 'Workboat Code' : 'Sport or Pleasure Vessel Code') + ' · Area ' + String(C.areaFor(b.category, b)).replace('cat', '');
    } catch (_) { return b.category || ''; }
  }
  // Same sum the owner's app uses, so both sides see the same figure.
  function score(id) {
    var items = forBoat(S.certs, id).map(function (c) { return c.expires_at; })
      .concat(forBoat(S.equipment, id).map(function (e) { return e.next_service_at; }));
    if (!items.length) return null;
    var valid = 0, overdue = 0;
    items.forEach(function (x) { if (days(x) < 0) overdue++; else valid++; });
    return Math.max(0, Math.round((valid / items.length * 0.7 + (1 - overdue / items.length) * 0.3) * 100));
  }
  function overdueCount(id) {
    return forBoat(S.certs, id).filter(function (c) { return days(c.expires_at) < 0; }).length +
      forBoat(S.equipment, id).filter(function (e) { return days(e.next_service_at) < 0; }).length;
  }
  function openDefs(id) { return forBoat(S.defs, id).filter(function (d) { return d.status !== 'resolved'; }); }
  function lastInspection(id) {
    return forBoat(S.inspections, id).filter(function (i) { return i.completed_at; })
      .sort(function (a, b) { return String(b.completed_at).localeCompare(String(a.completed_at)); })[0] || null;
  }
  function draftInspection(id) {
    return forBoat(S.inspections, id).filter(function (i) { return !i.completed_at && i.surveyor_user_id === S.me.id; })[0] || null;
  }
  function surveyDue(id) {
    var c = forBoat(S.certs, id).filter(function (x) { return x.kind === 'coding'; })
      .sort(function (a, b) { return days(b.expires_at) - days(a.expires_at); })[0];
    return c ? c.expires_at : null;
  }

  // ── Data: the live service ────────────────────────────────────────────
  // Extra columns arrive with migration 0034. Until it is applied the server
  // rejects them by name (PGRST204), so drop the named column and try again:
  // the essentials always save.
  async function resilient(run, row) {
    var r = Object.assign({}, row);
    for (var i = 0; i < 12; i++) {
      var res = await run(r);
      if (!res.error) return res;
      var m = /Could not find the '([^']+)' column/.exec(res.error.message || '');
      if (!m || !(m[1] in r)) return res;
      delete r[m[1]];
    }
    return { error: new Error('Could not save') };
  }

  var Live = {
    client: function () { return window.Supa.getClient(); },
    session: async function () { return (await (await Live.client()).auth.getUser()).data.user || null; },
    signIn: function (email, pw) { return window.Supa.signInWithPassword(email, pw); },
    signUp: function (email, pw, extra) { return window.Supa.signUpWithPassword(email, pw, extra); },
    signOut: function () { return window.Supa.signOut(); },
    resetStart: function (email) { return window.Supa.sendPasswordReset(email); },
    resetFinish: function (email, code, pw) { return window.Supa.resetPasswordWithCode(email, code, pw); },

    // Find (or, on first sign-in, create) this person's CodedOK profile.
    profile: async function (authUser) {
      var c = await Live.client();
      var got = await c.from('users').select('*').eq('auth_user_id', authUser.id).maybeSingle();
      if (got.error) throw got.error;
      if (got.data) return got.data;
      var meta = authUser.user_metadata || {};
      var name = meta.name || authUser.email.split('@')[0];
      var ins = await c.from('users').insert({
        id: rid('u'), auth_user_id: authUser.id, email: authUser.email, name: name,
        initials: name.trim().split(/\s+/).map(function (p) { return p[0]; }).join('').slice(0, 2).toUpperCase(),
        kind: 'surveyor', surveyor: { company: meta.company || '' }
      }).select().single();
      if (ins.error) throw ins.error;
      return ins.data;
    },

    acceptInvite: async function (token) {
      var c = await Live.client();
      var r = await c.rpc('accept_invitation', { p_token: token });
      if (r.error) throw r.error;
      return r.data;
    },

    load: async function () {
      var c = await Live.client();
      S.missing = [];
      async function all(table, key) {
        var q = c.from(table).select('*');
        if (table !== 'users') q = q.is('deleted_at', null);
        var r = await q;
        if (r.error) { S.missing.push(key || table); return []; }
        return r.data || [];
      }
      var got = await Promise.all([
        all('vessels'), all('certs'), all('equipment'), all('deficiencies'), all('inspections'),
        all('sms_documents'), all('crew'), all('crew_certs'), all('organizations'), all('users')
      ]);
      S.boats = got[0]; S.certs = got[1]; S.equipment = got[2]; S.defs = got[3]; S.inspections = got[4];
      S.sms = got[5]; S.crew = got[6]; S.crewCerts = got[7]; S.orgs = got[8]; S.owners = got[9];
    },

    addDeficiency: async function (d) {
      var c = await Live.client();
      var row = {
        id: rid('d'), vessel_id: d.vessel_id, title: d.title, description: d.notes || null,
        severity: d.severity, status: 'open', source: 'surveyor',
        category: d.category || null, code_ref: d.code_ref || null, raised_by: S.me.id, inspection_id: d.inspection_id || null
      };
      var r = await resilient(function (x) { return c.from('deficiencies').insert(x).select().single(); }, row);
      if (r.error) throw r.error;
      S.defs.push(r.data); return r.data;
    },
    resolveDeficiency: async function (id) {
      var c = await Live.client();
      var r = await c.from('deficiencies').update({ status: 'resolved', resolved_at: new Date().toISOString() }).eq('id', id).select().single();
      if (r.error) throw r.error;
      S.defs = S.defs.map(function (d) { return d.id === id ? r.data : d; });
    },

    startInspection: async function (vesselId) {
      var c = await Live.client();
      var row = { id: rid('i'), vessel_id: vesselId, surveyor_user_id: S.me.id, started_at: new Date().toISOString(), status: 'in_progress', results: {} };
      var r = await resilient(function (x) { return c.from('inspections').insert(x).select().single(); }, row);
      if (r.error) throw r.error;
      S.inspections.push(r.data); return r.data;
    },
    saveInspection: async function (id, patch) {
      var c = await Live.client();
      var r = await resilient(function (x) { return c.from('inspections').update(x).eq('id', id).select().single(); }, patch);
      if (r.error) throw r.error;
      S.inspections = S.inspections.map(function (i) { return i.id === id ? Object.assign({}, i, patch, r.data) : i; });
      return r.data;
    },
    deleteInspection: async function (id) {
      var c = await Live.client();
      var r = await c.from('inspections').update({ deleted_at: new Date().toISOString() }).eq('id', id);
      if (r.error) throw r.error;
      S.inspections = S.inspections.filter(function (i) { return i.id !== id; });
    },

    addCert: async function (input, file) {
      var c = await Live.client();
      var id = rid('c'), path = null;
      if (file) {
        var ext = (file.name.split('.').pop() || 'bin').replace(/[^a-z0-9]/gi, '').slice(0, 5).toLowerCase() || 'bin';
        path = input.vessel_id + '/' + id + '-' + Date.now() + '.' + ext;
        var up = await c.storage.from('cert-files').upload(path, file, { contentType: file.type || 'application/octet-stream', upsert: false });
        if (up.error) throw up.error;
      }
      var row = {
        id: id, vessel_id: input.vessel_id, kind: input.kind || 'other', name: input.name, icon: '📋', category: 'vessel',
        issuer: input.issuer || '', number: input.number || '', issued_at: input.issued_at || null, expires_at: input.expires_at || null,
        file_url: path, issued_by_user_id: S.me.id
      };
      var r = await resilient(function (x) { return c.from('certs').insert(x).select().single(); }, row);
      if (r.error) throw r.error;
      S.certs.push(r.data); return r.data;
    },
    fileUrl: async function (pathOrUrl) {
      if (/^https?:|^data:|^blob:/.test(pathOrUrl)) return pathOrUrl;
      var c = await Live.client();
      var r = await c.storage.from('cert-files').createSignedUrl(pathOrUrl, 600);
      if (r.error) throw r.error;
      return r.data.signedUrl;
    },

    reviewSms: async function (docId, review) {
      var c = await Live.client();
      var patch = { last_reviewed_at: isoDate(new Date()), surveyor_review: review };
      if (review.outcome === 'accepted') { patch.signed_by_user_id = S.me.id; patch.signed_at = review.at; }
      var r = await resilient(function (x) { return c.from('sms_documents').update(x).eq('id', docId).select().single(); }, patch);
      if (r.error) throw r.error;
      S.sms = S.sms.map(function (d) { return d.id === docId ? Object.assign({}, d, patch, r.data) : d; });
    },

    saveProfile: async function (p) {
      var c = await Live.client();
      var old = S.me.surveyor || {};
      var sv = Object.assign({}, old, { company: p.company, authority: p.authority, slug: p.slug || null,
        brand: Object.assign({}, old.brand || {}, { color: p.color || null, tagline: p.tagline || null }, p.logo_url !== undefined ? { logo_url: p.logo_url } : {}) });
      var r = await c.from('users').update({ name: p.name, phone: p.phone || null, surveyor: sv }).eq('id', S.me.id).select().single();
      if (r.error) throw r.error;
      S.me = r.data;
    },
    // Logos live in the public surveyor-logos bucket, in a folder only this
    // surveyor can write to.
    uploadLogo: async function (file) {
      var c = await Live.client();
      var ext = (file.name.split('.').pop() || 'png').replace(/[^a-z0-9]/gi, '').slice(0, 4).toLowerCase() || 'png';
      var path = S.me.id + '/logo-' + Date.now() + '.' + ext;
      var up = await c.storage.from('surveyor-logos').upload(path, file, { contentType: file.type || 'image/png', upsert: true });
      if (up.error) throw up.error;
      return c.storage.from('surveyor-logos').getPublicUrl(path).data.publicUrl;
    },
    publicBrand: async function (slug) {
      var c = await Live.client();
      var r = await c.rpc('surveyor_brand', { p_slug: slug });
      return r.error ? null : r.data;
    }
  };

  // ── Data: sample boats for ?demo ──────────────────────────────────────
  function off(n) { var d = today(); d.setDate(d.getDate() + n); return isoDate(d); }
  var Demo = {
    session: async function () { return sessionStorage.getItem('sv-demo') ? { id: 'demo', email: 'surveyor@example.com' } : null; },
    signIn: async function () { sessionStorage.setItem('sv-demo', '1'); },
    signUp: async function () { sessionStorage.setItem('sv-demo', '1'); return { session: {} }; },
    signOut: async function () { sessionStorage.removeItem('sv-demo'); },
    resetStart: async function () {}, resetFinish: async function () {},
    profile: async function () { return S.me || { id: 'u_sv', kind: 'surveyor', name: 'Sam Carter', email: 'surveyor@example.com', surveyor: { company: 'Carter Marine Surveys', authority: 'YDSA', slug: 'carter-marine', brand: { color: '#0F766E', tagline: 'Coding surveys across the north coast' } } }; },
    acceptInvite: async function () { return { kind: 'surveyor' }; },
    load: async function () {
      if (S.boats.length) return;
      S.orgs = [{ id: 'o1', name: 'North Coast Charters' }, { id: 'o2', name: 'Harbour Workboats Ltd' }];
      S.boats = [
        { id: 'v1', org_id: 'o1', name: 'Tsunami IV', type: 'Open RIB charter', category: 'Cat 2', code: 'spv', area_category: 'cat2', ssr: '987654', length: 8.5, persons: 10, port: 'Ballycastle', certifier: 'YDSA' },
        { id: 'v2', org_id: 'o1', name: 'Lagavulin', type: 'Cabin RIB charter', category: 'Cat 2', code: 'spv', area_category: 'cat2', ssr: '912345', length: 9.2, persons: 12, port: 'Portrush', certifier: 'YDSA' },
        { id: 'v3', org_id: 'o2', name: 'Harbour Lass', type: 'Workboat', category: 'Workboat', code: 'workboat', area_category: 'cat3', ssr: '700112', length: 11, persons: 6, port: 'Larne', certifier: 'MECAL' }
      ];
      S.certs = [
        { id: 'c1', vessel_id: 'v1', kind: 'coding', name: 'YDSA Coding Certificate', issuer: 'YDSA', number: 'YD-22-1187', expires_at: off(18) },
        { id: 'c2', vessel_id: 'v1', kind: 'liferaft_service', name: 'Life raft service', issuer: 'Ocean Safety', number: 'LR-5521', expires_at: off(-30) },
        { id: 'c3', vessel_id: 'v1', kind: 'radio_licence', name: 'Ship Radio Licence (VHF)', issuer: 'Ofcom', number: 'SRL-0042', expires_at: off(640) },
        { id: 'c4', vessel_id: 'v1', kind: 'stability', name: 'Stability book', issuer: 'YDSA', number: '', expires_at: null },
        { id: 'c5', vessel_id: 'v2', kind: 'coding', name: 'YDSA Coding Certificate', issuer: 'YDSA', number: 'YD-23-0412', expires_at: off(280) },
        { id: 'c6', vessel_id: 'v2', kind: 'radio_licence', name: 'Ship Radio Licence (VHF)', issuer: 'Ofcom', number: 'SRL-0077', expires_at: off(700) },
        { id: 'c7', vessel_id: 'v3', kind: 'coding', name: 'Workboat Certificate', issuer: 'MECAL', number: 'WB-9001', expires_at: off(95) }
      ];
      S.equipment = [
        { id: 'e1', vessel_id: 'v1', kind: 'liferaft', name: 'Liferaft', make: 'Seago', qty: 1, next_service_at: off(-30) },
        { id: 'e2', vessel_id: 'v1', kind: 'pyrotechnics', name: 'SOLAS A pyro pack', qty: 1, next_service_at: off(-5) },
        { id: 'e3', vessel_id: 'v1', kind: 'lifejacket', name: 'Lifejackets 150N', make: 'Crewsaver', qty: 14, next_service_at: off(150) },
        { id: 'e4', vessel_id: 'v1', kind: 'fire_ext_portable', name: 'Fire extinguishers', qty: 4, next_service_at: off(320) },
        { id: 'e5', vessel_id: 'v2', kind: 'liferaft', name: 'Liferaft', make: 'Ocean Safety', qty: 1, next_service_at: off(210) },
        { id: 'e6', vessel_id: 'v2', kind: 'lifejacket', name: 'Lifejackets 150N', qty: 14, next_service_at: off(190) },
        { id: 'e7', vessel_id: 'v3', kind: 'liferaft', name: 'Liferaft', qty: 1, next_service_at: off(44) }
      ];
      S.crew = [
        { id: 'p1', name: 'Joseph McLaughlin', role: 'Skipper', vessel_ids: ['v1', 'v2'] },
        { id: 'p2', name: 'Patrick Maguire', role: 'Deck crew', vessel_ids: ['v1'] },
        { id: 'p3', name: 'Aoife Byrne', role: 'Master', vessel_ids: ['v3'] }
      ];
      S.crewCerts = [
        { id: 'q1', person_id: 'p1', name: 'RYA Yachtmaster Offshore (Commercial)', issuer: 'RYA', expires_at: off(900) },
        { id: 'q2', person_id: 'p1', name: 'ENG1 Medical', issuer: 'NHS approved doctor', expires_at: off(27) },
        { id: 'q3', person_id: 'p2', name: 'First Aid', issuer: 'RYA', expires_at: off(400) },
        { id: 'q4', person_id: 'p3', name: 'Master Workboat <500 GT', issuer: 'MCA', expires_at: off(1200) }
      ];
      S.defs = [
        { id: 'd1', vessel_id: 'v1', title: 'Liferaft service overdue', severity: 'critical', status: 'open', source: 'surveyor', created_at: off(-12) },
        { id: 'd2', vessel_id: 'v1', title: 'Chart corrections not up to date', severity: 'minor', status: 'resolved', source: 'surveyor', created_at: off(-300), resolved_at: off(-280) }
      ];
      S.inspections = [
        { id: 'i1', vessel_id: 'v2', surveyor_user_id: 'u_sv', started_at: off(-200), completed_at: off(-200), status: 'signed', outcome: 'pass', summary: 'Annual examination. No deficiencies.', signed_by_name: 'Sam Carter' }
      ];
      S.sms = [
        { id: 's2', vessel_id: 'v2', org_id: 'o1', title: 'Safety Management System – Lagavulin', status: 'draft', version: 1, updated_at: off(-3),
          sections: { quick: { answers: { company: 'North Coast Charters', masters: 'Joseph McLaughlin' }, code: 'spv2025', logs: [] } } },
        { id: 's1', vessel_id: 'v1', org_id: 'o1', title: 'Safety Management System — Tsunami IV', status: 'active', version: 2, updated_at: off(-20), last_reviewed_at: null,
          sections: [
            { title: '1. Safety and environmental policy', body: 'The operator is committed to safe operation and to preventing pollution. The master has overriding authority on board.' },
            { title: '2. Responsibilities', body: 'Owner: Joseph McLaughlin. Master: as rostered. Designated person ashore: the owner.' },
            { title: '3. Emergency procedures', body: 'Man overboard, fire, flooding, grounding, medical emergency and abandon ship procedures are posted at the helm and drilled every three months.' }
          ] }
      ];
    },
    addDeficiency: async function (d) { var r = Object.assign({ id: rid('d'), status: 'open', source: 'surveyor', created_at: new Date().toISOString(), description: d.notes }, d); S.defs.push(r); return r; },
    resolveDeficiency: async function (id) { S.defs.forEach(function (d) { if (d.id === id) { d.status = 'resolved'; d.resolved_at = new Date().toISOString(); } }); },
    startInspection: async function (vesselId) { var i = { id: rid('i'), vessel_id: vesselId, surveyor_user_id: S.me.id, started_at: new Date().toISOString(), status: 'in_progress', results: {} }; S.inspections.push(i); return i; },
    saveInspection: async function (id, patch) { S.inspections.forEach(function (i) { if (i.id === id) Object.assign(i, patch); }); },
    deleteInspection: async function (id) { S.inspections = S.inspections.filter(function (i) { return i.id !== id; }); },
    addCert: async function (input, file) { var c = Object.assign({ id: rid('c'), issued_by_user_id: S.me.id, file_url: file ? URL.createObjectURL(file) : null }, input); S.certs.push(c); return c; },
    fileUrl: async function (p) { return p; },
    reviewSms: async function (id, review) { S.sms.forEach(function (d) { if (d.id === id) { d.surveyor_review = review; d.last_reviewed_at = isoDate(new Date()); } }); },
    saveProfile: async function (p) {
      var old = S.me.surveyor || {};
      S.me = Object.assign({}, S.me, { name: p.name, phone: p.phone, surveyor: Object.assign({}, old, { company: p.company, authority: p.authority, slug: p.slug || null,
        brand: Object.assign({}, old.brand || {}, { color: p.color || null, tagline: p.tagline || null }, p.logo_url !== undefined ? { logo_url: p.logo_url } : {}) }) });
    },
    uploadLogo: async function (file) { return new Promise(function (res) { var fr = new FileReader(); fr.onload = function () { res(fr.result); }; fr.readAsDataURL(file); }); },
    publicBrand: async function (slug) { return slug === 'carter-marine' ? { name: 'Sam Carter', email: 'surveyor@example.com', company: 'Carter Marine Surveys', authority: 'YDSA', color: '#0F766E', tagline: 'Coding surveys across the north coast' } : null; }
  };
  var DB = DEMO ? Demo : Live;

  // ── Shell ─────────────────────────────────────────────────────────────
  function frame(inner, crumbs) {
    var company = (S.me && S.me.surveyor && S.me.surveyor.company) || '';
    var br = brandOf(S.me);
    return '<header class="top"><div class="top-in">' +
        '<a class="brand" href="#/">' + brandMark(br) + '</a>' +
        '<nav class="top-nav">' +
          '<a href="#/" class="' + (route().name === 'boats' ? 'on' : '') + '">My boats</a>' +
          '<a href="#/account" class="' + (route().name === 'account' ? 'on' : '') + '">' + (branded(br) ? 'Your details' : esc(company || (S.me && S.me.name) || 'Account')) + '</a>' +
          '<button type="button" class="link" data-act="signout">Sign out</button>' +
        '</nav></div></header>' +
      (DEMO ? '<div class="demo-bar">Sample boats. Nothing you do here is saved. <a href="./">Sign in to the real thing</a></div>' : '') +
      '<main class="wrap">' + (crumbs || '') + inner + '</main>' +
      '<footer class="foot">' + (branded(br) ? 'Powered by CodedOK. ' : '') + 'CodedOK is a record-keeping aid. It does not replace your own examination of the vessel. <a href="../privacy">Privacy</a> · <a href="mailto:hello@codedok.com">hello@codedok.com</a></footer>';
  }
  function route() {
    var h = (location.hash || '#/').replace(/^#\/?/, '').split('/');
    if (!h[0]) return { name: 'boats' };
    if (h[0] === 'account') return { name: 'account' };
    if (h[0] === 'boat' && h[2] === 'inspect') return { name: 'inspect', boat: h[1] };
    if (h[0] === 'boat' && h[2] === 'sms') return { name: 'sms', boat: h[1], doc: h[3] };
    if (h[0] === 'boat' && h[2] === 'report') return { name: 'report', boat: h[1], insp: h[3] };
    if (h[0] === 'boat') return { name: 'boat', boat: h[1] };
    return { name: 'boats' };
  }

  // ── Sign in ───────────────────────────────────────────────────────────
  var authMode = 'in';   // in | up | reset | code
  var authEmail = '';
  function renderAuth(msg) {
    var invite = pendingInvite();
    var f;
    if (authMode === 'up') {
      f = '<h1>Create your surveyor account</h1><p class="lead">Free. Use the email address the boat owner invited.</p>' +
        field('name', 'Your name', 'text', 'name') + field('company', 'Company or practice', 'text', 'organization') +
        field('email', 'Email', 'email', 'email', authEmail) + field('password', 'Password (8 characters or more)', 'password', 'new-password') +
        '<button class="btn primary full" data-act="auth">Create account</button>' +
        '<p class="alt">Already have one? <button type="button" class="link" data-act="mode" data-mode="in">Sign in</button></p>';
    } else if (authMode === 'reset') {
      f = '<h1>Reset your password</h1><p class="lead">We will email you a six-digit code.</p>' + field('email', 'Email', 'email', 'email', authEmail) +
        '<button class="btn primary full" data-act="auth">Send the code</button>' +
        '<p class="alt"><button type="button" class="link" data-act="mode" data-mode="in">Back to sign in</button></p>';
    } else if (authMode === 'code') {
      f = '<h1>Enter the code</h1><p class="lead">Sent to ' + esc(authEmail) + '.</p>' + field('code', 'Six-digit code', 'text', 'one-time-code') +
        field('password', 'New password (8 characters or more)', 'password', 'new-password') +
        '<button class="btn primary full" data-act="auth">Set password and sign in</button>' +
        '<p class="alt"><button type="button" class="link" data-act="mode" data-mode="in">Back to sign in</button></p>';
    } else {
      f = '<h1>Surveyor sign in</h1><p class="lead">See the boats that invited you, check their records, inspect and sign off.</p>' +
        field('email', 'Email', 'email', 'email', authEmail) + field('password', 'Password', 'password', 'current-password') +
        '<button class="btn primary full" data-act="auth">Sign in</button>' +
        '<p class="alt"><button type="button" class="link" data-act="mode" data-mode="reset">Forgot password?</button> · ' +
        '<button type="button" class="link" data-act="mode" data-mode="up">Create an account</button></p>';
    }
    APP.innerHTML = '<div class="auth"><div class="auth-side">' +
        '<a class="brand lg" href="../"><span class="brand-mark" aria-hidden="true">✓</span><span>CodedOK</span><em>for surveyors</em></a>' +
        '<ul class="auth-points"><li><b>Every boat in one list.</b> Readiness, what is overdue, and when the survey falls due.</li>' +
        '<li><b>The records before you travel.</b> Certificates, equipment, crew tickets and the Safety Management System.</li>' +
        '<li><b>Inspect and sign off.</b> The Code checklist with what is on record beside each item.</li></ul>' +
        '<p class="auth-note">Free for surveyors. The boat owner invites you from the CodedOK app.</p></div>' +
      '<form class="auth-card" novalidate>' +
        (invite ? '<div class="note ok">You have an invitation waiting. Sign in or create an account with the invited email to accept it.</div>' : '') +
        (msg ? '<div class="note ' + (msg.ok ? 'ok' : 'bad') + '" role="alert">' + esc(msg.text) + '</div>' : '') + f +
        (DEMO ? '' : '<p class="alt small"><a href="?demo">Look around with sample boats</a> · Boat owner? <a href="../">Use the app</a></p>') +
      '</form></div>';
  }
  function field(name, label, type, auto, value) {
    return '<label class="fld"><span>' + label + '</span><input name="' + name + '" type="' + type + '" autocomplete="' + auto + '"' +
      (value ? ' value="' + esc(value) + '"' : '') + (type === 'email' ? ' inputmode="email" autocapitalize="off"' : '') + '></label>';
  }
  async function submitAuth() {
    var form = APP.querySelector('.auth-card');
    var v = function (n) { var e = form.elements[n]; return e ? e.value.trim() : ''; };
    var btn = form.querySelector('[data-act="auth"]'); btn.disabled = true;
    try {
      if (authMode !== 'code') authEmail = v('email').toLowerCase();
      if (authMode !== 'code' && !/.+@.+\..+/.test(authEmail)) throw new Error('Enter your email address.');
      if (authMode === 'in') {
        if (!v('password')) throw new Error('Enter your password.');
        await DB.signIn(authEmail, v('password'));
      } else if (authMode === 'up') {
        if (!v('name')) throw new Error('Enter your name.');
        if (v('password').length < 8) throw new Error('Use a password of 8 characters or more.');
        var r = await DB.signUp(authEmail, v('password'), { name: v('name'), company: v('company'), kind: 'surveyor' });
        if (r && !r.session) { authMode = 'in'; return renderAuth({ ok: true, text: 'Check your email to confirm your address, then sign in.' }); }
      } else if (authMode === 'reset') {
        await DB.resetStart(authEmail); authMode = 'code'; return renderAuth({ ok: true, text: 'Code sent. It can take a minute to arrive.' });
      } else {
        if (v('password').length < 8) throw new Error('Use a password of 8 characters or more.');
        await DB.resetFinish(authEmail, v('code'), v('password'));
      }
      authMode = 'in';
      await boot();
    } catch (err) {
      var own = /^(Enter|Use) /.test(err.message || '');
      renderAuth({ text: own ? err.message : friendly(err, authMode === 'code' ? 'That code did not work. Check it and try again.' : null) });
    }
  }

  // ── Invitations ───────────────────────────────────────────────────────
  var INVITE_KEY = 'codedok-pending-invite';
  function pendingInvite() {
    var m = /[?#&]invite=([0-9a-f-]{8,})/i.exec(location.hash || '');
    if (m) { try { localStorage.setItem(INVITE_KEY, m[1]); } catch (_) {} history.replaceState(null, '', location.pathname + location.search); }
    try { return localStorage.getItem(INVITE_KEY); } catch (_) { return null; }
  }
  async function claimInvite() {
    var token = pendingInvite();
    if (!token) return;
    try { localStorage.removeItem(INVITE_KEY); } catch (_) {}
    try { await DB.acceptInvite(token); toast('Invitation accepted. The boat is in your list.'); }
    catch (err) { toast(friendly(err, 'Could not accept that invitation.'), true); }
  }

  // ── A surveyor's own link, as a boat owner sees it ────────────────────
  function renderWelcome(pb) {
    var b = { company: pb.company || pb.name || '', color: pb.color || '', logo: pb.logo_url || '', tagline: pb.tagline || '' };
    applyBrand(b);
    APP.innerHTML = '<div class="welcome"><header class="welcome-top">' + (b.logo ? '<img class="welcome-logo" src="' + esc(b.logo) + '" alt="">' : '') +
        '<h1>' + esc(b.company) + '</h1>' + (b.tagline ? '<p>' + esc(b.tagline) + '</p>' : '') + '</header>' +
      '<main class="welcome-main"><h2>Share your boat\'s records with ' + esc(pb.name || b.company) + '</h2>' +
        '<p class="lead">' + esc(b.company) + ' uses CodedOK to see a boat\'s certificates, equipment and crew tickets before a survey, and to send you the result afterwards. It is free for you.</p>' +
        '<ol class="steps"><li><b>Get CodedOK on your iPhone.</b> Add your boat and scan its certificates.<br><a class="btn primary" href="../">Get the app</a></li>' +
          '<li><b>Invite your surveyor.</b> In the app open <b>Account</b>, tap <b>Invite your surveyor</b>, and enter:<br><span class="copy-row"><code>' + esc(pb.email || '') + '</code>' +
            '<button class="link" data-act="copy" data-text="' + esc(pb.email || '') + '">Copy</button></span></li>' +
          '<li><b>That is it.</b> ' + esc(pb.name || 'Your surveyor') + ' sees your records, and you see every inspection result and anything that needs fixing.</li></ol>' +
        '<p class="alt">Are you the surveyor? <button class="link" data-act="skip-welcome">Sign in</button></p></main>' +
      '<footer class="foot">Powered by CodedOK. <a href="../privacy">Privacy</a></footer></div>';
  }

  // ── Boot ──────────────────────────────────────────────────────────────
  async function boot() {
    APP.innerHTML = '<div class="loading">Loading…</div>';
    var user;
    try { user = await DB.session(); } catch (_) { user = null; }
    if (!user) {
      S.me = null;
      if (SLUG && !pendingInvite() && !sessionStorage.getItem('sv-skip-welcome')) {
        var pb = null; try { pb = await DB.publicBrand(SLUG); } catch (_) {}
        if (pb) return renderWelcome(pb);
      }
      return renderAuth();
    }
    try {
      S.me = await DB.profile(user);
      applyBrand(brandOf(S.me));
      if (S.me.kind !== 'surveyor' && S.me.kind !== 'admin') return renderWrongKind();
      await claimInvite();
      await DB.load();
      render();
    } catch (err) {
      console.error(err);
      APP.innerHTML = '<div class="loading"><p>' + esc(friendly(err, 'We could not load your boats.')) + '</p><button class="btn" data-act="retry">Try again</button> <button class="btn" data-act="signout">Sign out</button></div>';
    }
  }
  function renderWrongKind() {
    APP.innerHTML = '<div class="loading"><h1>This is a boat owner account</h1><p>' + esc(S.me.email) + ' is set up as a boat owner, so it opens in the CodedOK app. ' +
      'To use the surveyor pages, sign in with your surveyor email, or write to hello@codedok.com and we will sort it.</p>' +
      '<a class="btn primary" href="../">Open the app</a> <button class="btn" data-act="signout">Sign out</button></div>';
  }

  function render() {
    var r = route();
    if (!S.me) return renderAuth();
    if (r.boat && !boat(r.boat)) { location.hash = '#/'; return; }
    if (r.name === 'boat') APP.innerHTML = frame(viewBoat(boat(r.boat)));
    else if (r.name === 'inspect') APP.innerHTML = frame(viewInspect(boat(r.boat)));
    else if (r.name === 'sms') APP.innerHTML = frame(viewSms(boat(r.boat), r.doc));
    else if (r.name === 'report') APP.innerHTML = frame(viewReport(boat(r.boat), r.insp));
    else if (r.name === 'account') APP.innerHTML = frame(viewAccount());
    else APP.innerHTML = frame(viewBoats());
    window.scrollTo(0, 0);
  }

  // ── 1. My boats ───────────────────────────────────────────────────────
  var boatFilter = '';
  function viewBoats() {
    if (!S.boats.length) {
      return '<section class="empty"><h1>No boats yet</h1>' +
        '<p>Boats appear here when their owner invites you. In the CodedOK app the owner taps <b>Account</b>, then <b>Invite your surveyor</b>, and sends you a link.</p>' +
        '<p>Use the same email address here that they invited: <b>' + esc(S.me.email) + '</b></p>' +
        '<button class="btn" data-act="reload">Check again</button></section>';
    }
    var q = boatFilter.toLowerCase();
    var rows = S.boats.filter(function (b) { return !q || (b.name + ' ' + ownerName(b) + ' ' + (b.port || '')).toLowerCase().indexOf(q) >= 0; })
      .map(function (b) { return { b: b, od: overdueCount(b.id), defs: openDefs(b.id).length, due: surveyDue(b.id), sc: score(b.id), last: lastInspection(b.id), draft: draftInspection(b.id) }; })
      .sort(function (a, c) { return (c.od + c.defs) - (a.od + a.defs) || days(a.due) - days(c.due); });
    var need = rows.filter(function (r) { return r.od || r.defs; }).length;
    return '<div class="page-head"><div><h1>My boats</h1><p class="sub">' + S.boats.length + ' boat' + (S.boats.length === 1 ? '' : 's') +
        (need ? ' · ' + need + ' need' + (need === 1 ? 's' : '') + ' attention' : ' · all in date') + '</p></div>' +
        (S.boats.length > 5 ? '<input class="search" type="search" placeholder="Search boats or owners" value="' + esc(boatFilter) + '" data-act="filter" aria-label="Search boats">' : '') + '</div>' +
      '<div class="boats">' + rows.map(function (r) {
        var b = r.b, st = r.od ? 'rd' : r.defs ? 'am' : 'ok';
        var verdict = r.od ? r.od + ' overdue' : r.defs ? r.defs + ' open deficienc' + (r.defs === 1 ? 'y' : 'ies') : 'Records in date';
        return '<a class="boat t-' + st + '" href="#/boat/' + esc(b.id) + '">' +
          '<div class="boat-main"><div class="boat-name">' + esc(b.name) + '</div>' +
          '<div class="boat-sub">' + esc([ownerName(b), b.type, b.port].filter(Boolean).join(' · ')) + '</div>' +
          '<div class="boat-code">' + esc(codeLabel(b)) + '</div></div>' +
          '<div class="boat-facts">' +
            '<div><span>Status</span><b class="tx-' + st + '">' + verdict + '</b></div>' +
            '<div><span>Certificate expires</span><b>' + (r.due ? fmt(r.due) : '—') + '</b></div>' +
            '<div><span>Last inspected</span><b>' + (r.last ? fmt(r.last.completed_at) : 'Not yet') + '</b></div>' +
          '</div>' +
          '<div class="boat-end">' + (r.sc == null ? '' : '<div class="ring t-' + st + '" style="--p:' + r.sc + '"><b>' + r.sc + '</b><small>%</small></div>') +
          (r.draft ? '<span class="pill am">Inspection in progress</span>' : '') + '<span class="chev" aria-hidden="true">›</span></div></a>';
      }).join('') + '</div>' +
      (S.missing.length ? '<p class="hint">Some records could not be loaded (' + esc(S.missing.join(', ')) + '). The rest is shown.</p>' : '');
  }

  // ── 2. One boat ───────────────────────────────────────────────────────
  function crumb(b, tail) {
    return '<nav class="crumbs" aria-label="Breadcrumb"><a href="#/">My boats</a><span>›</span>' +
      (tail ? '<a href="#/boat/' + esc(b.id) + '">' + esc(b.name) + '</a><span>›</span><b>' + esc(tail) + '</b>' : '<b>' + esc(b.name) + '</b>') + '</nav>';
  }
  function viewBoat(b) {
    var certs = forBoat(S.certs, b.id).slice().sort(function (a, c) { return days(a.expires_at) - days(c.expires_at); });
    var eq = forBoat(S.equipment, b.id).slice().sort(function (a, c) { return days(a.next_service_at) - days(c.next_service_at); });
    var crew = crewFor(b.id), defs = forBoat(S.defs, b.id), open = openDefs(b.id);
    var insps = forBoat(S.inspections, b.id).slice().sort(function (a, c) { return String(c.started_at).localeCompare(String(a.started_at)); });
    var sms = forBoat(S.sms, b.id), draft = draftInspection(b.id), sc = score(b.id), od = overdueCount(b.id);
    var st = od ? 'rd' : open.length ? 'am' : 'ok';
    var facts = [['Owner', ownerName(b)], ['Code', codeLabel(b)], ['Home port', b.port], ['SSR / official no.', b.ssr],
      ['Length', b.length ? b.length + ' m' : ''], ['Persons', b.persons], ['Certifying authority', b.certifier]]
      .filter(function (f) { return f[1]; });

    return crumb(b) +
      '<section class="boat-head t-' + st + '"><div><h1>' + esc(b.name) + '</h1><p class="sub">' + esc(b.type || 'Coded vessel') + '</p>' +
        '<dl class="facts">' + facts.map(function (f) { return '<div><dt>' + f[0] + '</dt><dd>' + esc(f[1]) + '</dd></div>'; }).join('') + '</dl></div>' +
        '<div class="boat-head-end">' + (sc == null ? '' : '<div class="ring lg t-' + st + '" style="--p:' + sc + '"><b>' + sc + '</b><small>%</small></div>') +
          '<div class="verdict tx-' + st + '">' + (od ? od + ' item' + (od === 1 ? '' : 's') + ' overdue' : open.length ? open.length + ' open deficienc' + (open.length === 1 ? 'y' : 'ies') : 'Records in date') + '</div></div></section>' +
      '<div class="actions">' +
        '<a class="btn primary" href="#/boat/' + esc(b.id) + '/inspect">' + (draft ? 'Continue inspection' : 'Start inspection') + '</a>' +
        '<button class="btn" data-act="def" data-boat="' + esc(b.id) + '">Raise a deficiency</button>' +
        '<button class="btn" data-act="cert" data-boat="' + esc(b.id) + '">Add a certificate</button></div>' +

      section('Deficiencies', open.length ? open.length + ' open' : 'None open',
        defs.length ? table(['Finding', 'Severity', 'Raised', ''], defs.sort(function (a, c) { return (a.status === 'resolved') - (c.status === 'resolved'); }).map(function (d) {
          var done = d.status === 'resolved';
          return [esc(d.title) + (d.description ? '<small>' + esc(d.description) + '</small>' : ''),
            '<span class="pill ' + (done ? 'ok' : d.severity === 'critical' ? 'rd' : d.severity === 'major' ? 'am' : 'nt') + '">' + (done ? 'Resolved' : esc(String(d.severity || '').replace(/^./, function (c) { return c.toUpperCase(); }))) + '</span>',
            fmt(d.created_at), done ? '' : '<button class="link" data-act="resolve" data-id="' + esc(d.id) + '">Mark resolved</button>'];
        })) : '<p class="none">No deficiencies recorded.</p>') +

      section('Certificates', certs.length,
        certs.length ? table(['Certificate', 'Issuer', 'Number', 'Expires', 'Status', ''], certs.map(function (c) {
          var d = days(c.expires_at);
          return [esc(c.name) + (c.issued_by_user_id === S.me.id ? '<small>Added by you</small>' : ''), esc(c.issuer || '—'), esc(c.number || '—'), fmt(c.expires_at), pill(d),
            c.file_url ? '<button class="link" data-act="file" data-path="' + esc(c.file_url) + '">View file</button>' : '<span class="muted">No file</span>'];
        }), certs.map(function (c) { return tone(days(c.expires_at)); })) : '<p class="none">No certificates on record.</p>') +

      section('Safety equipment', eq.length,
        eq.length ? table(['Item', 'Make / model', 'Qty', 'Next service', 'Status'], eq.map(function (e) {
          return [esc(e.name), esc([e.make, e.model].filter(Boolean).join(' ') || '—'), e.qty || 1, fmt(e.next_service_at), pill(days(e.next_service_at))];
        }), eq.map(function (e) { return tone(days(e.next_service_at)); })) : '<p class="none">No equipment on record.</p>') +

      section('Crew and qualifications', crew.length,
        crew.length ? crew.map(function (p) {
          var qs = S.crewCerts.filter(function (q) { return q.person_id === p.id; });
          return '<div class="person"><div class="person-h"><b>' + esc(p.name) + '</b><span>' + esc(p.role || '') + '</span></div>' +
            (qs.length ? table(['Qualification', 'Issuer', 'Expires', 'Status'], qs.map(function (q) { return [esc(q.name), esc(q.issuer || '—'), fmt(q.expires_at), pill(days(q.expires_at))]; })) : '<p class="none">No qualifications on record.</p>') + '</div>';
        }).join('') : '<p class="none">' + (S.missing.indexOf('crew') >= 0 ? 'Crew records are not shared with surveyors yet.' : 'No crew on record.') + '</p>') +

      section('Safety Management System', sms.length ? '' : 'None',
        sms.length ? sms.map(function (d) {
          var rv = d.surveyor_review;
          return '<a class="doc" href="#/boat/' + esc(b.id) + '/sms/' + esc(d.id) + '"><div><b>' + esc(d.title || 'Safety Management System') + '</b>' +
            '<small>Version ' + (d.version || 1) + ' · updated ' + fmt(d.updated_at) + '</small></div>' +
            (rv ? '<span class="pill ' + (rv.outcome === 'accepted' ? 'ok' : 'am') + '">' + (rv.outcome === 'accepted' ? 'Reviewed' : 'Changes requested') + ' ' + fmt(rv.at) + '</span>' : '<span class="pill nt">Not reviewed</span>') +
            '<span class="chev" aria-hidden="true">›</span></a>';
        }).join('') : '<p class="none">The owner has not written one in CodedOK yet.</p>') +

      section('Inspections', insps.length,
        insps.length ? table(['Date', 'Result', 'Signed by', ''], insps.map(function (i) {
          var done = !!i.completed_at;
          return [fmt(i.completed_at || i.started_at), done ? outcomePill(i.outcome) : '<span class="pill am">In progress</span>',
            esc(i.signed_by_name || (done ? '—' : '')),
            done ? '<a class="link" href="#/boat/' + esc(b.id) + '/report/' + esc(i.id) + '">View report</a>' : (i.surveyor_user_id === S.me.id ? '<a class="link" href="#/boat/' + esc(b.id) + '/inspect">Continue</a>' : '')];
        })) : '<p class="none">No inspections recorded in CodedOK.</p>');
  }
  function outcomePill(o) {
    return o === 'pass' ? '<span class="pill ok">Passed</span>' : o === 'conditions' ? '<span class="pill am">Passed with conditions</span>' :
      o === 'fail' ? '<span class="pill rd">Not passed</span>' : '<span class="pill ok">Signed</span>';
  }
  function section(title, count, body) {
    return '<section class="sec"><h2>' + title + (count !== '' && count != null ? ' <span>' + count + '</span>' : '') + '</h2>' + body + '</section>';
  }
  function table(heads, rows, tones) {
    return '<div class="tbl-wrap"><table class="tbl"><thead><tr>' + heads.map(function (h) { return '<th>' + h + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r, i) { return '<tr' + (tones ? ' class="r-' + tones[i] + '"' : '') + '>' + r.map(function (c, j) { return '<td data-h="' + esc(heads[j]) + '">' + c + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>';
  }

  // ── 3. Inspect and sign off ───────────────────────────────────────────
  // What the Code asks for, in three groups, each item keyed so results
  // survive a reload and a change of device.
  function checklist(b) {
    var C = window.Codes, out = [];
    try {
      C.requiredVesselCerts(b.category, b).forEach(function (c, i) {
        out.push({ key: 'cert:' + (c.kind || i), group: 'Documents', name: c.name, must: !!c.required, ref: c.ref, note: c.condition, kind: c.kind, type: 'cert' });
      });
      C.requiredEquipment(b.category, b).forEach(function (e, i) {
        var q = e.qty_resolved || e.qty;
        out.push({ key: 'equip:' + (e.kind || i), group: 'Safety equipment', name: e.name + (q && q !== 1 ? ' — ' + q : ''), must: !!e.mandatory, ref: e.ref, note: e.note, kind: e.kind, type: 'equip' });
      });
      C.requiredCrewQuals(b.category, b).forEach(function (c, i) {
        out.push({ key: 'crew:' + i, group: 'Crew qualifications', name: c.role + ': ' + c.cert, must: !!c.mandatory, ref: c.ref, type: 'crew' });
      });
    } catch (err) { console.error('checklist', err); }
    var seen = {};
    return out.filter(function (x) { if (seen[x.key]) return false; seen[x.key] = 1; return true; });
  }
  // What the owner has on record for a checklist item, if anything.
  function onRecord(b, item) {
    var hit = null;
    if (item.type === 'cert') hit = forBoat(S.certs, b.id).filter(function (c) { return c.kind === item.kind; })[0];
    if (item.type === 'equip') {
      hit = forBoat(S.equipment, b.id).filter(function (e) { return e.kind === item.kind; })[0] ||
        forBoat(S.certs, b.id).filter(function (c) { return c.kind === item.kind || c.kind === item.kind + '_service'; })[0];
    }
    if (!hit) return null;
    var date = hit.expires_at || hit.next_service_at || null;
    return { name: hit.name, date: date, d: days(date), file: hit.file_url || null };
  }
  var insp = null;          // the inspection being worked on
  var inspShow = 'todo';    // todo | all | fail
  var saveTimer = null, saveState = '';
  function results() { return (insp && insp.results) || {}; }
  function queueSave() {
    saveState = 'Saving…'; paintSave();
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async function () {
      try { await DB.saveInspection(insp.id, { results: insp.results }); saveState = 'Saved'; }
      catch (err) { saveState = 'Not saved. Check your connection.'; }
      paintSave();
    }, 700);
  }
  function paintSave() { var e = document.getElementById('save-state'); if (e) e.textContent = saveState; }

  function viewInspect(b) {
    insp = draftInspection(b.id);
    if (!insp) {
      var last = lastInspection(b.id);
      return crumb(b, 'Inspection') + '<section class="start"><h1>Inspect ' + esc(b.name) + '</h1>' +
        '<p>You will go through what the ' + esc(codeLabel(b)) + ' asks for, marking each item pass, fail or not applicable. ' +
        'What the owner has on record is shown beside each item. You can stop and come back: it saves as you go.</p>' +
        (last ? '<p class="muted">Last inspection recorded here: ' + fmt(last.completed_at) + '.</p>' : '') +
        '<button class="btn primary" data-act="insp-start" data-boat="' + esc(b.id) + '">Start inspection</button> <a class="btn" href="#/boat/' + esc(b.id) + '">Back</a></section>';
    }
    if (!insp.results) insp.results = {};
    var items = checklist(b), res = results();
    var done = items.filter(function (x) { return res[x.key] && res[x.key].v; }).length;
    var fails = items.filter(function (x) { return res[x.key] && res[x.key].v === 'fail'; });
    var shown = items.filter(function (x) {
      var v = res[x.key] && res[x.key].v;
      return inspShow === 'all' ? true : inspShow === 'fail' ? v === 'fail' : !v;
    });
    var groups = {};
    shown.forEach(function (x) { (groups[x.group] = groups[x.group] || []).push(x); });
    var pct = items.length ? Math.round(done / items.length * 100) : 0;

    return crumb(b, 'Inspection') +
      '<div class="insp-bar"><div class="insp-bar-in"><div><b>' + done + ' of ' + items.length + ' checked</b>' + (fails.length ? ' · <span class="tx-rd">' + fails.length + ' failed</span>' : '') +
        '<div class="bar"><i style="width:' + pct + '%"></i></div></div>' +
        '<span id="save-state" class="muted">' + saveState + '</span>' +
        '<button class="btn primary" data-act="insp-finish"' + (done ? '' : ' disabled') + '>Finish and sign</button></div></div>' +
      '<div class="page-head"><div><h1>Inspection · ' + esc(b.name) + '</h1><p class="sub">' + esc(codeLabel(b)) + ' · started ' + fmt(insp.started_at) + '</p></div>' +
        '<div class="seg" role="tablist">' + [['todo', 'To check (' + (items.length - done) + ')'], ['fail', 'Failed (' + fails.length + ')'], ['all', 'All (' + items.length + ')']].map(function (t) {
          return '<button role="tab" data-act="insp-show" data-show="' + t[0] + '" class="' + (inspShow === t[0] ? 'on' : '') + '">' + t[1] + '</button>'; }).join('') + '</div></div>' +
      (shown.length ? Object.keys(groups).map(function (g) {
        return '<section class="sec"><h2>' + g + ' <span>' + groups[g].length + '</span>' +
          (inspShow === 'todo' ? '<button class="link h2-act" data-act="insp-group" data-group="' + esc(g) + '">Mark all as pass</button>' : '') + '</h2>' +
          '<div class="checks">' + groups[g].map(function (x) { return checkRow(b, x, res[x.key] || {}); }).join('') + '</div></section>';
      }).join('') : '<p class="none big">' + (inspShow === 'todo' ? 'Everything is checked. Finish and sign when you are ready.' : 'Nothing here.') + '</p>') +
      '<div class="insp-foot"><button class="link danger" data-act="insp-discard">Discard this inspection</button></div>';
  }
  function checkRow(b, x, r) {
    var rec = onRecord(b, x);
    var recHtml = rec ? '<span class="rec t-' + tone(rec.d) + '">On record: ' + esc(rec.name) + (rec.date ? ', ' + (rec.d < 0 ? 'expired ' : 'to ') + fmt(rec.date) : '') + '</span>' +
        (rec.file ? ' <button class="link" data-act="file" data-path="' + esc(rec.file) + '">View file</button>' : '')
      : (x.type === 'crew' ? '' : '<span class="rec t-nt">Nothing on record</span>');
    function b3(v, label) { return '<button data-act="check" data-key="' + esc(x.key) + '" data-v="' + v + '" class="' + v + (r.v === v ? ' on' : '') + '" aria-pressed="' + (r.v === v) + '">' + label + '</button>'; }
    return '<div class="check' + (r.v ? ' is-' + r.v : '') + '" data-key="' + esc(x.key) + '">' +
      '<div class="check-main"><div class="check-name">' + esc(x.name) + (x.must ? '' : ' <em>recommended</em>') + '</div>' +
        '<div class="check-meta">' + recHtml + (x.ref ? '<span class="ref">' + esc(x.ref) + '</span>' : '') + '</div>' +
        (x.note ? '<details><summary>What the Code says</summary><p>' + esc(x.note) + '</p></details>' : '') +
        (r.v === 'fail' || r.note ? '<input class="check-note" data-act="note" data-key="' + esc(x.key) + '" placeholder="Note for the owner" value="' + esc(r.note || '') + '" aria-label="Note">' : '') +
        (r.v === 'fail' ? (r.def ? '<span class="muted small">Deficiency raised</span>' : '<button class="link" data-act="def" data-boat="' + esc(b.id) + '" data-key="' + esc(x.key) + '">Raise as a deficiency</button>') : '') +
      '</div><div class="pfn" role="group" aria-label="Result">' + b3('pass', 'Pass') + b3('fail', 'Fail') + b3('na', 'N/A') + '</div></div>';
  }

  async function sha256(text) {
    try {
      var buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
      return Array.prototype.map.call(new Uint8Array(buf), function (x) { return ('0' + x.toString(16)).slice(-2); }).join('');
    } catch (_) { return null; }
  }
  function openFinish(b) {
    var items = checklist(b), res = results();
    var fails = items.filter(function (x) { return res[x.key] && res[x.key].v === 'fail'; }).length;
    var left = items.filter(function (x) { return !(res[x.key] && res[x.key].v); }).length;
    var suggest = fails ? (items.filter(function (x) { return x.must && res[x.key] && res[x.key].v === 'fail'; }).length ? 'fail' : 'conditions') : 'pass';
    modal('<h2>Finish and sign</h2><p class="lead">' + esc(b.name) + ' · ' + (items.length - left) + ' of ' + items.length + ' checked' + (fails ? ', ' + fails + ' failed' : '') + '.' +
        (left ? ' <b>' + left + ' item' + (left === 1 ? ' is' : 's are') + ' not checked</b> and will be recorded as not examined.' : '') + '</p>' +
      '<fieldset class="choice"><legend>Result</legend>' + [['pass', 'Passed'], ['conditions', 'Passed with conditions'], ['fail', 'Not passed']].map(function (o) {
        return '<label><input type="radio" name="outcome" value="' + o[0] + '"' + (o[0] === suggest ? ' checked' : '') + '><span>' + o[1] + '</span></label>'; }).join('') + '</fieldset>' +
      '<label class="fld"><span>Summary for the owner</span><textarea name="summary" rows="3" placeholder="For example: Annual examination. Liferaft service to be completed before the certificate is endorsed."></textarea></label>' +
      '<div class="two"><label class="fld"><span>Signed by</span><input name="name" value="' + esc(S.me.name || '') + '"></label>' +
        '<label class="fld"><span>Capacity</span><input name="role" value="' + esc((S.me.surveyor && S.me.surveyor.authority ? S.me.surveyor.authority + ' ' : '') + 'surveyor') + '"></label></div>' +
      '<div class="fld"><span>Signature</span><div class="sig"><canvas id="sig" width="900" height="240"></canvas><button type="button" class="link" data-act="sig-clear">Clear</button></div></div>' +
      '<label class="tick"><input type="checkbox" name="confirm"><span>I examined this vessel and these results are mine.</span></label>' +
      '<div class="modal-act"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="insp-sign" data-boat="' + esc(b.id) + '">Sign and send to the owner</button></div>');
    wireSignature();
  }
  var sigDrawn = false;
  function wireSignature() {
    var cv = document.getElementById('sig'); if (!cv) return;
    var ctx = cv.getContext('2d'); ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.strokeStyle = '#03203D';
    var down = false; sigDrawn = false;
    function pos(e) { var r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * cv.width / r.width, (e.clientY - r.top) * cv.height / r.height]; }
    cv.addEventListener('pointerdown', function (e) { down = true; cv.setPointerCapture(e.pointerId); var p = pos(e); ctx.beginPath(); ctx.moveTo(p[0], p[1]); e.preventDefault(); });
    cv.addEventListener('pointermove', function (e) { if (!down) return; var p = pos(e); ctx.lineTo(p[0], p[1]); ctx.stroke(); sigDrawn = true; });
    ['pointerup', 'pointercancel'].forEach(function (n) { cv.addEventListener(n, function () { down = false; }); });
  }
  async function signInspection(b) {
    var m = MODAL.querySelector('.modal');
    var get = function (n) { var e = m.querySelector('[name="' + n + '"]'); return e ? e.value.trim() : ''; };
    var outcome = (m.querySelector('[name="outcome"]:checked') || {}).value;
    if (!get('name')) return toast('Enter the name of the person signing.', true);
    if (!sigDrawn) return toast('Sign in the box with your mouse or finger.', true);
    if (!m.querySelector('[name="confirm"]').checked) return toast('Tick the box to confirm these results are yours.', true);
    var btn = m.querySelector('[data-act="insp-sign"]'); btn.disabled = true;
    clearTimeout(saveTimer);
    var items = checklist(b), res = results();
    var body = JSON.stringify({ vessel: b.id, items: items.map(function (x) { return [x.key, (res[x.key] || {}).v || null, (res[x.key] || {}).note || '']; }), outcome: outcome, summary: get('summary') });
    var at = new Date().toISOString();
    try {
      await DB.saveInspection(insp.id, {
        results: insp.results, completed_at: at, signed_at: at, status: 'signed', outcome: outcome,
        summary: get('summary'), notes: get('summary'), signed_by_name: get('name'), signed_by_role: get('role'), signed_by_user_id: S.me.id,
        signature_data_url: document.getElementById('sig').toDataURL('image/png'), document_hash: await sha256(body)
      });
      var id = insp.id; insp = null; closeModal();
      toast('Signed. The owner can see the result now.');
      location.hash = '#/boat/' + b.id + '/report/' + id;
    } catch (err) { btn.disabled = false; toast(friendly(err, 'Could not save the signed inspection.'), true); }
  }

  function viewReport(b, id) {
    var i = S.inspections.filter(function (x) { return x.id === id; })[0];
    if (!i) return crumb(b, 'Report') + '<p class="none big">That report could not be found.</p>';
    var items = checklist(b), res = i.results || {};
    var has = Object.keys(res).length > 0;
    var rows = items.filter(function (x) { return res[x.key]; });
    var fails = rows.filter(function (x) { return res[x.key].v === 'fail'; });
    return crumb(b, 'Inspection report') +
      '<article class="report">' + reportBrand(i) + '<header><div><h1>Inspection report</h1><p class="sub">' + esc(b.name) + ' · ' + esc(codeLabel(b)) + '</p></div>' + outcomePill(i.outcome) + '</header>' +
      '<dl class="facts"><div><dt>Date</dt><dd>' + fmt(i.completed_at) + '</dd></div><div><dt>Owner</dt><dd>' + esc(ownerName(b) || '—') + '</dd></div>' +
        '<div><dt>Signed by</dt><dd>' + esc(i.signed_by_name || '—') + (i.signed_by_role ? ', ' + esc(i.signed_by_role) : '') + '</dd></div>' +
        (has ? '<div><dt>Checked</dt><dd>' + rows.length + ' of ' + items.length + (fails.length ? ', ' + fails.length + ' failed' : '') + '</dd></div>' : '') + '</dl>' +
      (i.summary || i.notes ? '<h2>Summary</h2><p>' + esc(i.summary || i.notes) + '</p>' : '') +
      (fails.length ? '<h2>Failed items</h2>' + table(['Item', 'Note', 'Code'], fails.map(function (x) { return [esc(x.name), esc(res[x.key].note || '—'), esc(x.ref || '')]; })) : '') +
      (has ? '<h2>All results</h2>' + table(['Item', 'Result', 'Note'], rows.map(function (x) {
        var v = res[x.key].v; return [esc(x.name), '<span class="pill ' + (v === 'pass' ? 'ok' : v === 'fail' ? 'rd' : 'nt') + '">' + (v === 'pass' ? 'Pass' : v === 'fail' ? 'Fail' : 'N/A') + '</span>', esc(res[x.key].note || '')]; })) : '') +
      (i.signature_data_url ? '<h2>Signature</h2><img class="sig-img" alt="Signature" src="' + esc(i.signature_data_url) + '">' : '') +
      (i.document_hash ? '<p class="hash">Record fingerprint (SHA-256): ' + esc(i.document_hash) + '</p>' : '') +
      '</article><div class="actions no-print"><button class="btn primary" data-act="print">Print or save as PDF</button><a class="btn" href="#/boat/' + esc(b.id) + '">Back to ' + esc(b.name) + '</a></div>';
  }

  // The practice that signed the report heads it. Only your own branding is
  // known here, so another surveyor's report stays plain.
  function reportBrand(i) {
    var br = brandOf(S.me);
    if (i.surveyor_user_id !== S.me.id || !(br.logo || br.company)) return '';
    var sv = S.me.surveyor || {};
    return '<div class="report-brand">' + (br.logo ? '<img src="' + esc(br.logo) + '" alt="">' : '') + '<div><b>' + esc(br.company) + '</b>' +
      '<small>' + esc([sv.authority ? sv.authority + ' surveyor' : '', S.me.email, S.me.phone].filter(Boolean).join(' · ')) + '</small></div></div>';
  }

  // ── Safety Management System review ───────────────────────────────────
  function viewSms(b, id) {
    var d = S.sms.filter(function (x) { return x.id === id; })[0];
    if (!d) return crumb(b, 'Safety Management System') + '<p class="none big">That document could not be found.</p>';
    var secs = Array.isArray(d.sections) ? d.sections : (d.sections && typeof d.sections === 'object' ? Object.keys(d.sections).map(function (k) { var s = d.sections[k]; return typeof s === 'string' ? { title: k, body: s } : s; }) : []);
    var rv = d.surveyor_review;
    // Most owners write theirs with the quick builder, which stores their
    // answers and writes the document from them. Write it the same way here.
    var quick = d.sections && d.sections.quick && window.QuickSms ? (function () {
      try { return window.QuickSms.generate(d.sections.quick.answers || {}, b, d); } catch (err) { console.error('sms', err); return null; }
    })() : null;
    var content = quick ? (quick.todo && quick.todo.length ? '<div class="note bad">The owner still has ' + quick.todo.length + ' thing' + (quick.todo.length === 1 ? '' : 's') + ' to fill in. They are marked "to confirm" below.</div>' : '') +
        '<div class="sms-html">' + sanitise(quick.html) + '</div>'
      : secs.length ? secs.map(function (s) {
        var body = s.body || s.content || s.text || s.html || '';
        var isHtml = /<\/?[a-z][\s\S]*>/i.test(body);
        return '<section><h3>' + esc(s.title || s.heading || s.name || '') + '</h3>' + (isHtml ? '<div class="sms-html">' + sanitise(body) + '</div>' : '<p>' + esc(body).replace(/\n/g, '<br>') + '</p>') + '</section>';
      }).join('')
      : d.body ? (/<\/?[a-z][\s\S]*>/i.test(d.body) ? '<div class="sms-html">' + sanitise(d.body) + '</div>' : '<p>' + esc(d.body).replace(/\n/g, '<br>') + '</p>')
      : '<p class="none">This document has no text stored in CodedOK.' + (d.file_url ? ' <button class="link" data-act="file" data-path="' + esc(d.file_url) + '">Open the attached file</button>' : '') + '</p>';
    return crumb(b, 'Safety Management System') +
      '<div class="sms-layout"><article class="sms-doc"><h1>' + esc(d.title || 'Safety Management System') + '</h1><p class="sub">Issue ' + (d.version || 1) + ' · ' + (d.status === 'signed' ? 'approved by the owner ' + fmt(d.signed_at) : 'draft, not yet approved by the owner') + ' · updated ' + fmt(d.updated_at) + '</p>' + content + '</article>' +
      '<aside class="sms-side"><h2>Your review</h2>' +
        (rv ? '<div class="note ' + (rv.outcome === 'accepted' ? 'ok' : 'bad') + '"><b>' + (rv.outcome === 'accepted' ? 'Reviewed and accepted' : 'Changes requested') + '</b><br>' + esc(rv.name || '') + ' · ' + fmt(rv.at) + (rv.version && rv.version !== (d.version || 1) ? ' · issue ' + rv.version + ', since updated' : '') + (rv.comments ? '<p>' + esc(rv.comments) + '</p>' : '') + '</div>' : '') +
        '<label class="fld"><span>Comments for the owner</span><textarea id="sms-comments" rows="6" placeholder="What is missing, what should change, or simply that it is in order."></textarea></label>' +
        '<button class="btn primary full" data-act="sms-review" data-doc="' + esc(d.id) + '" data-outcome="accepted">Mark as reviewed</button>' +
        '<button class="btn full" data-act="sms-review" data-doc="' + esc(d.id) + '" data-outcome="changes">Ask for changes</button>' +
        '<p class="hint">The owner sees your review and comments in their app.</p></aside></div>';
  }
  // The owner's document may hold formatting. Keep the formatting, drop
  // anything that could run or load.
  function sanitise(html) {
    var doc = new DOMParser().parseFromString('<div>' + html + '</div>', 'text/html');
    var ok = { P: 1, BR: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, UL: 1, OL: 1, LI: 1, H1: 1, H2: 1, H3: 1, H4: 1, H5: 1, TABLE: 1, THEAD: 1, TBODY: 1, TR: 1, TH: 1, TD: 1, DIV: 1, SPAN: 1, HR: 1, BLOCKQUOTE: 1 };
    (function walk(n) {
      Array.prototype.slice.call(n.children).forEach(function (c) {
        if (!ok[c.tagName]) { if (/^(SCRIPT|STYLE|IFRAME|OBJECT|EMBED|LINK|META|SVG|IMG|FORM|INPUT|BUTTON)$/.test(c.tagName)) c.remove(); else { walk(c); c.replaceWith.apply(c, c.childNodes); } return; }
        Array.prototype.slice.call(c.attributes).forEach(function (a) { if (a.name !== 'colspan' && a.name !== 'rowspan') c.removeAttribute(a.name); });
        walk(c);
      });
    })(doc.body.firstChild);
    return doc.body.firstChild.innerHTML;
  }

  // ── Account ───────────────────────────────────────────────────────────
  function viewAccount() {
    var sv = S.me.surveyor || {}, br = brandOf(S.me);
    return '<div class="page-head"><div><h1>Your details</h1><p class="sub">Shown to owners and on the reports you sign.</p></div></div>' +
      '<form class="card form" id="acct"><div class="two">' +
        '<label class="fld"><span>Your name</span><input name="name" value="' + esc(S.me.name || '') + '"></label>' +
        '<label class="fld"><span>Company or practice</span><input name="company" value="' + esc(sv.company || '') + '"></label>' +
        '<label class="fld"><span>Certifying authority</span><input name="authority" placeholder="For example YDSA, MECAL, IIMS" value="' + esc(sv.authority || '') + '"></label>' +
        '<label class="fld"><span>Phone</span><input name="phone" type="tel" value="' + esc(S.me.phone || '') + '"></label></div>' +
        '<p class="muted">Signed in as ' + esc(S.me.email) + '</p>' +

        '<h2 class="form-h">Your branding</h2><p class="sub form-sub">Put your own logo and colour on these pages and on the reports you sign.</p>' +
        '<div class="brand-row"><div class="logo-box">' + (br.logo ? '<img src="' + esc(br.logo) + '" alt="Your logo">' : '<span>No logo</span>') + '</div>' +
          '<div><label class="btn" for="logo-file">' + (br.logo ? 'Change logo' : 'Upload logo') + '</label><input id="logo-file" type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" data-act="logo" hidden>' +
          (br.logo ? ' <button type="button" class="link danger" data-act="logo-remove">Remove</button>' : '') + '<small>PNG, JPG or SVG, up to 2 MB. A wide logo on a clear background works best.</small></div></div>' +
        '<div class="two"><label class="fld"><span>Brand colour</span><span class="color-row"><input name="color" type="color" value="' + esc(br.color || '#1E6FB8') + '">' +
            '<label class="tick inline"><input type="checkbox" name="usecolor"' + (br.color ? ' checked' : '') + '><span>Use my colour</span></label></span></label>' +
          '<label class="fld"><span>One line about your practice (optional)</span><input name="tagline" maxlength="80" value="' + esc(br.tagline) + '"></label></div>' +

        '<h2 class="form-h">Your link for boat owners</h2><p class="sub form-sub">Give this to your clients. It shows your name and logo, and tells them how to share their records with you. ' +
          'Setting a link name makes your business name, logo and email public on that page.</p>' +
        '<label class="fld"><span>Link name (letters, numbers and dashes)</span><span class="slug-row"><em>codedok.com/surveyor/?s=</em><input name="slug" maxlength="40" autocapitalize="off" spellcheck="false" placeholder="your-practice" value="' + esc(br.slug) + '"></span></label>' +
        (br.slug ? '<p class="copy-row"><code>' + esc(publicLink(br.slug)) + '</code><button type="button" class="link" data-act="copy" data-text="' + esc(publicLink(br.slug)) + '">Copy</button> · <a class="link" target="_blank" rel="noopener" href="?s=' + esc(br.slug) + (DEMO ? '&demo' : '') + '">Preview</a></p>' : '') +
        '<button class="btn primary" data-act="acct-save">Save</button></form>';
  }

  // ── Dialogs ───────────────────────────────────────────────────────────
  var lastFocus = null;
  function modal(html) {
    lastFocus = document.activeElement;
    MODAL.innerHTML = '<div class="scrim" data-act="close-scrim"><div class="modal" role="dialog" aria-modal="true">' + html + '</div></div>';
    var f = MODAL.querySelector('input:not([type=radio]):not([type=checkbox]), textarea, select'); if (f) f.focus();
  }
  function closeModal() { MODAL.innerHTML = ''; if (lastFocus && lastFocus.focus) lastFocus.focus(); }

  function openDeficiency(b, key) {
    var item = key ? checklist(b).filter(function (x) { return x.key === key; })[0] : null;
    var note = key && results()[key] ? results()[key].note || '' : '';
    modal('<h2>Raise a deficiency</h2><p class="lead">' + esc(b.name) + '. The owner sees this straight away.</p>' +
      '<label class="fld"><span>What is wrong</span><input name="title" value="' + esc(item ? item.name : '') + '" placeholder="For example: Liferaft service overdue"></label>' +
      '<div class="two"><label class="fld"><span>Severity</span><select name="severity"><option value="critical">Critical: must be fixed before sailing</option><option value="major" selected>Major: fix before the certificate is issued</option><option value="minor">Minor: observation</option></select></label>' +
        '<label class="fld"><span>Code reference</span><input name="code_ref" value="' + esc(item && item.ref ? item.ref : '') + '"></label></div>' +
      '<label class="fld"><span>Notes for the owner</span><textarea name="notes" rows="3">' + esc(note) + '</textarea></label>' +
      '<div class="modal-act"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="def-save" data-boat="' + esc(b.id) + '"' + (key ? ' data-key="' + esc(key) + '"' : '') + '>Raise deficiency</button></div>');
  }
  function openCert(b) {
    modal('<h2>Add a certificate</h2><p class="lead">' + esc(b.name) + '. It goes on the boat\'s record, marked as added by you.</p>' +
      '<label class="fld"><span>Certificate</span><input name="name" list="cert-kinds" placeholder="For example: Compliance examination report"></label>' +
      '<datalist id="cert-kinds">' + certKinds(b).map(function (k) { return '<option value="' + esc(k.name) + '">'; }).join('') + '</datalist>' +
      '<div class="two"><label class="fld"><span>Issued by</span><input name="issuer" value="' + esc((S.me.surveyor && (S.me.surveyor.authority || S.me.surveyor.company)) || '') + '"></label>' +
        '<label class="fld"><span>Number</span><input name="number"></label>' +
        '<label class="fld"><span>Date issued</span><input name="issued_at" type="date" value="' + isoDate(new Date()) + '"></label>' +
        '<label class="fld"><span>Expires (leave empty if it does not)</span><input name="expires_at" type="date"></label></div>' +
      '<label class="fld"><span>File (PDF or photo, up to 20 MB)</span><input name="file" type="file" accept="application/pdf,image/*"></label>' +
      '<div class="modal-act"><button class="btn" data-act="close">Cancel</button><button class="btn primary" data-act="cert-save" data-boat="' + esc(b.id) + '">Add to the record</button></div>');
  }
  function certKinds(b) { try { return window.Codes.requiredVesselCerts(b.category, b); } catch (_) { return []; } }

  // ── Events ────────────────────────────────────────────────────────────
  document.addEventListener('click', async function (e) {
    var t = e.target.closest('[data-act]'); if (!t) return;
    var act = t.getAttribute('data-act'), b = boat(t.getAttribute('data-boat') || route().boat);
    if (act === 'close-scrim') { if (e.target === t) closeModal(); return; }
    if (t.tagName === 'BUTTON' || act === 'close') e.preventDefault();
    try {
      if (act === 'auth') return submitAuth();
      if (act === 'mode') { authMode = t.getAttribute('data-mode'); return renderAuth(); }
      if (act === 'signout') { await DB.signOut(); S.me = null; S.boats = []; applyBrand(null); location.hash = '#/'; return renderAuth(); }
      if (act === 'retry' || act === 'reload') return boot();
      if (act === 'close') return closeModal();
      if (act === 'print') return window.print();
      if (act === 'def') return openDeficiency(b, t.getAttribute('data-key'));
      if (act === 'cert') return openCert(b);
      if (act === 'file') { var url = await DB.fileUrl(t.getAttribute('data-path')); window.open(url, '_blank', 'noopener'); return; }
      if (act === 'resolve') { await DB.resolveDeficiency(t.getAttribute('data-id')); toast('Marked as resolved.'); return render(); }

      if (act === 'def-save') {
        var m = MODAL.querySelector('.modal'), g = function (n) { return m.querySelector('[name="' + n + '"]').value.trim(); };
        if (!g('title')) return toast('Say what is wrong.', true);
        t.disabled = true;
        var key = t.getAttribute('data-key');
        await DB.addDeficiency({ vessel_id: b.id, title: g('title'), severity: g('severity'), code_ref: g('code_ref'), notes: g('notes'), category: key ? key.split(':')[0] : null, inspection_id: insp ? insp.id : null });
        if (key && insp) { insp.results[key] = Object.assign({}, insp.results[key], { def: true }); queueSave(); }
        closeModal(); toast('Deficiency raised.'); return render();
      }
      if (act === 'cert-save') {
        var mm = MODAL.querySelector('.modal'), gg = function (n) { return mm.querySelector('[name="' + n + '"]').value.trim(); };
        var file = mm.querySelector('[name="file"]').files[0] || null;
        if (!gg('name')) return toast('Say which certificate this is.', true);
        if (file && file.size > 20 * 1024 * 1024) return toast('That file is over 20 MB. Choose a smaller one.', true);
        t.disabled = true; t.textContent = 'Adding…';
        var match = certKinds(b).filter(function (k) { return k.name === gg('name'); })[0];
        await DB.addCert({ vessel_id: b.id, name: gg('name'), kind: match ? match.kind : 'other', issuer: gg('issuer'), number: gg('number'), issued_at: gg('issued_at') || null, expires_at: gg('expires_at') || null }, file);
        closeModal(); toast('Certificate added to the record.'); return render();
      }

      if (act === 'insp-start') { t.disabled = true; insp = await DB.startInspection(b.id); inspShow = 'todo'; saveState = ''; return render(); }
      if (act === 'insp-show') { inspShow = t.getAttribute('data-show'); return render(); }
      if (act === 'check') {
        var k = t.getAttribute('data-key'), v = t.getAttribute('data-v'), cur = insp.results[k] || {};
        insp.results[k] = Object.assign({}, cur, { v: cur.v === v ? null : v });
        queueSave(); return repaintCheck(b, k);
      }
      if (act === 'insp-group') {
        var grp = t.getAttribute('data-group');
        checklist(b).forEach(function (x) { if (x.group === grp && !(insp.results[x.key] && insp.results[x.key].v)) insp.results[x.key] = Object.assign({}, insp.results[x.key], { v: 'pass' }); });
        queueSave(); return render();
      }
      if (act === 'insp-finish') return openFinish(b);
      if (act === 'sig-clear') { var cv = document.getElementById('sig'); cv.getContext('2d').clearRect(0, 0, cv.width, cv.height); sigDrawn = false; return; }
      if (act === 'insp-sign') return signInspection(b);
      if (act === 'insp-discard') {
        if (!confirm('Discard this inspection? The results so far will be removed.')) return;
        clearTimeout(saveTimer); await DB.deleteInspection(insp.id); insp = null; location.hash = '#/boat/' + b.id; return;
      }

      if (act === 'sms-review') {
        t.disabled = true;
        await DB.reviewSms(t.getAttribute('data-doc'), { outcome: t.getAttribute('data-outcome'), comments: document.getElementById('sms-comments').value.trim(), by: S.me.id, name: S.me.name, company: (S.me.surveyor && S.me.surveyor.company) || '',
          version: (S.sms.filter(function (x) { return x.id === t.getAttribute('data-doc'); })[0] || {}).version || 1, at: new Date().toISOString() });
        toast('Review sent to the owner.'); return render();
      }
      if (act === 'acct-save') {
        var f = document.getElementById('acct');
        var slug = f.slug.value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
        if (slug && slug.length < 3) return toast('Use a link name of at least 3 characters.', true);
        t.disabled = true;
        try {
          await DB.saveProfile({ name: f.name.value.trim(), company: f.company.value.trim(), authority: f.authority.value.trim(), phone: f.phone.value.trim(),
            color: f.usecolor.checked ? f.color.value : null, tagline: f.tagline.value.trim(), slug: slug });
        } catch (err) {
          t.disabled = false;
          if (/duplicate key|23505|users_surveyor_slug/i.test(err.message || '')) return toast('That link name is taken. Try another.', true);
          throw err;
        }
        applyBrand(brandOf(S.me)); toast('Saved.'); return render();
      }
      if (act === 'logo-remove') { await DB.saveProfile(profileNow({ logo_url: null })); toast('Logo removed.'); return render(); }
      if (act === 'copy') {
        try { await navigator.clipboard.writeText(t.getAttribute('data-text')); toast('Copied.'); } catch (_) { toast('Select the text and copy it.', true); }
        return;
      }
      if (act === 'skip-welcome') { sessionStorage.setItem('sv-skip-welcome', '1'); applyBrand(null); return renderAuth(); }
    } catch (err) {
      console.error(err); t.disabled = false; toast(friendly(err), true);
    }
  });
  // The saved profile with one thing changed, so a logo change does not also
  // save half-typed fields.
  function profileNow(extra) {
    var sv = S.me.surveyor || {}, br = brandOf(S.me);
    return Object.assign({ name: S.me.name, company: sv.company || '', authority: sv.authority || '', phone: S.me.phone || '', color: br.color || null, tagline: br.tagline, slug: br.slug }, extra);
  }
  document.addEventListener('change', async function (e) {
    var t = e.target;
    if (!t.getAttribute || t.getAttribute('data-act') !== 'logo' || !t.files[0]) return;
    var file = t.files[0];
    if (file.size > 2 * 1024 * 1024) return toast('That logo is over 2 MB. Choose a smaller one.', true);
    if (!/^image\/(png|jpeg|svg\+xml|webp)$/.test(file.type)) return toast('Use a PNG, JPG, SVG or WebP image.', true);
    try { toast('Uploading…'); var url = await DB.uploadLogo(file); await DB.saveProfile(profileNow({ logo_url: url })); toast('Logo saved.'); render(); }
    catch (err) { console.error(err); toast(friendly(err, 'Could not upload that logo.'), true); }
  });
  // Keep the list where it is while marking items: repaint one row, and the
  // counters, instead of the whole page.
  function repaintCheck(b, key) {
    var row = APP.querySelector('.check[data-key="' + (window.CSS && CSS.escape ? CSS.escape(key) : key) + '"]');
    var item = checklist(b).filter(function (x) { return x.key === key; })[0];
    if (row && item) row.outerHTML = checkRow(b, item, insp.results[key] || {});
    var items = checklist(b), res = results();
    var done = items.filter(function (x) { return res[x.key] && res[x.key].v; }).length;
    var fails = items.filter(function (x) { return res[x.key] && res[x.key].v === 'fail'; }).length;
    var bar = APP.querySelector('.insp-bar-in > div');
    if (bar) bar.innerHTML = '<b>' + done + ' of ' + items.length + ' checked</b>' + (fails ? ' · <span class="tx-rd">' + fails + ' failed</span>' : '') + '<div class="bar"><i style="width:' + Math.round(done / items.length * 100) + '%"></i></div>';
    var fin = APP.querySelector('[data-act="insp-finish"]'); if (fin) fin.disabled = !done;
    var tabs = APP.querySelectorAll('.seg button');
    if (tabs.length === 3) { tabs[0].textContent = 'To check (' + (items.length - done) + ')'; tabs[1].textContent = 'Failed (' + fails + ')'; }
  }
  document.addEventListener('input', function (e) {
    var t = e.target, act = t.getAttribute && t.getAttribute('data-act');
    if (act === 'note' && insp) { var k = t.getAttribute('data-key'); insp.results[k] = Object.assign({}, insp.results[k], { note: t.value }); queueSave(); }
    if (act === 'filter') { boatFilter = t.value; var pos = t.selectionStart; render(); var n = APP.querySelector('.search'); if (n) { n.focus(); n.setSelectionRange(pos, pos); } }
  });
  document.addEventListener('submit', function (e) { e.preventDefault(); if (e.target.classList.contains('auth-card')) submitAuth(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && MODAL.innerHTML) closeModal(); });
  window.addEventListener('hashchange', function () { if (S.me) render(); });
  window.addEventListener('beforeunload', function (e) { if (saveState === 'Saving…') { e.preventDefault(); e.returnValue = ''; } });

  window.SurveyorPortal = { state: S, render: render };
  boot();
})();
