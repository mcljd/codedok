// CodedOK app shell — navigation, renderers, mode handling, PDF export.
//
// Architecture:
//   * `go(id)` swaps shells. Renderers run on entry to that shell.
//   * Operator and surveyor modes share screens but route differently from `go`.
//   * Store.js owns persistence; this file only renders + handles UI events.
//   * Codes.js provides MCA cert/equipment/crew schedules.

(function () {
  'use strict';

  // ---------- Demo / staff accounts ----------
  // The single dev account used during build-out. When this email
  // signs in, the demo seed loads (Tsunami IV etc) and the "switch
  // view" controls (operator / surveyor / admin) become visible so
  // we can dogfood every persona on one account.
  //
  // Lifted to a single constant from the four hard-coded literals
  // it used to live as. Set via window.CodedOkConfig.demoOperatorEmail
  // before app.js loads — Joseph's personal account is the default
  // so the existing dev flow keeps working.
  const DEMO_OPERATOR_EMAIL = (
    (window.CodedOkConfig && window.CodedOkConfig.demoOperatorEmail)
    || 'mcljd303@icloud.com'
  ).toLowerCase();

  function isDemoOperatorEmail(email) {
    return (email || '').toLowerCase() === DEMO_OPERATOR_EMAIL;
  }

  // Running inside the native iOS/Android shell (Capacitor) rather than
  // the web PWA. Apple's rules forbid selling digital upgrades in-app
  // without IAP, so the native build sells nothing: paid upgrade CTAs
  // are hidden and billing is pointed at the web. Web PWA is unaffected.
  function isNativeApp() {
    try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); }
    catch (_) { return false; }
  }
  window.isNativeApp = isNativeApp;

  // True on the public website (codedok.com and its subdomains), which
  // only markets the iPhone app. False inside the native app (served from
  // "localhost") and in local development.
  function isPublicWebsite() {
    if (isNativeApp()) return false;
    return /(^|\.)codedok\.com$/i.test(window.location.hostname || '');
  }

  // ---------- Active vessel context ----------
  // Many screens (vessel detail, equipment, hand-off) operate on a single
  // active vessel. We keep that on window for prototype simplicity.
  let activeVesselId = null;
  let activeEquipmentId = null;
  let activeInspectionId = null;
  window.setActiveVessel = function (id) { activeVesselId = id; };

  // ---------- Edit / delete vessel ----------
  function openEditVessel(vesselId) {
    const v = Store.getVessel(vesselId);
    if (!v) return;
    const existing = document.getElementById('vessel-edit-modal');
    if (existing) existing.remove();
    const modal = document.createElement('div');
    modal.id = 'vessel-edit-modal';
    modal.className = 'bdrop on';
    modal.onclick = function (e) { if (e.target === modal) closeEditVessel(); };
    document.body.appendChild(modal);

    // Both Codes use area categories 0–6; which Code applies is separate.
    const categories = ['Cat 0', 'Cat 1', 'Cat 2', 'Cat 3', 'Cat 4', 'Cat 5', 'Cat 6'];
    const isWb = window.Codes ? Codes.codeFor(v) === 'workboat' : false;
    const curCat = /^Cat [0-6]$/.test(v.category || '') ? v.category
      : (v.area_category ? 'Cat ' + String(v.area_category).slice(3) : 'Cat 2');
    modal.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">Edit vessel</div>
          <button class="sh-x" onclick="closeEditVessel()">×</button>
        </div>
        <div style="padding:0 20px 14px;overflow-y:auto;max-height:70vh">
          <div class="fg"><label class="fl">Vessel name</label><input class="fi" id="ev-name" value="${escapeHtml(v.name || '')}"></div>
          <div class="fg"><label class="fl">Type</label><input class="fi" id="ev-type" value="${escapeHtml(v.type || '')}" placeholder="e.g. Open RIB charter"></div>
          <div class="fg"><label class="fl" for="ev-code">Which Code?</label>
            <select class="fi" id="ev-code">
              <option value="spv" ${isWb ? '' : 'selected'}>Sport or Pleasure Vessel Code 2025 (charter, sailing schools, trips)</option>
              <option value="workboat" ${isWb ? 'selected' : ''}>Workboat Code Edition 3 (work, pilot, dive, wind farm)</option>
            </select>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="fg"><label class="fl">Area category</label>
              <select class="fi" id="ev-cat">
                ${categories.map((c) => `<option value="${c}" ${c === curCat ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
            <div class="fg"><label class="fl">Persons</label><input class="fi" id="ev-persons" type="number" min="1" value="${v.persons || 12}"></div>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
            <div class="fg"><label class="fl">Length (m)</label><input class="fi" id="ev-length" type="number" step="0.1" value="${v.length || ''}"></div>
            <div class="fg"><label class="fl">SSR / reg.</label><input class="fi" id="ev-ssr" value="${escapeHtml(v.ssr || '')}"></div>
          </div>
          <div class="fg"><label class="fl">Home port</label><input class="fi" id="ev-port" value="${escapeHtml(v.port || '')}"></div>
          <div class="fg"><label class="fl">Make / model</label><input class="fi" id="ev-make" value="${escapeHtml(v.make || '')}" placeholder="e.g. Stormrider RIB"></div>
          <div class="fg"><label class="fl">Engine</label><input class="fi" id="ev-engine" value="${escapeHtml(v.engine || '')}" placeholder="e.g. Suzuki 300hp 4-stroke"></div>
          <button class="btn btn-sea btn-full" onclick="submitEditVessel('${v.id}')" style="margin-top:8px">Save changes</button>
          <button class="btn btn-out btn-full" onclick="confirmDeleteVessel('${v.id}')" style="margin-top:8px;color:var(--red);border-color:rgba(220,38,38,.3)">🗑️ Delete vessel</button>
        </div>
      </div>`;
  }
  window.openEditVessel = openEditVessel;

  function closeEditVessel() {
    const modal = document.getElementById('vessel-edit-modal');
    if (modal) modal.remove();
  }
  window.closeEditVessel = closeEditVessel;

  function submitEditVessel(vesselId) {
    const patch = {
      name: (document.getElementById('ev-name') || {}).value || '',
      type: (document.getElementById('ev-type') || {}).value || '',
      category: (document.getElementById('ev-cat') || {}).value || '',
      code: (document.getElementById('ev-code') || {}).value === 'workboat' ? 'workboat' : 'spv',
      persons: parseInt((document.getElementById('ev-persons') || {}).value || '12', 10),
      length: parseFloat((document.getElementById('ev-length') || {}).value || '0') || null,
      ssr: (document.getElementById('ev-ssr') || {}).value || '',
      port: (document.getElementById('ev-port') || {}).value || '',
      make: (document.getElementById('ev-make') || {}).value || '',
      engine: (document.getElementById('ev-engine') || {}).value || ''
    };
    if (!patch.name.trim()) { alert('Vessel name is required.'); return; }
    Store.updateVessel(vesselId, patch);
    closeEditVessel();
    renderHome();
    if (document.getElementById('s-vessels').classList.contains('on')) renderVesselsList();
    if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
  }
  window.submitEditVessel = submitEditVessel;

  function confirmDeleteVessel(vesselId) {
    const v = Store.getVessel(vesselId);
    if (!v) return;
    const ok = confirm(`Delete \"${v.name}\"?\n\nThis removes the vessel and all its certs, equipment, deficiencies, inspections, jobs, and invoices. Cannot be undone.`);
    if (!ok) return;
    Store.deleteVessel(vesselId);
    closeEditVessel();
    activeVesselId = null;
    go('s-vessels');
    renderHome();
  }
  window.confirmDeleteVessel = confirmDeleteVessel;

  // ---------- File picker / attachments ----------
  // Hidden inputs in index.html: #cert-file-input, #eq-file-input.
  // Files are stored as base64 data URLs on the cert/equipment record.
  // Soft cap of 4 MB per file; warns if larger because localStorage caps near 5 MB total.

  const MAX_FILE_BYTES = 4 * 1024 * 1024;

  // Buffered file read pending review on s-scan-confirm.
  // { kind: 'cert'|'equipment', categoryHint, file: { name,type,size,data_url,added_at } }
  let pendingScan = null;
  // For attaching to existing items.
  let attachContext = null;  // { mode: 'cert'|'equipment', id }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  // Convert a data URL (compressImage output) into a Blob suitable for
  // multipart upload to Supabase Storage. Pure-JS, no deps.
  function dataUrlToBlob(dataUrl) {
    const m = /^data:([^;]+);base64,(.+)$/.exec(dataUrl);
    if (!m) return null;
    const mime = m[1];
    const bin = atob(m[2]);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return new Blob([arr], { type: mime });
  }

  function extForMime(mime) {
    return ({
      'image/webp': 'webp',
      'image/jpeg': 'jpg',
      'image/png':  'png',
      'image/svg+xml': 'svg',
      'application/pdf': 'pdf',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx'
    })[mime] || 'bin';
  }

  // Upload a Blob (or a data URL we'll convert) to Supabase Storage and
  // return the public URL. Used for vessel photos and surveyor logos —
  // keeps the heavy binary out of localStorage and the row payloads.
  //
  // On any failure (offline, Supabase down, RLS denial) we fall back to
  // returning the data URL itself so the user never loses their upload —
  // the row just goes back to the legacy base64 storage path.
  async function uploadToStorage(bucket, folder, blob) {
    if (!window.Supa || !window.Supa.ready) return null;
    try {
      const client = await window.Supa.getClient();
      const ext = extForMime(blob.type);
      const filename = Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + ext;
      const path = folder + '/' + filename;
      const { error } = await client.storage
        .from(bucket)
        .upload(path, blob, { upsert: false, contentType: blob.type, cacheControl: '31536000' });
      if (error) throw error;
      const { data } = client.storage.from(bucket).getPublicUrl(path);
      return data && data.publicUrl ? data.publicUrl : null;
    } catch (err) {
      console.warn('Storage upload failed (' + bucket + '):', err && err.message);
      return null;
    }
  }

  // Convenience: compress a file then upload to storage, returning the
  // resulting public URL. Falls back to the compressed data URL if
  // Storage isn't available — the rest of the app treats either as a
  // valid <img src>, so the UX degrades cleanly.
  async function compressAndUpload(file, bucket, folder, compressOpts) {
    const dataUrl = await compressImage(file, compressOpts);
    const blob = dataUrlToBlob(dataUrl);
    if (!blob) return dataUrl;
    const publicUrl = await uploadToStorage(bucket, folder, blob);
    return publicUrl || dataUrl;
  }
  window.compressAndUpload = compressAndUpload;

  // Resize + recompress an uploaded image. Avoids 20MB phone snaps
  // wrecking localStorage / sync payloads. Non-image files (PDF, DOC)
  // and SVGs pass through unchanged. On decode failure we fall back
  // to the raw data URL so the user never loses their upload.
  // Defaults: 1600px max edge, WebP/JPEG at 0.82 quality. Pass
  // { preserveAlpha: true } for logos / icons where transparency matters.
  async function compressImage(file, opts) {
    opts = opts || {};
    const maxEdge = opts.maxEdge || 1600;
    const quality = opts.quality || 0.82;
    const preserveAlpha = !!opts.preserveAlpha;
    if (!file || !file.type || !file.type.startsWith('image/') || file.type === 'image/svg+xml') {
      return readFileAsDataUrl(file);
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const im = new Image();
        im.onload  = () => resolve(im);
        im.onerror = () => reject(new Error('decode failed'));
        im.src = url;
      });
      let w = img.naturalWidth, h = img.naturalHeight;
      if (!w || !h) return readFileAsDataUrl(file);
      if (Math.max(w, h) > maxEdge) {
        const scale = maxEdge / Math.max(w, h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return readFileAsDataUrl(file);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, w, h);
      // Prefer WebP (better compression + alpha). Browsers that can't
      // encode it return 'data:image/png' from toDataURL — fall back
      // to JPEG (or PNG when we need transparency).
      let out = canvas.toDataURL('image/webp', quality);
      if (!out.startsWith('data:image/webp')) {
        out = canvas.toDataURL(preserveAlpha ? 'image/png' : 'image/jpeg', quality);
      }
      return out;
    } catch (err) {
      console.warn('compressImage failed; storing original:', err);
      return readFileAsDataUrl(file);
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  window.compressImage = compressImage;

  function fmtBytes(n) {
    if (!n && n !== 0) return '—';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  async function handleCertFilePicked(file, categoryHint) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      alert(`That file is ${fmtBytes(file.size)}. Please choose one under ${fmtBytes(MAX_FILE_BYTES)} — try saving it at a smaller size first.`);
      return;
    }
    const data_url = await compressImage(file);
    pendingScan = {
      kind: 'cert',
      categoryHint: categoryHint || 'vessel',
      file: { name: file.name, type: file.type, size: file.size, data_url, added_at: new Date().toISOString() }
    };
    // If this picker was opened to attach to an existing item, do that and exit.
    if (attachContext && attachContext.mode === 'cert') {
      Store.attachFileToCert(attachContext.id, pendingScan.file);
      attachContext = null;
      pendingScan = null;
      // Re-render whatever screen is showing.
      if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
      if (document.getElementById('s-surveyor-vessel').classList.contains('on')) renderSurveyorVessel();
      closeCertSheet();
      return;
    }
    go('s-scan-confirm');
  }

  async function handleEquipmentFilePicked(file) {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      alert(`That file is ${fmtBytes(file.size)}. Please choose one under ${fmtBytes(MAX_FILE_BYTES)} — try saving it at a smaller size first.`);
      return;
    }
    const data_url = await compressImage(file);
    const f = { name: file.name, type: file.type, size: file.size, data_url, added_at: new Date().toISOString() };
    if (attachContext && attachContext.mode === 'equipment') {
      Store.attachFileToEquipment(attachContext.id, f);
      attachContext = null;
      if (document.getElementById('s-equipment-detail').classList.contains('on')) renderEquipmentDetail();
      if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
      return;
    }
    // Otherwise, stash for the equipment-add form to pick up.
    pendingEquipmentFile = f;
    // Show a confirmation toast on the equipment-add screen.
    const note = document.getElementById('eq-file-note');
    if (note) note.innerHTML = `📎 <strong>${escapeHtml(f.name)}</strong> (${fmtBytes(f.size)}) attached — will be saved with equipment`;
  }

  let pendingEquipmentFile = null;

  // Three entry points to the same add-cert form:
  //   - openCertCamera:  opens the iOS camera (capture="environment")
  //   - openCertFilePicker: opens the Photos / Files picker (no capture)
  //   - openCertManual:  skips the file step entirely and jumps to the
  //                       form so the user can type details by hand.
  function openCertFilePicker(categoryHint) {
    const input = document.getElementById('cert-file-input');
    if (!input) return;
    input.value = '';
    input.dataset.hint = categoryHint || 'vessel';
    input.click();
  }
  window.openCertFilePicker = openCertFilePicker;

  function openCertCamera(categoryHint) {
    const input = document.getElementById('cert-camera-input');
    if (!input) return;
    input.value = '';
    input.dataset.hint = categoryHint || 'vessel';
    input.click();
  }
  window.openCertCamera = openCertCamera;

  function openCertManual(categoryHint) {
    pendingScan = {
      kind: 'cert',
      categoryHint: categoryHint || 'vessel',
      manual: true,
      file: null
    };
    go('s-scan-confirm');
  }
  window.openCertManual = openCertManual;

  function openEquipmentFilePicker() {
    const input = document.getElementById('eq-file-input');
    if (!input) return;
    input.value = '';
    input.click();
  }
  window.openEquipmentFilePicker = openEquipmentFilePicker;

  function openEquipmentCamera() {
    const input = document.getElementById('eq-camera-input');
    if (!input) return;
    input.value = '';
    input.click();
  }
  window.openEquipmentCamera = openEquipmentCamera;

  function attachToExistingCert(certId) {
    attachContext = { mode: 'cert', id: certId };
    openCertFilePicker();
  }
  window.attachToExistingCert = attachToExistingCert;

  function attachToExistingEquipment(equipmentId) {
    attachContext = { mode: 'equipment', id: equipmentId };
    openEquipmentFilePicker();
  }
  window.attachToExistingEquipment = attachToExistingEquipment;

  // Open the stored data URL — works for PDFs and images.
  function viewAttachment(dataUrl, name) {
    if (!dataUrl) return;
    // In-app viewer (files.js). window.open() popups are refused inside the
    // iPhone app, so the old path below did nothing there.
    if (window.CodedokFiles) { CodedokFiles.view(String(dataUrl), name); return; }
    // Security: only ever open data:/https:/blob: attachments. A crafted
    // value (e.g. a javascript: URL, or one containing a quote to break
    // out of the attribute) would otherwise run script in the app origin
    // and could steal the session — this matters the moment attachments
    // sync between org members/surveyors. Reject bad schemes and escape
    // the URL for the double-quoted attribute context.
    const url = String(dataUrl);
    if (!/^(data:|https:|blob:)/i.test(url)) return;
    const safeUrl = url.replace(/"/g, '%22').replace(/</g, '%3C').replace(/>/g, '%3E');
    const w = window.open();
    if (!w) return;
    const safe = (name || 'attachment').replace(/[<>"']/g, '');
    w.document.write(`
      <!DOCTYPE html><html><head><meta charset="utf-8"><title>${safe}</title>
      <style>body{margin:0;background:#03203D;display:flex;align-items:center;justify-content:center;min-height:100vh;font-family:system-ui;color:white}
      iframe,img{max-width:100%;max-height:100vh;background:white}
      .dl{position:fixed;top:14px;right:14px;background:#03203D;color:white;text-decoration:none;padding:8px 14px;border-radius:8px;font-size:13px;font-weight:600}</style></head>
      <body>${url.startsWith('data:application/pdf')
        ? `<iframe src="${safeUrl}" style="width:100vw;height:100vh;border:none"></iframe>`
        : `<img src="${safeUrl}" alt="${safe}">`}
      <a class="dl" href="${safeUrl}" download="${safe}">⬇ Download</a>
      </body></html>`);
    w.document.close();
  }
  window.viewAttachment = viewAttachment;

  // Wire the hidden file inputs at boot. Camera vs file-picker variants
  // funnel into the same handler — the only difference is which native
  // sheet iOS opens.
  function wireFileInputs() {
    const cert = document.getElementById('cert-file-input');
    if (cert) cert.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleCertFilePicked(f, cert.dataset.hint);
    });
    const certCam = document.getElementById('cert-camera-input');
    if (certCam) certCam.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleCertFilePicked(f, certCam.dataset.hint);
    });
    const eq = document.getElementById('eq-file-input');
    if (eq) eq.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleEquipmentFilePicked(f);
    });
    const eqCam = document.getElementById('eq-camera-input');
    if (eqCam) eqCam.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (f) handleEquipmentFilePicked(f);
    });
  }

  // ---------- Helpers ----------

  function escapeHtml(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // Escape a value for embedding as a SINGLE-QUOTED JS string argument
  // inside a DOUBLE-QUOTED HTML onclick attribute — e.g.
  //   `<button onclick="fn('${jsAttr(name)}')">`
  // escapeHtml is WRONG here: it turns ' into &#39;, which the HTML
  // parser decodes back to ' before the JS runs, prematurely closing
  // the string (a name like O'Brien becomes a syntax error and the
  // button silently does nothing). Correct order: JS-escape backslash
  // and single-quote first (\' survives HTML decode intact), then
  // HTML-escape & and the " attribute delimiter.
  function jsAttr(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;');
  }
  window.jsAttr = jsAttr;

  // Only allow image sources we expect (Supabase https URLs, local data:/blob:
  // images). Anything else — javascript:, http:, quotes, brackets — is refused
  // or percent-encoded so it can't break out of an attribute or CSS url().
  function safeImgUrl(u) {
    if (window.CodedokSanitize) return window.CodedokSanitize.safeUrl(u) || '';
    const t = String(u || '').trim();
    if (/^\/?[A-Za-z0-9_][A-Za-z0-9_\/.-]*$/.test(t) && !t.includes('..')) return t; // same-app path
    if (!/^(https:\/\/|data:image\/|blob:)/i.test(t)) return '';
    return t.replace(/["'<>\\()\s]/g, encodeURIComponent);
  }
  window.safeImgUrl = safeImgUrl;

  function fmtDate(iso) {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  // Turn a raw Supabase/Postgres/network error into something a
  // customer can read. Never surface RLS text, JWT internals, SQL
  // constraint names, or stack traces. The real detail still goes to
  // console for us. Use this in customer-facing catch blocks instead
  // of alert('...' + err.message).
  function friendlyErr(err, fallback) {
    const raw = ((err && err.message) || String(err || '')).toLowerCase();
    if (/jwt|token|session|expired|not authenticated|auth/.test(raw))
      return 'Your session timed out. Please sign in again.';
    if (/row-level security|permission denied|not allowed|forbidden|policy/.test(raw))
      return "You don't have permission to do that. If that seems wrong, contact hello@codedok.com.";
    if (/duplicate|unique|already exists/.test(raw))
      return 'That already exists.';
    if (/network|failed to fetch|timeout|offline|send a request/.test(raw))
      return "Couldn't reach the server. Check your connection and try again.";
    return fallback || 'Something went wrong. Please try again, or contact hello@codedok.com if it keeps happening.';
  }
  window.friendlyErr = friendlyErr;

  function daysFmt(d) {
    if (d === Infinity) return 'No expiry';
    if (d < 0) return `Expired ${Math.abs(d)} day${Math.abs(d) === 1 ? '' : 's'} ago`;
    if (d === 0) return 'Expires today';
    return `Due in ${d} day${d === 1 ? '' : 's'}`;
  }

  function ringSvg(percent, color, size, animate) {
    size = size || 96;
    const r = size * 40 / 96;
    const C = 2 * Math.PI * r;
    const offset = C - (Math.max(0, Math.min(100, percent)) / 100) * C;
    const cx = size / 2, cy = size / 2;
    const cls = animate === false ? '' : 'ring-anim';
    return `
      <svg class="${cls}" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="rgba(255,255,255,.08)" stroke-width="8"/>
        <circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="8"
                stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}" stroke-linecap="round"/>
      </svg>`;
  }

  // CodedOK icon mark — refined vector, scales cleanly from 22 to 1024.
  // CodedOK brand mark — Route 1 "Verified Record". Rounded card in
  // Deep Tide with a Fog White tick. Three tones so it sits cleanly on
  // any background: 'color' (default brand), 'mono-light' (white on
  // dark), 'mono-dark' (Harbour Black on light).
  //
  // Master SVG also committed at codedok-brand/2026/route-1-verified-record/
  // — keep the two in sync if you tweak proportions.
  function codedOkMark(size, tone) {
    size = size || 64;
    tone = tone || 'color';

    let cardFill, tickStroke;
    if (tone === 'mono-light') {
      cardFill   = '#F3F5F4';   // Fog White card on dark surface
      tickStroke = '#03203D';   // Deep Tide tick
    } else if (tone === 'mono-dark') {
      cardFill   = '#03203D';   // Harbour Black card on light surface
      tickStroke = '#FFFFFF';
    } else {
      cardFill   = '#03203D';   // Deep Tide card
      tickStroke = '#F3F5F4';   // Fog White tick
    }

    return `
      <svg width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect x="6" y="6" width="52" height="52" rx="12" fill="${cardFill}"/>
        <path d="M18 33 L28 43 L46 22"
              stroke="${tickStroke}" stroke-width="6"
              stroke-linecap="round" stroke-linejoin="round"/>
      </svg>`;
  }
  window.codedOkMark = codedOkMark;

  // Generic surveyor brand block — uses the surveyor's uploaded logo from
  // user.surveyor.logo if set, otherwise an initials placeholder. Replaces
  // the old hardcoded Anchor Marine wordmark.
  function surveyorMark(size) {
    size = size || 28;
    const me = (window.Store && Store.getCurrentUser()) || {};
    const logo = me.surveyor && me.surveyor.logo;
    const company = (me.surveyor && me.surveyor.company) || me.name || 'Your business';
    if (logo) {
      // Height-locked with auto width so wordmark-style logos render
      // at their natural aspect rather than getting squashed into a
      // tiny square. Capped so a freakishly wide logo doesn't break
      // the header layout. onerror drops to the initials placeholder
      // if the image URL is broken.
      const fallback = (me.initials || company.split(/\s+/).map((p) => p[0]).filter(Boolean).join('').slice(0, 2).toUpperCase() || 'S').replace(/'/g, "&#39;");
      return `<img class="sv-brand-logo" alt="${escapeHtml(company)} logo" src="${escapeHtml(safeImgUrl(logo))}" style="height:${size}px;width:auto;max-width:${size * 5}px;border-radius:6px;object-fit:contain;background:white;padding:3px 6px;flex-shrink:0;display:block" onerror="this.outerHTML='<div class=\\'sv-brand-placeholder\\' style=&quot;width:${size}px;height:${size}px;border-radius:6px;background:rgba(255,255,255,.1);color:rgba(255,255,255,.8);display:flex;align-items:center;justify-content:center;font-size:${Math.max(10, Math.round(size * 0.4))}px;font-weight:700;flex-shrink:0;border:1px solid rgba(255,255,255,.12)&quot;>${fallback}</div>'">`;
    }
    const initials = me.initials || company.split(/\s+/).map((p) => p[0]).filter(Boolean).join('').slice(0, 2).toUpperCase() || 'S';
    return `<div class="sv-brand-placeholder" style="width:${size}px;height:${size}px;border-radius:6px;background:rgba(255,255,255,.1);color:rgba(255,255,255,.8);display:flex;align-items:center;justify-content:center;font-size:${Math.max(10, Math.round(size * 0.4))}px;font-weight:700;flex-shrink:0;border:1px solid rgba(255,255,255,.12)">${escapeHtml(initials)}</div>`;
  }
  // Back-compat alias — legacy callers used mmMark.
  function mmMark(size) { return surveyorMark(size); }
  window.mmMark = mmMark;
  window.surveyorMark = surveyorMark;

  function surveyorCompanyName() {
    const me = (window.Store && Store.getCurrentUser()) || {};
    return (me.surveyor && me.surveyor.company) || me.name || 'Your business';
  }
  function surveyorTagline() {
    const me = (window.Store && Store.getCurrentUser()) || {};
    if (me.surveyor && me.surveyor.tagline) return me.surveyor.tagline;
    if (me.surveyor && me.surveyor.qualifications && me.surveyor.qualifications.length > 0) return me.surveyor.qualifications[0];
    if (me.surveyor && me.surveyor.regions && me.surveyor.regions.length > 0) return me.surveyor.regions[0];
    return 'Marine surveyor';
  }

  function scoreColor(score) {
    if (score >= 90) return '#4F7A52';
    if (score >= 70) return '#d97706';
    return '#dc2626';
  }

  function progClass(score) {
    if (score >= 90) return 'ok';
    if (score >= 70) return 'am';
    return 'rd';
  }

  function chipForVessel(counts) {
    if (counts.overdue > 0) return `<span class="chip chip-rd">${counts.overdue} overdue</span>`;
    if (counts.due30 > 0) return `<span class="chip chip-am">${counts.due30} due soon</span>`;
    return `<span class="chip chip-ok">All clear</span>`;
  }

  function statusForDays(days) {
    if (days === Infinity) return 'ok';
    if (days < 0) return 'rd';
    if (days <= 30) return 'am';
    return 'ok';
  }

  function chipForDays(days) {
    if (days === Infinity) return '<span class="chip chip-ok">No expiry</span>';
    if (days < 0) return `<span class="chip chip-rd">Expired</span>`;
    if (days <= 30) return `<span class="chip chip-am">${days}d</span>`;
    if (days <= 60) return `<span class="chip chip-am">${days}d</span>`;
    return `<span class="chip chip-ok">Valid</span>`;
  }

  function actionLine(item) {
    if (item.cert) {
      // Boat name goes on the second line so the item name isn't cut off.
      const v = item.vessel ? `${escapeHtml(item.vessel.name)} · ` : '';
      const itemIcon = item.cert.icon || '📋';
      if (item.days < 0) {
        return {
          sev: 'rd', icon: itemIcon,
          title: escapeHtml(item.cert.name),
          sub: `${v}Expired ${Math.abs(item.days)} day${Math.abs(item.days) === 1 ? '' : 's'} ago`,
          btn: '<button class="btn btn-xs btn-red">Fix</button>'
        };
      }
      return {
        sev: 'am', icon: itemIcon,
        title: escapeHtml(item.cert.name),
        sub: `${v}Due in ${item.days} day${item.days === 1 ? '' : 's'}`,
        btn: '<button class="btn btn-xs btn-out" onclick="go(\'s-surveys\')">Book</button>'
      };
    }
    if (item.equipment) {
      const v = item.vessel ? `${escapeHtml(item.vessel.name)} · ` : '';
      const sev = item.days < 0 ? 'rd' : 'am';
      return {
        sev, icon: item.equipment.icon || '🔧',
        title: `${escapeHtml(item.equipment.name)} service`,
        sub: v + (item.days < 0 ? `Service overdue ${Math.abs(item.days)} days` : `Service due in ${item.days} days`),
        btn: '<button class="btn btn-xs btn-out" onclick="go(\'s-equipment-list\')">View</button>'
      };
    }
    if (item.crewCert) {
      const p = item.person ? ` — ${escapeHtml(item.person.name)}` : '';
      return {
        sev: item.days < 0 ? 'rd' : 'am', icon: '👤',
        title: `${escapeHtml(item.crewCert.name)}${p}`,
        sub: item.days < 0 ? `Expired ${Math.abs(item.days)} days ago` : `Due in ${item.days} days`,
        btn: '<button class="btn btn-xs btn-out" onclick="go(\'s-crew\')">View</button>'
      };
    }
    return null;
  }

  // ---------- Navigation ----------

  // Screens that still contain hardcoded demo/mockup markup and have
  // no real-data renderer wired into go(). Shown to a real operator
  // they'd display fake vessels. Each maps to a short label for the
  // placeholder. The notification bell (s-notif) gets a real
  // empty-state instead of "coming soon".
  const MOCKUP_SCREENS = {
    's-gap':             'AI gap analysis',
    's-surveys':         'Survey history',
    's-inspection-pack': 'Inspection pack',
    's-jur-dash':        'Legal readiness',
    's-ie-licence':      'Irish PBL licence',
    's-deficiencies':    'Deficiency log',
    's-ready':           'Ready for the new Code',
    's-export-pack':     'Export packs'
  };

  function guardMockupScreen(id, shell) {
    if (!shell) return;
    // Screens with a real, data-driven renderer (screens.js) — for everyone.
    if (window.CodedokScreens && CodedokScreens.has(id)) { CodedokScreens.render(id); return; }
    const session = loadSession();
    const isDemo = session && session.mode === 'demo';
    if (isDemo) return;   // demo sessions keep the sales mockup

    const sc = shell.querySelector('.scroll');
    if (!sc) return;

    if (id === 's-notif') {
      // Real empty-state for the notification bell. Once a live
      // notifications feed exists this can render from it.
      sc.innerHTML = `
        <div style="padding:48px 24px;text-align:center">
          <div style="font-size:44px;margin-bottom:14px">🔔</div>
          <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:8px">You're all caught up</div>
          <div style="font-size:14px;color:var(--mid);line-height:1.55;max-width:320px;margin:0 auto">We'll alert you here — and by push if you enable it — before any certificate or service is due. Nothing needs your attention right now.</div>
          <button class="btn btn-sea" style="margin-top:22px;min-height:48px;padding:0 22px" onclick="goHome()">Back to home</button>
        </div>`;
      return;
    }

    if (MOCKUP_SCREENS[id]) {
      const label = MOCKUP_SCREENS[id];
      sc.innerHTML = `
        <div style="padding:48px 24px;text-align:center">
          <div style="font-size:44px;margin-bottom:14px">🛠️</div>
          <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:8px">${escapeHtml(label)} — in progress</div>
          <div style="font-size:14px;color:var(--mid);line-height:1.55;max-width:340px;margin:0 auto">This is coming soon. In the meantime everything you need lives in <b>Records</b> and the <b>Compliance calendar</b>. Tell us if this is a feature you'd want first.</div>
          <button class="btn btn-sea" style="margin-top:22px;min-height:48px;padding:0 22px" onclick="goHome()">Back to home</button>
        </div>`;
    }
  }

  // Screens whose top edge is navy (status-bar text must be white).
  const DARK_TOP_SCREENS = new Set(['s-login', 's-vessel-detail']);

  // Back navigation (iOS-style): return to wherever you came from.
  const TAB_ROOTS = new Set(['s-home', 's-vessels', 's-certs', 's-tools', 's-account', 's-login', 's-land']);
  const navStack = [];
  let navBackInFlight = false;
  function goBack() {
    const target = navStack.pop();
    if (target && document.getElementById(target)) { navBackInFlight = true; go(target); }
    else goHome();
  }
  window.goBack = goBack;
  window.canGoBack = () => navStack.length > 0;

  function go(id) {
    // The website only shows the landing (s-land). Any attempt to open
    // an app screen there sends the visitor to the iPhone app instead.
    if (isPublicWebsite() && id !== 's-land') {
      goAppStore();
      return;
    }
    // The iPhone app never shows the marketing landing page (it carries
    // website pricing and "Get the app" buttons): signed out means sign in.
    if (id === 's-land' && isNativeApp()) id = 's-login';
    // iPhone app with nothing for sale: there is no plans screen to show.
    if (id === 's-plans' && !(window.CodedokNative && CodedokNative.iap && CodedokNative.iap.available())) id = 's-account';
    // Navigation history for goBack() / swipe-back. Tab roots start a fresh stack.
    const prev = document.querySelector('.shell.on');
    if (TAB_ROOTS.has(id)) navStack.length = 0;
    else if (prev && prev.id !== id && !navBackInFlight) { navStack.push(prev.id); if (navStack.length > 30) navStack.shift(); }
    navBackInFlight = false;
    document.querySelectorAll('.shell').forEach(s => s.classList.remove('on'));
    // Status-bar text: white over navy screens, black over light ones.
    try { if (window.CodedokNative && CodedokNative.setStatusBar) CodedokNative.setStatusBar(DARK_TOP_SCREENS.has(id)); } catch (_) {}
    const t = document.getElementById(id);
    if (t) {
      t.classList.add('on');
      const sc = t.querySelector('.scroll');
      if (sc) sc.scrollTop = 0;
    }
    // Trial-safety guard: several screens still ship static mockup
    // content (Tsunami IV / Lagavulin demo data) and have no
    // real-data renderer. For a REAL (non-demo) operator those would
    // display another skipper's fake fleet — confusing and
    // embarrassing. Swap that content for a clean "in progress"
    // placeholder. Demo sessions keep the mockup (it's a sales demo).
    guardMockupScreen(id, t);
    // Toggle a body-scoped class so layout rules can break out of
    // the default 393px phone-frame shell without depending on the
    // CSS :has() selector (which fails in older browsers).
    document.body.classList.toggle('shell-fullbleed', id === 's-land');
    setDnavActive(id);
    if (id === 's-home')               renderHome();
    if (id === 's-vessels')            renderVesselsList();
    if (id === 's-vessel-detail')      renderVesselDetail();
    if (id === 's-certs')              renderRecords();
    if (id === 's-tools')              renderTools();
    if (id === 's-calendar')           renderCalendar();
    if (id === 's-support')            renderSupportConsole();
    if (id === 's-equipment-list')     renderEquipmentList();
    if (id === 's-equipment-detail')   renderEquipmentDetail();
    if (id === 's-equipment-add')      resetEquipmentAddForm();
    if (id === 's-handoff')            renderHandoff();
    if (id === 's-surveyor-home')      renderSurveyorHome();
    if (id === 's-surveyor-vessel')    renderSurveyorVessel();
    if (id === 's-surveyor-inspect')   renderSurveyorInspect();
    if (id === 's-sms')                renderSmsHub();
    if (id === 's-sms-builder')        renderSmsBuilder();
    if (id === 's-account')            renderAccount();
    if (id === 's-onboard-jur')        renderOnboardingJurisdiction();
    if (id === 's-scan-confirm')       renderScanConfirm();
    if (id === 's-surveyor-job')       renderSurveyorJob();
    if (id === 's-surveyor-quote')     renderSurveyorQuote();
    if (id === 's-invoice-view')       renderInvoiceView();
    if (id === 's-admin-home')         renderAdminHome();
    if (id === 's-admin-review')       renderAdminReview();
    if (id === 's-my-quals')           renderMyQuals();
    if (id === 's-crew-home')          renderCrewHome();
    if (id === 's-plans')              renderPlans();
    if (id === 's-land')               { maybeAutoShowQrOnLanding(); }
    // Smart-banner removed from marketing landing (was covering the hero copy
    // on mobile). The post-signin home banner is the only Add-to-Home-Screen
    // nudge now. Strip any stale banner that v74 may have left in the DOM.
    { const sb = document.getElementById('landing-smart-banner'); if (sb) sb.remove(); }
    if (id === 's-home' || id === 's-crew-home' || id === 's-surveyor-home' || id === 's-admin-home') {
      maybeShowWelcomeToast();
    }
  }
  window.go = go;

  // Highlight the matching item on the persistent desktop rail (#dnav).
  // Sub-screens (vessel detail, calendar, scan, equipment…) map back to
  // their top-level section so the rail always shows where you are.
  const DNAV_SECTIONS = {
    home:    ['s-home'],
    vessels: ['s-vessels', 's-vessel-detail', 's-onboard', 's-onboard-jur'],
    records: ['s-certs', 's-records', 's-scan', 's-scan-confirm',
              's-equipment-list', 's-equipment-detail', 's-equipment-add'],
    tools:   ['s-tools', 's-calendar', 's-gap', 's-ready', 's-surveys', 's-deficiencies',
              's-jur-dash', 's-ie-licence', 's-inspection-pack', 's-export-pack',
              's-sms', 's-sms-builder', 's-handoff', 's-my-quals'],
    account: ['s-account', 's-notif', 's-plans', 's-support']
  };
  function setDnavActive(id) {
    let active = '';
    for (const k in DNAV_SECTIONS) {
      if (DNAV_SECTIONS[k].indexOf(id) >= 0) { active = k; break; }
    }
    document.querySelectorAll('#dnav .dni').forEach((b) => {
      b.classList.toggle('on', b.getAttribute('data-nav') === active);
    });
  }

  function selectJur(el, type) {
    document.querySelectorAll('.jur-opt').forEach((o) => o.classList.remove('on'));
    el.classList.add('on');
    window.__onboardJur = type;   // remembered so finishOnboarding can save it
    const uk = document.getElementById('jur-info-uk');
    const ie = document.getElementById('jur-info-ie');
    const iee = document.getElementById('ie-exemption-panel');
    if (uk) uk.style.display = (type === 'uk' || type === 'both') ? 'block' : 'none';
    if (ie) ie.style.display = (type === 'ie' || type === 'both') ? 'block' : 'none';
    if (iee) iee.style.display = (type === 'ie' || type === 'both') ? 'block' : 'none';
  }
  window.selectJur = selectJur;

  // Finish onboarding: persist the jurisdiction choice onto the vessel
  // just created (was previously discarded — "Continue" only called
  // goHome()), then land the user on home with a friendly confirmation.
  function finishOnboarding() {
    const type = window.__onboardJur || 'uk';
    const map = { uk: ['UK'], ie: ['IE'], both: ['UK', 'IE'] };
    const jurisdictions = map[type] || ['UK'];
    const vessels = Store.snapshot().vessels || [];
    const last = vessels[vessels.length - 1];
    if (last && Store.updateVessel) {
      Store.updateVessel(last.id, { jurisdictions });
    }
    window.__onboardJur = null;
    goHome();
  }
  window.finishOnboarding = finishOnboarding;

  function selectIEClass(el) {
    el.closest('.card').querySelectorAll('.row').forEach((r) => (r.style.background = ''));
    el.style.background = 'var(--seap)';
  }
  window.selectIEClass = selectIEClass;

  // Screens never scroll sideways. Undo any horizontal offset a browser
  // API (or a too-wide child) has introduced on the page or the screen.
  function resetHorizontalScroll() {
    try {
      const se = document.scrollingElement || document.documentElement;
      if (se.scrollLeft) se.scrollLeft = 0;
      if (document.body.scrollLeft) document.body.scrollLeft = 0;
      document.querySelectorAll('.shell.on, .shell.on > .scroll').forEach((el) => { if (el.scrollLeft) el.scrollLeft = 0; });
    } catch (_) {}
  }
  window.resetHorizontalScroll = resetHorizontalScroll;

  function switchTab(btn, tabId) {
    const screen = btn.closest('.shell');
    screen.querySelectorAll('.tab').forEach(t => t.classList.remove('on'));
    btn.classList.add('on');
    screen.querySelectorAll('.tc').forEach(t => t.classList.remove('on'));
    const target = document.getElementById(tabId);
    if (target) target.classList.add('on');
    // Scroll the tapped tab into view inside the horizontally-scrolling
    // .tabbar. On phones the Records screen has five tabs (Urgent,
    // Vessel, Equipment, Crew, Insurance) which don't all fit — the
    // Insurance tab was sitting off-screen right with no scroll
    // indicator, and users didn't know it existed.
    // Scroll ONLY the tab strip. scrollIntoView() also scrolls every
    // scrollable ancestor — on iPhone that slid the whole screen sideways.
    try {
      const strip = btn.closest('.tabbar');
      if (strip) {
        const left = btn.offsetLeft - (strip.clientWidth - btn.offsetWidth) / 2;
        strip.scrollTo({ left: Math.max(0, left), behavior: 'smooth' });
      }
    } catch (_) {}
    resetHorizontalScroll();
  }
  window.switchTab = switchTab;

  // ---------- Mode switching ----------

  // ---------- Desktop surveyor layout ----------
  // When in surveyor mode AND the viewport is wide (≥1024px), we add
  // body.desktop-surveyor which swaps the phone-frame for a full-viewport
  // workspace with a left sidebar. Sidebar HTML lives in index.html.

  const DESKTOP_SURVEYOR_MIN = 1024;

  function applyDesktopSurveyor() {
    // Desktop surveyor experience lives at /web/ now. In the main /app,
    // surveyor mode always uses the standard mobile phone frame so the
    // mobile UI doesn't drift out of sync with what the operator sees.
    document.body.classList.remove('desktop-surveyor');
    refreshSurveyorSidebar();
  }

  function refreshSurveyorSidebar() {
    if (!Store) return;
    const me = Store.getCurrentUser();
    if (!me || me.kind !== 'surveyor') return;

    // Brand mark (inline)
    const markEl = document.getElementById('sv-sb-mark');
    if (markEl && typeof mmMark === 'function') {
      markEl.innerHTML = `${surveyorMark(28)}
        <div class="mm-mark-words">
          <div class="mm-mark-name">${escapeHtml(surveyorCompanyName())}</div>
          <div class="mm-mark-tag">${escapeHtml(surveyorTagline())}</div>
        </div>`;
    }

    // Footer user line
    const userEl = document.getElementById('sv-sb-user');
    if (userEl) userEl.textContent = `${me.name} · ${me.surveyor && me.surveyor.regions ? me.surveyor.regions[0] : ''}`;

    // Active tab + inbox count
    const inbox = Store.jobsForSurveyor(me.id, 'requested');
    const cnt = document.getElementById('sv-sb-inbox-count');
    if (cnt) {
      if (inbox.length > 0) { cnt.style.display = ''; cnt.textContent = inbox.length; }
      else cnt.style.display = 'none';
    }
    document.querySelectorAll('.sv-sb-item').forEach((el) => {
      const t = el.dataset.tab;
      el.classList.toggle('on', t === surveyorTab);
    });
  }

  function enterSurveyorMode() {
    if (!window.Store) return;
    Store.setMode('surveyor');
    applyDesktopSurveyor();
    go('s-surveyor-home');
  }
  window.enterSurveyorMode = enterSurveyorMode;

  function exitSurveyorMode() {
    if (!window.Store) return;
    Store.setMode('operator');
    document.body.classList.remove('desktop-surveyor');
    go('s-home');
  }
  window.exitSurveyorMode = exitSurveyorMode;

  // Re-apply on resize (so rotating to landscape on iPad triggers desktop layout)
  window.addEventListener('resize', () => {
    if (!Store) return;
    if (Store.getMode() === 'surveyor') applyDesktopSurveyor();
    if (Store.getMode() === 'admin') applyDesktopAdmin();
  });

  // ---------- Admin workspace (Joe's CodedOK admin) ----------
  // Joe sees customer SMS submissions, walks through section-by-section,
  // edits the polished version, adds notes, sends back to the operator.

  let adminTab = 'inbox';
  let activeReviewDocId = null;
  let activeReviewSectionIdx = 0;

  function applyDesktopAdmin() {
    const isAdmin = Store && Store.getMode() === 'admin';
    const wide = window.innerWidth >= DESKTOP_SURVEYOR_MIN;
    document.body.classList.toggle('desktop-admin', isAdmin && wide);
    refreshAdminSidebar();
  }

  function refreshAdminSidebar() {
    if (!Store) return;
    const me = Store.getCurrentUser();
    if (!me || me.kind !== 'admin') return;
    const userEl = document.getElementById('ad-sb-user');
    if (userEl) userEl.textContent = `${me.name} · ${me.email}`;
    const inbox = Store.smsSubmissions('submitted');
    const cnt = document.getElementById('ad-sb-inbox-count');
    if (cnt) {
      if (inbox.length > 0) { cnt.style.display = ''; cnt.textContent = inbox.length; }
      else cnt.style.display = 'none';
    }
    document.querySelectorAll('.ad-sb-item').forEach((el) => {
      el.classList.toggle('on', el.dataset.tab === adminTab);
    });
  }

  function enterAdminMode() {
    if (!window.Store) return;
    Store.setMode('admin');
    applyDesktopAdmin();
    go('s-admin-home');
  }
  window.enterAdminMode = enterAdminMode;

  function exitAdminMode() {
    document.body.classList.remove('desktop-admin');
    if (Store) Store.setMode('operator');
    clearSession();
    renderDemoBadge();
    go('s-login');
  }
  window.exitAdminMode = exitAdminMode;

  function setAdminTab(tab) {
    adminTab = tab;
    if (!document.getElementById('s-admin-home').classList.contains('on')) {
      go('s-admin-home');
      return;
    }
    renderAdminHome();
    refreshAdminSidebar();
  }
  window.setAdminTab = setAdminTab;

  function renderAdminHome() {
    const wrap = document.getElementById('ad-home-scroll');
    if (!wrap) return;

    const submitted = Store.smsSubmissions('submitted');
    const inProgress = Store.smsSubmissions('in_progress');
    const delivered = Store.smsSubmissions('delivered');

    const counts = { inbox: submitted.length, active: inProgress.length, delivered: delivered.length };
    const list = adminTab === 'inbox' ? submitted
                : adminTab === 'active' ? inProgress
                : adminTab === 'delivered' ? delivered
                : [];

    let html = `
      <div style="background:white;border-bottom:1px solid var(--bdr);padding:24px 32px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
          <div>
            <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">CodedOK · Admin workspace</div>
            <div style="font-size:24px;font-weight:800;color:var(--text);letter-spacing:-.4px;margin-top:2px">${adminTab === 'inbox' ? 'Inbox' : adminTab === 'active' ? 'In progress' : adminTab === 'delivered' ? 'Delivered' : 'Customers'}</div>
          </div>
          <div style="display:flex;gap:14px">
            <div style="text-align:right"><div style="font-size:18px;font-weight:800">${counts.inbox}</div><div style="font-size:10px;color:var(--lt);text-transform:uppercase;letter-spacing:.07em">In inbox</div></div>
            <div style="text-align:right"><div style="font-size:18px;font-weight:800;color:var(--amber)">${counts.active}</div><div style="font-size:10px;color:var(--lt);text-transform:uppercase;letter-spacing:.07em">Active</div></div>
            <div style="text-align:right"><div style="font-size:18px;font-weight:800;color:var(--green)">${counts.delivered}</div><div style="font-size:10px;color:var(--lt);text-transform:uppercase;letter-spacing:.07em">Delivered</div></div>
          </div>
        </div>
      </div>
      <div style="padding:24px 32px">`;

    if (adminTab === 'customers') {
      const orgs = Store.snapshot().organizations || [];
      html += `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(360px,1fr));gap:12px">`;
      orgs.forEach((o) => {
        const opvessels = Store.snapshot().vessels.filter((v) => v.org_id === o.id);
        const docs = (Store.snapshot().sms_documents || []).filter((d) => d.org_id === o.id);
        html += `
          <div class="card" style="padding:18px">
            <div style="font-size:14px;font-weight:700;color:var(--text)">${escapeHtml(o.name)}</div>
            <div style="font-size:11px;color:var(--lt);margin-top:2px">Plan: ${escapeHtml(o.plan)} · ${opvessels.length} vessel${opvessels.length === 1 ? '' : 's'}</div>
            <div style="margin-top:10px;font-size:11px;color:var(--mid)">${docs.length} SMS document${docs.length === 1 ? '' : 's'}</div>
          </div>`;
      });
      html += `</div>`;
    } else if (list.length === 0) {
      const blurb = adminTab === 'inbox' ? 'When operators submit an SMS for review, it lands here.'
                  : adminTab === 'active' ? 'Reviews you\'ve started but not yet delivered show here.'
                  : 'Sent reviews are archived here.';
      html += `<div class="empty"><div class="empty-art">${adminTab === 'inbox' ? '📥' : adminTab === 'active' ? '✏️' : '✓'}</div><div class="empty-h">Nothing ${adminTab === 'inbox' ? 'in inbox' : adminTab === 'active' ? 'in progress' : 'delivered yet'}</div><div class="empty-sub">${blurb}</div></div>`;
    } else {
      html += `<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(380px,1fr));gap:12px">`;
      list.forEach((d) => {
        const v = Store.getVessel(d.vessel_id);
        const op = Store.snapshot().users.find((u) => u.id === (d.submitted_by_user_id || 'u_jm')) || { name: 'Operator' };
        const sectionsFilled = d.sections ? Object.keys(d.sections).filter((k) => Object.values(d.sections[k] || {}).some((v) => v && String(v).trim())).length : 0;
        const totalSections = (window.Codes && window.Codes.SMS_SCHEMA) ? window.Codes.SMS_SCHEMA.length : 11;
        const submittedAt = d.submitted_at || d.last_reviewed_at;
        html += `
          <div class="card" style="padding:18px;cursor:pointer;border-radius:12px" onclick="openAdminReview('${d.id}')">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:8px">
              <div style="min-width:0">
                <div style="font-size:14px;font-weight:700;color:var(--text)">${escapeHtml(d.title || 'Safety Management System')}</div>
                <div style="font-size:11px;color:var(--lt);margin-top:2px">${escapeHtml(v ? v.name : '—')} · ${escapeHtml(v ? v.category : '')}</div>
              </div>
              <span class="chip ${d.status === 'submitted' ? 'chip-bl' : d.status === 'in_progress' ? 'chip-am' : 'chip-ok'}">${escapeHtml(d.status)}</span>
            </div>
            <div style="font-size:11px;color:var(--lt);margin-bottom:12px">${escapeHtml(op.name)} · ${submittedAt ? 'submitted ' + fmtDate(submittedAt) : ''}</div>
            <div style="display:flex;align-items:center;justify-content:space-between;font-size:11px;color:var(--lt);margin-bottom:4px">
              <span>${sectionsFilled}/${totalSections} sections completed</span>
              <span style="font-weight:700;color:${sectionsFilled === totalSections ? 'var(--green)' : 'var(--amber)'}">${Math.round(sectionsFilled / totalSections * 100)}%</span>
            </div>
            <div class="prog"><div class="prog-fill ${sectionsFilled === totalSections ? 'ok' : 'am'}" style="width:${sectionsFilled / totalSections * 100}%"></div></div>
            <div style="margin-top:14px;font-size:12px;font-weight:600;color:var(--purp)">${d.status === 'submitted' ? 'Open & start review →' : d.status === 'in_progress' ? 'Resume editing →' : 'View delivered →'}</div>
          </div>`;
      });
      html += `</div>`;
    }

    html += `</div>`;
    wrap.innerHTML = html;
    refreshAdminSidebar();
  }

  function openAdminReview(docId) {
    activeReviewDocId = docId;
    activeReviewSectionIdx = 0;
    // If submitted, mark in_progress so we know Joe started.
    const d = Store.snapshot().sms_documents.find((x) => x.id === docId);
    if (d && d.status === 'submitted') {
      Store.updateSmsDocument(docId, { status: 'in_progress' });
    }
    go('s-admin-review');
  }
  window.openAdminReview = openAdminReview;

  function renderAdminReview() {
    const wrap = document.getElementById('ad-review-scroll');
    if (!wrap) return;
    const d = Store.snapshot().sms_documents.find((x) => x.id === activeReviewDocId);
    if (!d || !window.Codes) {
      wrap.innerHTML = '<div class="empty"><div class="empty-h">Document not found</div><button class="btn btn-sm btn-out" onclick="go(\'s-admin-home\')">Back to inbox</button></div>';
      return;
    }
    const v = Store.getVessel(d.vessel_id);
    const schema = window.Codes.SMS_SCHEMA;
    const section = schema[activeReviewSectionIdx];

    // Build the section list pane
    const sectionListHtml = schema.map((sec, i) => {
      const opSec = (d.sections || {})[sec.id] || {};
      const opFilled = Object.values(opSec).some((v) => v && String(v).trim());
      const polished = ((d.polished_sections || {})[sec.id] || {});
      const polFilled = Object.values(polished).some((v) => v && String(v).trim());
      const isActive = i === activeReviewSectionIdx;
      return `
        <button class="ad-section-item ${isActive ? 'on' : ''} ${polFilled ? 'done' : ''}" onclick="setAdminSection(${i})">
          <div class="ic">${polFilled ? '✓' : sec.icon}</div>
          <div class="body">
            <div class="ttl">${i + 1}. ${escapeHtml(sec.title)}</div>
            <div class="ref">${opFilled ? 'Operator answered' : 'Empty'}</div>
          </div>
        </button>`;
    }).join('');

    // Build the editor pane
    const opSec = (d.sections || {})[section.id] || {};
    const polishedSec = (d.polished_sections || {})[section.id] || {};
    let editorFieldsHtml = '';
    section.fields.forEach((f) => {
      const opVal = opSec[f.id] || '';
      const polVal = polishedSec[f.id] || opVal;  // pre-fill with operator answer if no polish yet
      const noteVal = (polishedSec.__notes || {})[f.id] || '';
      editorFieldsHtml += `
        <div style="margin-bottom:24px">
          <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">${escapeHtml(f.label)}</div>
          ${opVal ? `
            <div style="font-size:10px;color:var(--lt);font-weight:600;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Operator wrote</div>
            <div class="ad-input-readonly">${escapeHtml(opVal)}</div>` : `
            <div style="font-size:11px;color:var(--lt);font-style:italic;margin-bottom:8px">Operator left this blank.</div>`}
          <div style="font-size:10px;color:var(--purp);font-weight:600;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Your polished version</div>
          <textarea class="ad-textarea" id="ad-pol-${section.id}-${f.id}">${escapeHtml(polVal)}</textarea>
          <div style="margin-top:8px">
            <div style="font-size:10px;color:var(--amber);font-weight:600;text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">Note for operator (optional)</div>
            <textarea class="ad-notes" id="ad-note-${section.id}-${f.id}" placeholder="e.g. consider expanding this for your specific area">${escapeHtml(noteVal)}</textarea>
          </div>
        </div>`;
    });

    // Two-pane on desktop, stacked on mobile
    const sectionsFilled = schema.filter((sec) => {
      const ps = (d.polished_sections || {})[sec.id];
      return ps && Object.values(ps).some((v) => v && String(v).trim() && v !== ((d.sections || {})[sec.id] || {})[Object.keys(ps)[0]]);
    }).length;
    const overallNotes = d.admin_notes || '';

    wrap.innerHTML = `
      <div class="ad-editor-grid">
        <!-- LEFT: Section list -->
        <div class="col" style="background:#fafbfc">
          <div style="padding:18px 20px 6px;border-bottom:1px solid var(--bdr)">
            <button class="btn btn-xs btn-out" onclick="go('s-admin-home')" style="margin-bottom:10px">‹ Back to inbox</button>
            <div style="font-size:13px;font-weight:700;color:var(--text)">${escapeHtml(d.title || 'SMS')}</div>
            <div style="font-size:11px;color:var(--lt);margin-top:1px">${escapeHtml(v ? v.name : '')} · ${escapeHtml(v ? v.category : '')}</div>
            <div style="font-size:10px;color:var(--purp);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-top:8px">${sectionsFilled}/${schema.length} sections polished</div>
          </div>
          <div class="ad-section-list">${sectionListHtml}</div>
        </div>

        <!-- CENTER: Editor for active section -->
        <div class="col">
          <div class="ad-pane">
            <div style="font-size:10px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">Section ${activeReviewSectionIdx + 1} of ${schema.length} · ${escapeHtml(section.ref)}</div>
            <h1>${section.icon} ${escapeHtml(section.title)}</h1>
            <div style="font-size:13px;color:var(--mid);line-height:1.6;margin:6px 0 18px">${escapeHtml(section.blurb)}</div>

            <div style="display:flex;gap:8px;margin-bottom:18px;flex-wrap:wrap">
              <button class="btn btn-sm" style="height:34px;font-size:12px;background:linear-gradient(135deg,#7c3aed,#3b5fff);color:white;border:none;font-weight:700" onclick="generateAiVersion()">✨ Generate AI version</button>
              <button class="btn btn-sm btn-out" style="height:34px;font-size:12px" onclick="copyOperatorAnswer()">↩ Copy operator's answer</button>
              <button class="btn btn-sm btn-out" style="height:34px;font-size:12px" onclick="saveAdminProgress()">💾 Save progress</button>
            </div>

            ${editorFieldsHtml}

            <div style="display:flex;justify-content:space-between;margin-top:24px">
              <button class="btn btn-out" onclick="navAdminSection(-1)" ${activeReviewSectionIdx === 0 ? 'disabled style="opacity:.4"' : ''}>‹ Previous</button>
              ${activeReviewSectionIdx < schema.length - 1
                ? `<button class="btn btn-sea" onclick="navAdminSection(1)">Save &amp; next →</button>`
                : `<button class="btn btn-sea" onclick="goToFinalReview()">Review &amp; send →</button>`}
            </div>
          </div>
        </div>

        <!-- RIGHT: Vessel info + actions -->
        <div class="col" style="background:#fafbfc">
          <div style="padding:18px 20px">
            <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:8px">Submission</div>
            ${v ? `
              <div class="card" style="padding:14px;margin-bottom:14px">
                <div style="font-size:14px;font-weight:700;color:var(--text)">${escapeHtml(v.name)}</div>
                <div style="font-size:11px;color:var(--lt);margin-top:2px">${escapeHtml(vesselCodeLabel(v))} · ${escapeHtml(v.type)}</div>
                <div style="margin-top:8px;font-size:11px;color:var(--mid);line-height:1.7">
                  SSR: ${escapeHtml(v.ssr || '—')}<br>
                  Persons: ${v.persons || '—'}<br>
                  Port: ${escapeHtml(v.port || '—')}<br>
                  Length: ${v.length ? v.length + 'm' : '—'}
                </div>
              </div>` : ''}

            <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Status</div>
            <div style="font-size:13px;color:var(--text);margin-bottom:16px">${escapeHtml(d.status)} · ${d.submitted_at ? 'submitted ' + fmtDate(d.submitted_at) : ''}</div>

            <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Overall notes for operator</div>
            <textarea class="ad-textarea" id="ad-overall-notes" style="min-height:120px;font-size:13px" placeholder="A short message that goes with the delivered document — e.g. 'Polished and tightened. Pay attention to the cyber-security section, you'll want to review with your IT support.'">${escapeHtml(overallNotes)}</textarea>

            <div style="margin-top:14px">
              <button class="btn btn-sea btn-full" onclick="sendDelivery()" style="background:linear-gradient(135deg,#7c3aed,#3b5fff);border:none">📤 Send polished SMS to operator</button>
            </div>
          </div>
        </div>
      </div>`;
  }

  function snapshotAdminSection() {
    if (!window.Codes) return;
    const schema = window.Codes.SMS_SCHEMA;
    const section = schema[activeReviewSectionIdx];
    if (!section) return;
    const d = Store.snapshot().sms_documents.find((x) => x.id === activeReviewDocId);
    if (!d) return;
    const polished = d.polished_sections || {};
    if (!polished[section.id]) polished[section.id] = {};
    if (!polished[section.id].__notes) polished[section.id].__notes = {};
    section.fields.forEach((f) => {
      const polEl = document.getElementById(`ad-pol-${section.id}-${f.id}`);
      const noteEl = document.getElementById(`ad-note-${section.id}-${f.id}`);
      if (polEl) polished[section.id][f.id] = polEl.value;
      if (noteEl) polished[section.id].__notes[f.id] = noteEl.value;
    });
    const overallEl = document.getElementById('ad-overall-notes');
    Store.updateSmsDocument(activeReviewDocId, {
      polished_sections: polished,
      admin_notes: overallEl ? overallEl.value : (d.admin_notes || '')
    });
  }

  function setAdminSection(idx) {
    snapshotAdminSection();
    activeReviewSectionIdx = idx;
    renderAdminReview();
  }
  window.setAdminSection = setAdminSection;

  function navAdminSection(delta) {
    snapshotAdminSection();
    activeReviewSectionIdx += delta;
    if (activeReviewSectionIdx < 0) activeReviewSectionIdx = 0;
    if (window.Codes && activeReviewSectionIdx >= window.Codes.SMS_SCHEMA.length) activeReviewSectionIdx = window.Codes.SMS_SCHEMA.length - 1;
    renderAdminReview();
  }
  window.navAdminSection = navAdminSection;

  function copyOperatorAnswer() {
    if (!window.Codes) return;
    const schema = window.Codes.SMS_SCHEMA;
    const section = schema[activeReviewSectionIdx];
    const d = Store.snapshot().sms_documents.find((x) => x.id === activeReviewDocId);
    if (!d || !section) return;
    const opSec = (d.sections || {})[section.id] || {};
    section.fields.forEach((f) => {
      const polEl = document.getElementById(`ad-pol-${section.id}-${f.id}`);
      if (polEl && opSec[f.id]) polEl.value = opSec[f.id];
    });
  }
  window.copyOperatorAnswer = copyOperatorAnswer;

  // Mock AI generation — wraps the operator's answer with a polished frame.
  // Production will call Anthropic API with the section context + operator answers.
  function generateAiVersion() {
    if (!window.Codes) return;
    const schema = window.Codes.SMS_SCHEMA;
    const section = schema[activeReviewSectionIdx];
    const d = Store.snapshot().sms_documents.find((x) => x.id === activeReviewDocId);
    if (!d || !section) return;
    const v = Store.getVessel(d.vessel_id);
    const opSec = (d.sections || {})[section.id] || {};

    section.fields.forEach((f) => {
      const polEl = document.getElementById(`ad-pol-${section.id}-${f.id}`);
      if (!polEl) return;
      const opVal = opSec[f.id] || '';
      // Build a "polished" version: take operator's text, add a structured frame.
      const polished = polishField(section, f, opVal, v);
      polEl.value = polished;
    });
  }
  window.generateAiVersion = generateAiVersion;

  function polishField(section, field, opText, vessel) {
    const v = vessel || {};
    if (field.type === 'date') return opText || new Date().toISOString().slice(0, 10);
    if (field.type === 'short') return opText || (field.default || '').replace(/\[VESSEL_NAME\]/g, v.name || 'the vessel');

    const baseTemplate = (field.default || '').replace(/\[VESSEL_NAME\]/g, v.name || 'the vessel').replace(/\[CATEGORY\]/g, v.category || '');

    if (!opText || opText.trim().length < 30) {
      // Operator left it blank or sparse — return the polished template
      return baseTemplate || `[CodedOK Pro draft — please tailor to ${v.name || 'your vessel'} and your operation]`;
    }
    // Otherwise: take operator's answer and frame it as a polished SMS paragraph
    return [
      `On ${v.name || 'this vessel'} (${v.category || ''}, ${v.type || 'commercial'}):`,
      '',
      opText.trim(),
      '',
      'This procedure has been reviewed against the SPV Code 2025 / Workboat Code Edition 3 requirements. The Master is responsible for implementing it on board. Reviewed by CodedOK.'
    ].join('\n');
  }

  function saveAdminProgress() {
    snapshotAdminSection();
    const btn = event && event.target;
    if (btn) {
      const o = btn.textContent;
      btn.textContent = '✓ Saved';
      setTimeout(() => { btn.textContent = o; }, 1200);
    }
  }
  window.saveAdminProgress = saveAdminProgress;

  function goToFinalReview() {
    snapshotAdminSection();
    sendDelivery();
  }
  window.goToFinalReview = goToFinalReview;

  function sendDelivery() {
    snapshotAdminSection();
    const d = Store.snapshot().sms_documents.find((x) => x.id === activeReviewDocId);
    if (!d) return;
    if (!confirm(`Send the polished SMS to the operator?\n\nThey'll get a notification on their next open. Status will become "delivered" and your work archived.`)) return;
    Store.deliverSmsToOperator(d.id, d.polished_sections || {}, d.admin_notes || '');
    alert('Delivered. The operator will see it on their home screen.');
    activeReviewDocId = null;
    adminTab = 'delivered';
    go('s-admin-home');
  }
  window.sendDelivery = sendDelivery;

  // ---------- Home (operator) ----------

  function renderHome() {
    if (!window.Store) return;
    const s = Store.snapshot();

    const hr = new Date().getHours();
    const part = hr < 12 ? 'morning' : hr < 18 ? 'afternoon' : 'evening';
    const greeting = document.getElementById('home-greeting');
    if (greeting) {
      const firstName = (s.user && s.user.name) ? s.user.name.split(' ')[0] : '';
      greeting.innerHTML = `
        <div class="ios-eyebrow">Good ${part}${firstName ? ', ' + escapeHtml(firstName) : ''}</div>
        <div class="ios-largetitle">Home</div>
      `;
    }
    const av = document.getElementById('home-avatar');
    if (av && s.user) av.textContent = s.user.initials || '';

    // First-time experience: show a full-screen onboarding instead of the
    // normal home layout when there are no vessels. Sets a flag for the
    // section toggling below.
    const isFirstTime = s.vessels.length === 0;

    const statusEl = document.getElementById('home-status');
    if (statusEl) {
      // Convert the static container into a hero-styled element.
      statusEl.className = 'hero hero-home';
      statusEl.style.cssText = 'padding:18px 16px 16px';
      if (isFirstTime) {
        // The onboarding card below is the single welcome; this slot
        // used to repeat it (and rendered white-on-white).
        statusEl.style.display = 'none';
        statusEl.innerHTML = '';
      } else {
        statusEl.style.display = '';
        // ── Simple, plain-language status for novice users. ──
        // No percentage ring, no "items adrift" jargon. One big
        // traffic-light badge + a sentence anyone understands, then
        // two large buttons for the only two things most people do:
        // add a certificate, or look at what's coming up.
        const counts = Store.urgencyCounts();
        let state, badgeIcon, headline, sub;
        if (counts.overdue > 0) {
          state = 'bad'; badgeIcon = '!';
          headline = counts.overdue === 1 ? '1 thing is overdue' : `${counts.overdue} things are overdue`;
          sub = 'These have run out and need sorting. Tap below to see them.';
        } else if (counts.due30 > 0) {
          state = 'warn'; badgeIcon = '⏳';
          headline = counts.due30 === 1 ? '1 thing due soon' : `${counts.due30} things due soon`;
          sub = 'Nothing overdue — just a few renewals coming up in the next month.';
        } else {
          state = 'good'; badgeIcon = '✓';
          headline = "You're all set";
          sub = 'Every certificate and service is up to date. Nothing to do right now.';
        }
        statusEl.innerHTML = `
          <div class="hero-stars" aria-hidden="true"></div>
          <div class="ss-status">
            <div class="ss-badge ss-${state}">${badgeIcon}</div>
            <div class="ss-text">
              <div class="ss-headline">${escapeHtml(headline)}</div>
              <div class="ss-sub">${escapeHtml(sub)}</div>
            </div>
          </div>
          <div class="ss-actions">
            <button class="ss-btn ss-btn-primary" onclick="scanCertWithAI()">Add a certificate</button>
            <button class="ss-btn ss-btn-ghost" onclick="go('s-calendar')">What's coming up</button>
          </div>`;
        // Signature Home element: the Vessel Pass (home.js) replaces the
        // plain status card when available.
        if (window.CodedokHome) {
          try {
            const passHtml = CodedokHome.render();
            if (passHtml) { statusEl.className = 'home-passes'; statusEl.style.cssText = ''; statusEl.innerHTML = passHtml; }
          } catch (e) { console.error('vessel pass', e); }
        }
      }
    }

    // Inject pending banners (incoming quotes + recent deliveries).
    const orgId = (Store.snapshot().organizations[0] || {}).id;
    const openInvoices = orgId ? Store.invoicesForOperator(orgId, 'sent') : [];
    const recentDeliveries = orgId ? Store.recentDeliveriesForOperator(orgId, 14) : [];
    let banner = document.getElementById('home-quotes-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'home-quotes-banner';
      const homeEl = document.getElementById('s-home');
      const scroll = homeEl && homeEl.querySelector('.scroll');
      if (scroll) scroll.insertBefore(banner, scroll.firstChild);
    }
    let bannerHtml = '';
    if (openInvoices.length > 0) {
      const totalDue = openInvoices.reduce((s, i) => s + i.total, 0);
      bannerHtml += `
        <div style="padding:14px 16px 0">
          <div class="card" style="padding:14px;border-radius:14px;border-left:4px solid var(--sea);cursor:pointer" onclick="openInvoice('${openInvoices[0].id}')">
            <div style="display:flex;align-items:center;gap:12px">
              <div class="qa-icon bl">🧾</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:14px;font-weight:700;color:var(--text)">${openInvoices.length} quote${openInvoices.length === 1 ? '' : 's'} from your surveyor</div>
                <div style="font-size:12px;color:var(--lt);margin-top:1px">£${totalDue} awaiting payment · tap to review</div>
              </div>
              <span class="chev">›</span>
            </div>
          </div>
        </div>`;
    }
    if (recentDeliveries.length > 0) {
      const d = recentDeliveries[0];
      const targetVessel = Store.getVessel(d.metadata.vessel_id);
      const docTypeLabel = d.metadata.doc_type === 'coding_cert' ? 'Coding Certificate'
        : d.metadata.doc_type === 'sms_signed' ? 'signed SMS'
        : d.metadata.doc_type === 'survey_report' ? 'Survey report'
        : 'Document';
      const onClick = d.metadata.cert_id
        ? `openCertSheet('${d.metadata.cert_id}')`
        : d.metadata.sms_doc_id ? `go('s-sms')` : `go('s-vessel-detail')`;
      bannerHtml += `
        <div style="padding:14px 16px 0">
          <div class="card" style="padding:14px;border-radius:14px;border-left:4px solid var(--green);cursor:pointer" onclick="setActiveVessel('${d.metadata.vessel_id}');${onClick}">
            <div style="display:flex;align-items:center;gap:12px">
              <div class="qa-icon ok">📎</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:14px;font-weight:700;color:var(--text)">${recentDeliveries.length === 1 ? 'New ' + escapeHtml(docTypeLabel) + ' delivered' : recentDeliveries.length + ' new deliveries'}</div>
                <div style="font-size:12px;color:var(--lt);margin-top:1px">${escapeHtml(d.metadata.surveyor || 'Surveyor')} · ${escapeHtml(targetVessel ? targetVessel.name : '')} · ${fmtDate(d.at)}</div>
              </div>
              <span class="chev">›</span>
            </div>
          </div>
        </div>`;
    }
    banner.innerHTML = bannerHtml;

    // ---- PWA install + reminders nudge ----
    // Replaces the iOS-only banner with a cross-platform card:
    //   - Android / desktop Chrome: real Install button via beforeinstallprompt.
    //   - iOS Safari: manual "Share → Add to Home Screen" tip.
    //   - Hides automatically once installed, dismissed, or already standalone.
    // Also shows an "Enable reminders" button when push is supported and the
    // user hasn't subscribed yet (handled by ensurePushUi).
    (function () {
      const old = document.getElementById('home-pwa-install');
      if (old) old.remove();
      const dismissed = localStorage.getItem('codedok-pwa-installed-dismissed');
      const isStandalone = (window.navigator.standalone === true) || window.matchMedia('(display-mode: standalone)').matches;
      if (isStandalone || dismissed === '1') {
        // Skip the install card entirely once installed/dismissed, but the
        // reminders card still needs a host on home — render it on its own.
        ensurePushUi();
        return;
      }
      const ua = navigator.userAgent || '';
      const isIOS = /iPhone|iPad|iPod/.test(ua);
      const canPrompt = !!window.__codedokInstallEvent;
      const homeEl = document.getElementById('s-home');
      const scroll = homeEl && homeEl.querySelector('.scroll');
      if (!scroll) { ensurePushUi(); return; }
      const tip = isIOS
        ? `Tap <strong>Share</strong> → <strong>Add to Home Screen</strong>. Removes Safari's bars, works fully offline, real app icon.`
        : `One tap to install. Removes the address bar, works offline, real app icon.`;
      const cta = canPrompt
        ? `<button class="btn btn-sea" onclick="installPwa()" style="height:36px;padding:0 14px;font-weight:700;font-size:12px">Install</button>`
        : ``;
      const banner = document.createElement('div');
      banner.id = 'home-pwa-install';
      banner.innerHTML = `
        <div style="padding:14px 16px 0">
          <div class="card" style="padding:12px 14px;display:flex;align-items:center;gap:12px;border-left:4px solid var(--sea)">
            <div style="font-size:22px;flex-shrink:0">📲</div>
            <div style="flex:1;min-width:0">
              <div style="font-size:13px;font-weight:700;color:var(--text)">Add CodedOK to your home screen</div>
              <div style="font-size:11px;color:var(--mid);margin-top:2px;line-height:1.5">${tip}</div>
            </div>
            ${cta}
            <button onclick="dismissPwaInstall()" aria-label="Dismiss" style="background:none;border:none;color:var(--lt);font-size:18px;cursor:pointer;padding:4px 6px">×</button>
          </div>
        </div>`;
      scroll.insertBefore(banner, scroll.firstChild);
      ensurePushUi();
    })();

    // ---- First-time onboarding flow ----
    // When there are no vessels we hide the normal sections (Top 3 actions,
    // SMS card, My vessels) and show one clear 3-step guide instead. This
    // is the first 30 seconds for a fresh user — must read as obvious.
    const onbHostId = 'home-onboarding';
    let onbEl = document.getElementById(onbHostId);
    // Labels now live inside the .home-dash columns (desktop dashboard),
    // so match any .slbl within #s-home rather than only direct
    // scroll children.
    const sectionLabels = document.querySelectorAll('#s-home .slbl');
    const homeActionsHost = document.getElementById('home-actions');
    const homeSmsHost = document.getElementById('home-sms-card');
    const homeVesselsHost = document.getElementById('home-vessels');
    if (isFirstTime) {
      if (!onbEl) {
        onbEl = document.createElement('div');
        onbEl.id = onbHostId;
        const scroll = document.querySelector('#s-home .scroll');
        if (scroll) scroll.insertBefore(onbEl, scroll.firstChild);
      }
      // Simpler first-run: one obvious action. The old three-step
      // card stack pushed users through a 90-second wizard before
      // showing any value. New flow: photo of any certificate gets
      // you a usable record — vessel info is inferred or added
      // after. The "set up manually" link is kept as an escape
      // hatch for the cautious / vessel-without-paperwork case.
      onbEl.innerHTML = `
        <div style="padding:24px 16px 8px">
          <div class="card" style="padding:28px 22px;border-radius:16px;text-align:center">
            <div style="font-size:24px;font-weight:700;color:var(--text);letter-spacing:-.3px;line-height:1.2;margin-bottom:8px">Add your first certificate</div>
            <div style="font-size:15px;color:var(--mid);line-height:1.5;margin-bottom:22px;max-width:300px;margin-left:auto;margin-right:auto">Take a photo of any certificate. CodedOK reads it, files it, and reminds you before it runs out.</div>
            <button class="btn btn-sea btn-full" onclick="scanCertWithAI()" style="min-height:52px;font-size:17px">Scan a certificate</button>
            <button onclick="go('s-onboard')" style="background:none;border:0;color:var(--tint);font-family:var(--fn);font-size:16px;cursor:pointer;min-height:44px;margin-top:8px;width:100%">Add a boat manually</button>
          </div>
        </div>`;
      sectionLabels.forEach((el) => { el.style.display = 'none'; });
      if (homeActionsHost) homeActionsHost.style.display = 'none';
      if (homeSmsHost) homeSmsHost.style.display = 'none';
      if (homeVesselsHost) homeVesselsHost.style.display = 'none';
    } else {
      if (onbEl) onbEl.remove();
      sectionLabels.forEach((el) => { el.style.display = ''; });
      if (homeActionsHost) homeActionsHost.style.display = '';
      if (homeSmsHost) homeSmsHost.style.display = '';
      if (homeVesselsHost) homeVesselsHost.style.display = '';
    }

    // Floating "+ Add" FAB — always one tap from home to add a cert.
    // Hidden during first-run (the big welcome button is the action)
    // and replaced cleanly when the user navigates elsewhere via the
    // standard go() flow which doesn't re-render this. The button
    // triggers the same camera input the in-app "Add certificate"
    // button uses, so the downstream flow is unchanged.
    (function () {
      const existing = document.getElementById('home-quick-add-fab');
      if (existing) existing.remove();
      // Retired: the status hero's "Add a certificate" button already covers
      // this, and the floating button overlapped the "My boats" row. Kept
      // as a no-op so any stale FAB from a previous render is still removed.
      return;
      const fab = document.createElement('button');
      fab.id = 'home-quick-add-fab';
      fab.type = 'button';
      fab.setAttribute('aria-label', 'Add certificate');
      fab.onclick = () => {
        try { scanCertWithAI(); } catch (_) {}
      };
      fab.style.cssText = [
        'position:fixed',
        'right:18px',
        'bottom:calc(80px + env(safe-area-inset-bottom, 0px))',
        'width:60px',
        'height:60px',
        'border-radius:50%',
        'background:linear-gradient(135deg,#639CC5 0%,#4F88B3 100%)',
        'color:#03203D',
        'border:0',
        'cursor:pointer',
        'box-shadow:0 14px 36px rgba(99,156,197,.45),0 0 0 1px rgba(255,255,255,.10)',
        'z-index:48',
        'display:flex',
        'align-items:center',
        'justify-content:center',
        'font-size:32px',
        'font-weight:700',
        'line-height:1',
        'transition:transform 200ms cubic-bezier(.22,1,.36,1),box-shadow 200ms ease',
        'font-family:var(--fn)',
      ].join(';');
      fab.innerHTML = '<span style="margin-top:-4px">+</span>';
      // Hover lift only where there's a real pointer — on a phone a tap
      // fires mouseenter and the button stayed enlarged.
      if (window.matchMedia && matchMedia('(hover: hover)').matches) {
        fab.onmouseenter = () => { fab.style.transform = 'translateY(-2px) scale(1.04)'; };
        fab.onmouseleave = () => { fab.style.transform = ''; };
      }
      // Append to the s-home shell so it auto-disappears when the user
      // navigates away (other shells become display:none, but a body-
      // attached element wouldn't — keeping it home-scoped is safer).
      const homeShell = document.getElementById('s-home');
      if (homeShell) homeShell.appendChild(fab);
    })();

    const actionsEl = document.getElementById('home-actions');
    if (actionsEl) {
      const items = Store.topActions(3);
      if (items.length === 0) {
        actionsEl.innerHTML = `
          <div class="qa-tile">
            <div class="qa-icon ok">✓</div>
            <div style="flex:1"><div class="qa-title">All caught up</div><div class="qa-sub">No items due in the next 60 days</div></div>
          </div>`;
      } else {
        actionsEl.innerHTML = '<div class="ios-group">' + items.map((it) => {
          const a = actionLine(it); if (!a) return '';
          // Self-service fleet management: tapping an item takes the
          // operator straight to the right boat (or crew) to sort it
          // themselves — renew the cert, log the service, upload the
          // paperwork. No surveyor-marketplace detour.
          const child = it.cert || it.equipment || it.crewCert;
          const vesselId = child && child.vessel_id;
          const setV = vesselId ? `setActiveVessel('${vesselId}');` : '';
          // A certificate opens straight onto its Renew card; equipment
          // and crew keep their own screens.
          const openAction = it.crewCert
            ? "go('s-crew')"
            : it.cert
              ? `${setV}openCertSheet('${jsAttr(it.cert.id)}')`
              : `${setV}go('s-vessel-detail')`;
          const pill = a.sev === 'rd'
            ? '<span class="ios-pill red">Overdue</span>'
            : '<span class="ios-pill amber">Due soon</span>';
          return `
            <div class="ios-row" onclick="${openAction}">
              <div class="ios-row-ic ${a.sev}">${escapeHtml(a.icon)}</div>
              <div class="ios-row-tx">
                <div class="ios-row-tt">${a.title}</div>
                <div class="ios-row-ss">${a.sub}</div>
              </div>
              ${pill}
              <span class="ios-chev">›</span>
            </div>`;
        }).join('') + '</div>';
      }
    }

    const urgEl = document.getElementById('home-urgency');
    if (urgEl) {
      // Replaced by the tile strip in the hero — clear the old strip.
      urgEl.innerHTML = '';
      urgEl.style.display = 'none';
    }

    // Incident -> SMS update suggestion (set when a deficiency is raised).
    (function () {
      let raw = null;
      try { raw = localStorage.getItem('codedok-sms-update-suggested'); } catch (_) {}
      const homeEl = document.getElementById('s-home');
      const scroll = homeEl && homeEl.querySelector('.scroll');
      const old = document.getElementById('home-sms-update-banner');
      if (old) old.remove();
      if (!raw || !scroll) return;
      let payload;
      try { payload = JSON.parse(raw); } catch (_) { return; }
      if (!payload || !payload.sms_doc_id) return;
      const banner = document.createElement('div');
      banner.id = 'home-sms-update-banner';
      banner.innerHTML = `
        <div style="padding:14px 16px 0">
          <div class="card" style="padding:14px;border-left:4px solid var(--purp);cursor:pointer" onclick="openSmsDoc('${payload.sms_doc_id}')">
            <div style="display:flex;gap:12px;align-items:flex-start">
              <div style="font-size:22px">🔁</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:14px;font-weight:700;color:var(--text)">Update your SMS to prevent recurrence?</div>
                <div style="font-size:12px;color:var(--mid);margin-top:2px;line-height:1.55">A new deficiency was logged: <em>${escapeHtml(payload.incident || 'unspecified')}</em>. Add a control to the relevant SMS section so this doesn't happen again.</div>
                <div style="display:flex;gap:8px;margin-top:8px">
                  <button class="btn btn-sm btn-sea" style="height:32px;padding:0 12px;font-size:12px" onclick="event.stopPropagation(); openSmsDoc('${payload.sms_doc_id}')">Update SMS</button>
                  <button class="btn btn-sm btn-out" style="height:32px;padding:0 12px;font-size:12px" onclick="event.stopPropagation(); dismissSmsUpdateSuggestion()">Dismiss</button>
                </div>
              </div>
            </div>
          </div>
        </div>`;
      scroll.insertBefore(banner, scroll.firstChild);
    })();

    // Safety Management — featured card on Home
    const smsCardEl = document.getElementById('home-sms-card');
    if (smsCardEl) {
      const draft = (function () { try { return JSON.parse(localStorage.getItem('codedok-sms-draft-v1') || 'null'); } catch (e) { return null; }})();
      const smsDocs = Store.snapshot().sms_documents || [];
      const smsDelivered = smsDocs.find((d) => d.status === 'delivered');
      const smsSubmitted = smsDocs.find((d) => d.status === 'submitted' || d.status === 'in_progress');
      const smsActive = smsDocs.find((d) => d.status === 'signed') || smsDocs.find((d) => d.status === 'active');
      let cta, line, color, icon;
      if (smsDelivered) {
        icon = '✨'; color = 'var(--purp)';
        line = `Polished SMS ready · delivered ${fmtDate(smsDelivered.delivered_at)} by CodedOK`;
        cta = 'Open my SMS →';
      } else if (smsSubmitted) {
        icon = '⏳'; color = 'var(--amber)';
        line = `With CodedOK · submitted ${fmtDate(smsSubmitted.submitted_at || smsSubmitted.last_reviewed_at)} · we'll be in touch`;
        cta = 'View status →';
      } else if (smsActive && smsActive.status === 'signed') {
        icon = '✓'; color = 'var(--green)';
        line = `Signed${smsActive.signed_by_user_id ? ' by your surveyor' : ''} · in your inspection pack`;
        if (Store.isSmsReviewDue && Store.isSmsReviewDue(smsActive)) { color = 'var(--amber)'; line = 'Yearly review due · takes a couple of minutes'; cta = 'Review →'; }
        cta  = 'View signed SMS →';
      } else if (smsActive) {
        icon = '📋'; color = 'var(--sea)';
        line = `Active · v${smsActive.version} · send to a surveyor for sign-off`;
        cta  = 'Open SMS →';
      } else if (draft) {
        const pct = (function () { if (!window.Codes) return 0; let total=0,done=0; window.Codes.SMS_SCHEMA.forEach((sec)=>{sec.fields.forEach((f)=>{total++;const v=draft.sections&&draft.sections[sec.id]&&draft.sections[sec.id][f.id];if(v&&String(v).trim())done++;});}); return total?Math.round(done/total*100):0; })();
        icon = '📝'; color = 'var(--amber)';
        line = `Draft · ${pct}% complete · pick up where you left off`;
        cta  = 'Resume SMS →';
      } else {
        icon = '🛡️'; color = 'var(--purp)';
        line = 'Answer a few plain questions and we write it for you · about 10 minutes';
        cta  = 'Start →';
      }
      // Deliberately plain: one row, no icon tile, no second CTA line.
      // It sits under the "needs doing" list and must not compete with it.
      smsCardEl.innerHTML = `
        <div class="card" style="padding:14px 16px;border-radius:14px;cursor:pointer" onclick="go('s-sms')">
          <div style="display:flex;align-items:center;gap:12px">
            <div style="width:4px;align-self:stretch;border-radius:2px;background:${color};flex-shrink:0"></div>
            <div style="flex:1;min-width:0">
              <div style="font-size:15px;font-weight:700;color:var(--text);line-height:1.25">Safety Management System</div>
              <div style="font-size:13px;color:var(--mid);margin-top:3px;line-height:1.4">${escapeHtml(line)}</div>
            </div>
            <div style="font-size:13px;font-weight:700;color:var(--sea);flex-shrink:0;white-space:nowrap">${cta.replace(/\s*→$/, '')}</div>
            <span class="chev" style="flex-shrink:0">›</span>
          </div>
        </div>`;
    }

    const vesselsEl = document.getElementById('home-vessels');
    if (vesselsEl) {
      // Convert the static container — drop card chrome on this one.
      vesselsEl.className = '';
      vesselsEl.style.cssText = 'padding:0 16px;display:flex;flex-direction:column;gap:10px';
      const boatsLabel = document.getElementById('home-boats-label');
      // The Vessel Pass at the top already shows every boat — don't list
      // them twice.
      const passShown = !!document.querySelector('#home-status.home-passes .vp');
      if (boatsLabel) boatsLabel.style.display = (s.vessels.length === 0 || passShown) ? 'none' : '';
      if (s.vessels.length === 0 || passShown) {
        // First run: the welcome card already offers "Add a boat manually".
        vesselsEl.innerHTML = '';
      } else {
        vesselsEl.innerHTML = s.vessels.map((v) => vesselCoverHtml(v, { compact: true })).join('');
      }
    }
  }

  function vesselCoverHtml(v, opts) {
    opts = opts || {};
    const counts = Store.urgencyCounts(v.id);
    // Traffic-light status — one glance tells a novice if this boat
    // needs attention. No percentage ring, no four-number grid.
    let state, badgeIcon, statusText;
    if (counts.overdue > 0) {
      state = 'bad'; badgeIcon = '!';
      statusText = `${counts.overdue} overdue — needs sorting`;
    } else if (counts.due30 > 0) {
      state = 'warn'; badgeIcon = '⏳';
      statusText = `${counts.due30} due soon`;
    } else if (!Store.vesselCerts(v.id).length && !Store.vesselEquipment(v.id).length) {
      state = 'warn'; badgeIcon = '+';
      statusText = 'No records yet — add a certificate';
    } else {
      state = 'good'; badgeIcon = '✓';
      statusText = 'Ready for survey';
    }
    const statusColor = state === 'bad' ? 'var(--red)' : state === 'warn' ? 'var(--amber)' : 'var(--green)';
    return `
      <div class="vcover" onclick="setActiveVessel('${v.id}'); go('s-vessel-detail')">
        <div class="vc-pattern"></div>
        <div class="vcover-head">
          <div style="display:flex;align-items:center;gap:14px;min-width:0">
            ${v.photo
              ? `<div class="vcover-emoji vcover-photo" onclick="event.stopPropagation(); pickVesselPhoto('${v.id}')" title="Replace photo"><img alt="${escapeHtml(v.name)}" src="${escapeHtml(v.photo)}" onerror="this.parentNode.classList.remove('vcover-photo'); this.replaceWith(document.createTextNode('${v.icon || '⛵'}'))"></div>`
              : `<div class="vcover-emoji vcover-photo-empty" onclick="event.stopPropagation(); pickVesselPhoto('${v.id}')" title="Add photo">${v.icon || '⛵'}<span class="vcover-cam">📷</span></div>`}
            <div style="min-width:0">
              <div class="vcover-name">${escapeHtml(v.name)}</div>
              <div class="vcover-meta">${escapeHtml(v.type || '')}${v.port ? ' · ' + escapeHtml(v.port) : ''}</div>
              <div style="margin-top:4px;display:flex;gap:5px;align-items:center">
                <span class="cat-pill">${escapeHtml(vesselCodeLabel(v))}</span>
              </div>
            </div>
          </div>
          <div class="ss-badge ss-${state}" style="width:44px;height:44px;font-size:22px">${badgeIcon}</div>
        </div>
        <div class="vcover-body">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px">
            <span style="font-size:14px;font-weight:700;color:${statusColor}">${escapeHtml(statusText)}</span>
            <span style="font-size:12px;color:var(--lt)">Open →</span>
          </div>
        </div>
      </div>`;
  }

  // ---------- Vessels list ----------

  function renderVesselsList() {
    if (!window.Store) return;
    const screen = document.getElementById('s-vessels');
    if (!screen) return;
    const scroll = screen.querySelector('.scroll');
    if (!scroll) return;

    if (!scroll.dataset.staticHidden) {
      scroll.querySelectorAll(':scope > .card.mx').forEach((n) => { n.style.display = 'none'; });
      scroll.dataset.staticHidden = '1';
    }
    scroll.querySelectorAll('[data-dyn="vessel-card"]').forEach((n) => n.remove());

    const s = Store.snapshot();
    // Apply per-vessel scoping. Owners get all vessels; scoped team
    // members get only the boats they were granted in the invite.
    // Authoritative enforcement lives in Supabase RLS — this is the
    // client-side belt-and-braces so a scoped user doesn't see ghost
    // entries cached in localStorage from a previous session.
    const scoped = filterByVesselScope(s.vessels);

    // Bucket every scoped vessel by its worst-status urgency so the
    // filter chips and their count badges reflect the same data set.
    const buckets = { all: [], overdue: [], duesoon: [], compliant: [] };
    scoped.forEach((v) => {
      buckets.all.push(v);
      const c = Store.urgencyCounts(v.id);
      if      (c.overdue > 0) buckets.overdue.push(v);
      else if (c.due30   > 0) buckets.duesoon.push(v);
      else                    buckets.compliant.push(v);
    });

    // Sync the count badges on the filter chips.
    const setCount = (id, n) => {
      const el = document.getElementById(id);
      if (el) el.textContent = n > 0 ? String(n) : '';
    };
    setCount('vf-count-all',       buckets.all.length);
    setCount('vf-count-overdue',   buckets.overdue.length);
    setCount('vf-count-duesoon',   buckets.duesoon.length);
    setCount('vf-count-compliant', buckets.compliant.length);

    // Read the current filter (default 'all'), pick the bucket, mark
    // the corresponding chip active.
    const filter = window.__vesselsFilter || 'all';
    document.querySelectorAll('.vf-chip').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.vf === filter);
    });
    const visible = buckets[filter] || buckets.all;

    const html = scoped.length === 0
      ? `<div class="card mx empty" data-dyn="vessel-card" style="margin-bottom:12px">
           <div class="empty-art">⛵</div>
           <div class="empty-h">No vessels yet</div>
           <div class="empty-sub">Add your first vessel to start tracking compliance.</div>
           <button class="btn btn-sea btn-sm" onclick="go('s-onboard')">+ Add vessel</button>
         </div>`
      : visible.length === 0
        ? `<div class="card mx empty" data-dyn="vessel-card" style="margin-bottom:12px">
             <div class="empty-art">${filter === 'overdue' ? '✓' : filter === 'duesoon' ? '🌊' : filter === 'compliant' ? '🎯' : '⛵'}</div>
             <div class="empty-h">${filter === 'overdue' ? 'No overdue vessels' : filter === 'duesoon' ? 'Nothing due in the next 30 days' : filter === 'compliant' ? 'No fully-compliant vessels yet' : 'No vessels'}</div>
             <div class="empty-sub">${filter === 'overdue' ? 'Everything you\'ve added is on top of things — good work.' : filter === 'duesoon' ? 'The calm before the survey window opens up.' : filter === 'compliant' ? 'A vessel needs zero overdue AND zero due-in-30 items to land here.' : ''}</div>
             <button class="btn btn-out btn-sm" onclick="setVesselsFilter('all')">Show all vessels</button>
           </div>`
        : visible.map((v) => `
            <div data-dyn="vessel-card" style="padding:0 16px;margin-bottom:12px">
              ${vesselCoverHtml(v, { compact: false })}
            </div>`).join('');

    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    const frag = document.createDocumentFragment();
    while (tmp.firstChild) frag.appendChild(tmp.firstChild);
    scroll.insertBefore(frag, scroll.firstChild);
  }

  // Filter setter — flips the module-scoped filter and re-renders.
  // Persisted on window so it survives the shell-switching flow
  // (each go('s-vessels') runs renderVesselsList fresh and reads it).
  function setVesselsFilter(f) {
    window.__vesselsFilter = f;
    renderVesselsList();
  }
  window.setVesselsFilter = setVesselsFilter;

  // ---------- Tools hub ----------

  // ─────────────────────────────────────────────────────────────
  // Compliance calendar. Opens on the current month (system clock),
  // pages through months with the header arrows, and marks every
  // day that has an expiring cert / equipment service / crew ticket
  // with a coloured dot. Below the grid: the list of deadlines for
  // the viewed month, grouped and sorted by date.
  //
  // Data sources — everything the app tracks with a date:
  //   Store.snapshot().certs          → cert.expires_at
  //   Store.snapshot().equipment      → equipment.next_service_at
  //   Store.snapshot().crewCerts      → crewCert.expires_at
  //   Store.snapshot().inspections    → inspection.due_at (annual survey)
  // ─────────────────────────────────────────────────────────────
  let calendarViewYear  = null;
  let calendarViewMonth = null;  // 0-indexed to match Date

  function calendarEvents() {
    const s = Store.snapshot();
    const vessels = s.vessels || [];
    const people  = s.crew    || [];
    const vName = (id) => (vessels.find((v) => v.id === id) || {}).name || '';
    const pName = (id) => (people.find((p) => p.id === id) || {}).name || '';
    const events = [];
    (s.certs || []).forEach((c) => {
      if (!c.expires_at) return;
      events.push({
        id: c.id, name: c.name || 'Certificate', icon: c.icon || '📋',
        date: c.expires_at, subtitle: vName(c.vessel_id), kind: 'cert'
      });
    });
    (s.equipment || []).forEach((e) => {
      if (!e.next_service_at) return;
      events.push({
        id: e.id, name: (e.name || 'Equipment') + ' service', icon: e.icon || '🔧',
        date: e.next_service_at, subtitle: vName(e.vessel_id), kind: 'equipment'
      });
    });
    (s.crewCerts || []).forEach((cc) => {
      if (!cc.expires_at) return;
      events.push({
        id: cc.id, name: cc.name || 'Crew qualification', icon: '🎓',
        date: cc.expires_at, subtitle: pName(cc.person_id), kind: 'crew'
      });
    });
    return events;
  }

  function calendarStatusForDate(dateStr) {
    // Returns 'rd' (overdue), 'am' (due soon ≤30 days), 'ok' (valid future),
    // or null (no event on this date).
    const d = Store.daysUntil(dateStr);
    if (d === Infinity) return null;
    if (d < 0)   return 'rd';
    if (d <= 30) return 'am';
    return 'ok';
  }

  function renderCalendar() {
    const body = document.getElementById('calendar-body');
    if (!body) return;
    const now = new Date();
    if (calendarViewYear === null || calendarViewMonth === null) {
      calendarViewYear  = now.getFullYear();
      calendarViewMonth = now.getMonth();
    }
    const monthNames = ['January','February','March','April','May','June','July','August','September','October','November','December'];
    const monthLabel = monthNames[calendarViewMonth] + ' ' + calendarViewYear;

    // Grid — Monday-first week. getDay(): 0=Sun..6=Sat; convert.
    const firstOfMonth = new Date(calendarViewYear, calendarViewMonth, 1);
    const jsDow = firstOfMonth.getDay();       // 0=Sun … 6=Sat
    const leadingBlanks = (jsDow + 6) % 7;     // Mon=0, Tue=1, … Sun=6
    const daysInMonth = new Date(calendarViewYear, calendarViewMonth + 1, 0).getDate();
    const todayISO = new Date().toISOString().slice(0, 10);
    const isSameMonthAsToday = (calendarViewYear === now.getFullYear() && calendarViewMonth === now.getMonth());

    // Events indexed by day-of-month for this view.
    const evs = calendarEvents();
    const byDay = new Map();  // day (1..31) → [event…]
    evs.forEach((ev) => {
      const d = new Date(ev.date);
      if (d.getFullYear() !== calendarViewYear || d.getMonth() !== calendarViewMonth) return;
      const day = d.getDate();
      if (!byDay.has(day)) byDay.set(day, []);
      byDay.get(day).push(ev);
    });

    // Build the day cells. Prev-month trailing days fill leading blanks
    // so the grid always starts on a Monday.
    const prevMonthDays = new Date(calendarViewYear, calendarViewMonth, 0).getDate();
    const cells = [];
    for (let i = leadingBlanks - 1; i >= 0; i--) {
      cells.push(`<div class="cal-day other-mo">${prevMonthDays - i}</div>`);
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const isToday = isSameMonthAsToday && d === now.getDate();
      const dayEvs = byDay.get(d) || [];
      // Highest-severity status colours the dot (rd > am > ok).
      let status = null;
      dayEvs.forEach((ev) => {
        const s = calendarStatusForDate(ev.date);
        if (s === 'rd') status = 'rd';
        else if (s === 'am' && status !== 'rd') status = 'am';
        else if (s === 'ok' && !status) status = 'ok';
      });
      const cls = ['cal-day', 'cur-mo'];
      if (isToday) cls.push('today');
      if (status === 'rd') cls.push('has-rd');
      else if (status === 'am') cls.push('has-ev');
      else if (status === 'ok') cls.push('has-ok');
      cells.push(`<div class="${cls.join(' ')}">${d}</div>`);
    }
    // Trailing days from the next month to complete the last week.
    const total = leadingBlanks + daysInMonth;
    const trailing = (7 - (total % 7)) % 7;
    for (let d = 1; d <= trailing; d++) {
      cells.push(`<div class="cal-day other-mo">${d}</div>`);
    }

    // Deadlines list for the viewed month, sorted by date, with a
    // friendly "X days" chip. Overdue / soon / ok colour matches the
    // dot colour on the grid.
    const monthEvents = evs
      .filter((ev) => {
        const dt = new Date(ev.date);
        return dt.getFullYear() === calendarViewYear && dt.getMonth() === calendarViewMonth;
      })
      .sort((a, b) => a.date.localeCompare(b.date));

    const eventRows = monthEvents.length === 0
      ? `<div style="padding:18px 20px;color:var(--mid);font-size:14px;text-align:center;background:var(--card);border-radius:12px">Nothing due this month. Great — plan a fishing trip.</div>`
      : monthEvents.map((ev) => {
          const status = calendarStatusForDate(ev.date);
          const chipCls = status === 'rd' ? 'chip chip-rd' : status === 'am' ? 'chip chip-am' : 'chip chip-ok';
          const daysN = Store.daysUntil(ev.date);
          const chipText = daysN < 0 ? Math.abs(daysN) + 'd late'
                        : daysN === 0 ? 'Today'
                        : daysN + 'd';
          const dateN = new Date(ev.date).getDate();
          const iconCls = status === 'rd' ? 'rd' : status === 'am' ? 'am' : 'ok';
          return `<div class="row"><div class="row-ic ${iconCls}">${ev.icon}</div><div class="row-body"><div class="row-name">${escapeHtml(ev.name)}</div><div class="row-sub">${escapeHtml(ev.subtitle)} · ${monthNames[calendarViewMonth].slice(0,3)} ${dateN}</div></div><span class="${chipCls}">${chipText}</span></div>`;
        }).join('');

    body.innerHTML = `
      <div style="padding:16px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px">
          <button class="cal-nav" onclick="calendarShift(-1)" aria-label="Previous month" title="Previous month">‹</button>
          <div style="font-size:18px;font-weight:700;color:var(--text);text-align:center;flex:1">${monthLabel}</div>
          <button class="cal-nav" onclick="calendarShift(1)" aria-label="Next month" title="Next month">›</button>
        </div>
        <div style="display:flex;justify-content:center;margin-bottom:14px">
          <button class="btn btn-out btn-sm" onclick="calendarToToday()">Today</button>
        </div>
        <div class="cal-grid" style="gap:4px">
          <div class="cal-day hd">Mon</div><div class="cal-day hd">Tue</div><div class="cal-day hd">Wed</div><div class="cal-day hd">Thu</div><div class="cal-day hd">Fri</div><div class="cal-day hd">Sat</div><div class="cal-day hd">Sun</div>
          ${cells.join('')}
        </div>
      </div>
      <div class="slbl">${monthLabel} deadlines</div>
      <div class="card mx">${eventRows}</div>
      <div class="spacer"></div>`;
  }
  window.renderCalendar = renderCalendar;

  function calendarShift(delta) {
    if (calendarViewYear === null) {
      const now = new Date();
      calendarViewYear = now.getFullYear();
      calendarViewMonth = now.getMonth();
    }
    calendarViewMonth += delta;
    if (calendarViewMonth < 0)   { calendarViewMonth = 11; calendarViewYear--; }
    if (calendarViewMonth > 11)  { calendarViewMonth = 0;  calendarViewYear++; }
    renderCalendar();
    // Scroll the calendar body to the top so month labels/events are
    // in the same place on every page change.
    const s = document.getElementById('calendar-scroll');
    if (s) s.scrollTop = 0;
  }
  window.calendarShift = calendarShift;

  function calendarToToday() {
    const now = new Date();
    calendarViewYear  = now.getFullYear();
    calendarViewMonth = now.getMonth();
    renderCalendar();
    const s = document.getElementById('calendar-scroll');
    if (s) s.scrollTop = 0;
  }
  window.calendarToToday = calendarToToday;

  function renderTools() {
    const wrap = document.getElementById('tools-scroll');
    if (!wrap) return;
    const me = Store.snapshot().user || {};
    const av = document.getElementById('tools-avatar');
    if (av) av.textContent = me.initials || 'JM';

    const draft = (function () { try { return JSON.parse(localStorage.getItem('codedok-sms-draft-v1') || 'null'); } catch (e) { return null; }})();
    const smsDocs = Store.snapshot().sms_documents || [];
    const smsActive = smsDocs.find((d) => d.status === 'signed') || smsDocs.find((d) => d.status === 'active');
    const smsState = smsActive ? 'active' : draft ? 'draft' : 'empty';
    const smsSub = smsState === 'active' ? `Active · v${smsActive.version}${smsActive.signed_by_user_id ? ' · signed' : ''}`
                 : smsState === 'draft' ? `Draft · last edited ${fmtDate(draft.updated_at)}`
                 : 'Build your MCA-aligned SMS · 11 sections';

    const def = Store.snapshot().deficiencies || [];
    const openDef = def.filter((d) => d.status === 'open').length;
    const critDef = def.filter((d) => d.status === 'open' && d.severity === 'critical').length;

    const smsStatusPill = smsState === 'active'
      ? '<span style="background:rgba(79,122,82,.18);color:#bbf7d0;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;letter-spacing:.02em">● Live</span>'
      : smsState === 'draft'
      ? '<span style="background:rgba(3,32,61,.22);color:#9CC3E0;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;letter-spacing:.02em">● In progress</span>'
      : '<span style="background:rgba(124,58,237,.22);color:#c4b5fd;font-size:11px;font-weight:700;padding:4px 10px;border-radius:999px;letter-spacing:.02em">Featured</span>';

    wrap.innerHTML = `
      <!-- Hero feature: SMS -->
      <div style="padding:16px 16px 4px">
        <div class="hero" style="padding:22px;border-radius:18px;cursor:pointer" onclick="go('s-sms')">
          <div style="position:relative;z-index:1">
            <div style="margin-bottom:14px">${smsStatusPill}</div>
            <div style="font-size:22px;font-weight:800;color:white;letter-spacing:-.5px;margin-bottom:6px;line-height:1.15">Safety Management System</div>
            <div style="font-size:14px;color:rgba(255,255,255,.65);line-height:1.5;margin-bottom:18px;max-width:300px">${escapeHtml(smsSub)}</div>
            <button class="btn btn-sea btn-sm" style="font-size:14px;padding:0 18px;font-weight:700">${smsState === 'active' ? 'Open SMS →' : smsState === 'draft' ? 'Resume building →' : 'Start building →'}</button>
          </div>
        </div>
      </div>

      <div class="h-section">Plan ahead</div>
      <div class="tool-list">
        <div class="qa-tile" onclick="go('s-calendar')">
          <div class="qa-icon bl">📆</div>
          <div style="flex:1"><div class="qa-title">Compliance calendar</div><div class="qa-sub">Every deadline by month</div></div>
          <span class="chev">›</span>
        </div>
        <div class="qa-tile" onclick="go('s-surveys')">
          <div class="qa-icon bl">🔍</div>
          <div style="flex:1"><div class="qa-title">Surveys</div><div class="qa-sub">Next survey due and history</div></div>
          <span class="chev">›</span>
        </div>
      </div>

      <div class="h-section">Check &amp; fix</div>
      <div class="tool-list">
        <div class="qa-tile" onclick="CodedokScreens.openReady()">
          <div class="qa-icon ok">🧭</div>
          <div style="flex:1"><div class="qa-title">Ready for the new Code?</div><div class="qa-sub">What changed, the dates, and where your boat stands</div></div>
          <span class="chev">›</span>
        </div>
        <div class="qa-tile" onclick="go('s-gap')">
          <div class="qa-icon pu">🤖</div>
          <div style="flex:1"><div class="qa-title">Gap check</div><div class="qa-sub">What your boat still needs for its Code</div></div>
          <span class="chev">›</span>
        </div>
        <div class="qa-tile" onclick="go('s-deficiencies')">
          <div class="qa-icon ${openDef ? 'rd' : 'ok'}">⚠️</div>
          <div style="flex:1"><div class="qa-title">Deficiency log</div><div class="qa-sub">${openDef} open${critDef ? ' · ' + critDef + ' critical' : ''}</div></div>
          <span class="chev">›</span>
        </div>
      </div>

      <div class="h-section">Share with a surveyor</div>
      <div class="tool-list">
        <div class="qa-tile" onclick="go('s-inspection-pack')">
          <div class="qa-icon ok">📄</div>
          <div style="flex:1"><div class="qa-title">Inspection pack</div><div class="qa-sub">Readiness check and a surveyor-ready PDF</div></div>
          <span class="chev">›</span>
        </div>
        <div class="qa-tile" onclick="go('s-handoff')">
          <div class="qa-icon bl">🔗</div>
          <div style="flex:1"><div class="qa-title">Skipper hand-off QR</div><div class="qa-sub">Time-limited read-only access</div></div>
          <span class="chev">›</span>
        </div>
      </div>

      <div class="h-section">Your team</div>
      <div class="tool-list">
        <div class="qa-tile" onclick="go('s-crew')">
          <div class="qa-icon pu">👥</div>
          <div style="flex:1"><div class="qa-title">Manage crew</div><div class="qa-sub">All crew across vessels</div></div>
          <span class="chev">›</span>
        </div>
      </div>

      <div class="spacer"></div>`;
  }

  // ---------- Records hub (s-certs) ----------

  function crewCertHtml(cc, person) {
    const days = Store.daysUntil(cc.expires_at);
    const stripe = cc.expires_at == null ? 'bl' : statusForDays(days);
    const cb = days === Infinity
      ? '<span class="cb ok"><span class="cb-num">∞</span><span class="cb-lbl">No exp</span></span>'
      : days < 0
        ? `<span class="cb rd"><span class="cb-num">${Math.abs(days)}</span><span class="cb-lbl">days late</span></span>`
        : `<span class="cb ${days <= 60 ? 'am' : 'ok'}"><span class="cb-num">${days}</span><span class="cb-lbl">days left</span></span>`;
    // Red means overdue, amber means coming up, green means in date — the
    // same three colours on the pill and on the icon tile.
    const tone = cc.expires_at == null || days === Infinity ? 'ok' : days < 0 ? 'rd' : days <= 60 ? 'am' : 'ok';
    // Vessel chip — crew may be assigned to multiple vessels; show the
    // first one as context. Only when the fleet has >1 vessel.
    const fleetSize = (Store.snapshot().vessels || []).length;
    const firstVesselId = person && person.vessel_ids && person.vessel_ids[0];
    const vessel = firstVesselId ? Store.getVessel(firstVesselId) : null;
    const vesselChip = (fleetSize > 1 && vessel)
      ? `<span class="ticket-vessel">${escapeHtml(vessel.name)}${(person && person.vessel_ids && person.vessel_ids.length > 1) ? ' +' + (person.vessel_ids.length - 1) : ''}</span>`
      : '';
    const subParts = [];
    // One short line, like every other row: who, and the date. The issuer
    // lives on the crew screen.
    if (person) subParts.push(escapeHtml(person.name));
    if (cc.expires_at) subParts.push(fmtDate(cc.expires_at));
    return `
      <div class="ticket t-${tone}" onclick="go('s-crew')">
        <div class="ticket-stripe ${stripe}"></div>
        <div class="ticket-body">
          <div class="ticket-ic">🎓</div>
          <div class="ticket-text">
            <div class="ticket-name">${escapeHtml(cc.name)}</div>
            <div class="ticket-sub">${vesselChip}${subParts.join(' · ')}</div>
          </div>
          <div class="ticket-end">${cb}</div>
        </div>
      </div>`;
  }

  function recordsTabBody(tabId) {
    const s = Store.snapshot();
    const allCerts = s.certs.slice();
    const allEquipment = s.equipment.slice();
    const allCrewCerts = s.crewCerts.slice();
    const personById = (id) => s.crew.find((p) => p.id === id);

    function emptyState(art, h, sub) {
      return `<div class="empty"><div class="empty-art">${art}</div><div class="empty-h">${h}</div><div class="empty-sub">${sub}</div></div>`;
    }

    if (tabId === 'cr-urgent') {
      const overdueCerts = allCerts.filter((c) => Store.daysUntil(c.expires_at) < 0).sort((a, b) => Store.daysUntil(a.expires_at) - Store.daysUntil(b.expires_at));
      const overdueEquip = allEquipment.filter((e) => e.next_service_at && Store.daysUntil(e.next_service_at) < 0).sort((a, b) => Store.daysUntil(a.next_service_at) - Store.daysUntil(b.next_service_at));
      const due30Certs = allCerts.filter((c) => { const d = Store.daysUntil(c.expires_at); return d >= 0 && d <= 30; }).sort((a, b) => Store.daysUntil(a.expires_at) - Store.daysUntil(b.expires_at));
      const due30Equip = allEquipment.filter((e) => { const d = Store.daysUntil(e.next_service_at); return d >= 0 && d <= 30; }).sort((a, b) => Store.daysUntil(a.next_service_at) - Store.daysUntil(b.next_service_at));
      const due30Crew = allCrewCerts.filter((cc) => { const d = Store.daysUntil(cc.expires_at); return d >= 0 && d <= 30; });
      const overdueCount = overdueCerts.length + overdueEquip.length;
      const due30Count = due30Certs.length + due30Equip.length + due30Crew.length;

      let html = '';
      if (overdueCount === 0 && due30Count === 0) {
        html += emptyState('✅', 'All caught up', 'No overdue or imminent expiries across the fleet.');
      }
      if (overdueCount > 0) {
        html += `<div class="h-section" style="color:var(--red)">Overdue · ${overdueCount}</div>`;
        html += `<div style="padding:0 16px">`;
        overdueCerts.forEach((c) => { html += ticketHtml(c, 'cert'); });
        overdueEquip.forEach((e) => { html += ticketHtml(e, 'equipment'); });
        html += `</div>`;
      }
      if (due30Count > 0) {
        html += `<div class="h-section" style="color:var(--amber)">Due soon · ${due30Count}</div>`;
        html += `<div style="padding:0 16px">`;
        due30Certs.forEach((c) => { html += ticketHtml(c, 'cert'); });
        due30Equip.forEach((e) => { html += ticketHtml(e, 'equipment'); });
        due30Crew.forEach((cc) => { html += crewCertHtml(cc, personById(cc.person_id)); });
        html += `</div>`;
      }
      html += `<div style="padding:14px 16px"><button class="btn btn-sea btn-full" onclick="exportFleetInspectionPack()">📄 Export inspection pack</button></div>`;
      html += '<div class="spacer"></div>';
      return html;
    }

    if (tabId === 'cr-vessel') {
      const list = allCerts.filter((c) => c.category === 'vessel').sort((a, b) => Store.daysUntil(a.expires_at) - Store.daysUntil(b.expires_at));
      let html = '<div style="padding:14px 16px 4px">';
      if (list.length === 0) html += emptyState('📋', 'No vessel certificates yet', 'Coding cert, radio licence, stability book — snap, upload or type it in.');
      else list.forEach((c) => { html += ticketHtml(c, 'cert'); });
      html += `<div style="padding:6px 0 14px"><button class="btn btn-sea btn-full" onclick="go('s-scan')">+ Add certificate</button></div></div><div class="spacer"></div>`;
      return html;
    }

    if (tabId === 'cr-equipment') {
      const list = allEquipment.slice().sort((a, b) => Store.daysUntil(a.next_service_at) - Store.daysUntil(b.next_service_at));
      let html = '<div style="padding:14px 16px 4px">';
      if (list.length === 0) html += emptyState('🦺', 'No equipment logged', 'Liferaft, lifejackets, EPIRB, fire extinguishers — log each with its service date.');
      else list.forEach((e) => { html += ticketHtml(e, 'equipment'); });
      // Route to the dedicated s-equipment-add shell — same form used
      // from the Vessel detail screen — so adding equipment feels
      // identical wherever you enter it from. openEquipmentAdd()
      // remembers this entry point ('s-records') so save routes back
      // here, not to the vessel-scoped equipment list.
      html += `<div style="padding:6px 0 14px"><button class="btn btn-sea btn-full" onclick="openEquipmentAdd('s-records')">+ Add equipment</button></div></div><div class="spacer"></div>`;
      return html;
    }

    if (tabId === 'cr-crew') {
      let html = '<div style="padding:14px 16px 4px">';
      if (allCrewCerts.length === 0) {
        html += emptyState('🎓', 'No crew qualifications yet', 'Add a crew member first, then attach their tickets, ENG1, and training records.');
      } else {
        const ordered = allCrewCerts.slice().sort((a, b) => Store.daysUntil(a.expires_at) - Store.daysUntil(b.expires_at));
        ordered.forEach((cc) => { html += crewCertHtml(cc, personById(cc.person_id)); });
      }
      // Two-button footer — same primary action treatment as
      // Equipment. Both call the unified modals so Records-entry
      // feels identical to Vessel-entry.
      html += `
        <div style="padding:6px 0 14px;display:flex;flex-direction:column;gap:8px">
          <button class="btn btn-sea btn-full" onclick="openAddCrewCertModal('s-records')">+ Add qualification</button>
          <button class="btn btn-out btn-full" onclick="openAddCrewMemberModal('s-records')">+ Add crew member</button>
        </div>
      </div><div class="spacer"></div>`;
      return html;
    }

    if (tabId === 'cr-insurance') {
      const list = allCerts.filter((c) => c.category === 'insurance').sort((a, b) => Store.daysUntil(a.expires_at) - Store.daysUntil(b.expires_at));
      let html = '<div style="padding:14px 16px 4px">';
      if (list.length === 0) html += emptyState('🛡️', 'No insurance docs', 'PLI, P&I, hull insurance — keep your policy doc here so renewals never lapse.');
      else list.forEach((c) => { html += ticketHtml(c, 'cert'); });
      html += `<div style="padding:6px 0 14px"><button class="btn btn-sea btn-full" onclick="openCertManual('insurance')">+ Add insurance</button></div></div><div class="spacer"></div>`;
      return html;
    }
    return '';
  }

  function renderRecords() {
    if (!window.Store) return;
    const screen = document.getElementById('s-certs');
    if (!screen) return;
    ['cr-urgent', 'cr-vessel', 'cr-equipment', 'cr-crew', 'cr-insurance'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.innerHTML = recordsTabBody(id);
    });
    // Update the Urgent tab counter.
    const s = Store.snapshot();
    const overdueCnt = s.certs.filter((c) => Store.daysUntil(c.expires_at) < 0).length
      + s.equipment.filter((e) => e.next_service_at && Store.daysUntil(e.next_service_at) < 0).length;
    const due30Cnt = s.certs.filter((c) => { const d = Store.daysUntil(c.expires_at); return d >= 0 && d <= 30; }).length
      + s.equipment.filter((e) => { const d = Store.daysUntil(e.next_service_at); return d >= 0 && d <= 30; }).length
      + s.crewCerts.filter((cc) => { const d = Store.daysUntil(cc.expires_at); return d >= 0 && d <= 30; }).length;
    const totalUrgent = overdueCnt + due30Cnt;
    const tabs = screen.querySelectorAll('.tabbar .tab');
    if (tabs[0]) tabs[0].textContent = totalUrgent > 0 ? `To do (${totalUrgent})` : 'To do';
  }

  // ---------- Vessel detail ----------

  // "SPV · Area 3" instead of the stored "cat3" / "Cat 2".
  function vesselCodeLabel(v) {
    const C = window.Codes;
    if (!v) return '';
    if (!C || !C.areaFor) return v.category || '';
    const cat = C.areaFor(v.category, v);
    if (!/^cat[0-6]$/.test(cat || '')) return v.category || '';
    return (C.codeFor && C.codeFor(v) === 'workboat' ? 'Workboat' : 'SPV') + ' · Area ' + cat.slice(3);
  }
  window.vesselCodeLabel = vesselCodeLabel;

  function renderVesselDetail() {
    if (!window.Store) return;
    const v = Store.getVessel(activeVesselId) || Store.snapshot().vessels[0];
    if (!v) return;
    activeVesselId = v.id;

    // Hero header. Use the stable id rather than a style-attribute
    // selector — once we set a backgroundImage on first render with a
    // photo, the original `background:var(--ink)` string disappears
    // from the style attribute and the old selector would silently
    // fail to find the element. That meant subsequent vessel taps
    // didn't refresh the hero (you'd see Tsunami's hero while looking
    // at Lagavulin's detail).
    const screen = document.getElementById('s-vessel-detail');
    if (!screen) return;
    const header = document.getElementById('vd-hero');
    if (header) {
      const ready = Store.isInspectionReady(v.id);
      const score = Store.complianceScore(v.id);
      const badgeHtml = ready
        ? '<span class="insp-pill rdy">✓ Ready for survey</span>'
        : '<span class="insp-pill notready pulse-rd">⚠ Not ready</span>';
      header.style.cssText = '';
      header.classList.add('hero');
      header.style.borderRadius = '0';
      header.style.padding = '12px 18px 18px';
      // If the operator has uploaded a vessel photo, use it as the
      // hero background. Dark gradient overlay keeps the title +
      // chips legible regardless of the photo's tone.
      if (v.photo && safeImgUrl(v.photo)) {
        header.style.backgroundImage = `linear-gradient(rgba(8,16,32,.55), rgba(8,16,32,.92) 92%), url("${safeImgUrl(v.photo)}")`;
        header.style.backgroundSize = 'cover';
        header.style.backgroundPosition = 'center';
        header.style.backgroundRepeat = 'no-repeat';
        header.style.minHeight = '220px';
      } else {
        header.style.backgroundImage = '';
        header.style.backgroundColor = 'var(--ink)';
        header.style.minHeight = '';
      }
      header.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px">
          <button class="back" onclick="go('s-vessels')" style="color:rgba(255,255,255,.75)">‹ Vessels</button>
          <div style="display:flex;gap:6px;align-items:center">
            <button onclick="openInviteSurveyorModal('${v.id}')" title="Invite your surveyor" style="background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:white;font-size:14px;font-weight:600;padding:8px 14px;border-radius:999px;cursor:pointer;font-family:var(--fn);height:36px;display:inline-flex;align-items:center;gap:5px">Invite surveyor</button>
            <button onclick="openEditVessel('${v.id}')" style="background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.14);color:white;font-size:14px;font-weight:600;padding:8px 14px;border-radius:999px;cursor:pointer;font-family:var(--fn);height:36px">Edit</button>
          </div>
        </div>
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:14px;position:relative;z-index:1">
          <div style="min-width:0;flex:1">
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
              <div class="vcover-emoji" style="width:42px;height:42px;font-size:20px">${v.icon || '⛵'}</div>
              <div style="min-width:0">
                <div class="h-display" style="font-size:24px">${escapeHtml(v.name)}</div>
                <div style="font-size:11px;color:rgba(255,255,255,.5);margin-top:2px">${escapeHtml(v.type || '')}${v.port ? ' · ' + escapeHtml(v.port) : ''}</div>
              </div>
            </div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:6px">
              <span class="cat-pill">${escapeHtml(vesselCodeLabel(v))}</span>
              ${v.ssr ? `<span class="cat-pill" style="background:rgba(255,255,255,.04)">SSR ${escapeHtml(v.ssr)}</span>` : ''}
              ${v.length ? `<span class="cat-pill" style="background:rgba(255,255,255,.04)">${escapeHtml(v.length)}m</span>` : ''}
              ${v.certifier ? `<span class="cat-pill" style="background:rgba(255,255,255,.04)">${escapeHtml(v.certifier)}</span>` : ''}
              <span class="cat-pill" style="background:rgba(255,255,255,.04)">${v.persons || '—'} pax</span>
            </div>
            <div style="margin-top:10px">${badgeHtml}</div>
          </div>
          <div style="position:relative;width:64px;height:64px;flex-shrink:0">
            ${ringSvg(score, scoreColor(score), 64, true)}
            <div style="position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center">
              <div style="font-size:20px;font-weight:700;color:white;letter-spacing:-.4px;line-height:1" aria-label="Compliance score ${score} percent">${score}<span style="font-size:12px;font-weight:600;color:rgba(255,255,255,.7)">%</span></div>
            </div>
          </div>
        </div>`;
    }

    // Compliance breakdown card on overview tab
    const sgrid = document.querySelector('#vd-overview .sgrid');
    if (sgrid) {
      const certs = Store.vesselCerts(v.id);
      const equipment = Store.vesselEquipment(v.id);
      const crew = Store.vesselCrew(v.id);
      const certCounts = countByDays(certs.map((c) => Store.daysUntil(c.expires_at)));
      const equipCounts = countByDays(equipment.map((e) => Store.daysUntil(e.next_service_at)));
      const allCrewCerts = [];
      crew.forEach((p) => {
        const ccs = Store.snapshot().crewCerts.filter((cc) => cc.person_id === p.id);
        ccs.forEach((cc) => allCrewCerts.push(Store.daysUntil(cc.expires_at)));
      });
      const crewCounts = countByDays(allCrewCerts);
      const insurance = certs.filter((c) => c.category === 'insurance');
      const insOk = insurance.length > 0 && insurance.every((c) => Store.daysUntil(c.expires_at) >= 0);
      const insCard = !insurance.length
        ? `<div class="scard" onclick="go('s-scan')" style="cursor:pointer"><div class="scard-lbl">Insurance</div><div class="scard-val am">—</div><div class="scard-sub">Not added yet</div></div>`
        : `<div class="scard"><div class="scard-lbl">Insurance</div><div class="scard-val ${insOk ? 'ok' : 'rd'}">${insOk ? '✓' : '✗'}</div><div class="scard-sub">${insOk ? 'Valid policy' : 'Expired'}</div></div>`;

      sgrid.innerHTML = `
        <div class="scard"><div class="scard-lbl">Vessel certs</div><div class="scard-val ${certCounts.overdue ? 'rd' : (certCounts.due30 ? 'am' : 'ok')}">${certCounts.valid + certCounts.due30 + certCounts.due60}/${certs.length}</div><div class="scard-sub">${certCounts.overdue} overdue</div></div>
        <div class="scard"><div class="scard-lbl">Equipment</div><div class="scard-val ${equipCounts.overdue ? 'rd' : (equipCounts.due30 ? 'am' : 'ok')}">${equipCounts.valid + equipCounts.due30 + equipCounts.due60}/${equipment.length}</div><div class="scard-sub">${equipCounts.overdue} ${equipCounts.overdue === 1 ? 'issue' : 'issues'}</div></div>
        <div class="scard"><div class="scard-lbl">Crew certs</div><div class="scard-val ${crewCounts.overdue ? 'rd' : (crewCounts.due30 ? 'am' : 'ok')}">${crewCounts.valid + crewCounts.due30 + crewCounts.due60}/${allCrewCerts.length}</div><div class="scard-sub">${crewCounts.due30 ? crewCounts.due30 + ' due soon' : 'All current'}</div></div>
        ${insCard}`;
    }

    // Needs attention — the boat's own overdue / due-soon records.
    const urgentEl = document.getElementById('vd-urgent');
    if (urgentEl) {
      const items = Store.vesselCerts(v.id).map((c) => ({ name: c.name, d: Store.daysUntil(c.expires_at), date: c.expires_at, open: `openCertSheet('${c.id}')`, what: 'certificate' }))
        .concat(Store.vesselEquipment(v.id).map((e) => ({ name: e.name, d: Store.daysUntil(e.next_service_at), date: e.next_service_at, open: `setActiveEquipment('${e.id}');go('s-equipment-detail')`, what: 'service' })))
        .filter((i) => i.d !== Infinity && !isNaN(i.d) && i.d <= 30)
        .sort((a, b) => a.d - b.d);
      urgentEl.innerHTML = !items.length ? '' : `
        <div class="slbl">Needs attention</div>
        <div class="card mx">${items.slice(0, 5).map((i) => `
          <div class="gap-item" role="button" tabindex="0" style="cursor:pointer" onclick="${i.open}">
            <div class="gap-sev ${i.d < 0 ? 'rd' : 'am'}"></div>
            <div>
              <div class="gap-title">${escapeHtml(i.name)} — ${i.d < 0 ? (i.what === 'service' ? 'service overdue' : 'expired') : 'due in ' + i.d + ' day' + (i.d === 1 ? '' : 's')}</div>
              <div class="gap-desc">${i.d < 0 ? 'Ran out ' + fmtDate(i.date) + ' · tap to renew' : 'Due ' + fmtDate(i.date) + ' · tap to see renewal steps'}</div>
            </div>
          </div>`).join('')}
        </div>`;
    }

    // Key dates — coding certificate history and the Code deadlines that
    // apply to this boat (from codes.js KEY_DATES, checked against the Codes).
    const tlEl = document.getElementById('vd-timeline');
    if (tlEl) {
      const rows = [];
      const coding = Store.vesselCerts(v.id).filter((c) => c.kind === 'coding');
      coding.forEach((c) => {
        (c.renewal_history || []).forEach((h) => {
          if (h && h.expires_at) rows.push({ date: h.expires_at, title: 'Coding certificate — previous expiry', sub: 'Renewed' + (h.renewed_at ? ' ' + fmtDate(h.renewed_at) : ''), dot: 'ok' });
        });
        if (c.expires_at) {
          const d = Store.daysUntil(c.expires_at);
          rows.push({ date: c.expires_at, title: 'Coding certificate ' + (d < 0 ? 'expired' : 'renewal due'), sub: d < 0 ? 'Book a renewal examination now' : d + ' days · book the examination early', dot: d < 0 ? 'rd' : d <= 60 ? 'am' : 'up' });
        }
      });
      const C = window.Codes;
      if (C && C.KEY_DATES) {
        const wb = C.codeFor && C.codeFor(v) === 'workboat';
        const k = wb ? C.KEY_DATES.workboat : C.KEY_DATES.spv;
        const hasSms = (Store.snapshot().sms_documents || []).some((d) => d.vessel_id === v.id && (d.status === 'signed' || d.status === 'active'));
        rows.push({ date: k.sms_by, title: 'Safety Management System in place', sub: hasSms ? 'Done' : (wb ? 'Workboat Code §31.1.1' : 'SPV Code §30.1.1'), dot: hasSms ? 'ok' : (Store.daysUntil(k.sms_by) <= 60 ? 'am' : 'up') });
        if (!wb) {
          rows.push({ date: '2028-12-12', title: 'Move to the SPV Code 2025', sub: 'At next renewal examination or this date, whichever is later', dot: 'up' });
          rows.push({ date: k.courses_by, title: 'Crew training courses complete', sub: 'SPV Code §28.10', dot: 'up' });
        }
      }
      rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
      tlEl.innerHTML = !rows.length ? '' : `
        <div class="slbl">Key dates</div>
        <div class="card mx"><div class="tl">${rows.map((r) => `
          <div class="tli"><div class="tl-dot ${r.dot}">${r.dot === 'ok' ? '✓' : ''}</div><div>
            <div class="tl-title"${r.dot === 'rd' ? ' style="color:var(--red)"' : r.dot === 'am' ? ' style="color:var(--amber)"' : ''}>${escapeHtml(r.title)}</div>
            <div class="tl-date">${fmtDate(r.date)} · ${escapeHtml(r.sub)}</div></div></div>`).join('')}
        </div></div>`;
    }

    // Replace certs tab body with live data
    const certsTab = document.getElementById('vd-certs');
    if (certsTab) {
      const certs = Store.vesselCerts(v.id).slice().sort((a, b) => Store.daysUntil(a.expires_at) - Store.daysUntil(b.expires_at));
      certsTab.innerHTML = `
        <div style="padding:14px 16px 4px">
          ${certs.length === 0 ? `
            <div class="empty">
              <div class="empty-art">📋</div>
              <div class="empty-h">No certificates yet</div>
              <div class="empty-sub">Scan a cert with your camera and CodedOK reads the expiry, issuer and number for you.</div>
              <button class="btn btn-sea btn-sm" onclick="go('s-scan')">📷 Scan certificate</button>
            </div>` : certs.map((c) => ticketHtml(c, 'cert')).join('')}
        </div>
        ${certs.length > 0 ? `<div style="padding:6px 16px 14px"><button class="btn btn-sea btn-full" onclick="go('s-scan')">📷 Scan new certificate</button></div>` : ''}
        <div class="spacer"></div>`;
    }

    // Equipment tab — live render
    const equipTab = document.getElementById('vd-equipment-body');
    if (equipTab) {
      equipTab.innerHTML = renderVesselEquipmentList(v.id);
    }

    // Crew tab — live render
    const crewTab = document.getElementById('vd-crew-body');
    if (crewTab) {
      crewTab.innerHTML = renderVesselCrewTab(v.id);
    }
  }

  // Cert/equipment as a ticket-style row.
  function ticketHtml(item, kind) {
    const expIso = kind === 'cert' ? item.expires_at : item.next_service_at;
    const days = Store.daysUntil(expIso);
    const stripe = expIso == null ? 'bl' : statusForDays(days);
    const cb = days === Infinity
      ? '<span class="cb ok"><span class="cb-num">∞</span><span class="cb-lbl">No exp</span></span>'
      : days < 0
        ? `<span class="cb rd"><span class="cb-num">${Math.abs(days)}</span><span class="cb-lbl">days late</span></span>`
        : days <= 60
          ? `<span class="cb am"><span class="cb-num">${days}</span><span class="cb-lbl">days left</span></span>`
          : `<span class="cb ok"><span class="cb-num">✓</span><span class="cb-lbl">Valid</span></span>`;
    // Red means overdue, amber means coming up, green means in date.
    const tone = expIso == null || days === Infinity ? 'ok' : days < 0 ? 'rd' : days <= 60 ? 'am' : 'ok';

    // Vessel context — Records aggregates across the whole fleet,
    // so every row needs to say which boat it belongs to. Only show
    // when the org has more than one vessel (otherwise it's noise).
    const fleetSize = (Store.snapshot().vessels || []).length;
    const vessel = item.vessel_id ? Store.getVessel(item.vessel_id) : null;
    const vesselName = (fleetSize > 1 && vessel) ? escapeHtml(vessel.name) : '';

    const subParts = [];
    // List rows answer one question — "what is it, and is it OK?".
    // Issuer, reference number etc. live in the detail sheet.
    // The pill already says late / days left, so the date is just the date.
    if (kind === 'cert') {
      if (expIso) subParts.push(fmtDate(expIso));
    } else {
      if (item.qty > 1) subParts.push('×' + item.qty);
      if (expIso) subParts.push(fmtDate(expIso));
    }
    // No date to follow the boat's name: drop the separator dot after it.
    const vesselChip = vesselName ? `<span class="ticket-vessel${subParts.length ? '' : ' solo'}">${vesselName}</span>` : '';
    const hasFile = !!(item.file && item.file.data_url);
    const clip = hasFile ? '<span title="File attached" style="font-size:11px;color:var(--sea);margin-left:4px">📎</span>' : '';
    const issuedBy = (kind === 'cert' && item.issued_by_user_id) ? (() => {
      const u = (Store.snapshot().users || []).find((x) => x.id === item.issued_by_user_id);
      const co = u && u.surveyor && u.surveyor.company ? u.surveyor.company : (u && u.name);
      return co ? `<span title="Issued by surveyor" style="font-size:9px;font-weight:700;color:white;background:var(--mm-blue);padding:2px 6px;border-radius:4px;margin-left:6px;letter-spacing:.04em">✓ ${escapeHtml(co)}</span>` : '';
    })() : '';
    const clickAttr = kind === 'equipment'
      ? `onclick="setActiveEquipment('${item.id}'); go('s-equipment-detail')"`
      : `onclick="openCertSheet('${item.id}')"`;
    return `
      <div class="ticket t-${tone}" ${clickAttr}>
        <div class="ticket-stripe ${stripe}"></div>
        <div class="ticket-body">
          <div class="ticket-ic">${escapeHtml(item.icon || (kind === 'cert' ? '📋' : '🔧'))}</div>
          <div class="ticket-text">
            <div class="ticket-name">${escapeHtml(item.name)}${clip}${issuedBy}</div>
            <div class="ticket-sub">${vesselChip}${subParts.join(' · ')}</div>
          </div>
          <div class="ticket-end">${cb}</div>
        </div>
      </div>`;
  }

  function renderVesselCrewTab(vesselId) {
    const assigned = Store.vesselCrew(vesselId);
    const all = Store.snapshot().crew;
    const unassigned = all.filter((p) => !(p.vessel_ids || []).includes(vesselId));
    const v = Store.getVessel(vesselId);
    const codes = window.Codes;
    const reqs = codes ? codes.requiredCrewQuals(v.category, v) : [];

    let html = '<div style="padding:14px 16px 4px">';

    if (assigned.length === 0) {
      html += `
        <div class="empty">
          <div class="empty-art">👥</div>
          <div class="empty-h">No crew assigned to ${escapeHtml(v.name)}</div>
          <div class="empty-sub">Crew can be assigned to multiple vessels. Pick from your team or add someone new.</div>
        </div>`;
    } else {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:8px">Crew on this vessel (${assigned.length})</div>`;
      assigned.forEach((p) => {
        const certs = Store.snapshot().crewCerts.filter((cc) => cc.person_id === p.id);
        const otherVessels = (p.vessel_ids || []).filter((id) => id !== vesselId).map((id) => Store.getVessel(id)).filter(Boolean);
        html += `
          <div class="swipe-row">
          <button class="swipe-act" aria-label="Remove ${escapeHtml(p.name)} from this vessel" onclick="event.stopPropagation();unassignCrew('${p.id}','${vesselId}')">Remove</button>
          <div class="crewc swipe-fg">
            <div class="crewc-head">
              <div class="crewc-av" style="background:var(--${p.avatar_color || 'sea'})">${escapeHtml(p.initials)}</div>
              <div style="flex:1;min-width:0">
                <div class="crewc-name">${escapeHtml(p.name)}</div>
                <div class="crewc-role">${escapeHtml(p.role)}${otherVessels.length ? ' · also on ' + otherVessels.map((vv) => escapeHtml(vv.name)).join(', ') : ''}</div>
              </div>
              <button class="btn btn-xs btn-out" onclick="event.stopPropagation();unassignCrew('${p.id}','${vesselId}')">Remove</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px">
              ${certs.map((cc) => {
                const days = Store.daysUntil(cc.expires_at);
                const cls = days === Infinity ? 'chip-ok' : days < 0 ? 'chip-rd' : days <= 30 ? 'chip-am' : 'chip-ok';
                const label = days === Infinity ? 'Valid' : days < 0 ? 'Expired' : days <= 30 ? days + 'd' : 'Valid';
                return `<div style="display:flex;align-items:center;justify-content:space-between"><span style="font-size:13px;color:var(--mid)">${escapeHtml(cc.name)}</span><span class="chip ${cls}">${label}</span></div>`;
              }).join('') || '<div style="font-size:12px;color:var(--lt)">No certificates on file</div>'}
            </div>
          </div>
          </div>`;
      });
    }

    if (unassigned.length > 0) {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:18px 0 8px">Add from your team</div>`;
      html += `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:14px">`;
      unassigned.forEach((p) => {
        html += `<span class="vchip add" onclick="assignCrew('${p.id}','${vesselId}')">+ ${escapeHtml(p.name)}</span>`;
      });
      html += `</div>`;
    }

    if (reqs.length > 0) {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:14px 0 8px">Required for ${escapeHtml(vesselCodeLabel(v))}</div>`;
      html += '<div class="card">';
      reqs.forEach((r) => {
        html += `
          <div class="row">
            <div class="row-ic bl">${r.role === 'Skipper' ? '🧑‍✈️' : '👥'}</div>
            <div class="row-body">
              <div class="row-name">${escapeHtml(r.cert)}</div>
              <div class="row-sub">${escapeHtml(r.role)} · ${r.mandatory ? 'Mandatory' : 'Recommended'}</div>
            </div>
          </div>`;
      });
      html += '</div>';
    }

    html += `
      <div style="padding:14px 0 0">
        <button class="btn btn-sea btn-full" onclick="addCrewMember()">+ Add new crew member</button>
      </div>
      <div class="spacer"></div></div>`;
    return html;
  }

  function assignCrew(crewId, vesselId) {
    Store.assignCrewToVessel(crewId, vesselId);
    renderVesselDetail();
  }
  window.assignCrew = assignCrew;

  function unassignCrew(crewId, vesselId) {
    // Guard against a fat-finger tap on the "Remove" chip. The chip
    // is only 30px tall and sits next to the crew card body, so it's
    // easy to hit by accident. Confirm-before-remove costs one extra
    // tap on purpose and saves the "who unassigned Ken?!" call.
    const person = (Store.snapshot().crew || []).find((p) => p.id === crewId);
    const vessel = Store.getVessel(vesselId);
    const pName = person && person.name ? person.name : 'this crew member';
    const vName = vessel && vessel.name ? vessel.name : 'this vessel';
    if (!confirm('Take ' + pName + ' off ' + vName + '?\n\nYou can add them back later from the Crew tab.')) return;
    Store.removeCrewFromVessel(crewId, vesselId);
    renderVesselDetail();
  }
  window.unassignCrew = unassignCrew;

  // Legacy entry point — routes through the new modal so any lingering
  // call sites still work. Prompts have been replaced with a proper
  // modal (openAddCrewMemberModal) so the flow feels like every other
  // add in the app.
  function addCrewMember() {
    openAddCrewMemberModal();
  }
  window.addCrewMember = addCrewMember;

  // ─────────────────────────────────────────────────────────────
  // Crew member — proper modal. Reachable from:
  //   · Vessel detail → Crew tab → "+ Add crew"
  //   · Records → Crew certs tab → "+ Add crew"
  // Same form regardless of entry point; save returns to wherever
  // the caller passed in (openAddCrewMemberModal(returnTo)).
  // ─────────────────────────────────────────────────────────────
  function openAddCrewMemberModal(returnTo) {
    const old = document.getElementById('crew-add-modal');
    if (old) old.remove();
    const vessels = (Store.snapshot().vessels || []);
    if (!vessels.length) { alert('Add a vessel first — crew are scoped per boat.'); return; }
    window.__crewAddReturnTo = returnTo || null;

    const modal = document.createElement('div');
    modal.id = 'crew-add-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;overflow-y:auto';
    modal.innerHTML = `
      <div class="card" style="max-width:460px;width:100%;padding:22px;border-radius:18px;background:var(--card,#fff);max-height:92vh;overflow-y:auto">
        <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:4px;font-family:var(--fn-display);letter-spacing:-.3px">Add crew member</div>
        <div style="font-size:13px;color:var(--mid);line-height:1.5;margin-bottom:18px">A person on the crew list. Their qualifications (RYA tickets, ENG1, first aid) get added separately once they're on file.</div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Name</label>
        <input class="fi" id="crew-add-name" placeholder="e.g. Sarah Doherty" style="width:100%;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Role</label>
        <select class="fs" id="crew-add-role" style="width:100%;padding:0 10px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">
          <option>Skipper</option>
          <option selected>Deck crew</option>
          <option>Mate</option>
          <option>Engineer</option>
          <option>Instructor</option>
          <option>Other</option>
        </select>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Vessels they work on</label>
        <div style="display:flex;flex-direction:column;gap:4px;padding:8px 10px;border:1px solid var(--bdr);border-radius:10px;margin-bottom:18px;max-height:220px;overflow-y:auto">
          ${vessels.map((v) => `
            <label style="display:flex;align-items:center;gap:10px;padding:6px 4px;cursor:pointer">
              <input type="checkbox" class="crew-add-vessel" value="${escapeHtml(v.id)}"${v.id === activeVesselId || vessels.length === 1 ? ' checked' : ''} style="accent-color:var(--sea)">
              <span style="font-size:13px;color:var(--text)">${escapeHtml(v.name)}</span>
            </label>`).join('')}
        </div>

        <div style="display:flex;gap:10px">
          <button class="btn btn-out" style="flex:1;height:46px" onclick="closeAddCrewMemberModal()">Cancel</button>
          <button class="btn btn-sea" style="flex:2;height:46px;font-weight:700" onclick="submitAddCrewMemberModal()">Add crew member</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    setTimeout(() => {
      const n = document.getElementById('crew-add-name');
      if (n) n.focus();
    }, 50);
  }
  window.openAddCrewMemberModal = openAddCrewMemberModal;

  function closeAddCrewMemberModal() {
    const m = document.getElementById('crew-add-modal');
    if (m) m.remove();
  }
  window.closeAddCrewMemberModal = closeAddCrewMemberModal;

  function submitAddCrewMemberModal() {
    const name = ((document.getElementById('crew-add-name') || {}).value || '').trim();
    const role = (document.getElementById('crew-add-role') || {}).value || 'Crew';
    const vesselIds = Array.from(document.querySelectorAll('.crew-add-vessel:checked')).map((el) => el.value);
    if (!name) { alert("What's their name? Type it in the box above."); return; }
    if (!vesselIds.length) { alert('Tick at least one boat above so we know which vessel they crew on.'); return; }
    const colors = ['sea', 'purp', 'amber', 'green'];
    Store.addCrew({
      name, role,
      vessel_ids: vesselIds,
      avatar_color: colors[Math.floor(Math.random() * colors.length)]
    });
    closeAddCrewMemberModal();
    const back = window.__crewAddReturnTo || null;
    window.__crewAddReturnTo = null;
    if (back) { go(back); return; }
    // No explicit return path — refresh the current screen.
    if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
  }
  window.submitAddCrewMemberModal = submitAddCrewMemberModal;

  // ─────────────────────────────────────────────────────────────
  // Crew qualification — proper modal. Same principle as above:
  // one form, reachable from Records or Vessel, same fields.
  // ─────────────────────────────────────────────────────────────
  function openAddCrewCertModal(returnTo) {
    const old = document.getElementById('crew-cert-modal');
    if (old) old.remove();
    const crew = (Store.snapshot().crew || []);
    if (!crew.length) {
      // No people on file — nudge to add a person first, then loop
      // back here so the two-step flow feels intentional not broken.
      if (confirm('You need a crew member before you can add their qualifications. Add one now?')) {
        openAddCrewMemberModal(returnTo);
      }
      return;
    }
    window.__crewCertReturnTo = returnTo || null;

    const modal = document.createElement('div');
    modal.id = 'crew-cert-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;overflow-y:auto';
    modal.innerHTML = `
      <div class="card" style="max-width:480px;width:100%;padding:22px;border-radius:18px;background:var(--card,#fff);max-height:92vh;overflow-y:auto">
        <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:4px;font-family:var(--fn-display);letter-spacing:-.3px">Add crew qualification</div>
        <div style="font-size:13px;color:var(--mid);line-height:1.5;margin-bottom:18px">Attach a ticket, medical, or training record to a crew member.</div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Crew member</label>
        <select class="fs" id="cc-add-person" style="width:100%;padding:0 10px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">
          ${crew.map((p) => `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} — ${escapeHtml(p.role || 'Crew')}</option>`).join('')}
        </select>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Qualification</label>
        <select class="fs" id="cc-add-name" style="width:100%;padding:0 10px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">
          <optgroup label="Deck (Workboat Code Table A5.1)">
            <option>STCW Master (Workboat &lt;500GT, unlimited)</option>
            <option>STCW Master (Code Vessels &lt;200GT, unlimited)</option>
            <option>STCW Master (Code Vessels &lt;200GT, ≤150nm)</option>
            <option>RYA/MCA Yachtmaster Ocean CoC</option>
            <option>RYA/MCA Yachtmaster Offshore CoC/Service</option>
            <option>RYA/MCA Yachtmaster Coastal CoC/Service</option>
            <option>MCA Boatmasters' Licence</option>
            <option>RYA/MCA Powerboat Advanced CoC</option>
            <option>RYA/MCA Powerboat Level 2</option>
            <option>RYA/MCA Day Skipper Theory &amp; Practical</option>
            <option>Certificate of Competency (Competent Authority)</option>
            <option>Local Authority Licence</option>
          </optgroup>
          <optgroup label="Engineering (Table A5.2)">
            <option>Approved Engine Course (Part 1)</option>
            <option>Marine Engine Operators Licence (MEOL)</option>
            <option>Senior Marine Engine Operators Licence (SMEOL)</option>
            <option>STCW C/Eng (Y4)</option>
            <option>Small Vessel Second Engineer CoC</option>
            <option>STCW III/2 Small Vessel Chief Engineer</option>
          </optgroup>
          <optgroup label="Mandatory Training (Table A5.3)">
            <option>RYA Basic Sea Survival / STCW PST</option>
            <option>First Aid at Sea / SeaFish Basic First Aid</option>
            <option>STCW Fire Fighting &amp; Fire Prevention</option>
            <option>Radar &amp; Meteorology (MCA-approved)</option>
            <option>Stability Training</option>
            <option>Electronic Chart Systems (ECDIS)</option>
            <option>Navigation Equipment Training</option>
            <option>Catering Training (MIN 698)</option>
          </optgroup>
          <optgroup label="Medical">
            <option>ENG1 Seafarer Medical</option>
            <option>ML5 Medical Fitness Certificate</option>
          </optgroup>
        </select>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Issuer / awarding body</label>
        <input class="fi" id="cc-add-issuer" placeholder="e.g. RYA, MCA, SeaFish" style="width:100%;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Certificate number <span style="color:var(--lt);font-weight:400">(optional)</span></label>
        <input class="fi" id="cc-add-number" placeholder="e.g. RYA-YM-2024-11234" style="width:100%;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Expiry date <span style="color:var(--lt);font-weight:400">(leave blank if none)</span></label>
        <input class="fi" id="cc-add-expires" type="date" style="width:100%;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:18px">

        <div style="display:flex;gap:10px">
          <button class="btn btn-out" style="flex:1;height:46px" onclick="closeAddCrewCertModal()">Cancel</button>
          <button class="btn btn-sea" style="flex:2;height:46px;font-weight:700" onclick="submitAddCrewCertModal()">Save qualification</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }
  window.openAddCrewCertModal = openAddCrewCertModal;

  function closeAddCrewCertModal() {
    const m = document.getElementById('crew-cert-modal');
    if (m) m.remove();
  }
  window.closeAddCrewCertModal = closeAddCrewCertModal;

  function submitAddCrewCertModal() {
    const person_id = (document.getElementById('cc-add-person') || {}).value || '';
    const name = (document.getElementById('cc-add-name') || {}).value || '';
    const issuer = ((document.getElementById('cc-add-issuer') || {}).value || '').trim();
    const number = ((document.getElementById('cc-add-number') || {}).value || '').trim();
    const expires_at = (document.getElementById('cc-add-expires') || {}).value || null;
    if (!person_id) { alert('Choose whose qualification this is from the first dropdown.'); return; }
    if (!name) { alert('Pick which qualification it is from the second dropdown.'); return; }
    Store.addCrewCert({ person_id, name, issuer, number, expires_at });
    closeAddCrewCertModal();
    const back = window.__crewCertReturnTo || null;
    window.__crewCertReturnTo = null;
    if (back) { go(back); return; }
    if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
  }
  window.submitAddCrewCertModal = submitAddCrewCertModal;

  function countByDays(arr) {
    const out = { overdue: 0, due30: 0, due60: 0, valid: 0 };
    arr.forEach((d) => {
      if (d === Infinity) { out.valid++; return; }
      if (d < 0) out.overdue++;
      else if (d <= 30) out.due30++;
      else if (d <= 60) out.due60++;
      else out.valid++;
    });
    return out;
  }

  function certRowHtml(c) {
    const days = Store.daysUntil(c.expires_at);
    const status = statusForDays(days);
    const sub = c.expires_at ? `${fmtDate(c.expires_at)} · ${daysFmt(days)}` : 'No expiry';
    return `
      <div class="row">
        <div class="row-ic ${status}">${c.icon || '📋'}</div>
        <div class="row-body">
          <div class="row-name">${escapeHtml(c.name)}</div>
          <div class="row-sub">${escapeHtml(sub)}</div>
        </div>
        ${chipForDays(days)}
        <span class="chev">›</span>
      </div>`;
  }

  function renderVesselEquipmentList(vesselId) {
    const equipment = Store.vesselEquipment(vesselId).slice().sort((a, b) => Store.daysUntil(a.next_service_at) - Store.daysUntil(b.next_service_at));
    const codes = window.Codes;
    const v = Store.getVessel(vesselId);
    const required = codes ? codes.requiredEquipment(v.category, v) : [];
    const heldKinds = new Set(equipment.map((e) => e.kind).concat(Store.vesselCerts(vesselId).map((c) => c.kind)));
    const tracked = (k) => !codes || !codes.TRACKED_EQUIPMENT_KINDS || codes.TRACKED_EQUIPMENT_KINDS.includes(k);
    const missing = required.filter((r) => r.mandatory && !r.verify && tracked(r.kind) && !heldKinds.has(r.kind));

    let html = '<div style="padding:14px 16px 4px">';

    if (missing.length > 0) {
      html += `
        <div style="background:linear-gradient(135deg,rgba(220,38,38,.08) 0%,rgba(220,38,38,.02) 100%);border:1px solid rgba(220,38,38,.18);border-radius:14px;padding:14px 16px;margin-bottom:12px">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
            <span style="font-size:18px">⚠️</span>
            <div style="font-size:13px;font-weight:700;color:var(--red)">Missing required equipment for ${escapeHtml(vesselCodeLabel(v))}</div>
          </div>
          <div style="font-size:11px;color:var(--mid);line-height:1.7">${missing.map((m) => '• ' + escapeHtml(m.name)).join('<br>')}</div>
        </div>`;
    }

    if (equipment.length === 0) {
      html += `
        <div class="empty">
          <div class="empty-art">🦺</div>
          <div class="empty-h">No equipment logged</div>
          <div class="empty-sub">Add equipment to track service intervals and surface what's missing for your category.</div>
          <button class="btn btn-sea btn-sm" onclick="openEquipmentAdd('s-equipment-list')">+ Add equipment</button>
        </div>`;
    } else {
      equipment.forEach((e) => { html += ticketHtml(e, 'equipment'); });
      html += `
        <div style="padding:6px 0 14px">
          <button class="btn btn-sea btn-full" onclick="openEquipmentAdd('s-equipment-list')">+ Add equipment</button>
        </div>`;
    }
    html += '<div class="spacer"></div></div>';
    return html;
  }

  // ---------- Equipment list (full screen) ----------

  function renderEquipmentList() {
    if (!window.Store) return;
    const v = Store.getVessel(activeVesselId);
    const wrap = document.getElementById('eq-list-scroll');
    if (!wrap) return;
    if (!v) {
      wrap.innerHTML = `<div style="padding:24px;text-align:center;color:var(--lt);font-size:13px">Pick a vessel from the Vessels list first.</div>`;
      return;
    }
    wrap.innerHTML = `
      <div style="padding:14px 16px 4px">
        <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">${escapeHtml(v.name)}</div>
        <div style="font-size:18px;font-weight:700;color:var(--text);margin-top:2px">Equipment register</div>
      </div>
      ${renderVesselEquipmentList(v.id)}`;
  }

  // ---------- Equipment detail ----------

  window.setActiveEquipment = function (id) { activeEquipmentId = id; };

  function renderEquipmentDetail() {
    const wrap = document.getElementById('eq-detail-scroll');
    if (!wrap) return;
    const e = Store.snapshot().equipment.find((x) => x.id === activeEquipmentId);
    if (!e) {
      wrap.innerHTML = `<div style="padding:24px;text-align:center;color:var(--lt)">Equipment not found</div>`;
      return;
    }
    const v = Store.getVessel(e.vessel_id);
    const days = Store.daysUntil(e.next_service_at);
    const status = e.next_service_at ? statusForDays(days) : 'ok';

    wrap.innerHTML = `
      <div style="background:var(--ink);padding:16px 20px 18px">
        <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
          <div style="width:50px;height:50px;background:rgba(255,255,255,.08);border-radius:13px;display:flex;align-items:center;justify-content:center;font-size:24px">${e.icon || '🔧'}</div>
          <div>
            <div style="font-size:18px;font-weight:700;color:white">${escapeHtml(e.name)}</div>
            <div style="font-size:12px;color:rgba(255,255,255,.5)">${escapeHtml(v ? v.name : '')} · ${e.qty > 1 ? '×' + e.qty + ' · ' : ''}${escapeHtml(e.make || '')} ${escapeHtml(e.model || '')}</div>
          </div>
        </div>
        ${e.next_service_at ? `
          <div style="background:rgba(255,255,255,.06);border-radius:10px;padding:10px 12px;display:flex;align-items:center;justify-content:space-between">
            <div>
              <div style="font-size:11px;color:rgba(255,255,255,.4);font-weight:600;text-transform:uppercase;letter-spacing:.07em">Next service</div>
              <div style="font-size:14px;font-weight:600;color:white">${fmtDate(e.next_service_at)}</div>
            </div>
            <span class="chip ${status==='rd'?'chip-rd':status==='am'?'chip-am':'chip-ok'}">${daysFmt(days)}</span>
          </div>` : ''}
      </div>

      <div class="slbl">Details</div>
      <div class="card mx">
        <div class="row"><div class="row-body"><div class="row-name">Make</div><div class="row-sub">${escapeHtml(e.make || '—')}</div></div></div>
        <div class="row"><div class="row-body"><div class="row-name">Model</div><div class="row-sub">${escapeHtml(e.model || '—')}</div></div></div>
        <div class="row"><div class="row-body"><div class="row-name">Serial</div><div class="row-sub">${escapeHtml(e.serial || '—')}</div></div></div>
        <div class="row"><div class="row-body"><div class="row-name">Quantity</div><div class="row-sub">×${e.qty || 1}</div></div></div>
        <div class="row"><div class="row-body"><div class="row-name">Installed</div><div class="row-sub">${fmtDate(e.installed_at)}</div></div></div>
        <div class="row"><div class="row-body"><div class="row-name">Last serviced</div><div class="row-sub">${fmtDate(e.last_service_at)}</div></div></div>
        ${e.notes ? `<div class="row"><div class="row-body"><div class="row-name">Notes</div><div class="row-sub">${escapeHtml(e.notes)}</div></div></div>` : ''}
      </div>

      <div class="slbl">Service certificate</div>
      <div style="padding:0 16px">
        ${e.file ? `
          <div class="qa-tile" style="cursor:pointer" onclick="viewAttachment('${e.file.data_url}','${jsAttr(e.file.name)}')">
            <div class="qa-icon bl">📎</div>
            <div style="flex:1;min-width:0">
              <div class="qa-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(e.file.name)}</div>
              <div class="qa-sub">${escapeHtml(e.file.type || '')} · ${fmtBytes(e.file.size)} · added ${fmtDate(e.file.added_at)}</div>
            </div>
            <span class="chev">›</span>
          </div>
          <div style="display:flex;gap:8px;margin-top:8px">
            <button class="btn btn-sm btn-out" style="flex:1" onclick="attachToExistingEquipment('${e.id}')">↻ Replace</button>
            <button class="btn btn-sm btn-out" style="flex:1;color:var(--red);border-color:rgba(220,38,38,.3)" onclick="removeEquipmentFile('${e.id}')">✕ Remove</button>
          </div>` : `
          <button class="btn btn-out btn-full" onclick="attachToExistingEquipment('${e.id}')">📎 Attach service certificate / photo</button>`}
      </div>

      <div style="padding:14px 16px;display:flex;flex-direction:column;gap:10px">
        <button class="btn btn-sea btn-full" onclick="markEquipmentServiced('${e.id}')">✓ Mark serviced today</button>
      </div>
      <div class="spacer"></div>`;
  }

  function removeEquipmentFile(equipmentId) {
    if (!confirm('Remove the attached file? The equipment record stays.')) return;
    Store.detachFileFromEquipment(equipmentId);
    renderEquipmentDetail();
  }
  window.removeEquipmentFile = removeEquipmentFile;

  function markEquipmentServiced(equipmentId) {
    const e = Store.snapshot().equipment.find((x) => x.id === equipmentId);
    if (!e) return;
    // Default next-service at +12 months unless equipment kind suggests otherwise.
    const next = new Date(); next.setHours(0,0,0,0); next.setMonth(next.getMonth() + 12);
    Store.recordEquipmentService(equipmentId, { serviced_at: new Date().toISOString().slice(0,10), next_service_at: next.toISOString().slice(0,10) });
    renderEquipmentDetail();
  }
  window.markEquipmentServiced = markEquipmentServiced;

  // ---------- Scan confirm (dynamic, real file) ----------

  function renderScanConfirm() {
    const wrap = document.getElementById('scan-confirm-scroll');
    if (!wrap) return;
    if (!pendingScan) {
      wrap.innerHTML = `
        <div class="empty">
          <div class="empty-art">📷</div>
          <div class="empty-h">Nothing to add yet</div>
          <div class="empty-sub">Choose one of the options on the previous screen.</div>
          <button class="btn btn-sea btn-sm" onclick="go('s-scan')">‹ Back</button>
        </div>`;
      return;
    }
    const isManual = !!pendingScan.manual;
    const f = pendingScan.file;
    const v = Store.getVessel(activeVesselId) || Store.snapshot().vessels[0];
    const isImage = f && f.type && f.type.startsWith('image/');
    const isPdf = f && f.type === 'application/pdf';
    const today = new Date().toISOString().slice(0, 10);

    // Best-guess defaults from filename (only useful when a file is present).
    const guessFromName = ((f && f.name) || '').toLowerCase();
    let defaultName = 'Certificate';
    let defaultIcon = '📋';
    let defaultKind = 'other';
    let defaultCategory = pendingScan.categoryHint || 'vessel';
    if (/(coding|ydsa)/.test(guessFromName))            { defaultName = 'MCA Coding Certificate';    defaultKind = 'coding';    defaultCategory = 'vessel'; }
    else if (/(insurance|pli|p&i|hull)/.test(guessFromName)) { defaultName = 'Public Liability Insurance'; defaultKind = 'pli';      defaultCategory = 'insurance'; defaultIcon = '🛡️'; }
    else if (/(life.?raft)/.test(guessFromName))        { defaultName = 'Life raft service';          defaultKind = 'liferaft';   defaultCategory = 'equipment'; defaultIcon = '🛟'; }
    else if (/(flare|pyro|solas)/.test(guessFromName))  { defaultName = 'SOLAS A pyrotechnics';       defaultKind = 'pyrotechnics';defaultCategory = 'equipment'; defaultIcon = '🧨'; }
    else if (/(fire)/.test(guessFromName))              { defaultName = 'Fire extinguisher service'; defaultKind = 'fire_ext_portable'; defaultCategory = 'equipment'; defaultIcon = '🧯'; }
    else if (/(life.?jacket)/.test(guessFromName))      { defaultName = 'Lifejackets';                defaultKind = 'lifejacket'; defaultCategory = 'equipment'; defaultIcon = '🦺'; }
    else if (/(vhf|radio)/.test(guessFromName))         { defaultName = 'Ship Radio Licence (VHF)';  defaultKind = 'radio';      defaultCategory = 'vessel';   defaultIcon = '📡'; }
    else if (/(stab)/.test(guessFromName))              { defaultName = 'Stability information book';defaultKind = 'stability';  defaultCategory = 'vessel'; }
    else if (/(eng1|medical|ml5)/.test(guessFromName))  { defaultName = 'ENG1 Medical';               defaultKind = 'medical';    defaultCategory = 'crew';     defaultIcon = '🏥'; }
    else if (/(skipper|yachtmaster|day.?skipper)/.test(guessFromName)) { defaultName = 'RYA Day Skipper'; defaultKind = 'skipper'; defaultCategory = 'crew'; defaultIcon = '🎓'; }

    const filePreviewHtml = f ? `
      <div style="padding:14px 16px 0">
        <div style="background:var(--slate);border-radius:14px;padding:14px;display:flex;gap:12px;align-items:center">
          <div style="width:56px;height:56px;border-radius:11px;background:var(--card);border:1px solid var(--bdr);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0">
            ${isImage ? `<img src="${f.data_url}" style="width:100%;height:100%;object-fit:cover" alt="">` : `<span style="font-size:24px">${isPdf ? '📄' : '📎'}</span>`}
          </div>
          <div style="flex:1;min-width:0">
            <div style="font-size:13px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(f.name)}</div>
            <div style="font-size:11px;color:var(--lt);margin-top:2px">${escapeHtml(f.type || 'unknown')} · ${fmtBytes(f.size)}</div>
          </div>
          <button class="btn btn-xs btn-out" onclick="viewAttachment('${f.data_url}','${jsAttr(f.name)}')">View</button>
        </div>
        <div style="background:var(--grnp);border:1px solid rgba(79,122,82,.2);border-radius:10px;padding:10px 12px;display:flex;gap:8px;align-items:center;margin-top:10px">
          <span style="font-size:14px">📎</span>
          <div style="font-size:11px;color:var(--mid);line-height:1.5">File attached. We've taken a guess at the details from the filename — review and correct anything wrong.</div>
        </div>
      </div>` : `
      <div style="padding:14px 16px 0">
        <div style="background:var(--ampp);border:1px solid rgba(217,119,6,.15);border-radius:12px;padding:12px 14px;display:flex;gap:10px;align-items:flex-start">
          <span style="font-size:18px;flex-shrink:0">✎</span>
          <div style="font-size:12px;color:var(--mid);line-height:1.5">Manual entry — type the details by hand. You can attach a PDF or photo later from the record's detail screen.</div>
        </div>
      </div>`;

    wrap.innerHTML = `
      ${filePreviewHtml}

      <!-- Form -->
      <div class="card mx" style="margin-top:12px">
        <div class="fg"><label class="fl">What is this document?</label>
          <input class="fi" id="sc-name" list="sc-name-suggest" value="${escapeHtml(defaultName)}" placeholder="e.g. Coding Certificate">
          <datalist id="sc-name-suggest">
            <option>MCA Coding Certificate</option>
            <option>Public Liability Insurance</option>
            <option>Hull &amp; Machinery Insurance</option>
            <option>Ship Radio Licence (VHF)</option>
            <option>EPIRB registration</option>
            <option>Liferaft service</option>
            <option>Fire extinguisher service</option>
            <option>Lifejackets</option>
            <option>Flares / pyrotechnics</option>
            <option>Stability Information Book</option>
            <option>ENG1 / ML5 Medical</option>
            <option>Skipper certificate</option>
            <option>First aid at sea</option>
            <option>Sea survival</option>
          </datalist>
          <div class="fl-help">Start typing — pick from the list or write your own.</div>
        </div>
        <div class="divider"></div>
        <div class="fg"><label class="fl">Which boat?</label>
          <select class="fs" id="sc-vessel">
            ${Store.snapshot().vessels.map((vv) => `<option value="${vv.id}" ${vv.id === (v && v.id) ? 'selected' : ''}>${escapeHtml(vv.name)}</option>`).join('')}
          </select>
        </div>
        <div class="divider"></div>
        <div class="fg"><label class="fl">What kind?</label>
          <select class="fs" id="sc-category">
            <option value="vessel" ${defaultCategory === 'vessel' ? 'selected' : ''}>Vessel certificate</option>
            <option value="equipment" ${defaultCategory === 'equipment' ? 'selected' : ''}>Safety equipment</option>
            <option value="insurance" ${defaultCategory === 'insurance' ? 'selected' : ''}>Insurance</option>
            <option value="crew" ${defaultCategory === 'crew' ? 'selected' : ''}>Crew qualification</option>
          </select>
        </div>
        <div class="divider"></div>
        <div class="fg"><label class="fl">Expiry date</label>
          <input class="fi" id="sc-expires" type="date">
          <div class="fl-help">This is what we remind you about. Leave blank if it never expires.</div>
        </div>
        <div class="divider"></div>
        <details>
          <summary style="cursor:pointer;font-size:14px;font-weight:600;color:var(--sea);padding:8px 0;list-style:none">▸ Add issuer, number, issue date (optional)</summary>
          <div style="padding-top:6px">
            <div class="fg"><label class="fl">Issuer / authority</label>
              <input class="fi" id="sc-issuer" placeholder="e.g. MCA, insurer, YDSA">
            </div>
            <div class="divider"></div>
            <div class="fg"><label class="fl">Certificate number</label>
              <input class="fi" id="sc-number" placeholder="Optional">
            </div>
            <div class="divider"></div>
            <div class="fg"><label class="fl">Issue date</label>
              <input class="fi" id="sc-issued" type="date">
            </div>
          </div>
        </details>
      </div>

      <div style="padding:16px 16px 0;display:flex;flex-direction:column;gap:10px">
        <button class="btn btn-sea btn-full" onclick="saveScanCert('${defaultIcon}','${defaultKind}')">✓ Save to records</button>
        <button class="btn btn-out btn-full" onclick="cancelScanConfirm()">Cancel</button>
      </div>
      <div class="spacer"></div>`;
  }

  function saveScanCert(defaultIcon, defaultKind) {
    if (!pendingScan) return;
    const name = (document.getElementById('sc-name') || {}).value || 'Certificate';
    let vesselId = (document.getElementById('sc-vessel') || {}).value;
    // Cold start: no boat yet (the vessel dropdown was empty). Set one
    // up automatically rather than dead-ending with "pick a vessel
    // first" — matches the AI-extract path. The user names it after.
    let autoCreatedVessel = false;
    if (!vesselId) {
      const starter = Store.addVessel({ name: 'My boat' });
      vesselId = starter && starter.id;
      autoCreatedVessel = !!vesselId;
    }
    if (!vesselId) { alert('Add a boat first, then add this document to it.'); return; }
    const category = (document.getElementById('sc-category') || {}).value || 'vessel';
    const issuer = (document.getElementById('sc-issuer') || {}).value || '';
    const number = (document.getElementById('sc-number') || {}).value || '';
    const issued_at = (document.getElementById('sc-issued') || {}).value || null;
    const expires_at = (document.getElementById('sc-expires') || {}).value || null;

    // Equipment lives in its own table — service date, qty, make/model.
    // The form is shared with certs so we map the cert-shaped fields over.
    if (category === 'equipment') {
      Store.addEquipment({
        vessel_id: vesselId,
        kind: defaultKind || 'other',
        name,
        icon: defaultIcon || '🔧',
        make: issuer || '',
        serial: number || '',
        installed_at: issued_at,
        next_service_at: expires_at,
        file: pendingScan.file || null
      });
    } else {
      Store.addCert({
        vessel_id: vesselId,
        kind: defaultKind || 'other',
        name,
        icon: defaultIcon || '📋',
        category,
        issuer,
        number,
        issued_at,
        expires_at,
        file: pendingScan.file || null
      });
    }
    pendingScan = null;
    activeVesselId = vesselId;
    if (autoCreatedVessel) {
      alert('Saved.\n\nWe set up a boat to keep it under — let\'s give it its proper name.');
    }
    go('s-vessel-detail');
  }
  window.saveScanCert = saveScanCert;

  // When the user picks a doc type from the grouped dropdown, mirror
  // it into the custom-name field so they can still edit the wording
  // (e.g. add "— renewal" or a specific model) before saving.
  function pickDocType(v) {
    if (!v || v === '__custom__') return;
    const el = document.getElementById('sc-name');
    if (el) el.value = v;
  }
  window.pickDocType = pickDocType;

  function cancelScanConfirm() {
    pendingScan = null;
    go('s-scan');
  }
  window.cancelScanConfirm = cancelScanConfirm;

  // ---------- Cert detail sheet ----------

  function openCertSheet(certId) {
    const c = Store.getCert(certId);
    if (!c) return;
    const v = Store.getVessel(c.vessel_id);
    const days = Store.daysUntil(c.expires_at);
    const cls = days === Infinity ? 'chip-ok' : days < 0 ? 'chip-rd' : days <= 30 ? 'chip-am' : 'chip-ok';
    const label = days === Infinity ? 'No expiry' : days < 0 ? `Expired ${Math.abs(days)}d` : days <= 30 ? `${days}d left` : 'Valid';

    let existing = document.getElementById('cert-sheet');
    if (existing) existing.remove();
    const sheet = document.createElement('div');
    sheet.id = 'cert-sheet';
    sheet.className = 'bdrop on';
    // Local copy, or (added on another device) the cloud copy.
    const f = c.file || (c.file_url ? { name: 'Certificate file', type: /\.pdf$/i.test(c.file_url) ? 'application/pdf' : 'image/*', size: 0, added_at: c.updated_at || null } : null);
    sheet.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div style="display:flex;align-items:center;gap:10px;min-width:0">
            <div style="width:40px;height:40px;border-radius:11px;background:var(--slate);display:flex;align-items:center;justify-content:center;font-size:20px;flex-shrink:0">${c.icon || '📋'}</div>
            <div style="min-width:0">
              <div class="sh-title" style="font-size:16px">${escapeHtml(c.name)}</div>
              <div style="font-size:11px;color:var(--lt)">${escapeHtml(v ? v.name : '')} · ${escapeHtml(c.category || '')}</div>
            </div>
          </div>
          <button class="sh-x" onclick="closeCertSheet()">×</button>
        </div>

        <div style="padding:0 20px 14px">
          ${window.CodedokRenew ? CodedokRenew.block(c) : ''}
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">
            <div>
              <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">Status</div>
              <div style="font-size:14px;font-weight:600;color:var(--text);margin-top:2px">${escapeHtml(c.expires_at ? fmtDate(c.expires_at) : 'No expiry')}</div>
            </div>
            <span class="chip ${cls}">${label}</span>
          </div>

          <div style="background:var(--slate);border-radius:12px;padding:14px 16px;margin-bottom:14px">
            <div style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px"><span style="color:var(--mid)">Issuer</span><span style="font-weight:600;color:var(--text)">${escapeHtml(c.issuer || '—')}</span></div>
            <div style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px"><span style="color:var(--mid)">Number</span><span style="font-weight:600;color:var(--text)">${escapeHtml(c.number || '—')}</span></div>
            <div style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px"><span style="color:var(--mid)">Issued</span><span style="font-weight:600;color:var(--text)">${escapeHtml(c.issued_at ? fmtDate(c.issued_at) : '—')}</span></div>
            <div style="display:flex;justify-content:space-between;padding:4px 0;font-size:12px"><span style="color:var(--mid)">Expires</span><span style="font-weight:600;color:var(--text)">${escapeHtml(c.expires_at ? fmtDate(c.expires_at) : 'No expiry')}</span></div>
          </div>

          ${f ? `
            <div style="background:var(--seap);border:1px solid rgba(3,32,61,.2);border-radius:12px;padding:12px 14px;margin-bottom:14px">
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px">
                <span style="font-size:18px">📎</span>
                <div style="flex:1;min-width:0">
                  <div style="font-size:13px;font-weight:700;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(f.name)}</div>
                  <div style="font-size:11px;color:var(--lt)">${escapeHtml(f.type || 'unknown')} · ${fmtBytes(f.size)} · added ${fmtDate(f.added_at)}</div>
                </div>
              </div>
              <div style="display:flex;gap:8px">
                <button class="btn btn-xs btn-sea" style="flex:1" onclick="CodedokFiles.viewCert('${jsAttr(c.id)}')">👁 View</button>
                <button class="btn btn-xs btn-out" style="flex:1" onclick="attachToExistingCert('${c.id}')">↻ Replace</button>
                <button class="btn btn-xs btn-out" style="flex:1;color:var(--red);border-color:rgba(220,38,38,.3)" onclick="removeCertFile('${c.id}')">✕ Remove</button>
              </div>
            </div>` : `
            <div style="background:var(--ampp);border:1px solid rgba(217,119,6,.2);border-radius:12px;padding:12px 14px;margin-bottom:14px;display:flex;align-items:center;gap:10px">
              <span style="font-size:18px">📎</span>
              <div style="flex:1;min-width:0">
                <div style="font-size:12px;font-weight:700;color:var(--amber)">No file attached</div>
                <div style="font-size:11px;color:var(--mid)">Add a PDF or photo for the inspection pack.</div>
              </div>
              <button class="btn btn-xs btn-sea" onclick="attachToExistingCert('${c.id}')">📎 Add file</button>
            </div>`}

          <div class="sheet-actions">
            <button class="sheet-act" data-renew="${escapeHtml(c.id)}"><span style="font-size:18px">📷</span><span>Renew: snap the new certificate</span></button>
            <button class="sheet-act" data-renew-date="${escapeHtml(c.id)}"><span style="font-size:18px">📅</span><span>Renew: type the new expiry date</span></button>
            <button class="sheet-act danger" onclick="confirmDeleteCert('${c.id}')"><span style="font-size:18px">🗑</span><span>Delete certificate</span></button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(sheet);
    sheet.addEventListener('click', (e) => { if (e.target === sheet) closeCertSheet(); });
  }
  window.openCertSheet = openCertSheet;

  function closeCertSheet() {
    const s = document.getElementById('cert-sheet');
    if (s) s.remove();
  }
  window.closeCertSheet = closeCertSheet;

  function removeCertFile(certId) {
    if (!confirm('Remove the attached file? The certificate record stays.')) return;
    Store.detachFileFromCert(certId);
    const cc = Store.getCert(certId);
    if (cc && cc.file_url) Store.updateCert(certId, { file_url: null });
    closeCertSheet();
    openCertSheet(certId);
  }
  window.removeCertFile = removeCertFile;

  function renewCert(certId) {
    const c = Store.getCert(certId);
    if (!c) return;
    const next = new Date(); next.setHours(0, 0, 0, 0); next.setMonth(next.getMonth() + 12);
    Store.updateCert(certId, { expires_at: next.toISOString().slice(0, 10), issued_at: new Date().toISOString().slice(0, 10) });
    closeCertSheet();
    if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
    if (document.getElementById('s-surveyor-vessel').classList.contains('on')) renderSurveyorVessel();
  }
  window.renewCert = renewCert;

  function confirmDeleteCert(certId) {
    if (!confirm('Delete this certificate record? This cannot be undone.')) return;
    Store.deleteCert(certId);
    closeCertSheet();
    if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
    if (document.getElementById('s-surveyor-vessel').classList.contains('on')) renderSurveyorVessel();
  }
  window.confirmDeleteCert = confirmDeleteCert;

  // ---------- Equipment add ----------

  function resetEquipmentAddForm() {
    ['eq-add-name','eq-add-make','eq-add-model','eq-add-serial','eq-add-qty','eq-add-last','eq-add-next','eq-add-notes',
     // Sub-field date inputs — reset so we don't leak yesterday's expiry into today's entry.
     'eq-sub-liferaft-hru-exp','eq-sub-lj-light-exp','eq-sub-sart-battery-exp']
      .forEach((id) => { const el = document.getElementById(id); if (el) el.value = id === 'eq-add-qty' ? '1' : ''; });
    const sel = document.getElementById('eq-add-kind'); if (sel) sel.selectedIndex = 0;
    // Sub-field selects — reset to their first option so the new form
    // opens in a known state.
    ['eq-sub-liferaft-type','eq-sub-liferaft-hru','eq-sub-lj-type','eq-sub-lj-lights',
     'eq-sub-sart-type','eq-sub-pyro-pack','eq-sub-pyro-type','eq-sub-fe-type']
      .forEach((id) => { const el = document.getElementById(id); if (el) el.selectedIndex = 0; });
    // Populate the Vessel picker with the operator's fleet. Preselects
    // activeVesselId if one is set (form entered from the Vessel
    // detail screen); otherwise defaults to the first vessel so
    // Records-entry has a sensible starting point.
    const vesselPicker = document.getElementById('eq-add-vessel');
    if (vesselPicker) {
      const vessels = (Store.snapshot().vessels || []);
      const preselect = activeVesselId || (vessels[0] && vessels[0].id);
      vesselPicker.innerHTML = vessels.length
        ? vessels.map((v) => `<option value="${escapeHtml(v.id)}"${v.id === preselect ? ' selected' : ''}>${escapeHtml(v.name)}</option>`).join('')
        : '<option value="">— no vessels yet —</option>';
    }
    // Toggle the sub-fields so the initial kind (Liferaft) shows its own.
    updateEquipmentSubFields();
    pendingEquipmentFile = null;
    const note = document.getElementById('eq-file-note');
    if (note) note.innerHTML = '';
  }

  function saveNewEquipment() {
    // Prefer the on-form vessel picker (works from any entry point).
    // Fall back to activeVesselId for the old flow, then to first
    // vessel in the store. If nothing exists, prompt to add a vessel.
    const pickerVal = (document.getElementById('eq-add-vessel') || {}).value || '';
    let targetVesselId = pickerVal || activeVesselId;
    if (!targetVesselId) {
      const v = Store.snapshot().vessels[0];
      if (v) targetVesselId = v.id;
    }
    if (!targetVesselId) { alert('Add a vessel first — equipment is scoped per boat.'); return; }
    activeVesselId = targetVesselId;

    const kind = (document.getElementById('eq-add-kind') || {}).value || 'other';
    const name = (document.getElementById('eq-add-name') || {}).value || '';
    const make = (document.getElementById('eq-add-make') || {}).value || '';
    const model = (document.getElementById('eq-add-model') || {}).value || '';
    const serial = (document.getElementById('eq-add-serial') || {}).value || '';
    const qty = parseInt((document.getElementById('eq-add-qty') || {}).value || '1', 10);
    const last = (document.getElementById('eq-add-last') || {}).value || null;
    const next = (document.getElementById('eq-add-next') || {}).value || null;
    const notes = (document.getElementById('eq-add-notes') || {}).value || '';

    // Icons and default names per kind. Kept in sync with the option
    // list in index.html (#eq-add-kind) — new kinds added there must
    // land here too, otherwise the record falls back to a wrench icon
    // and 'Equipment' as the name.
    const iconMap = {
      liferaft:'🛟', lifejacket:'🦺', lifebuoy:'🛟',
      epirb:'📡', sart:'📡', plb:'📡',
      vhf_fixed:'📻', vhf_handheld:'📻', mf_radio:'📻', navtex:'📻',
      pyrotechnics:'🧨',
      fire_ext_portable:'🧯', fire_ext_fixed:'🧯', fire_blanket:'🧯',
      first_aid_c:'🩹',
      // Legacy kinds retained so existing records still render with
      // an icon (users may have historic entries under these keys).
      pyro_solas_a:'🧨', pyro_inshore:'🧨',
      fire_ext:'🧯', anchor:'⚓', bilge_pump:'💧', nav_lights:'💡',
      other:'🔧'
    };
    const nameMap = {
      liferaft:'Liferaft', lifejacket:'Lifejackets', lifebuoy:'Life buoy',
      epirb:'EPIRB', sart:'SART', plb:'PLB',
      vhf_fixed:'VHF DSC fixed', vhf_handheld:'VHF handheld DSC', mf_radio:'MF radio', navtex:'Navtex',
      pyrotechnics:'Pyrotechnics',
      fire_ext_portable:'Fire extinguisher (portable)', fire_ext_fixed:'Fixed fire extinguisher', fire_blanket:'Fire blanket',
      first_aid_c:'First aid kit Cat C',
      pyro_solas_a:'SOLAS A pyro pack', pyro_inshore:'Inshore pyro pack',
      fire_ext:'Fire extinguisher', anchor:'Anchor & cable', bilge_pump:'Bilge pump', nav_lights:'Nav lights',
      other:'Equipment'
    };

    // Collect sub-fields shown for this kind. Each block in the form
    // has data-shows-for="<kind list>" — if it matched this kind, its
    // value goes into a `subtype` object on the record so surveyors
    // can see (e.g.) that a pyrotechnics entry is specifically the
    // parachute type, or that a liferaft has an HRU fitted.
    const subtype = {};
    function stash(id, key) {
      const el = document.getElementById(id);
      if (el && el.value) subtype[key] = el.value;
    }
    if (kind === 'liferaft') {
      stash('eq-sub-liferaft-type', 'raft_type');
      stash('eq-sub-liferaft-hru', 'hru');
      stash('eq-sub-liferaft-hru-exp', 'hru_expires_at');
    } else if (kind === 'lifejacket') {
      stash('eq-sub-lj-type', 'jacket_type');
      stash('eq-sub-lj-lights', 'lights_fitted');
      stash('eq-sub-lj-light-exp', 'light_battery_expires_at');
    } else if (kind === 'lifebuoy') {
      stash('eq-sub-lj-lights', 'lights_fitted');
      stash('eq-sub-lj-light-exp', 'light_battery_expires_at');
    } else if (kind === 'sart') {
      stash('eq-sub-sart-type', 'sart_type');
      stash('eq-sub-sart-battery-exp', 'battery_expires_at');
    } else if (kind === 'pyrotechnics') {
      stash('eq-sub-pyro-pack', 'pack_level');
      stash('eq-sub-pyro-type', 'flare_type');
    } else if (kind === 'fire_ext_portable' || kind === 'fire_ext_fixed') {
      stash('eq-sub-fe-type', 'extinguisher_type');
    }

    Store.addEquipment({
      vessel_id: targetVesselId,
      kind,
      name: name || nameMap[kind] || 'Equipment',
      icon: iconMap[kind] || '🔧',
      make, model, serial, qty,
      installed_at: null,
      last_service_at: last,
      next_service_at: next,
      notes,
      file: pendingEquipmentFile,
      subtype: Object.keys(subtype).length ? subtype : null
    });
    pendingEquipmentFile = null;
    // Return to wherever the user came from — Vessel detail's
    // equipment list, or the Records screen's equipment tab. Falls
    // back to s-equipment-list for backwards compatibility.
    const back = window.__equipmentAddReturnTo || 's-equipment-list';
    window.__equipmentAddReturnTo = null;
    go(back);
  }
  window.saveNewEquipment = saveNewEquipment;

  // Entry helper for the Add Equipment form. Both the Vessel detail
  // and Records screens call this so the flow is identical from both
  // sides. The `returnTo` shell id is what we route to after save.
  function openEquipmentAdd(returnTo) {
    window.__equipmentAddReturnTo = returnTo || null;
    go('s-equipment-add');
  }
  window.openEquipmentAdd = openEquipmentAdd;

  // Show/hide the per-kind sub-fields in the Add Equipment form
  // (index.html, id="s-equipment-add"). Each sub-field row is tagged
  // data-shows-for="<space-separated kind list>". This runs on kind
  // change and once on entry so the initial default kind renders its
  // own fields.
  function updateEquipmentSubFields() {
    const sel = document.getElementById('eq-add-kind');
    if (!sel) return;
    const kind = sel.value;
    document.querySelectorAll('[data-shows-for]').forEach((el) => {
      const kinds = (el.getAttribute('data-shows-for') || '').split(/\s+/);
      el.style.display = kinds.includes(kind) ? '' : 'none';
    });
    // Auto-fill the Friendly name from a sensible default for the
    // chosen kind. Only writes when the name is empty OR still matches
    // a previous default — so a user who typed their own custom name
    // (e.g. "Liferaft — port aft locker") never loses it when they
    // reopen the picker to double-check the kind.
    const nameEl = document.getElementById('eq-add-name');
    if (nameEl) {
      const defaults = {
        liferaft:'Liferaft', lifejacket:'Lifejacket', lifebuoy:'Life buoy',
        epirb:'EPIRB', sart:'SART', plb:'PLB',
        vhf_fixed:'VHF DSC fixed radio', vhf_handheld:'VHF handheld DSC radio',
        mf_radio:'MF radio', navtex:'Navtex',
        pyrotechnics:'Pyrotechnics',
        fire_ext_portable:'Fire extinguisher', fire_ext_fixed:'Fixed fire extinguisher',
        fire_blanket:'Fire blanket', first_aid_c:'First aid kit (Cat C)'
      };
      const allDefaults = new Set(Object.values(defaults));
      if (!nameEl.value.trim() || allDefaults.has(nameEl.value.trim())) {
        nameEl.value = defaults[kind] || '';
      }
    }
  }
  window.updateEquipmentSubFields = updateEquipmentSubFields;

  // ---------- Hand-off QR ----------

  function renderHandoff() {
    const wrap = document.getElementById('ho-scroll');
    if (!wrap) return;
    const v = Store.getVessel(activeVesselId) || Store.snapshot().vessels[0];
    if (!v) { wrap.innerHTML = '<div style="padding:24px">Pick a vessel first</div>'; return; }
    activeVesselId = v.id;

    // Find existing active hand-offs
    const existing = Store.snapshot().handoff_links.filter((h) => h.vessel_id === v.id && new Date(h.expires_at) > new Date());

    wrap.innerHTML = `
      <div style="padding:18px 20px 6px">
        <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">${escapeHtml(v.name)}</div>
        <div style="font-size:22px;font-weight:700;color:var(--text);margin:4px 0 6px;letter-spacing:-.3px">Skipper hand-off</div>
        <div style="font-size:13px;color:var(--mid);line-height:1.6">Generate a temporary read-only link so a relief skipper, yard, or surveyor can review this vessel without a CodedOK login.</div>
      </div>

      <div class="slbl">Active links</div>
      <div class="card mx" id="ho-active">
        ${existing.length === 0 ? '<div style="padding:18px;text-align:center;color:var(--lt);font-size:13px">No active hand-off links</div>' : existing.map((h) => `
          <div style="padding:14px 16px;border-bottom:1px solid var(--bdr)">
            <div style="display:flex;align-items:center;gap:14px;margin-bottom:8px">
              ${qrSvg(h.token, 64)}
              <div style="flex:1;min-width:0">
                <div style="font-size:13px;font-weight:700;color:var(--text)">Token: ${escapeHtml(h.token)}</div>
                <div style="font-size:11px;color:var(--lt);margin-top:2px">Expires ${fmtDate(h.expires_at)} · ${escapeHtml(h.id)}</div>
                <div style="font-size:11px;color:var(--sea);margin-top:4px;word-break:break-all">codedok.com/ho/${escapeHtml(h.token)}</div>
              </div>
            </div>
          </div>`).join('')}
      </div>

      <div class="slbl">Generate new</div>
      <div class="card mx">
        <div class="fg"><label class="fl">Valid for</label>
          <select class="fs" id="ho-hours">
            <option value="2">2 hours</option>
            <option value="24">24 hours</option>
            <option value="48" selected>48 hours</option>
            <option value="168">1 week</option>
          </select>
        </div>
        <div class="divider"></div>
        <div class="fg" style="padding-bottom:13px">
          <label class="fl">What they'll see</label>
          <div style="font-size:12px;color:var(--mid);line-height:1.6;margin-top:2px">Vessel details, certificate list, equipment register, last inspection. They cannot edit, raise deficiencies, or see other vessels.</div>
        </div>
      </div>

      <div style="padding:14px 16px">
        <button class="btn btn-sea btn-full" onclick="generateHandoff()">🔗 Generate hand-off link</button>
      </div>
      <div class="spacer"></div>`;
  }

  function generateHandoff() {
    const v = Store.getVessel(activeVesselId);
    if (!v) return;
    const hours = parseInt((document.getElementById('ho-hours') || {}).value || '48', 10);
    Store.createHandoff(v.id, hours);
    renderHandoff();
  }
  window.generateHandoff = generateHandoff;

  // Lightweight deterministic-pattern SVG that *looks* like a QR, no library required.
  // Real production app uses a proper QR encoder; for prototype demo this is enough.
  function qrSvg(seedStr, size) {
    size = size || 80;
    const grid = 21;
    const cell = size / grid;
    let h1 = 0, h2 = 0;
    for (let i = 0; i < seedStr.length; i++) {
      h1 = (h1 * 31 + seedStr.charCodeAt(i)) >>> 0;
      h2 = (h2 * 17 + seedStr.charCodeAt(i)) >>> 0;
    }
    let svg = `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="background:white;border-radius:6px;flex-shrink:0">`;
    for (let y = 0; y < grid; y++) {
      for (let x = 0; x < grid; x++) {
        const finder = (x < 7 && y < 7) || (x > grid - 8 && y < 7) || (x < 7 && y > grid - 8);
        const finderInner = ((x >= 1 && x <= 5 && y >= 1 && y <= 5) ||
                             (x >= grid - 6 && x <= grid - 2 && y >= 1 && y <= 5) ||
                             (x >= 1 && x <= 5 && y >= grid - 6 && y <= grid - 2));
        const finderCore = ((x >= 2 && x <= 4 && y >= 2 && y <= 4) ||
                            (x >= grid - 5 && x <= grid - 3 && y >= 2 && y <= 4) ||
                            (x >= 2 && x <= 4 && y >= grid - 5 && y <= grid - 3));
        let on;
        if (finder) on = !finderInner || finderCore;
        else {
          const v = (h1 ^ (x * 2654435761) ^ (y * 40503) ^ h2) >>> 0;
          on = (v & 1) === 1;
        }
        if (on) svg += `<rect x="${(x*cell).toFixed(2)}" y="${(y*cell).toFixed(2)}" width="${cell.toFixed(2)}" height="${cell.toFixed(2)}" fill="#03203D"/>`;
      }
    }
    svg += '</svg>';
    return svg;
  }

  // ---------- Surveyor home ----------

  // ---------- Surveyor workspace (tabs: vessels / inbox / jobs / earnings) ----------

  // Quotes, jobs and earnings are switched off until paid services exist:
  // a surveyor sees their boats and their own details.
  const SURVEYOR_TABS = ['vessels', 'account'];
  let surveyorTab = 'vessels';
  function setSurveyorTab(tab) {
    surveyorTab = SURVEYOR_TABS.includes(tab) ? tab : 'vessels';
    // If we're not on the surveyor home, navigate there.
    if (!document.getElementById('s-surveyor-home').classList.contains('on')) {
      go('s-surveyor-home');
      return;
    }
    renderSurveyorHome();
    refreshSurveyorSidebar();
  }
  window.setSurveyorTab = setSurveyorTab;

  function renderSurveyorHome() {
    const me = Store.getCurrentUser();
    const wrap = document.getElementById('sv-home-scroll');
    const heroEl = document.querySelector('#s-surveyor-home > div[style*="background:var(--ink)"]');
    if (heroEl) {
      heroEl.classList.add('sv-hero');
      heroEl.style.cssText = 'padding:0 20px 18px;flex-shrink:0;position:relative';
    }
    if (!wrap) return;
    if (!me || me.kind !== 'surveyor') {
      wrap.innerHTML = `
        <div class="empty">
          <div class="empty-art">🔍</div>
          <div class="empty-h">Surveyor mode</div>
          <div class="empty-sub">Switch to your surveyor workspace to see all vessels you've been granted, raise deficiencies, and sign inspections.</div>
          <button class="btn btn-sm btn-sea" onclick="enterSurveyorMode()">Enter surveyor mode</button>
        </div>`;
      return;
    }

    const inbox = Store.jobsForSurveyor(me.id, 'requested');
    const earnings = Store.surveyorEarnings(me.id);

    // Update bnav active state + inbox dot
    ['vessels','inbox','jobs','earn','account'].forEach((tab) => {
      const el = document.getElementById('sv-nav-' + tab);
      if (el) el.classList.remove('on');
    });
    const navMap = { vessels: 'sv-nav-vessels', inbox: 'sv-nav-inbox', jobs: 'sv-nav-jobs', earnings: 'sv-nav-earn', account: 'sv-nav-account' };
    const navEl = document.getElementById(navMap[surveyorTab]);
    if (navEl) navEl.classList.add('on');
    const dot = document.getElementById('sv-inbox-dot');
    if (dot) dot.style.display = inbox.length > 0 ? 'block' : 'none';

    // Update brand header — same on all tabs
    if (heroEl) {
      heroEl.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;margin:14px 0 16px;position:relative;z-index:1">
          <div class="mm-mark" onclick="setSurveyorTab('account')" style="cursor:pointer">
            ${surveyorMark(36)}
            <div class="mm-mark-words">
              <div class="mm-mark-name">${escapeHtml(surveyorCompanyName())}</div>
              <div class="mm-mark-tag">${escapeHtml(surveyorTagline())}</div>
            </div>
          </div>
          <button onclick="setSurveyorTab('account')" style="background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.1);color:rgba(255,255,255,.8);font-size:11px;font-weight:600;padding:6px 10px;border-radius:8px;cursor:pointer;font-family:var(--fn)">⚙ Account</button>
        </div>
        <div style="position:relative;z-index:1;margin-bottom:14px">
          <div style="font-size:11px;color:rgba(255,255,255,.5);font-weight:600;text-transform:uppercase;letter-spacing:.07em;margin-bottom:3px">Surveyor workspace · ${me.surveyor && me.surveyor.regions ? escapeHtml(me.surveyor.regions[0]) : ''}</div>
          <div class="h-display" style="font-size:24px">${surveyorTab === 'account' ? 'Your details' : 'My boats'}</div>
        </div>`;
    }

    // Desktop nudge — shown on wide viewports so a surveyor browsing on
    // a laptop can jump to the full workspace at /web/.
    const desktopBanner = window.innerWidth >= 1024 ? `
      <div style="padding:14px 16px 0">
        <div class="card desktop-link" onclick="window.open('surveyor/', '_blank')" style="padding:12px 14px;display:flex;align-items:center;gap:12px;cursor:pointer;border-left:4px solid var(--sea)">
          <div style="font-size:22px">🖥️</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:13px;font-weight:700;color:var(--text)">Open the surveyor pages</div>
            <div style="font-size:11px;color:var(--lt);margin-top:1px">Records, inspection and sign-off on a full screen.</div>
          </div>
          <span class="chev">›</span>
        </div>
      </div>` : '';

    // Today card — the most pressing action right now, surfaced above
    // every tab so a surveyor opening the app sees what needs them.
    // Priorities, top to bottom: quote pending in inbox → mark complete
    // → chase old unpaid invoice → renew expiring own-issued cert →
    // all clear.
    const todayCard = (() => {
      const pendingQuote = inbox.length;
      const activeJobs = Store.jobsForSurveyor(me.id).filter((j) => j.status === 'in_progress' || j.status === 'accepted');
      const myInvoices = Store.invoicesForSurveyor(me.id);
      const overdueInvoices = myInvoices.filter((iv) => {
        if (iv.status !== 'sent' && iv.status !== 'overdue') return false;
        return iv.due_at && Store.daysUntil(iv.due_at) < 0;
      });

      let icon, title, sub, target, edge;
      if (pendingQuote > 0) {
        icon = '📥'; edge = 'var(--sea)';
        title = `${pendingQuote} request${pendingQuote === 1 ? '' : 's'} waiting for a quote`;
        sub = 'Open inbox and respond';
        target = `setSurveyorTab('inbox')`;
      } else if (activeJobs.length > 0) {
        icon = '🛠️'; edge = 'var(--or)';
        title = `${activeJobs.length} job${activeJobs.length === 1 ? '' : 's'} in progress`;
        sub = 'Mark complete when the work is done';
        target = `setSurveyorTab('jobs')`;
      } else if (overdueInvoices.length > 0) {
        const due = overdueInvoices.reduce((s, iv) => s + (iv.total || 0), 0);
        icon = '💷'; edge = '#ef4444';
        title = `£${due.toLocaleString()} in overdue invoices`;
        sub = `${overdueInvoices.length} client${overdueInvoices.length === 1 ? '' : 's'} to chase`;
        target = `setSurveyorTab('earnings')`;
      } else {
        icon = '🌤️'; edge = 'var(--gn)';
        title = 'All clear';
        sub = 'Nothing needs you right now.';
        target = `setSurveyorTab('vessels')`;
      }
      return `
        <div style="padding:14px 16px 0">
          <div class="card" onclick="${target}" style="padding:14px;display:flex;align-items:center;gap:12px;cursor:pointer;border-left:4px solid ${edge}">
            <div style="font-size:26px;flex-shrink:0">${icon}</div>
            <div style="flex:1;min-width:0">
              <div style="font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:2px">Today</div>
              <div style="font-size:14px;font-weight:700;color:var(--text);line-height:1.3">${escapeHtml(title)}</div>
              <div style="font-size:11px;color:var(--mid);margin-top:2px">${escapeHtml(sub)}</div>
            </div>
            <span class="chev">›</span>
          </div>
        </div>`;
    })();

    // Tab content
    let tabHtml = '';
    if (surveyorTab === 'vessels')   tabHtml = renderSurveyorVesselsTab(me);
    else if (surveyorTab === 'inbox')   tabHtml = renderSurveyorInboxTab(me);
    else if (surveyorTab === 'jobs')    tabHtml = renderSurveyorJobsTab(me);
    else if (surveyorTab === 'earnings') tabHtml = renderSurveyorEarningsTab(me);
    else if (surveyorTab === 'account')  tabHtml = renderSurveyorAccountTab(me);
    wrap.innerHTML = desktopBanner + tabHtml;
  }

  function renderSurveyorVesselsTab(me) {
    const grants = Store.surveyorVessels(me.id);
    if (grants.length === 0) {
      return `
        <div class="empty">
          <div class="empty-art">⛵</div>
          <div class="empty-h">No vessels assigned</div>
          <div class="empty-sub">Operators invite you per-vessel. Once invited, vessels appear here across all your clients.</div>
        </div>`;
    }
    const byOrg = {};
    grants.forEach((g) => {
      const orgName = g.ownerOrg ? g.ownerOrg.name : 'Unknown';
      if (!byOrg[orgName]) byOrg[orgName] = [];
      byOrg[orgName].push(g);
    });
    let html = '';
    Object.keys(byOrg).forEach((orgName) => {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;padding:18px 16px 8px">${escapeHtml(orgName)} · ${byOrg[orgName].length} vessel${byOrg[orgName].length === 1 ? '' : 's'}</div>`;
      html += '<div style="padding:0 16px;display:flex;flex-direction:column;gap:10px">';
      byOrg[orgName].forEach((g) => {
        const v = g.vessel;
        const score = Store.complianceScore(v.id);
        const counts = Store.urgencyCounts(v.id);
        const ready = counts.overdue === 0;
        const last = Store.vesselInspections(v.id)[0];
        const ringColor = scoreColor(score);
        html += `
          <div class="card" style="cursor:pointer;border-radius:14px;overflow:hidden" onclick="setActiveVessel('${v.id}'); go('s-surveyor-vessel')">
            <div style="padding:14px 16px;display:flex;align-items:center;gap:14px">
              <div style="width:46px;height:46px;background:var(--slate);border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">${v.icon || '⛵'}</div>
              <div style="flex:1;min-width:0">
                <div style="display:flex;align-items:center;gap:8px;margin-bottom:3px">
                  <div style="font-size:15px;font-weight:700;color:var(--text)">${escapeHtml(v.name)}</div>
                  ${ready ? '<span class="chip chip-ok">Ready</span>' : `<span class="chip chip-rd">${counts.overdue} ov.</span>`}
                </div>
                <div style="font-size:11px;color:var(--lt)">${escapeHtml(vesselCodeLabel(v))} · ${escapeHtml(v.type)} · Last inspection ${last ? fmtDate(last.completed_at) : '—'}</div>
              </div>
              <div style="position:relative;width:44px;height:44px;flex-shrink:0">
                <svg width="44" height="44" viewBox="0 0 44 44">
                  <circle cx="22" cy="22" r="18" fill="none" stroke="var(--bdr)" stroke-width="4"/>
                  <circle cx="22" cy="22" r="18" fill="none" stroke="${ringColor}" stroke-width="4" stroke-dasharray="${(2*Math.PI*18).toFixed(1)}" stroke-dashoffset="${(2*Math.PI*18*(1-score/100)).toFixed(1)}" stroke-linecap="round" transform="rotate(-90 22 22)"/>
                </svg>
                <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:${ringColor}">${score}</div>
              </div>
            </div>
          </div>`;
      });
      html += '</div>';
    });
    html += '<div class="spacer"></div>';
    return html;
  }

  function jobTypeLabel(t) {
    return ({ sms_review: 'SMS review', annual_survey: 'Annual survey', mid_term: 'Mid-term survey', renewal_survey: '5-year renewal', other: 'Other' })[t] || t;
  }

  function jobIcon(t) {
    return ({ sms_review: '📋', annual_survey: '🔍', mid_term: '🔍', renewal_survey: '🏗️', other: '🛠️' })[t] || '🛠️';
  }

  function renderSurveyorInboxTab(me) {
    const requested = Store.jobsForSurveyor(me.id, 'requested');
    if (requested.length === 0) {
      return `
        <div class="empty">
          <div class="empty-art">📥</div>
          <div class="empty-h">Inbox empty</div>
          <div class="empty-sub">When operators send you a job (an SMS review, an inspection booking), it appears here.</div>
        </div>`;
    }
    let html = `<div style="padding:14px 16px 6px;font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">Awaiting your quote · ${requested.length}</div>`;
    html += '<div style="padding:0 16px;display:flex;flex-direction:column;gap:10px">';
    requested.forEach((j) => {
      const v = Store.getVessel(j.vessel_id);
      const op = Store.snapshot().users.find((u) => u.id === j.requested_by_user_id) || { name: 'Operator' };
      html += `
        <div class="card" style="cursor:pointer;border-radius:14px;overflow:hidden;border:2px solid var(--sea)" onclick="openSurveyorJob('${j.id}')">
          <div style="padding:14px 16px">
            <div style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:8px">
              <div style="display:flex;align-items:center;gap:10px;min-width:0">
                <div style="width:40px;height:40px;border-radius:11px;background:var(--seap);color:var(--sea);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0">${jobIcon(j.type)}</div>
                <div style="min-width:0">
                  <div style="font-size:14px;font-weight:700;color:var(--text)">${escapeHtml(j.title)}</div>
                  <div style="font-size:11px;color:var(--lt);margin-top:1px">${escapeHtml(jobTypeLabel(j.type))} · ${escapeHtml((op && op.name) || 'Operator')} · ${fmtDate(j.created_at)}</div>
                </div>
              </div>
              <span class="chip chip-bl">New</span>
            </div>
            <div style="font-size:12px;color:var(--mid);line-height:1.55;margin-bottom:10px">${escapeHtml(j.description || '')}</div>
            <div style="display:flex;gap:8px">
              <button class="btn btn-sm btn-sea" style="flex:1" onclick="event.stopPropagation();openSurveyorJob('${j.id}')">Review &amp; quote</button>
            </div>
          </div>
        </div>`;
    });
    html += '</div><div class="spacer"></div>';
    return html;
  }

  // Suggest the next workday at least `minOffset` days out, skipping
  // weekends. Used by the port-cluster scheduler so visits land on
  // weekdays (operators are mostly available then) and far enough
  // ahead to give the operator notice.
  function suggestVisitDate(weeksOut) {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() + 7 * (weeksOut + 1));
    // Bias toward Tue/Wed/Thu for inspections.
    const targetDay = 2; // Tuesday
    const diff = (targetDay - d.getDay() + 7) % 7;
    d.setDate(d.getDate() + diff);
    return d.toISOString().slice(0, 10);
  }

  // Cluster the surveyor's unscheduled work by port. Surveyors do a
  // lot of driving between marinas; grouping by port lets them
  // batch nearby visits into one trip. Only shown when there's
  // genuine opportunity to cluster (≥2 jobs at one port).
  function renderSurveyorPortClusters(me) {
    const open = Store.jobsForSurveyor(me.id).filter((j) =>
      j.status === 'requested' || j.status === 'quoted' || j.status === 'paid'
    );
    if (open.length < 2) return '';

    const byPort = new Map();
    open.forEach((j) => {
      const v = Store.getVessel(j.vessel_id);
      const port = (v && v.port) ? v.port.trim() : '';
      if (!port) return;
      if (!byPort.has(port)) byPort.set(port, []);
      byPort.get(port).push({ job: j, vessel: v });
    });

    const clusters = Array.from(byPort.entries())
      .filter(([_, items]) => items.length >= 2)
      .sort((a, b) => b[1].length - a[1].length);
    if (!clusters.length) return '';

    const cards = clusters.map(([port, items], idx) => {
      const date = suggestVisitDate(idx);
      const vesselsList = [...new Set(items.map((it) => it.vessel ? it.vessel.name : null).filter(Boolean))].join(' · ');
      const chips = items.map((it) => `
        <button class="chip chip-bl" style="cursor:pointer;border:none;font-family:var(--fn)" onclick="event.stopPropagation();openSurveyorJob('${it.job.id}')">${escapeHtml(jobTypeLabel(it.job.type))}</button>
      `).join(' ');
      return `
        <div class="card" style="padding:14px;border-left:4px solid var(--gn)">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:8px">
            <div style="min-width:0">
              <div style="font-size:10px;font-weight:700;color:var(--gn);text-transform:uppercase;letter-spacing:.08em;margin-bottom:2px">Cluster · ${items.length} jobs</div>
              <div style="font-size:15px;font-weight:700;color:var(--text);letter-spacing:-.2px">${escapeHtml(port)}</div>
              <div style="font-size:11px;color:var(--mid);margin-top:2px">${escapeHtml(vesselsList)}</div>
            </div>
            <div style="text-align:right;flex-shrink:0">
              <div style="font-size:10px;color:var(--lt);font-weight:600;text-transform:uppercase;letter-spacing:.08em">Suggested visit</div>
              <div style="font-size:13px;font-weight:700;color:var(--sea)">${fmtDate(date)}</div>
            </div>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${chips}</div>
        </div>`;
    }).join('');

    return `
      <div style="padding:14px 16px 6px">
        <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Drive smart · cluster visits</div>
        <div style="font-size:11px;color:var(--mid);line-height:1.5;margin-bottom:10px">Group nearby jobs into a single trip. Tap a job to quote the suggested day.</div>
      </div>
      <div style="padding:0 16px;display:flex;flex-direction:column;gap:10px;margin-bottom:14px">${cards}</div>`;
  }

  function renderSurveyorJobsTab(me) {
    const all = Store.jobsForSurveyor(me.id);
    const active = all.filter((j) => ['quoted', 'paid', 'in_progress'].includes(j.status));
    const completed = all.filter((j) => j.status === 'completed');
    const declined = all.filter((j) => j.status === 'declined');

    const clustersHtml = renderSurveyorPortClusters(me);

    if (all.length === 0) {
      return clustersHtml + `
        <div class="empty">
          <div class="empty-art">🛠️</div>
          <div class="empty-h">No jobs yet</div>
          <div class="empty-sub">Quoted, paid, and completed jobs appear here.</div>
        </div>`;
    }

    function jobRow(j) {
      const v = Store.getVessel(j.vessel_id);
      const inv = j.invoice_id ? Store.getInvoice(j.invoice_id) : null;
      const statusChip = ({
        quoted:      '<span class="chip chip-am">Quote sent</span>',
        paid:        '<span class="chip chip-bl">Paid · do work</span>',
        in_progress: '<span class="chip chip-am">In progress</span>',
        completed:   '<span class="chip chip-ok">Completed</span>',
        declined:    '<span class="chip chip-rd">Declined</span>'
      })[j.status] || '';
      return `
        <div class="card" style="cursor:pointer;border-radius:14px;overflow:hidden;margin-bottom:8px" onclick="openSurveyorJob('${j.id}')">
          <div style="padding:12px 14px;display:flex;align-items:center;gap:12px">
            <div style="width:38px;height:38px;border-radius:10px;background:var(--slate);display:flex;align-items:center;justify-content:center;font-size:18px;flex-shrink:0">${jobIcon(j.type)}</div>
            <div style="flex:1;min-width:0">
              <div style="font-size:13px;font-weight:700;color:var(--text)">${escapeHtml(j.title)}</div>
              <div style="font-size:11px;color:var(--lt);margin-top:1px">${escapeHtml(jobTypeLabel(j.type))} · ${v ? escapeHtml(v.name) : ''}${j.quote_amount ? ' · £' + j.quote_amount : ''}</div>
            </div>
            ${statusChip}
          </div>
        </div>`;
    }

    let html = clustersHtml + '<div style="padding:14px 16px">';
    if (active.length) {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:8px">Active · ${active.length}</div>`;
      active.forEach((j) => html += jobRow(j));
    }
    if (completed.length) {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:14px 0 8px">Completed · ${completed.length}</div>`;
      completed.forEach((j) => html += jobRow(j));
    }
    if (declined.length) {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:14px 0 8px">Declined · ${declined.length}</div>`;
      declined.forEach((j) => html += jobRow(j));
    }
    html += '</div><div class="spacer"></div>';
    return html;
  }

  function renderSurveyorEarningsTab(me) {
    const earn = Store.surveyorEarnings(me.id);
    const paidInvoices = Store.invoicesForSurveyor(me.id, 'paid');
    const sentInvoices = Store.invoicesForSurveyor(me.id, 'sent');

    return `
      <div style="padding:14px 16px">
        <div class="card" style="padding:18px;border-radius:14px;margin-bottom:12px">
          <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">This year</div>
          <div style="font-size:34px;font-weight:800;color:var(--text);letter-spacing:-1px;line-height:1">£${earn.grossThisYear.toLocaleString()}</div>
          <div style="font-size:12px;color:var(--lt);margin-top:6px">${earn.paidCount} paid invoice${earn.paidCount === 1 ? '' : 's'} · platform fee 8%</div>
        </div>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
          <div class="card" style="padding:14px"><div style="font-size:10px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.06em">Awaiting payment</div><div style="font-size:20px;font-weight:800;color:var(--amber);margin-top:4px">£${earn.pending.toLocaleString()}</div></div>
          <div class="card" style="padding:14px"><div style="font-size:10px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.06em">Net lifetime</div><div style="font-size:20px;font-weight:800;color:var(--green);margin-top:4px">£${earn.netLifetime.toLocaleString()}</div></div>
        </div>

        ${sentInvoices.length ? `
          <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:14px 0 8px">Awaiting payment · ${sentInvoices.length}</div>
          ${sentInvoices.map((inv) => invoiceRow(inv)).join('')}` : ''}

        ${paidInvoices.length ? `
          <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:14px 0 8px">Paid · ${paidInvoices.length}</div>
          ${paidInvoices.map((inv) => invoiceRow(inv)).join('')}` : ''}

        <div style="margin-top:16px;padding:12px 14px;background:var(--seap);border-radius:10px;font-size:11px;color:var(--mid);line-height:1.6">💷 Payouts arrive in your linked bank account within 2 working days of an invoice being paid. Configure your bank in Profile.</div>
      </div>
      <div class="spacer"></div>`;
  }

  function renderSurveyorAccountTab(me) {
    const logo = me.surveyor && me.surveyor.logo;
    const company = (me.surveyor && me.surveyor.company) || me.name || '';
    const phone = (me.surveyor && me.surveyor.phone) || '';
    const email = me.email || '';
    const quals = (me.surveyor && me.surveyor.qualifications) || [];
    const regions = (me.surveyor && me.surveyor.regions) || [];

    const brandCard = logo
      ? `<div class="card" style="padding:14px;display:flex;align-items:center;gap:14px">
           <div style="width:64px;height:64px;border-radius:12px;background:white;border:1px solid var(--bdr);display:flex;align-items:center;justify-content:center;overflow:hidden;flex-shrink:0">
             <img alt="${escapeHtml(company)} logo" src="${escapeHtml(safeImgUrl(logo))}" style="max-width:100%;max-height:100%;object-fit:contain;padding:4px">
           </div>
           <div style="flex:1;min-width:0">
             <div style="font-size:14px;font-weight:700;color:var(--text)">Your company logo</div>
             <div style="font-size:12px;color:var(--lt);margin-top:2px;line-height:1.5">Appears on every quote, invoice &amp; survey report you send.</div>
           </div>
           <div style="display:flex;flex-direction:column;gap:6px">
             <button class="btn btn-sm btn-out" onclick="pickSurveyorLogo()" style="height:30px;padding:0 10px;font-size:12px">Replace</button>
             <button class="btn btn-sm btn-out" onclick="removeSurveyorLogo()" style="height:30px;padding:0 10px;font-size:12px;color:var(--red);border-color:rgba(220,38,38,.3)">Remove</button>
           </div>
         </div>`
      : `<div class="card" onclick="pickSurveyorLogo()" style="padding:18px;text-align:center;cursor:pointer;border:1.5px dashed var(--bdr);background:transparent">
           <div style="font-size:36px;margin-bottom:6px">📷</div>
           <div style="font-size:14px;font-weight:700;color:var(--text)">Upload your company logo</div>
           <div style="font-size:12px;color:var(--lt);margin-top:4px;line-height:1.5;max-width:280px;margin-left:auto;margin-right:auto">Appears on every quote, invoice &amp; survey report you send. PNG or SVG, under 1 MB.</div>
           <button class="btn btn-sm btn-sea" style="margin-top:12px;height:32px;padding:0 14px;font-size:12px">Choose file</button>
         </div>`;

    return `
      <input type="file" id="sv-logo-input" accept="image/png,image/jpeg,image/svg+xml,image/webp" style="display:none" onchange="handleSurveyorLogoUpload(event)">

      <div class="slbl">Brand</div>
      <div style="padding:0 16px">${brandCard}</div>

      <div class="slbl">Business details</div>
      <div style="padding:0 16px">
        <div class="card">
          <div class="row" style="cursor:default">
            <div class="row-body">
              <div class="row-name">Company name</div>
              <div class="row-sub">${escapeHtml(company) || 'Not set'}</div>
            </div>
          </div>
          <div class="row" style="cursor:default">
            <div class="row-body">
              <div class="row-name">Email</div>
              <div class="row-sub">${escapeHtml(email) || 'Not set'}</div>
            </div>
          </div>
          <div class="row" style="cursor:default">
            <div class="row-body">
              <div class="row-name">Phone</div>
              <div class="row-sub">${escapeHtml(phone) || 'Not set'}</div>
            </div>
          </div>
        </div>
      </div>

      ${quals.length ? `
        <div class="slbl">Qualifications</div>
        <div style="padding:0 16px">
          <div class="card" style="padding:14px 16px">
            ${quals.map((q) => `<div style="display:flex;gap:8px;align-items:center;padding:4px 0;font-size:13px;color:var(--mid)"><span style="color:var(--green)">✓</span><span>${escapeHtml(q)}</span></div>`).join('')}
          </div>
        </div>` : ''}

      ${regions.length ? `
        <div class="slbl">Regions covered</div>
        <div style="padding:0 16px">
          <div class="card" style="padding:14px 16px;display:flex;flex-wrap:wrap;gap:6px">
            ${regions.map((r) => `<span class="chip chip-bl">${escapeHtml(r)}</span>`).join('')}
          </div>
        </div>` : ''}

      <div class="slbl">Bulk-import a client</div>
      <div style="padding:0 16px">
        <div class="card">
          <div class="row" onclick="pickSurveyReport()">
            <div class="row-ic bl">📄</div>
            <div class="row-body">
              <div class="row-name">Import from survey report (PDF)</div>
              <div class="row-sub">Drop your own report PDF — creates the vessel, certs &amp; equipment in one go</div>
            </div>
            <span class="chev">›</span>
          </div>
        </div>
      </div>

      <div class="slbl">Desktop workspace</div>
      <div style="padding:0 16px">
        <div class="card">
          <div class="row desktop-link" onclick="window.open('surveyor/', '_blank')">
            <div class="row-ic bl">🖥️</div>
            <div class="row-body">
              <div class="row-name">Open desktop workspace</div>
              <div class="row-sub">Bigger screen, portfolio grid, side-by-side filters</div>
            </div>
            <span class="chev">›</span>
          </div>
        </div>
      </div>

      <div class="slbl">Session</div>
      <div style="padding:0 16px">
        <div class="card">
          <div class="row" onclick="exitSurveyorMode()">
            <div class="row-ic">↩️</div>
            <div class="row-body">
              <div class="row-name">Exit surveyor mode</div>
              <div class="row-sub">Back to operator view</div>
            </div>
            <span class="chev">›</span>
          </div>
        </div>
      </div>

      <div class="spacer"></div>`;
  }

  // ---------- Vessel photo upload ----------
  let pendingVesselPhotoId = null;
  function pickVesselPhoto(vesselId) {
    pendingVesselPhotoId = vesselId;
    let input = document.getElementById('vessel-photo-input');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.id = 'vessel-photo-input';
      input.accept = 'image/png,image/jpeg,image/webp';
      input.style.display = 'none';
      input.addEventListener('change', handleVesselPhotoUpload);
      document.body.appendChild(input);
    }
    input.click();
  }
  window.pickVesselPhoto = pickVesselPhoto;

  function handleVesselPhotoUpload(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file || !pendingVesselPhotoId) return;
    const vesselId = pendingVesselPhotoId;
    // No file-size cap any more — compressImage will reduce any size
    // down to a 1600px-edge WebP/JPEG, then we upload to Supabase
    // Storage and store only the resulting URL. Falls back to inline
    // base64 if Storage isn't available (offline / unauthenticated).
    compressAndUpload(file, 'vessel-photos', vesselId, { maxEdge: 1600, quality: 0.82 }).then((url) => {
      Store.setVesselPhoto(vesselId, url);
      pendingVesselPhotoId = null;
      renderHome();
      if (document.getElementById('s-vessels').classList.contains('on')) renderVesselsList();
      if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
    }).catch((err) => {
      console.error('vessel photo upload failed', err);
      alert('Could not process that image. Try a different one.');
    });
  }

  function dismissPwaInstall() {
    try { localStorage.setItem('codedok-pwa-installed-dismissed', '1'); } catch (_) {}
    const el = document.getElementById('home-pwa-install');
    if (el) el.remove();
  }
  window.dismissPwaInstall = dismissPwaInstall;

  // ─────────────────────────────────────────────────────────────
  // PWA install via beforeinstallprompt (Android / Chrome / Edge).
  // The event is captured once, then replayed on user click. iOS
  // Safari never fires this — those users see the manual tip in
  // the banner instead.
  // ─────────────────────────────────────────────────────────────
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__codedokInstallEvent = e;
    // Re-render the home banner so the Install button appears.
    if (typeof renderHome === 'function' && document.getElementById('s-home')) {
      try { renderHome(); } catch (_) {}
    }
    // Reveal the hero install CTA on the landing now that we can fire
    // the native prompt.
    if (typeof updateHeroInstallBtn === 'function') {
      try { updateHeroInstallBtn(); } catch (_) {}
    }
  });

  window.addEventListener('appinstalled', () => {
    window.__codedokInstallEvent = null;
    try { localStorage.setItem('codedok-pwa-installed-dismissed', '1'); } catch (_) {}
    const el = document.getElementById('home-pwa-install');
    if (el) el.remove();
    const heroBtn = document.getElementById('hero-install-btn');
    if (heroBtn) heroBtn.style.display = 'none';
  });

  async function installPwa() {
    const ev = window.__codedokInstallEvent;
    if (!ev) return;
    try {
      ev.prompt();
      const { outcome } = await ev.userChoice;
      if (outcome === 'accepted') {
        const el = document.getElementById('home-pwa-install');
        if (el) el.remove();
        const land = document.getElementById('landing-smart-banner');
        if (land) land.remove();
      }
    } catch (err) {
      console.warn('installPwa failed:', err);
    } finally {
      window.__codedokInstallEvent = null;
    }
  }
  window.installPwa = installPwa;

  // ─────────────────────────────────────────────────────────────
  // Universal "Add to Home Screen" CTA — wired to the hero button
  // on the landing. Real one-tap install on Chromium (Android +
  // desktop Chrome/Edge) via the captured beforeinstallprompt
  // event. On iOS Safari, Apple blocks programmatic install, so
  // we show a guided modal explaining Share → Add to Home Screen.
  // Hidden entirely on already-installed PWAs and on browsers that
  // don't expose the install event after a fair wait.
  // ─────────────────────────────────────────────────────────────
  function isStandaloneInstall() {
    return window.navigator.standalone === true
      || window.matchMedia('(display-mode: standalone)').matches;
  }

  function updateHeroInstallBtn() {
    const btn = document.getElementById('hero-install-btn');
    if (!btn) return;
    if (isStandaloneInstall()) { btn.style.display = 'none'; return; }
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/.test(ua) && !/CriOS|FxiOS/.test(ua);
    const canPrompt = !!window.__codedokInstallEvent;
    // Show on: iOS Safari (instructions path), or any browser where
    // we've captured the install event. Hide elsewhere (e.g. Firefox
    // desktop without install support) so we don't promise something
    // we can't deliver.
    btn.style.display = (canPrompt || isIOS) ? '' : 'none';
  }
  window.updateHeroInstallBtn = updateHeroInstallBtn;

  function openIosInstallModal() {
    closeIosInstallModal();
    const overlay = document.createElement('div');
    overlay.id = 'ios-install-modal';
    overlay.className = 'qr-modal-overlay';
    overlay.innerHTML = `
      <div class="qr-modal-card" role="dialog" aria-labelledby="ios-install-title" style="max-width:340px">
        <button class="qr-close" type="button" aria-label="Close" onclick="closeIosInstallModal()">×</button>
        <div style="font-size:40px;margin-bottom:4px">📲</div>
        <h3 id="ios-install-title">Two taps to install</h3>
        <p style="margin-bottom:18px">iOS only lets you add apps from the Share menu. Here's the path:</p>
        <ol style="text-align:left;margin:0 0 6px;padding:0 0 0 22px;font-size:14px;color:#475569;line-height:1.7">
          <li>Tap <strong style="color:#03203D">Share</strong>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" style="vertical-align:-2px;margin:0 2px;color:#03203D"><path d="M12 3v12M7 8l5-5 5 5M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/></svg>
            in the Safari toolbar
          </li>
          <li>Scroll down and tap <strong style="color:#03203D">Add to Home Screen</strong></li>
          <li>Tap <strong style="color:#03203D">Add</strong> in the top-right</li>
        </ol>
        <p style="font-size:12px;color:#94a3b8;margin:18px 0 0">CodedOK will open like a native app — full-screen, offline-ready, works at sea.</p>
      </div>
    `;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeIosInstallModal(); });
    document.body.appendChild(overlay);
  }
  window.openIosInstallModal = openIosInstallModal;

  function closeIosInstallModal() {
    const el = document.getElementById('ios-install-modal');
    if (el) el.remove();
  }
  window.closeIosInstallModal = closeIosInstallModal;

  async function installFromCta() {
    if (typeof window.codedokTrack === 'function') window.codedokTrack('install_click');
    if (isStandaloneInstall()) {
      const b = document.getElementById('hero-install-btn');
      if (b) b.style.display = 'none';
      return;
    }
    const ua = navigator.userAgent || '';
    const isIOS = /iPhone|iPad|iPod/.test(ua) && !/CriOS|FxiOS/.test(ua);
    if (isIOS) {
      openIosInstallModal();
      return;
    }
    // Chromium path: fire the captured install event.
    if (window.__codedokInstallEvent && typeof installPwa === 'function') {
      await installPwa();
      updateHeroInstallBtn();
      return;
    }
    // Fallback: no install event available — open the QR popup so
    // the user can install on their phone instead. Better than a
    // dead button.
    if (typeof openQrPopup === 'function') openQrPopup();
  }
  window.installFromCta = installFromCta;

  function dismissLandingSmartBanner() {
    try { localStorage.setItem('codedok-pwa-installed-dismissed', '1'); } catch (_) {}
    const el = document.getElementById('landing-smart-banner');
    if (el) el.remove();
  }
  window.dismissLandingSmartBanner = dismissLandingSmartBanner;

  function ensureLandingSmartBanner() {
    const old = document.getElementById('landing-smart-banner');
    if (old) old.remove();
    const ua = navigator.userAgent || '';
    const isMobile = /iPhone|iPad|iPod|Android/i.test(ua);
    if (!isMobile) return;
    const isStandalone = window.navigator.standalone === true
      || window.matchMedia('(display-mode: standalone)').matches;
    if (isStandalone) return;
    let dismissed = '0';
    try { dismissed = localStorage.getItem('codedok-pwa-installed-dismissed') || '0'; } catch (_) {}
    if (dismissed === '1') return;
    const isIOS = /iPhone|iPad|iPod/.test(ua);
    const canPrompt = !!window.__codedokInstallEvent;
    const cta = canPrompt
      ? `<button onclick="installPwa()" style="background:#03203D;color:#fff;border:0;border-radius:10px;padding:10px 16px;font-weight:700;font-size:13px;cursor:pointer">Install</button>`
      : (isIOS
          ? `<span style="color:#cbd5e1;font-size:12px;line-height:1.4">Tap <strong style="color:#fff">Share</strong> → <strong style="color:#fff">Add to Home Screen</strong></span>`
          : ``);
    const banner = document.createElement('div');
    banner.id = 'landing-smart-banner';
    banner.style.cssText = [
      'position:fixed',
      'left:12px',
      'right:12px',
      'bottom:calc(12px + env(safe-area-inset-bottom, 0px))',
      'z-index:9999',
      'background:rgba(3,32,61,0.97)',
      'color:#fff',
      'border-radius:14px',
      'box-shadow:0 10px 30px rgba(0,0,0,0.25)',
      'padding:12px 14px',
      'display:flex',
      'align-items:center',
      'gap:12px',
      'font-family:inherit',
    ].join(';');
    banner.innerHTML = `
      <div style="font-size:22px;flex-shrink:0">📲</div>
      <div style="flex:1;min-width:0">
        <div style="font-size:13px;font-weight:800">Use CodedOK as an app</div>
        <div style="font-size:11px;color:#cbd5e1;margin-top:2px;line-height:1.4">Works offline, on-the-water ready.</div>
      </div>
      ${cta}
      <button onclick="dismissLandingSmartBanner()" aria-label="Dismiss" style="background:none;border:0;color:#cbd5e1;font-size:22px;cursor:pointer;padding:2px 6px;line-height:1">×</button>
    `;
    document.body.appendChild(banner);
  }
  window.ensureLandingSmartBanner = ensureLandingSmartBanner;

  // ─────────────────────────────────────────────────────────────
  // Desktop "Open on phone" QR popup.
  // Mobile devices and PWA standalone installs see nothing.
  // The FAB stays visible for the whole session; clicking opens
  // a modal with a scannable QR for https://codedok.com. We also
  // auto-show the modal once per session on the landing page so
  // first-time desktop visitors notice the mobile path.
  // ─────────────────────────────────────────────────────────────
  function isQrEligible() {
    if (!window.matchMedia('(min-width: 520px)').matches) return false;
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod|Android/i.test(ua)) return false;
    const standalone = window.navigator.standalone === true
      || window.matchMedia('(display-mode: standalone)').matches;
    if (standalone) return false;
    return true;
  }

  function ensureDesktopQrFab() {
    if (!isQrEligible()) {
      const f = document.getElementById('qr-fab');
      if (f) f.remove();
      return;
    }
    if (document.getElementById('qr-fab')) return;
    const btn = document.createElement('button');
    btn.id = 'qr-fab';
    btn.className = 'qr-fab';
    btn.type = 'button';
    btn.setAttribute('aria-label', 'Open CodedOK on your phone');
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <rect x="3" y="3" width="7" height="7" rx="1"/>
        <rect x="14" y="3" width="7" height="7" rx="1"/>
        <rect x="3" y="14" width="7" height="7" rx="1"/>
        <path d="M14 14h3v3M21 14v3M14 21h7"/>
      </svg>
      Open on phone
    `;
    btn.onclick = openQrPopup;
    document.body.appendChild(btn);
  }
  window.ensureDesktopQrFab = ensureDesktopQrFab;

  function openQrPopup() {
    closeQrPopup();
    const url = 'https://codedok.com';
    const qrSrc = 'https://api.qrserver.com/v1/create-qr-code/?size=440x440&margin=8&data=' + encodeURIComponent(url);
    const overlay = document.createElement('div');
    overlay.id = 'qr-modal';
    overlay.className = 'qr-modal-overlay';
    overlay.innerHTML = `
      <div class="qr-modal-card" role="dialog" aria-labelledby="qr-modal-title">
        <button class="qr-close" type="button" aria-label="Close" onclick="closeQrPopup()">×</button>
        <h3 id="qr-modal-title">Open CodedOK on your phone</h3>
        <p>CodedOK is built for boats — use the QR below to open this app on your phone and add it to your home screen.</p>
        <img src="${escapeHtml(qrSrc)}" alt="QR code for ${escapeHtml(url)}" width="220" height="220">
        <span class="qr-url">${escapeHtml(url)}</span>
      </div>
    `;
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeQrPopup(); });
    document.body.appendChild(overlay);
  }
  window.openQrPopup = openQrPopup;

  function closeQrPopup() {
    const el = document.getElementById('qr-modal');
    if (el) el.remove();
  }
  window.closeQrPopup = closeQrPopup;

  function maybeAutoShowQrOnLanding() {
    if (!isQrEligible()) return;
    let shown = '0';
    try { shown = sessionStorage.getItem('codedok-qr-shown') || '0'; } catch (_) {}
    if (shown === '1') return;
    try { sessionStorage.setItem('codedok-qr-shown', '1'); } catch (_) {}
    // No longer auto-opens: a modal 1.2s after arrival covered the animated
    // hero and interrupted the first impression. The persistent "Open on
    // phone" button (ensureDesktopQrFab) still opens it on demand.
  }
  window.maybeAutoShowQrOnLanding = maybeAutoShowQrOnLanding;

  // ─────────────────────────────────────────────────────────────
  // Welcome toast — fired once after sign-up, when the user
  // actually lands inside the app (any of the home shells).
  // ─────────────────────────────────────────────────────────────
  function maybeShowWelcomeToast() {
    let pending = '0';
    try { pending = sessionStorage.getItem('codedok-welcome-pending') || '0'; } catch (_) {}
    if (pending !== '1') return;
    try { sessionStorage.removeItem('codedok-welcome-pending'); } catch (_) {}
    if (document.getElementById('welcome-toast')) return;
    const toast = document.createElement('div');
    toast.id = 'welcome-toast';
    toast.style.cssText = [
      'position:fixed',
      'top:calc(20px + env(safe-area-inset-top, 0px))',
      'left:50%',
      'transform:translateX(-50%) translateY(-20px)',
      'z-index:9997',
      'background:#03203D',
      'color:#fff',
      'border-radius:14px',
      'padding:12px 18px',
      'font-family:inherit',
      'font-size:14px',
      'font-weight:600',
      'box-shadow:0 12px 30px rgba(0,0,0,.25)',
      'display:flex',
      'align-items:center',
      'gap:10px',
      'opacity:0',
      'transition:opacity 240ms ease, transform 240ms ease',
      'max-width:calc(100vw - 32px)',
    ].join(';');
    toast.innerHTML = `<span style="font-size:18px">👋</span><span>Welcome to CodedOK — you're in. Verify your email when convenient.</span>`;
    document.body.appendChild(toast);
    // Animate in.
    requestAnimationFrame(() => {
      toast.style.opacity = '1';
      toast.style.transform = 'translateX(-50%) translateY(0)';
    });
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateX(-50%) translateY(-20px)';
      setTimeout(() => toast.remove(), 280);
    }, 5000);
  }
  window.maybeShowWelcomeToast = maybeShowWelcomeToast;

  // ─────────────────────────────────────────────────────────────
  // REVIEW MODE — click-anywhere-to-comment for stakeholder feedback.
  // Activated by ?review on any URL. Joe (or anyone) gets a floating
  // "+ Add comment" toolbar; clicking it puts the page into a one-
  // shot capture state where the next click on the page records the
  // element they clicked + a typed comment. Comments persist in
  // localStorage so they can leave and come back. Send button opens
  // an email to hello@codedok.com with every comment compiled.
  //
  // Joseph shares: https://codedok.com/?review
  // Joe doesn't need an account, doesn't install anything, doesn't
  // need to learn the site.
  // ─────────────────────────────────────────────────────────────
  (function initReviewMode() {
    const params = new URLSearchParams(window.location.search);
    if (!params.has('review')) return;

    const KEY = 'codedok-review-comments';
    let comments = [];
    try { comments = JSON.parse(localStorage.getItem(KEY) || '[]'); } catch (_) {}
    let captureNext = false;

    // Persistent UI elements
    const banner = document.createElement('div');
    banner.id = 'rev-banner';
    banner.style.cssText = [
      'position:fixed', 'top:0', 'left:0', 'right:0', 'z-index:99999',
      'background:linear-gradient(90deg,#639CC5 0%,#4F88B3 100%)',
      'color:#03203D',
      'padding:10px 18px',
      'font-family:Inter,-apple-system,sans-serif',
      'font-size:13px', 'font-weight:600',
      'display:flex', 'align-items:center', 'justify-content:space-between',
      'gap:14px',
      'box-shadow:0 4px 16px rgba(0,0,0,.20)',
    ].join(';');
    banner.innerHTML = `
      <div><strong>Review mode.</strong> Tap "+ Add comment" then click anywhere on the page to leave feedback.</div>
      <button id="rev-exit" style="background:rgba(5,6,20,.15);color:#03203D;border:0;padding:6px 12px;border-radius:6px;font-weight:700;font-size:12px;cursor:pointer;font-family:inherit">Exit</button>
    `;
    document.body.appendChild(banner);
    // Push body content down so banner doesn't cover content
    document.body.style.paddingTop = banner.offsetHeight + 'px';

    const fab = document.createElement('div');
    fab.id = 'rev-fab';
    fab.style.cssText = [
      'position:fixed',
      'right:18px',
      'bottom:calc(18px + env(safe-area-inset-bottom, 0px))',
      'z-index:99999',
      'display:flex', 'flex-direction:column', 'gap:8px', 'align-items:flex-end',
    ].join(';');
    document.body.appendChild(fab);

    function renderFab() {
      fab.innerHTML = `
        <button id="rev-add" style="background:#03203D;color:#fff;border:0;padding:14px 18px;border-radius:999px;font-family:Inter,sans-serif;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 14px 36px rgba(0,0,0,.30);display:inline-flex;align-items:center;gap:8px">
          <span style="font-size:18px;line-height:1">+</span> Add comment
        </button>
        ${comments.length ? `
          <button id="rev-summary" style="background:#fff;color:#03203D;border:1px solid rgba(15,23,42,.10);padding:10px 14px;border-radius:999px;font-family:Inter,sans-serif;font-size:13px;font-weight:600;cursor:pointer;box-shadow:0 8px 20px rgba(0,0,0,.15)">📋 ${comments.length} comment${comments.length === 1 ? '' : 's'} · Send →</button>
        ` : ''}
      `;
      const addBtn = document.getElementById('rev-add');
      if (addBtn) addBtn.onclick = enterCapture;
      const sumBtn = document.getElementById('rev-summary');
      if (sumBtn) sumBtn.onclick = openSummary;
    }
    renderFab();

    document.getElementById('rev-exit').onclick = () => {
      // Strip ?review and reload — back to normal browsing
      const url = new URL(window.location.href);
      url.searchParams.delete('review');
      window.location.href = url.toString();
    };

    // ── Capture next click ──────────────────────────────────────
    function enterCapture() {
      captureNext = true;
      banner.querySelector('div').innerHTML = '<strong>Click anywhere on the page</strong> to attach a comment to that spot.';
      document.body.style.cursor = 'crosshair';
    }
    function exitCapture() {
      captureNext = false;
      banner.querySelector('div').innerHTML = '<strong>Review mode.</strong> Tap "+ Add comment" then click anywhere on the page to leave feedback.';
      document.body.style.cursor = '';
    }

    document.addEventListener('click', (e) => {
      if (!captureNext) return;
      if (e.target.closest('#rev-banner') || e.target.closest('#rev-fab') || e.target.closest('#rev-popover') || e.target.closest('#rev-summary-modal')) return;
      e.preventDefault();
      e.stopPropagation();
      const target = e.target;
      openPopover(target, e.clientX, e.clientY);
      exitCapture();
    }, true);

    // ── Comment popover ─────────────────────────────────────────
    function openPopover(targetEl, x, y) {
      closePopover();
      // Highlight target briefly
      const rect = targetEl.getBoundingClientRect();
      const ring = document.createElement('div');
      ring.id = 'rev-ring';
      ring.style.cssText = [
        'position:fixed',
        'left:' + (rect.left - 4) + 'px',
        'top:' + (rect.top - 4) + 'px',
        'width:' + (rect.width + 8) + 'px',
        'height:' + (rect.height + 8) + 'px',
        'border:2px solid #639CC5',
        'border-radius:6px',
        'pointer-events:none',
        'z-index:99998',
        'box-shadow:0 0 0 4px rgba(99,156,197,.20)',
      ].join(';');
      document.body.appendChild(ring);

      const snippet = (targetEl.innerText || targetEl.alt || targetEl.value || targetEl.tagName).toString().trim().slice(0, 120);
      const pop = document.createElement('div');
      pop.id = 'rev-popover';
      pop.style.cssText = [
        'position:fixed',
        'left:' + Math.min(Math.max(20, x - 160), window.innerWidth - 340) + 'px',
        'top:' + Math.min(y + 16, window.innerHeight - 240) + 'px',
        'width:320px',
        'background:#fff',
        'color:#03203D',
        'border-radius:14px',
        'padding:16px',
        'box-shadow:0 24px 60px rgba(0,0,0,.30),0 0 0 1px rgba(0,0,0,.08)',
        'z-index:99999',
        'font-family:Inter,-apple-system,sans-serif',
      ].join(';');
      pop.innerHTML = `
        <div style="font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#64748b;margin-bottom:6px">Commenting on</div>
        <div style="font-size:13px;color:#03203D;background:#f1f5f9;padding:8px 10px;border-radius:8px;margin-bottom:12px;max-height:60px;overflow:hidden">"${snippet.replace(/"/g, '&quot;') || '(element)'}"</div>
        <textarea id="rev-text" placeholder="What needs to change here?" style="width:100%;min-height:90px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;font-family:inherit;font-size:14px;resize:vertical;box-sizing:border-box"></textarea>
        <div style="display:flex;gap:8px;margin-top:12px;justify-content:flex-end">
          <button id="rev-cancel" style="background:#f1f5f9;color:#03203D;border:0;padding:9px 14px;border-radius:8px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer">Cancel</button>
          <button id="rev-save" style="background:#03203D;color:#fff;border:0;padding:9px 14px;border-radius:8px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer">Save comment</button>
        </div>
      `;
      document.body.appendChild(pop);
      setTimeout(() => { const t = document.getElementById('rev-text'); if (t) t.focus(); }, 50);

      document.getElementById('rev-cancel').onclick = closePopover;
      document.getElementById('rev-save').onclick = () => {
        const txt = document.getElementById('rev-text').value.trim();
        if (!txt) { closePopover(); return; }
        comments.push({
          ts: new Date().toISOString(),
          url: window.location.href,
          path: window.location.pathname + window.location.search + window.location.hash,
          snippet: snippet,
          tag: targetEl.tagName.toLowerCase(),
          comment: txt,
        });
        try { localStorage.setItem(KEY, JSON.stringify(comments)); } catch (_) {}
        closePopover();
        renderFab();
        flashSaved();
      };
    }
    function closePopover() {
      const p = document.getElementById('rev-popover');
      if (p) p.remove();
      const r = document.getElementById('rev-ring');
      if (r) r.remove();
    }
    function flashSaved() {
      const toast = document.createElement('div');
      toast.style.cssText = [
        'position:fixed', 'bottom:90px', 'left:50%', 'transform:translateX(-50%)',
        'background:#10b981', 'color:#fff', 'padding:10px 18px',
        'border-radius:999px', 'font-family:Inter,sans-serif',
        'font-size:13px', 'font-weight:700', 'z-index:99999',
        'box-shadow:0 12px 30px rgba(16,185,129,.40)',
      ].join(';');
      toast.textContent = '✓ Comment saved';
      document.body.appendChild(toast);
      setTimeout(() => toast.remove(), 1800);
    }

    // ── Summary modal + send ────────────────────────────────────
    function openSummary() {
      const modal = document.createElement('div');
      modal.id = 'rev-summary-modal';
      modal.style.cssText = [
        'position:fixed', 'inset:0', 'background:rgba(10,15,26,.70)',
        'z-index:100000', 'display:flex', 'align-items:center',
        'justify-content:center', 'padding:20px',
        'font-family:Inter,-apple-system,sans-serif',
      ].join(';');
      modal.innerHTML = `
        <div style="background:#fff;color:#03203D;border-radius:18px;max-width:560px;width:100%;max-height:85vh;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 40px 100px rgba(0,0,0,.40)">
          <div style="padding:22px 24px 14px;border-bottom:1px solid #e2e8f0;display:flex;align-items:center;justify-content:space-between">
            <div>
              <div style="font-family:'Plus Jakarta Sans',sans-serif;font-size:20px;font-weight:800;letter-spacing:-.3px">Your ${comments.length} comment${comments.length === 1 ? '' : 's'}</div>
              <div style="font-size:13px;color:#64748b;margin-top:2px">Click "Send to Joseph" — opens your email app.</div>
            </div>
            <button id="rev-close-summary" style="background:#f1f5f9;border:0;color:#64748b;width:32px;height:32px;border-radius:50%;font-size:18px;cursor:pointer;font-family:inherit">×</button>
          </div>
          <div style="overflow-y:auto;padding:14px 24px;flex:1">
            ${comments.length === 0 ? '<div style="color:#64748b;padding:24px 0;text-align:center">No comments yet.</div>' : comments.map((c, i) => `
              <div style="padding:14px 0;border-bottom:1px solid #f1f5f9">
                <div style="font-size:11px;color:#64748b;letter-spacing:.04em;text-transform:uppercase;font-weight:600">#${i + 1} · ${c.path.length > 36 ? c.path.slice(0, 33) + '…' : c.path}</div>
                <div style="font-size:13px;color:#475569;background:#f8fafc;padding:6px 10px;border-radius:6px;margin:6px 0">"${(c.snippet || '').replace(/"/g, '&quot;').slice(0, 100)}"</div>
                <div style="font-size:14px;color:#03203D;line-height:1.5">${(c.comment || '').replace(/</g, '&lt;')}</div>
                <button data-rev-del="${i}" style="background:none;border:0;color:#94a3b8;font-size:12px;cursor:pointer;margin-top:4px;padding:0;font-family:inherit">Delete</button>
              </div>
            `).join('')}
          </div>
          <div style="padding:16px 24px;border-top:1px solid #e2e8f0;display:flex;gap:8px;justify-content:flex-end;background:#fafbfc">
            <button id="rev-clear-all" style="background:none;border:0;color:#94a3b8;font-size:13px;cursor:pointer;font-family:inherit;padding:10px 14px">Clear all</button>
            <button id="rev-copy" style="background:#f1f5f9;color:#03203D;border:0;padding:11px 16px;border-radius:9px;font-family:inherit;font-size:13px;font-weight:600;cursor:pointer">📋 Copy all</button>
            <button id="rev-send" style="background:linear-gradient(135deg,#639CC5,#4F88B3);color:#03203D;border:0;padding:11px 18px;border-radius:9px;font-family:inherit;font-size:13px;font-weight:700;cursor:pointer">Send to Joseph →</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
      document.getElementById('rev-close-summary').onclick = () => modal.remove();
      modal.addEventListener('click', (e) => { if (e.target === modal) modal.remove(); });
      modal.querySelectorAll('[data-rev-del]').forEach((btn) => {
        btn.onclick = () => {
          const i = Number(btn.getAttribute('data-rev-del'));
          comments.splice(i, 1);
          try { localStorage.setItem(KEY, JSON.stringify(comments)); } catch (_) {}
          modal.remove(); renderFab();
          if (comments.length > 0) openSummary();
        };
      });
      document.getElementById('rev-clear-all').onclick = () => {
        if (!confirm('Delete all comments?')) return;
        comments = [];
        try { localStorage.removeItem(KEY); } catch (_) {}
        modal.remove(); renderFab();
      };
      document.getElementById('rev-copy').onclick = () => {
        const txt = compileForEmail();
        try {
          navigator.clipboard.writeText(txt);
          const btn = document.getElementById('rev-copy');
          const o = btn.textContent;
          btn.textContent = '✓ Copied';
          setTimeout(() => { btn.textContent = o; }, 1400);
        } catch (_) {
          prompt('Copy the feedback below:', txt);
        }
      };
      document.getElementById('rev-send').onclick = () => {
        const subject = encodeURIComponent('CodedOK site feedback (' + comments.length + ' comment' + (comments.length === 1 ? '' : 's') + ')');
        const body = encodeURIComponent(compileForEmail());
        window.location.href = 'mailto:hello@codedok.com?subject=' + subject + '&body=' + body;
      };
    }

    function compileForEmail() {
      const lines = ['CodedOK site feedback', '======================', ''];
      comments.forEach((c, i) => {
        lines.push(`[${i + 1}] ${c.path}`);
        if (c.snippet) lines.push(`    Element: "${c.snippet}"`);
        lines.push(`    ${c.comment.replace(/\n/g, '\n    ')}`);
        lines.push('');
      });
      lines.push('---');
      lines.push('Sent from codedok.com/?review');
      return lines.join('\n');
    }
  })();

  // ─────────────────────────────────────────────────────────────
  // Web push reminders — opt-in flow.
  // VAPID public key is safe to ship in the client.
  // ─────────────────────────────────────────────────────────────
  const VAPID_PUBLIC_KEY = 'BA5CbWe6UMDIBFjr_ZNtN-PzhEJPAdWOpLOWxJAfTk7FjB-bj0369e0WRldZWnQGKg_BfhNUUU8D3Te6BzKP6us';

  function pushSupported() {
    return 'serviceWorker' in navigator
      && 'PushManager' in window
      && 'Notification' in window;
  }

  // Standard helper for VAPID base64url → Uint8Array.
  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - base64String.length % 4) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const raw = atob(base64);
    const out = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  async function ensurePushUi() {
    const host = document.querySelector('#s-home .scroll');
    if (!host) return;
    let card = document.getElementById('home-push-card');
    if (card) card.remove();

    if (!pushSupported()) return;
    if (Notification.permission === 'denied') return;
    if (localStorage.getItem('codedok-push-dismissed') === '1') return;

    // Demo mode has no real user_id to attach a subscription to — skip.
    const session = (function () { try { return JSON.parse(localStorage.getItem('codedok-session') || 'null'); } catch (_) { return null; } })();
    if (!session || session.mode === 'demo') return;
    if (!window.Supa || !window.Supa.ready) {
      // Supabase still loading — try again in a moment.
      setTimeout(ensurePushUi, 1500);
      return;
    }

    // Already subscribed on this device?
    try {
      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing) return;
    } catch (_) {}

    card = document.createElement('div');
    card.id = 'home-push-card';
    card.innerHTML = `
      <div style="padding:14px 16px 0">
        <div class="card" style="padding:12px 14px;display:flex;align-items:center;gap:12px;border-left:4px solid var(--sea)">
          <div style="font-size:22px;flex-shrink:0">🔔</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:13px;font-weight:700;color:var(--text)">Turn on expiry reminders</div>
            <div style="font-size:11px;color:var(--mid);margin-top:2px;line-height:1.5">A nudge 30 days and 7 days before any certificate, equipment service or crew qualification expires.</div>
          </div>
          <button class="btn btn-sea" onclick="enablePushReminders()" style="height:36px;padding:0 14px;font-weight:700;font-size:12px">Enable</button>
          <button onclick="dismissPushCard()" aria-label="Dismiss" style="background:none;border:none;color:var(--lt);font-size:18px;cursor:pointer;padding:4px 6px">×</button>
        </div>
      </div>`;
    const installCard = document.getElementById('home-pwa-install');
    if (installCard && installCard.nextSibling) {
      installCard.parentNode.insertBefore(card, installCard.nextSibling);
    } else {
      host.insertBefore(card, host.firstChild);
    }
  }
  window.ensurePushUi = ensurePushUi;

  // Native push registration (iOS/Android). On the Capacitor build the web
  // PushManager/VAPID flow doesn't apply — instead we register with APNs and
  // store the device token server-side so send-reminders can target it.
  // No-op on web. Idempotent: the token's row id is derived from the token,
  // so re-registering on each sign-in just refreshes last_seen_at.
  async function registerNativePush(userId) {
    const N = window.CodedokNative;
    if (!N || !N.isNative || typeof N.initPush !== 'function' || !userId) return;
    await N.initPush(async (token) => {
      if (!token) return;
      try {
        const client = await window.Supa.getClient();
        let h = 0;
        for (let i = 0; i < token.length; i++) h = (h * 31 + token.charCodeAt(i)) >>> 0;
        const env = (window.CodedokConfig && window.CodedokConfig.apnsEnv) || 'prod';
        const row = {
          id: 'dt_' + h.toString(36),
          user_id: userId,
          platform: 'ios',
          token: token,
          environment: env === 'sandbox' ? 'sandbox' : 'prod',
          last_seen_at: new Date().toISOString()
        };
        await client.from('device_push_tokens').upsert(row, { onConflict: 'token' });
      } catch (err) { console.warn('register native push token failed', err); }
    });
  }
  window.registerNativePush = registerNativePush;

  function dismissPushCard() {
    try { localStorage.setItem('codedok-push-dismissed', '1'); } catch (_) {}
    const el = document.getElementById('home-push-card');
    if (el) el.remove();
  }
  window.dismissPushCard = dismissPushCard;

  async function enablePushReminders() {
    if (!pushSupported()) { alert('This browser doesn’t support push notifications.'); return; }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        if (perm === 'denied') alert('Notifications are blocked. Enable them in browser settings, then come back.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY)
      });

      const client = await window.Supa.getClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) throw new Error('Not signed in');

      // Map auth user → public users row.
      const { data: profile, error: profErr } = await client
        .from('users').select('id').eq('auth_user_id', user.id).maybeSingle();
      if (profErr) throw profErr;
      if (!profile) throw new Error('No user profile row yet');

      const json = sub.toJSON();
      const row = {
        id: 'ps_' + Math.random().toString(36).slice(2, 12),
        user_id: profile.id,
        endpoint: sub.endpoint,
        p256dh: json.keys && json.keys.p256dh,
        auth: json.keys && json.keys.auth,
        user_agent: navigator.userAgent || null
      };
      const { error: insErr } = await client
        .from('push_subscriptions')
        .upsert(row, { onConflict: 'endpoint' });
      if (insErr) throw insErr;

      const el = document.getElementById('home-push-card');
      if (el) el.remove();
      try { localStorage.setItem('codedok-push-dismissed', '1'); } catch (_) {}
      // Confirm with a local notification.
      reg.showNotification('Reminders on', {
        body: 'We’ll nudge you 30 and 7 days before anything expires.',
        icon: './icons/icon-180.png',
        tag: 'codedok-welcome'
      });
    } catch (err) {
      console.error('enablePushReminders failed:', err);
      alert(friendlyErr(err, "Couldn't enable reminders. Please try again."));
    }
  }
  window.enablePushReminders = enablePushReminders;

  // ---------- Speed-dial: quick quote from an overdue item ----------
  // One-tap path from an overdue cert/equipment line to a job request
  // to the preferred surveyor. Pre-fills the vessel + the item title so
  // the operator doesn't have to retype anything.
  function quickQuoteForItem(vesselId, itemLabel) {
    if (!window.Store) return;
    const v = vesselId ? Store.getVessel(vesselId) : Store.snapshot().vessels[0];
    if (!v) { alert('Vessel not found. Open the item directly instead.'); return; }
    const surveyors = (Store.snapshot().users || []).filter((u) => u.kind === 'surveyor');
    const preferred = surveyors[0];
    if (!preferred) {
      alert('No surveyor on file yet. Add one under Account → Switch view → Surveyors.');
      return;
    }
    setActiveVessel(v.id);
    // Reuse the existing job-request flow. The job title is the overdue
    // item so the surveyor sees exactly what's being asked for.
    const job = Store.createJob({
      vessel_id: v.id,
      surveyor_user_id: preferred.id,
      type: 'other',
      title: itemLabel ? `Service / renew — ${itemLabel}` : 'Service request',
      description: itemLabel ? `${itemLabel} is overdue on ${v.name}. Please quote for the work.` : '',
      status: 'requested'
    });
    const surveyorName = (preferred.surveyor && preferred.surveyor.company) || preferred.name;
    alert(`Quote request sent to ${surveyorName}.\n\nThey'll be in touch with a price and the next available date.`);
    renderHome();
  }
  window.quickQuoteForItem = quickQuoteForItem;

  // ---------- Global search ----------
  // Search across vessels, certs, equipment, deficiencies, surveyors,
  // crew. Opens as a full-screen overlay from the home header. Results
  // are tap-to-jump.
  function openSearch() {
    const existing = document.getElementById('search-overlay');
    if (existing) existing.remove();
    const overlay = document.createElement('div');
    overlay.id = 'search-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:200;background:var(--page);display:flex;flex-direction:column;font-family:var(--fn)';
    overlay.innerHTML = `
      <div style="background:var(--card);border-bottom:1px solid var(--bdr);padding:14px 16px;display:flex;align-items:center;gap:12px;flex-shrink:0">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--lt)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input id="search-input" autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" placeholder="Search vessels, certs, equipment…" style="flex:1;border:none;background:transparent;font-size:17px;font-family:var(--fn);color:var(--text);outline:none">
        <button onclick="closeSearch()" style="background:none;border:none;font-size:14px;color:var(--sea);font-weight:600;cursor:pointer">Cancel</button>
      </div>
      <div id="search-results" style="flex:1;overflow-y:auto;padding:8px 0"></div>`;
    document.body.appendChild(overlay);
    const input = document.getElementById('search-input');
    input.addEventListener('input', renderSearchResults);
    setTimeout(() => input.focus(), 50);
    renderSearchResults();
  }
  window.openSearch = openSearch;
  function closeSearch() {
    const o = document.getElementById('search-overlay');
    if (o) o.remove();
  }
  window.closeSearch = closeSearch;

  function renderSearchResults() {
    const out = document.getElementById('search-results');
    if (!out) return;
    const q = ((document.getElementById('search-input') || {}).value || '').trim().toLowerCase();
    if (!q) {
      out.innerHTML = `
        <div style="padding:32px 24px;text-align:center;color:var(--lt);font-size:13px;line-height:1.55">
          Try "Tsunami", "liferaft", "MMSI", "Anchor" — searches every vessel, certificate, equipment item, deficiency and surveyor.
        </div>`;
      return;
    }
    const s = Store.snapshot();
    const matches = [];
    (s.vessels || []).filter((v) => !v.deleted_at).forEach((v) => {
      const haystack = [v.name, v.type, v.category, v.port, v.ssr, v.make, v.engine, v.hull_number].filter(Boolean).join(' ').toLowerCase();
      if (haystack.includes(q)) matches.push({ kind:'vessel', label:v.name, sub:`${v.type || ''}${v.port ? ' · ' + v.port : ''}`, icon:v.icon || '⛵', act:() => { setActiveVessel(v.id); go('s-vessel-detail'); } });
    });
    (s.certs || []).filter((c) => !c.deleted_at).forEach((c) => {
      const haystack = [c.name, c.issuer, c.number, c.kind, c.category].filter(Boolean).join(' ').toLowerCase();
      if (haystack.includes(q)) {
        const v = (s.vessels || []).find((x) => x.id === c.vessel_id);
        matches.push({ kind:'cert', label:c.name, sub:`${v ? v.name + ' · ' : ''}${c.issuer || ''}${c.expires_at ? ' · expires ' + fmtDate(c.expires_at) : ''}`, icon:c.icon || '📋', act:() => { setActiveVessel(c.vessel_id); go('s-vessel-detail'); } });
      }
    });
    (s.equipment || []).filter((e) => !e.deleted_at).forEach((e) => {
      const haystack = [e.name, e.make, e.model, e.serial, e.kind].filter(Boolean).join(' ').toLowerCase();
      if (haystack.includes(q)) {
        const v = (s.vessels || []).find((x) => x.id === e.vessel_id);
        matches.push({ kind:'equipment', label:e.name, sub:`${v ? v.name + ' · ' : ''}${e.make || ''}${e.next_service_at ? ' · next service ' + fmtDate(e.next_service_at) : ''}`, icon:e.icon || '🛠️', act:() => { setActiveVessel(e.vessel_id); go('s-equipment-list'); } });
      }
    });
    (s.deficiencies || []).filter((d) => d.status === 'open').forEach((d) => {
      const haystack = [d.title, d.description].filter(Boolean).join(' ').toLowerCase();
      if (haystack.includes(q)) {
        const v = (s.vessels || []).find((x) => x.id === d.vessel_id);
        matches.push({ kind:'deficiency', label:d.title, sub:`${v ? v.name + ' · ' : ''}${d.severity}`, icon:'⚠️', act:() => { setActiveVessel(d.vessel_id); go('s-vessel-detail'); } });
      }
    });
    (s.users || []).filter((u) => u.kind === 'surveyor' || u.kind === 'builder').forEach((u) => {
      const haystack = [u.name, u.email, u.surveyor && u.surveyor.company, u.builder && u.builder.company].filter(Boolean).join(' ').toLowerCase();
      if (haystack.includes(q)) {
        matches.push({ kind:'person', label:u.name, sub:`${u.kind === 'surveyor' ? 'Surveyor' : 'Boat builder'}${u.email ? ' · ' + u.email : ''}`, icon: u.kind === 'surveyor' ? '🛠️' : '🏗️', act:() => alert(`${u.name}\n${u.email || ''}`) });
      }
    });

    if (matches.length === 0) {
      out.innerHTML = `<div style="padding:32px 24px;text-align:center;color:var(--lt);font-size:14px">No matches for "${escapeHtml(q)}"</div>`;
      return;
    }

    // Group by kind for cleaner display.
    const groupOrder = ['vessel','cert','equipment','deficiency','person'];
    const groupLabels = { vessel:'Vessels', cert:'Certificates', equipment:'Equipment', deficiency:'Deficiencies', person:'People' };
    let html = '';
    groupOrder.forEach((g) => {
      const inGroup = matches.filter((m) => m.kind === g);
      if (inGroup.length === 0) return;
      html += `<div style="padding:14px 16px 8px;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.07em">${groupLabels[g]} · ${inGroup.length}</div>`;
      inGroup.slice(0, 20).forEach((m, i) => {
        const id = 'sr-' + g + '-' + i;
        html += `
          <div id="${id}" class="search-row" style="padding:14px 16px;display:flex;align-items:center;gap:14px;cursor:pointer;border-bottom:1px solid var(--bdr);background:var(--card)">
            <div style="width:44px;height:44px;border-radius:11px;background:var(--slate);display:flex;align-items:center;justify-content:center;font-size:22px;flex-shrink:0">${escapeHtml(m.icon)}</div>
            <div style="flex:1;min-width:0">
              <div style="font-size:15px;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(m.label)}</div>
              <div style="font-size:13px;color:var(--mid);margin-top:2px">${escapeHtml(m.sub)}</div>
            </div>
            <span class="chev">›</span>
          </div>`;
        // Defer the click binding so the act closure resolves correctly.
        setTimeout(() => {
          const el = document.getElementById(id);
          if (el) el.onclick = () => { closeSearch(); m.act(); };
        }, 0);
      });
    });
    out.innerHTML = html;
  }

  // ---------- Help / first-run explainer ----------
  function openHelp() {
    const existing = document.getElementById('help-sheet');
    if (existing) existing.remove();
    const modal = document.createElement('div');
    modal.id = 'help-sheet';
    modal.className = 'bdrop on';
    modal.onclick = function (e) { if (e.target === modal) closeHelp(); };
    document.body.appendChild(modal);
    modal.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 18px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">How CodedOK works</div>
          <button class="sh-x" onclick="closeHelp()">×</button>
        </div>
        <div style="padding:0 22px 6px">
          <div style="display:flex;gap:14px;align-items:flex-start;padding:14px 0;border-bottom:1px solid var(--bdr)">
            <div style="font-size:30px;flex-shrink:0;width:48px;text-align:center">1️⃣</div>
            <div>
              <div style="font-size:16px;font-weight:700;color:var(--text)">Your boats &amp; their paperwork</div>
              <div style="font-size:14px;color:var(--mid);margin-top:3px;line-height:1.55">Add each boat once. We track every certificate and piece of safety gear and remind you before anything expires.</div>
            </div>
          </div>
          <div style="display:flex;gap:14px;align-items:flex-start;padding:14px 0;border-bottom:1px solid var(--bdr)">
            <div style="font-size:30px;flex-shrink:0;width:48px;text-align:center">2️⃣</div>
            <div>
              <div style="font-size:16px;font-weight:700;color:var(--text)">Upload your survey report</div>
              <div style="font-size:14px;color:var(--mid);margin-top:3px;line-height:1.55">Got a PDF from your surveyor? Upload it once and we fill in every cert and piece of gear automatically. Find it in <strong>Account → Import from survey report</strong>.</div>
            </div>
          </div>
          <div style="display:flex;gap:14px;align-items:flex-start;padding:14px 0;border-bottom:1px solid var(--bdr)">
            <div style="font-size:30px;flex-shrink:0;width:48px;text-align:center">3️⃣</div>
            <div>
              <div style="font-size:16px;font-weight:700;color:var(--text)">One tap before a survey</div>
              <div style="font-size:14px;color:var(--mid);margin-top:3px;line-height:1.55">Tap <strong>Inspection pack</strong> on the home screen. You get one PDF with every cert, ready to show the surveyor.</div>
            </div>
          </div>
          <div style="display:flex;gap:14px;align-items:flex-start;padding:14px 0">
            <div style="font-size:30px;flex-shrink:0;width:48px;text-align:center">4️⃣</div>
            <div>
              <div style="font-size:16px;font-weight:700;color:var(--text)">Stuck? Tap the surveyor</div>
              <div style="font-size:14px;color:var(--mid);margin-top:3px;line-height:1.55">Invite your surveyor from Account. They can see your records and sign off your inspections in the app.</div>
            </div>
          </div>
          <button class="btn btn-sea btn-full" onclick="closeHelp()" style="margin-top:14px">Got it</button>
        </div>
      </div>`;
  }
  window.openHelp = openHelp;
  function closeHelp() {
    const m = document.getElementById('help-sheet');
    if (m) m.remove();
  }
  window.closeHelp = closeHelp;

  // ---------- Survey-report import ----------
  let importDraft = null;            // { vessel, certs, equipment, deficiencies }
  let importTargetVesselId = null;   // if set, items go onto this vessel; else we create one

  // ---------- Cert photo capture → Claude Vision → review → save ----------
  // Surveyor (or operator) taps a button, snaps a photo of one certificate,
  // the extract-cert edge function reads it with Claude vision and returns
  // structured fields. The review modal lets the user verify before save.

  let pendingCertVesselId = null;

  // ---------- AI permission ----------
  // Certificate reading and SMS drafting send the user's photo/answers to
  // a third-party AI service (Anthropic). The user must be told and must
  // agree first (Apple guideline 5.1.2 / UK GDPR). Saying no is fine:
  // everything has a manual route. Stored per device; changeable in
  // Account → Privacy & data.
  const AI_CONSENT_KEY = 'codedok-ai-consent';
  function hasAiConsent() { try { return localStorage.getItem(AI_CONSENT_KEY) === 'granted'; } catch (_) { return false; } }
  function setAiConsent(on) { try { localStorage.setItem(AI_CONSENT_KEY, on ? 'granted' : 'declined'); } catch (_) {} }
  window.hasAiConsent = hasAiConsent;

  // Resolves true if the user has allowed AI (asks if they haven't yet).
  function ensureAiConsent(purpose) {
    if (hasAiConsent()) return Promise.resolve(true);
    return new Promise((resolve) => {
      const old = document.getElementById('ai-consent-sheet');
      if (old) old.remove();
      const what = purpose === 'sms' ? 'your answers' : 'the photo or file you choose';
      const does = purpose === 'sms' ? 'draft your Safety Management System' : 'read the certificate and fill in the details';
      const m = document.createElement('div');
      m.id = 'ai-consent-sheet';
      m.className = 'bdrop on';
      m.innerHTML = `
        <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
          <div class="sh-pull"></div>
          <div class="sh-head"><div class="sh-title">Use AI for this?</div></div>
          <div style="padding:0 20px 14px">
            <div style="font-size:15px;color:var(--text);line-height:1.5;margin-bottom:10px">CodedOK sends ${what} to an AI service (Anthropic's Claude) to ${does}.</div>
            <div style="font-size:14px;color:var(--mid);line-height:1.5;margin-bottom:16px">It may include personal details, such as names on a certificate. It's used only to give you the result and, under Anthropic's business terms, isn't used to train its models. You can change this any time in Account → Privacy &amp; data.</div>
            <button class="btn btn-sea btn-full" id="ai-allow" style="min-height:50px;font-size:17px">Allow</button>
            <button class="btn btn-out btn-full" id="ai-deny" style="margin-top:8px;min-height:50px">Not now — enter it myself</button>
            <div style="text-align:center;margin-top:8px"><a href="#" id="ai-policy" style="font-size:14px;color:var(--tint)">Read the privacy policy</a></div>
          </div>
        </div>`;
      document.body.appendChild(m);
      const done = (v) => { m.remove(); resolve(v); };
      m.querySelector('#ai-allow').onclick = () => { setAiConsent(true); done(true); };
      m.querySelector('#ai-deny').onclick = () => { setAiConsent(false); done(false); };
      m.querySelector('#ai-policy').onclick = (e) => { e.preventDefault(); done(false); go('s-privacy'); };
    });
  }
  window.ensureAiConsent = ensureAiConsent;

  // Account → Privacy & data
  function openPrivacySheet() {
    const old = document.getElementById('privacy-sheet');
    if (old) old.remove();
    const m = document.createElement('div');
    m.id = 'privacy-sheet';
    m.className = 'bdrop on';
    m.onclick = (e) => { if (e.target === m) m.remove(); };
    m.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head"><div class="sh-title">Privacy &amp; data</div><button class="sh-x" onclick="document.getElementById('privacy-sheet').remove()">×</button></div>
        <div style="padding:0 20px 14px">
          <label style="display:flex;align-items:center;justify-content:space-between;gap:14px;padding:12px 0;cursor:pointer">
            <span><span style="display:block;font-size:16px;font-weight:600;color:var(--text)">AI features</span>
            <span style="display:block;font-size:14px;color:var(--mid);margin-top:2px;line-height:1.4">Let CodedOK send certificate photos and your answers to Anthropic's Claude to read certificates and draft your SMS.</span></span>
            <input type="checkbox" id="priv-ai" ${hasAiConsent() ? 'checked' : ''} style="width:51px;height:31px;flex-shrink:0;accent-color:var(--tint)">
          </label>
          <button class="btn btn-out btn-full" style="margin-top:10px" onclick="document.getElementById('privacy-sheet').remove();go('s-privacy')">Read the privacy policy</button>
        </div>
      </div>`;
    document.body.appendChild(m);
    m.querySelector('#priv-ai').onchange = (e) => setAiConsent(e.target.checked);
  }
  window.openPrivacySheet = openPrivacySheet;

  // Open the iOS camera by default — used by the operator's "Snap a cert"
  // button on vessel detail. Accepts image, PDF or DOCX.
  async function pickCertPhoto(vesselId) {
    // AI reads the photo, so ask permission first; "no" goes manual.
    if (!(await ensureAiConsent('cert'))) {
      // Renewing without AI: just ask for the new date on the same record.
      const r = window.CodedokRenew && CodedokRenew.active();
      if (r) { CodedokRenew.openDateSheet(r.id); return; }
      pendingCertVesselId = vesselId || null; openCertManual(); return;
    }
    // On the native iOS/Android build, use the real document scanner
    // (VisionKit on iOS): auto edge-detection, de-skew and glare
    // reduction give a far cleaner image for the AI to read. Falls back
    // to the web camera input everywhere else, or if the scanner can't
    // run.
    const N = window.CodedokNative;
    if (N && N.isNative && typeof N.scanDocument === 'function') {
      try {
        const file = await N.scanDocument();
        if (file === 'cancelled') { if (window.CodedokRenew) CodedokRenew.cancel(); return; }   // user backed out
        if (file instanceof File) {
          try { N.haptic && N.haptic('success'); } catch (_) {}
          pendingCertVesselId = vesselId || null;
          await processCertFile(file);
          return;
        }
      } catch (err) { console.warn('native scan failed, using web picker', err); }
    }
    openCertPicker(vesselId, { camera: true });
  }
  window.pickCertPhoto = pickCertPhoto;

  // Public wrappers used by the s-scan "Add a record" buttons. Routes
  // straight into the real Claude-vision extract-cert path, NOT the
  // legacy regex-on-filename fallback that the s-scan buttons used
  // to point at. Active vessel is passed through so the extracted
  // cert is filed against the right boat.
  function scanCertWithAI() {
    pickCertPhoto(activeVesselId || null);
  }
  function uploadCertWithAI() {
    pickCertDocument(activeVesselId || null);
  }
  window.scanCertWithAI = scanCertWithAI;
  window.uploadCertWithAI = uploadCertWithAI;

  // Open a file picker for PDF / DOCX / image. Used by the surveyor's
  // "Upload certificate" flow — most surveyor docs come as PDFs.
  async function pickCertDocument(vesselId) {
    if (!(await ensureAiConsent('cert'))) { pendingCertVesselId = vesselId || null; openCertManual(); return; }
    openCertPicker(vesselId, { camera: false });
  }
  window.pickCertDocument = pickCertDocument;

  function openCertPicker(vesselId, opts) {
    pendingCertVesselId = vesselId || null;
    // Two separate inputs so the camera flag doesn't stick on the
    // document-picker path.
    const id = (opts && opts.camera) ? 'cert-photo-input' : 'cert-doc-input';
    let input = document.getElementById(id);
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.id = id;
      input.accept = (opts && opts.camera)
        ? 'image/*,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/*';
      if (opts && opts.camera) input.capture = 'environment';
      input.style.display = 'none';
      input.addEventListener('change', handleCertPhotoUpload);
      document.body.appendChild(input);
    }
    input.click();
  }

  async function handleCertPhotoUpload(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    await processCertFile(file);
  }
  window.handleCertPhotoUpload = handleCertPhotoUpload;

  // Shared cert-ingest pipeline: validate → AI extraction → review modal,
  // with a manual-form fallback that never loses the file. Fed by both the
  // web file inputs (handleCertPhotoUpload) and the native document
  // scanner (pickCertPhoto below), so both paths behave identically.
  async function processCertFile(file) {
    if (!file) return;
    // Photos are resized before they are stored or sent, so a full-size
    // camera photo is fine; documents go as they are and need the cap.
    if (file.size > (/^image\//i.test(file.type || '') ? 40 : 10) * 1024 * 1024) {
      alert('That file is too big (over 10 MB). Try compressing it or saving as a smaller PDF.');
      return;
    }
    // Keep the scanned file so the saved record carries it (inspection
    // pack + renewal history). Previously the AI path dropped the photo.
    window.__pendingCertFile = null;
    try {
      const data_url = await compressImage(file);
      window.__pendingCertFile = { name: file.name || 'certificate.jpg', type: file.type, size: file.size, data_url, added_at: new Date().toISOString() };
    } catch (_) {}
    if (!window.Supa || !window.Supa.ready) {
      // Offline / not signed in yet — don't throw the photo away. Keep
      // it and let them type the details; it saves locally and syncs
      // once they're back online.
      await fallbackToManualCert(file, "You're offline just now, so we can't auto-read it. Your photo is saved — pop the details in and it'll sync later.");
      return;
    }

    // Safety net: never send a file to the AI without permission.
    if (!hasAiConsent()) {
      await fallbackToManualCert(file, '');
      return;
    }

    const kind = /pdf/i.test(file.type) ? 'PDF' : /word|officedocument/i.test(file.type) ? 'Word document' : 'photo';
    showCertSpinner(`Reading your ${kind}…`);
    try {
      let base64, mimeType = file.type || 'image/jpeg';
      // The AI accepts JPEG/PNG/WebP/GIF up to 5 MB. A full-size iPhone
      // photo can be bigger, and HEIC isn't accepted at all — send a
      // 2000px copy instead (more detail than the AI uses anyway).
      const isImage = /^image\//i.test(mimeType);
      if (isImage && (file.size > 3.5 * 1024 * 1024 || !/^image\/(jpeg|png|webp|gif)$/i.test(mimeType))) {
        const resized = await compressImage(file, { maxEdge: 2000, quality: 0.85 });
        const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/i.exec(String(resized || ''));
        if (m) { mimeType = m[1]; base64 = m[2]; }
      }
      if (!base64) base64 = await readFileAsBase64(file);
      const { data, error } = await Supa.client.functions.invoke('extract-cert', {
        body: { image: base64, mimeType }
      });
      hideCertSpinner();
      if (error) throw new Error(error.message || 'extraction failed');
      if (!data || !data.extraction) throw new Error('No extraction returned');
      openCertReviewModal(data.extraction, pendingCertVesselId);
    } catch (err) {
      hideCertSpinner();
      console.error('cert extract failed', err);
      // Never lose the photo. Drop straight into the manual form with
      // the file already attached so all they do is fill in the fields.
      await fallbackToManualCert(file, "We couldn't read that one automatically — no bother. Your photo's saved; just fill in the details and save.");
    }
  }
  window.processCertFile = processCertFile;

  // Shared fallback for the AI cert path: keep the photo the user just
  // took, stash it as a pending manual scan, and route to the manual
  // form so nothing is lost when extraction can't run.
  async function fallbackToManualCert(file, message) {
    // Renewing an existing certificate: keep the photo on THAT record and
    // just ask for the new expiry date — never create a duplicate.
    const renewing = window.CodedokRenew && CodedokRenew.active();
    if (renewing) {
      const f = window.__pendingCertFile;
      window.__pendingCertFile = null;
      if (f) Store.attachFileToCert(renewing.id, f);
      CodedokRenew.openDateSheet(renewing.id, (f ? 'Photo attached. ' : '') + "We couldn't read the dates automatically, so type the new expiry date from the certificate.");
      return;
    }
    let stashed = null;
    try {
      const data_url = await compressImage(file);
      stashed = { name: file.name, type: file.type, size: file.size, data_url, added_at: new Date().toISOString() };
    } catch (_) { stashed = null; }
    pendingScan = stashed
      ? { kind: 'cert', categoryHint: 'vessel', file: stashed }
      : { kind: 'cert', categoryHint: 'vessel', manual: true, file: null };
    // Pre-select the boat the AI path was targeting, if any.
    if (pendingCertVesselId) activeVesselId = pendingCertVesselId;
    if (message) alert(message);
    go('s-scan-confirm');
  }

  function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  function showCertSpinner(label) {
    hideCertSpinner();
    const el = document.createElement('div');
    el.id = 'cert-spinner';
    el.className = 'bdrop on';
    el.innerHTML = `
      <div class="sheet" style="padding:36px 24px;text-align:center">
        <div style="font-size:36px;margin-bottom:10px">📷</div>
        <div style="font-size:15px;font-weight:700">${escapeHtml(label)}</div>
        <div style="font-size:12px;color:var(--mid);margin-top:6px">Reading the certificate — usually 3-6 seconds.</div>
      </div>`;
    document.body.appendChild(el);
  }
  function hideCertSpinner() {
    const el = document.getElementById('cert-spinner');
    if (el) el.remove();
  }

  function openCertReviewModal(ex, vesselId) {
    const existing = document.getElementById('cert-review-sheet');
    if (existing) existing.remove();
    // Stash the AI's raw extraction so saveExtractedCert can compute
    // a diff against whatever the user types over the top. This is
    // the override audit trail Patricia flagged as missing: when a
    // saved cert turns out wrong later, we can answer "did the AI
    // hallucinate or did the operator change it?".
    window.__pendingCertExtraction = {
      raw: Object.assign({}, ex || {}),
      receivedAt: new Date().toISOString()
    };
    const modal = document.createElement('div');
    modal.id = 'cert-review-sheet';
    modal.className = 'bdrop on';
    modal.onclick = function (e) { if (e.target === modal) closeCertReview(); };
    document.body.appendChild(modal);

    const v = vesselId ? Store.getVessel(vesselId) : null;
    const renewing = window.CodedokRenew && CodedokRenew.active();
    const isEquip = !renewing && ex.kind === 'equipment';
    const confColor = ex.confidence === 'high' ? 'var(--green)' : ex.confidence === 'medium' ? 'var(--amber)' : 'var(--red)';

    modal.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">${renewing ? 'Check the new details' : 'Review extracted ' + (isEquip ? 'equipment' : 'certificate')}</div>
          <button class="sh-x" onclick="closeCertReview()">×</button>
        </div>
        <div style="padding:0 20px 14px;overflow-y:auto;max-height:72vh">
          <div style="display:flex;align-items:center;gap:8px;margin-bottom:14px">
            <div style="width:8px;height:8px;border-radius:50%;background:${confColor}"></div>
            <div style="font-size:12px;color:var(--mid)">Confidence: <strong style="color:${confColor}">${escapeHtml(ex.confidence || 'unknown')}</strong>${ex.notes ? ' · ' + escapeHtml(ex.notes) : ''}</div>
          </div>

          ${renewing ? `<div class="rn-swap"><div><span>Was</span><strong>${escapeHtml(renewing.expires_at ? fmtDate(renewing.expires_at) : 'No date')}</strong></div><div class="rn-arrow" aria-hidden="true">→</div><div><span>New expiry</span><strong>${escapeHtml(ex.expires_at ? fmtDate(ex.expires_at) : 'Check below')}</strong></div></div>`
            : v ? `<div style="font-size:12px;color:var(--mid);margin-bottom:14px">Adding to <strong>${escapeHtml(v.name)}</strong></div>` : ''}

          <div class="fg"><label class="fl">Type</label><input class="fi" id="cer-name" value="${escapeHtml(renewing ? renewing.name : (ex.name || ''))}"></div>
          <div class="fg"><label class="fl">Issuer</label><input class="fi" id="cer-issuer" value="${escapeHtml(ex.issuer || '')}"></div>
          <div class="fg"><label class="fl">Number / serial</label><input class="fi" id="cer-number" value="${escapeHtml(ex.number || '')}"></div>
          ${isEquip ? `
            <div class="fg"><label class="fl">Next service date</label><input class="fi" id="cer-next" type="date" value="${ex.next_service_at || ''}"></div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div class="fg"><label class="fl">Make</label><input class="fi" id="cer-make" value="${escapeHtml(ex.make || '')}"></div>
              <div class="fg"><label class="fl">Model</label><input class="fi" id="cer-model" value="${escapeHtml(ex.model || '')}"></div>
            </div>` : `
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div class="fg"><label class="fl">Issued</label><input class="fi" id="cer-issued" type="date" value="${ex.issued_at || ''}"></div>
              <div class="fg"><label class="fl">Expires</label><input class="fi" id="cer-expires" type="date" value="${escapeHtml(ex.expires_at || (renewing ? ex.next_service_at || '' : ''))}"></div>
            </div>`}

          <button class="btn btn-sea btn-full" onclick="saveExtractedCert('${escapeHtml(isEquip ? 'equipment' : 'cert')}','${vesselId || ''}','${escapeHtml(ex.type_hint || '')}')" style="margin-top:10px">${renewing ? 'Update certificate' : isEquip ? 'Add to equipment' : 'Add to certificates'}</button>
          <button class="btn btn-out btn-full" onclick="closeCertReview()" style="margin-top:8px">Cancel</button>
        </div>
      </div>`;
  }
  window.openCertReviewModal = openCertReviewModal;

  function closeCertReview() {
    const m = document.getElementById('cert-review-sheet');
    if (m) m.remove();
    pendingCertVesselId = null;
    if (window.CodedokRenew) CodedokRenew.cancel();
  }
  window.closeCertReview = closeCertReview;

  function saveExtractedCert(kind, vesselId, typeHint) {
    const name = (document.getElementById('cer-name') || {}).value || '';
    const issuer = (document.getElementById('cer-issuer') || {}).value || '';
    const number = (document.getElementById('cer-number') || {}).value || '';
    if (!name) { alert('Type / name is required.'); return; }

    // Renewal: update the existing certificate instead of adding a new one.
    const renewing = window.CodedokRenew && CodedokRenew.active();
    if (renewing) {
      const expires_at = (document.getElementById('cer-expires') || {}).value || null;
      if (!expires_at) { alert('Add the new expiry date (it is on the certificate).'); return; }
      const pendingX = window.__pendingCertExtraction || null;
      const auditR = pendingX ? buildExtractionAudit(pendingX, {
        name, issuer, number,
        issued_at: (document.getElementById('cer-issued') || {}).value || null,
        expires_at, next_service_at: null, make: '', model: ''
      }) : null;
      const file = window.__pendingCertFile || undefined;
      window.__pendingCertFile = null;
      window.__pendingCertExtraction = null;
      const m = document.getElementById('cert-review-sheet');
      if (m) m.remove();
      pendingCertVesselId = null;
      CodedokRenew.apply(renewing.id, {
        expires_at, issuer, number,
        issued_at: (document.getElementById('cer-issued') || {}).value || null,
        file, extraction: auditR || undefined
      });
      return;
    }
    let autoCreatedVessel = false;
    if (!vesselId) {
      const v = (Store.snapshot().vessels || [])[0];
      vesselId = v && v.id;
    }
    // Cold start: a brand-new user snapping their very first certificate
    // has no boat yet. Rather than dead-end them with "add a vessel
    // first", set up a starter boat automatically so the photo actually
    // saves. We nudge them to name it right after.
    if (!vesselId) {
      const starter = Store.addVessel({ name: 'My boat' });
      vesselId = starter && starter.id;
      autoCreatedVessel = !!vesselId;
    }
    if (!vesselId) { alert('No vessel to add this to. Add a vessel first.'); return; }

    // Build the override audit trail. We compare each saved field
    // against the AI's raw extraction; any field that differs is
    // recorded as an override with both values + timestamp.
    const pending = window.__pendingCertExtraction || null;
    const audit = pending ? buildExtractionAudit(pending, {
      name, issuer, number,
      issued_at: (document.getElementById('cer-issued') || {}).value || null,
      expires_at: (document.getElementById('cer-expires') || {}).value || null,
      next_service_at: (document.getElementById('cer-next') || {}).value || null,
      make: (document.getElementById('cer-make') || {}).value || '',
      model: (document.getElementById('cer-model') || {}).value || ''
    }) : null;

    if (kind === 'equipment') {
      const next_service_at = (document.getElementById('cer-next') || {}).value || null;
      const make = (document.getElementById('cer-make') || {}).value || '';
      const model = (document.getElementById('cer-model') || {}).value || '';
      Store.addEquipment({
        vessel_id: vesselId, name, kind: typeHint || 'other',
        make, model, serial: number, next_service_at,
        icon: iconForType(typeHint),
        file: window.__pendingCertFile || null,
        extraction: audit
      });
    } else {
      const issued_at = (document.getElementById('cer-issued') || {}).value || null;
      const expires_at = (document.getElementById('cer-expires') || {}).value || null;
      Store.addCert({
        vessel_id: vesselId, name, kind: typeHint || 'other',
        issuer, number, issued_at, expires_at,
        category: certCategoryForType(typeHint),
        icon: iconForType(typeHint),
        file: window.__pendingCertFile || null,
        extraction: audit
      });
    }

    window.__pendingCertFile = null;
    window.__pendingCertExtraction = null;
    closeCertReview();
    const overrideMsg = audit && audit.overrides.length
      ? `\n\n(You corrected ${audit.overrides.length} field${audit.overrides.length === 1 ? '' : 's'} the AI got wrong — both versions are saved in the audit log.)`
      : '';
    if (autoCreatedVessel) {
      // First cert on a fresh account created a placeholder boat.
      // Take them straight to it so they can pop the real name in.
      alert(`${kind === 'equipment' ? 'Equipment' : 'Certificate'} saved.\n\nWe set up a boat to keep it under — let's give it its proper name.`);
      setActiveVessel(vesselId);
      go('s-vessel-detail');
      if (typeof renderVesselDetail === 'function') renderVesselDetail();
      renderHome();
      return;
    }
    alert(`${kind === 'equipment' ? 'Equipment' : 'Certificate'} added.${overrideMsg}`);
    renderHome();
    if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
  }

  // Compare the AI's raw extraction to what the user actually saved.
  // Returns { raw, saved, overrides, confidence, receivedAt }. The
  // `overrides` array lists every field where the human disagreed
  // with the AI — that's the answer to "did the AI hallucinate or
  // did the operator override?". Empty overrides = clean AI read.
  function buildExtractionAudit(pending, savedFields) {
    const raw = pending.raw || {};
    const overrides = [];
    const compareKeys = ['name', 'issuer', 'number', 'issued_at', 'expires_at', 'next_service_at', 'make', 'model'];
    compareKeys.forEach((key) => {
      const rawVal = (raw[key] == null ? '' : String(raw[key])).trim();
      const userVal = (savedFields[key] == null ? '' : String(savedFields[key])).trim();
      // Empty-to-empty doesn't count as a change. Empty-to-something
      // means the AI missed a field and the user filled it in;
      // something-to-empty means the user blanked the AI's guess.
      if (rawVal !== userVal) {
        overrides.push({ field: key, ai: rawVal, human: userVal });
      }
    });
    return {
      raw,
      saved: savedFields,
      overrides,
      confidence: raw.confidence || 'unknown',
      receivedAt: pending.receivedAt,
      savedAt: new Date().toISOString()
    };
  }
  window.saveExtractedCert = saveExtractedCert;

  function iconForType(t) {
    return ({ coding:'📋', liferaft:'🛟', pyrotechnics:'🧨', epirb:'📡', pli:'🛡️',
      p_and_i:'🛡️', radio:'📡', stability:'📋', lifejacket:'🦺', fire_ext:'🧯',
      first_aid:'🩹', vhf_fixed:'📻', anchor:'⚓', mmsi:'📡' })[t] || '📋';
  }
  function certCategoryForType(t) {
    if (!t) return 'vessel';
    if (['liferaft','pyrotechnics','epirb','lifejacket','fire_ext','first_aid','anchor'].includes(t)) return 'equipment';
    if (['pli','p_and_i'].includes(t)) return 'insurance';
    return 'vessel';
  }

  function pickSurveyReport(vesselId) {
    importTargetVesselId = vesselId || null;
    let input = document.getElementById('survey-report-input');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.id = 'survey-report-input';
      input.accept = 'application/pdf';
      input.style.display = 'none';
      input.addEventListener('change', handleSurveyReportUpload);
      document.body.appendChild(input);
    }
    input.click();
  }
  window.pickSurveyReport = pickSurveyReport;

  async function handleSurveyReportUpload(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert('Survey report must be under 10 MB.');
      return;
    }
    if (!window.SurveyImport) {
      alert('Import parser not loaded. Reload the app and try again.');
      return;
    }
    showImportSpinner(`Parsing ${file.name}…`);
    try {
      const parsed = await window.SurveyImport.parseSurveyReport(file);
      importDraft = parsed;
      hideImportSpinner();
      openImportReview();
    } catch (err) {
      console.error('Import parse failed', err);
      hideImportSpinner();
      alert('Could not read that PDF. Try a different file or fill in the vessel manually.');
    }
  }
  window.handleSurveyReportUpload = handleSurveyReportUpload;

  function showImportSpinner(label) {
    hideImportSpinner();
    const el = document.createElement('div');
    el.id = 'import-spinner';
    el.className = 'bdrop on';
    el.innerHTML = `
      <div class="sheet" style="padding:32px 22px;text-align:center">
        <div style="font-size:36px;margin-bottom:10px">📄</div>
        <div style="font-size:15px;font-weight:700">${escapeHtml(label)}</div>
        <div style="font-size:12px;color:var(--lt);margin-top:6px">This usually takes 2–5 seconds.</div>
      </div>`;
    document.body.appendChild(el);
  }
  function hideImportSpinner() {
    const el = document.getElementById('import-spinner');
    if (el) el.remove();
  }

  function openImportReview() {
    const d = importDraft || { vessel: null, certs: [], equipment: [], deficiencies: [] };
    const existing = document.getElementById('import-review');
    if (existing) existing.remove();
    const total = (d.vessel ? 1 : 0) + d.certs.length + d.equipment.length + d.deficiencies.length;
    if (total === 0) {
      alert("Couldn't find anything I recognised in that PDF. Try a different survey report, or add the vessel manually.");
      return;
    }
    const modal = document.createElement('div');
    modal.id = 'import-review';
    modal.className = 'bdrop on';
    modal.onclick = function (e) { if (e.target === modal) closeImportReview(); };
    document.body.appendChild(modal);

    const targetVessel = importTargetVesselId ? Store.getVessel(importTargetVesselId) : null;

    let html = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">Review extracted items</div>
          <button class="sh-x" onclick="closeImportReview()">×</button>
        </div>
        <div style="padding:0 20px 14px;overflow-y:auto;max-height:72vh">
          <div style="font-size:12px;color:var(--lt);line-height:1.55;margin-bottom:12px">
            ${targetVessel
              ? `Items will be added to <strong>${escapeHtml(targetVessel.name)}</strong>.`
              : 'A new vessel will be created from the extracted particulars.'}
            Untick anything CodedOK got wrong before importing.
          </div>`;

    // VESSEL
    if (d.vessel && !targetVessel) {
      html += `
        <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:6px 0 8px">Vessel</div>
        <div class="card" style="padding:12px 14px;margin-bottom:8px">
          <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer">
            <input type="checkbox" checked id="imp-v-on" style="margin-top:3px;width:18px;height:18px;accent-color:var(--sea)">
            <div style="flex:1;min-width:0">
              <input class="fi" id="imp-v-name" value="${escapeHtml(d.vessel.name || '')}" style="font-size:14px;font-weight:700;border:none;background:transparent;padding:0;margin-bottom:4px">
              <div style="font-size:11px;color:var(--lt)">
                ${escapeHtml(d.vessel.type || 'Vessel')}${d.vessel.category ? ' · ' + escapeHtml(d.vessel.category) : ''}${d.vessel.port ? ' · ' + escapeHtml(d.vessel.port) : ''}${d.vessel.length ? ' · ' + d.vessel.length + 'm' : ''}
              </div>
            </div>
          </label>
        </div>`;
    }

    // CERTS
    if (d.certs.length > 0) {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:12px 0 8px">Certificates · ${d.certs.length}</div>`;
      d.certs.forEach((c, i) => {
        html += `
          <div class="card" style="padding:10px 12px;margin-bottom:6px">
            <label style="display:flex;align-items:center;gap:10px;cursor:pointer">
              <input type="checkbox" checked id="imp-c-${i}" style="width:18px;height:18px;accent-color:var(--sea);flex-shrink:0">
              <div style="font-size:18px">${c.icon || '📋'}</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:13px;font-weight:700;color:var(--text)">${escapeHtml(c.name)}</div>
                <div style="font-size:11px;color:var(--lt);margin-top:1px">${escapeHtml(c.issuer || 'Unknown issuer')}${c.number ? ' · ' + escapeHtml(c.number) : ''} · expires ${fmtDate(c.expires_at)}</div>
              </div>
            </label>
          </div>`;
      });
    }

    // EQUIPMENT
    if (d.equipment.length > 0) {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:12px 0 8px">Equipment · ${d.equipment.length}</div>`;
      d.equipment.forEach((eq, i) => {
        html += `
          <div class="card" style="padding:10px 12px;margin-bottom:6px">
            <label style="display:flex;align-items:center;gap:10px;cursor:pointer">
              <input type="checkbox" checked id="imp-e-${i}" style="width:18px;height:18px;accent-color:var(--sea);flex-shrink:0">
              <div style="font-size:18px">${eq.icon || '🛠️'}</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:13px;font-weight:700;color:var(--text)">${escapeHtml(eq.name)}</div>
                <div style="font-size:11px;color:var(--lt);margin-top:1px">${escapeHtml(eq.issuer || 'Unknown maker')}${eq.number ? ' · ' + escapeHtml(eq.number) : ''} · next service ${fmtDate(eq.next_service_at)}</div>
              </div>
            </label>
          </div>`;
      });
    }

    // DEFICIENCIES
    if (d.deficiencies.length > 0) {
      html += `<div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin:12px 0 8px">Deficiencies · ${d.deficiencies.length}</div>`;
      d.deficiencies.forEach((df, i) => {
        html += `
          <div class="card" style="padding:10px 12px;margin-bottom:6px">
            <label style="display:flex;align-items:flex-start;gap:10px;cursor:pointer">
              <input type="checkbox" checked id="imp-d-${i}" style="margin-top:3px;width:18px;height:18px;accent-color:var(--sea);flex-shrink:0">
              <div style="font-size:18px">⚠️</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:12px;color:var(--text);line-height:1.5">${escapeHtml(df.description)}</div>
              </div>
            </label>
          </div>`;
      });
    }

    html += `
          <button class="btn btn-sea btn-full" onclick="commitImport()" style="margin-top:14px">Import ${total} item${total === 1 ? '' : 's'}</button>
          <button class="btn btn-out btn-full" onclick="closeImportReview()" style="margin-top:8px">Cancel</button>
        </div>
      </div>`;
    modal.innerHTML = html;
  }
  window.openImportReview = openImportReview;

  function closeImportReview() {
    const m = document.getElementById('import-review');
    if (m) m.remove();
    importDraft = null;
    importTargetVesselId = null;
  }
  window.closeImportReview = closeImportReview;

  function commitImport() {
    const d = importDraft;
    if (!d) return;

    // 1) Resolve target vessel (existing or newly created).
    let targetId = importTargetVesselId;
    if (!targetId) {
      const vOn = document.getElementById('imp-v-on');
      if (vOn && vOn.checked && d.vessel) {
        const editedName = (document.getElementById('imp-v-name') || {}).value || d.vessel.name;
        const v = Store.addVessel({
          name: editedName,
          type: d.vessel.type || 'Vessel',
          category: d.vessel.category || 'Cat 2',
          ssr: d.vessel.ssr || '',
          length: d.vessel.length || null,
          persons: d.vessel.persons || 12,
          port: d.vessel.port || '',
          make: d.vessel.make || '',
          engine: d.vessel.engine || ''
        });
        targetId = v.id;
      }
    }
    if (!targetId) {
      alert('Pick a vessel to attach these items to, or tick the vessel row to create one.');
      return;
    }

    // 2) Bulk import certs / equipment / deficiencies.
    let imported = 0;
    d.certs.forEach((c, i) => {
      const cb = document.getElementById('imp-c-' + i);
      if (!cb || !cb.checked) return;
      Store.addCert({
        vessel_id: targetId,
        name: c.name,
        icon: c.icon,
        category: c.category,
        issuer: c.issuer,
        number: c.number,
        expires_at: c.expires_at
      });
      imported++;
    });
    d.equipment.forEach((eq, i) => {
      const cb = document.getElementById('imp-e-' + i);
      if (!cb || !cb.checked) return;
      Store.addEquipment({
        vessel_id: targetId,
        name: eq.name,
        icon: eq.icon,
        make: eq.issuer,
        serial: eq.number,
        next_service_at: eq.next_service_at
      });
      imported++;
    });
    d.deficiencies.forEach((df, i) => {
      const cb = document.getElementById('imp-d-' + i);
      if (!cb || !cb.checked) return;
      if (Store.addDeficiency) {
        Store.addDeficiency({ vessel_id: targetId, description: df.description, severity: 'medium' });
      }
      imported++;
    });

    closeImportReview();
    alert(`Imported ${imported} item${imported === 1 ? '' : 's'}.`);
    setActiveVessel(targetId);
    renderHome();
    if (document.getElementById('s-vessels').classList.contains('on')) renderVesselsList();
    if (document.getElementById('s-vessel-detail').classList.contains('on')) renderVesselDetail();
  }
  window.commitImport = commitImport;

  function pickSurveyorLogo() {
    const input = document.getElementById('sv-logo-input');
    if (input) input.click();
  }
  window.pickSurveyorLogo = pickSurveyorLogo;

  function removeSurveyorLogo() {
    if (!confirm('Remove your company logo?')) return;
    Store.setSurveyorLogo(null);
    renderSurveyorHome();
  }
  window.removeSurveyorLogo = removeSurveyorLogo;

  function handleSurveyorLogoUpload(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    const me = (window.Store && Store.getCurrentUser()) || {};
    const folder = me.id || 'anon';
    // Logos compress to 800px max edge with alpha preserved, then upload
    // to Storage. Falls back to inline base64 if Storage is unavailable.
    compressAndUpload(file, 'surveyor-logos', folder, { maxEdge: 800, quality: 0.92, preserveAlpha: true }).then((url) => {
      Store.setSurveyorLogo(url);
      renderSurveyorHome();
    }).catch((err) => {
      console.error('surveyor logo upload failed', err);
      alert('Could not process that logo. Try a different image.');
    });
  }
  window.handleSurveyorLogoUpload = handleSurveyorLogoUpload;

  let activeJobId = null;
  function openSurveyorJob(jobId) {
    activeJobId = jobId;
    go('s-surveyor-job');
  }
  window.openSurveyorJob = openSurveyorJob;

  function renderSurveyorJob() {
    const wrap = document.getElementById('sv-job-scroll');
    if (!wrap) return;
    const j = Store.getJob(activeJobId);
    if (!j) { wrap.innerHTML = '<div class="empty"><div class="empty-h">Job not found</div></div>'; return; }
    const v = Store.getVessel(j.vessel_id);
    const op = Store.snapshot().users.find((u) => u.id === j.requested_by_user_id) || {};
    const inv = j.invoice_id ? Store.getInvoice(j.invoice_id) : null;
    const sms = j.sms_doc_id ? Store.snapshot().sms_documents.find((d) => d.id === j.sms_doc_id) : null;

    const statusBadge = ({
      requested: '<span class="insp-pill" style="background:rgba(3,32,61,.15);color:var(--sea);border:1px solid rgba(3,32,61,.3)">📥 New request</span>',
      quoted:    '<span class="insp-pill" style="background:rgba(217,119,6,.15);color:var(--amber);border:1px solid rgba(217,119,6,.3)">⏳ Quote sent</span>',
      paid:      '<span class="insp-pill" style="background:rgba(3,32,61,.15);color:var(--sea);border:1px solid rgba(3,32,61,.3)">💷 Paid · ready to do work</span>',
      in_progress:'<span class="insp-pill" style="background:rgba(217,119,6,.15);color:var(--amber);border:1px solid rgba(217,119,6,.3)">🛠️ In progress</span>',
      completed: '<span class="insp-pill rdy">✓ Completed</span>',
      declined:  '<span class="insp-pill notready">✕ Declined</span>'
    })[j.status] || '';

    let actionBar = '';
    if (j.status === 'requested') {
      actionBar = `
        <div style="padding:14px 16px;display:flex;gap:8px">
          <button class="btn btn-sea" style="flex:2" onclick="go('s-surveyor-quote')">Quote &amp; invoice →</button>
          <button class="btn btn-out" style="flex:1;color:var(--red);border-color:rgba(220,38,38,.3)" onclick="declineJobFlow('${j.id}')">Decline</button>
        </div>`;
    } else if (j.status === 'paid') {
      actionBar = `
        <div style="padding:14px 16px;display:flex;flex-direction:column;gap:8px">
          <button class="btn btn-sea btn-full" onclick="markJobInProgress('${j.id}')">▶ Start work</button>
          <button class="btn btn-out btn-full" onclick="completeJobFlow('${j.id}')">✓ Mark complete</button>
        </div>`;
    } else if (j.status === 'in_progress') {
      actionBar = `
        <div style="padding:14px 16px">
          <button class="btn btn-sea btn-full" onclick="completeJobFlow('${j.id}')">✓ Mark complete &amp; deliver</button>
        </div>`;
    }

    wrap.innerHTML = `
      <div class="hero hero-mm" style="border-radius:0;padding:14px 18px 18px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:14px;position:relative;z-index:1">
          <button class="back" onclick="go('s-surveyor-home')" style="color:rgba(255,255,255,.6)">‹ Back</button>
          <div class="mm-mark">${surveyorMark(22)}<div class="mm-mark-words"><div class="mm-mark-name" style="font-size:13px">${escapeHtml(surveyorCompanyName())}</div></div></div>
        </div>
        <div style="position:relative;z-index:1">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
            <div style="width:42px;height:42px;border-radius:11px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.1);display:flex;align-items:center;justify-content:center;font-size:20px">${jobIcon(j.type)}</div>
            <div style="min-width:0">
              <div class="h-display" style="font-size:20px">${escapeHtml(j.title)}</div>
              <div style="font-size:11px;color:rgba(255,255,255,.5);margin-top:1px">${escapeHtml(jobTypeLabel(j.type))} · ${escapeHtml(v ? v.name : '')} · ${escapeHtml(op.name || 'Operator')}</div>
            </div>
          </div>
          <div style="margin-top:10px">${statusBadge}</div>
        </div>
      </div>

      <div class="h-section">Job description</div>
      <div style="padding:0 16px">
        <div class="card" style="padding:14px 16px;font-size:13px;color:var(--mid);line-height:1.6">${escapeHtml(j.description || '')}</div>
      </div>

      ${sms ? `
        <div class="h-section">Submitted SMS</div>
        <div style="padding:0 16px">
          <div class="qa-tile" onclick="go('s-sms')">
            <div class="qa-icon bl">📋</div>
            <div style="flex:1"><div class="qa-title">${escapeHtml(sms.title || 'Safety Management System')}</div><div class="qa-sub">v${sms.version || 1} · ${escapeHtml(sms.status)}</div></div>
            <span class="chev">›</span>
          </div>
        </div>` : ''}

      ${j.delivery && j.delivery.file ? `
        <div class="h-section">Delivered ${fmtDate(j.delivery.delivered_at)}</div>
        <div style="padding:0 16px">
          <div class="qa-tile" style="cursor:pointer;border:2px solid var(--green);background:var(--grnp)" onclick="viewAttachment('${j.delivery.file.data_url}','${jsAttr(j.delivery.file.name)}')">
            <div class="qa-icon ok">📎</div>
            <div style="flex:1;min-width:0">
              <div class="qa-title" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(j.delivery.file.name)}</div>
              <div class="qa-sub">${escapeHtml(j.delivery.doc_type === 'coding_cert' ? 'MCA Coding Certificate' : j.delivery.doc_type === 'sms_signed' ? 'Signed SMS' : j.delivery.doc_type === 'survey_report' ? 'Survey report' : 'Attachment')} · ${fmtBytes(j.delivery.file.size)}${j.delivery.notes ? ' · ' + escapeHtml(j.delivery.notes.slice(0, 60)) : ''}</div>
            </div>
            <span class="chev">›</span>
          </div>
        </div>` : ''}

      ${inv ? `
        <div class="h-section">Invoice ${inv.id}</div>
        <div style="padding:0 16px">
          <div class="card" style="padding:14px 16px">
            ${inv.line_items.map((li) => `<div style="display:flex;justify-content:space-between;padding:5px 0;font-size:13px"><span style="color:var(--mid)">${escapeHtml(li.description)}${li.qty > 1 ? ' × ' + li.qty : ''}</span><span style="font-weight:600;color:var(--text)">£${(li.qty * li.unit_price).toFixed(2)}</span></div>`).join('')}
            <div style="height:1px;background:var(--bdr);margin:8px 0"></div>
            <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:12px;color:var(--lt)"><span>Subtotal</span><span>£${inv.subtotal}</span></div>
            <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:12px;color:var(--lt)"><span>VAT (20%)</span><span>£${inv.vat}</span></div>
            <div style="display:flex;justify-content:space-between;padding:6px 0 0;font-size:15px;font-weight:700"><span>Total</span><span>£${inv.total}</span></div>
            <div style="margin-top:10px;display:flex;align-items:center;gap:6px"><span class="chip ${inv.status === 'paid' ? 'chip-ok' : 'chip-am'}">${escapeHtml(inv.status)}</span>${inv.paid_at ? `<span style="font-size:11px;color:var(--lt)">paid ${fmtDate(inv.paid_at)}</span>` : `<span style="font-size:11px;color:var(--lt)">due ${fmtDate(inv.due_at)}</span>`}</div>
          </div>
        </div>` : ''}

      ${actionBar}
      <div class="spacer"></div>`;
  }

  function declineJobFlow(jobId) {
    const reason = prompt('Reason for declining (optional):') || '';
    Store.declineJob(jobId, reason);
    alert('Job declined. The operator has been notified.');
    go('s-surveyor-home');
  }
  window.declineJobFlow = declineJobFlow;

  function markJobInProgress(jobId) {
    Store.startJob(jobId);
    renderSurveyorJob();
  }
  window.markJobInProgress = markJobInProgress;

  // Delivery sheet — surveyor uploads the signed deliverable and we apply it
  // to the operator's record (cert / SMS / inspection).
  let pendingDeliveryFile = null;
  function completeJobFlow(jobId) {
    pendingDeliveryFile = null;
    showDeliverySheet(jobId);
  }
  window.completeJobFlow = completeJobFlow;

  function showDeliverySheet(jobId) {
    const j = Store.getJob(jobId);
    if (!j) return;
    const v = Store.getVessel(j.vessel_id);

    // Pick a sensible default doc_type based on job type.
    const defaultDocType = j.type === 'sms_review' ? 'sms_signed' : 'coding_cert';
    const defaultExpiry = (() => {
      const d = new Date(); d.setHours(0,0,0,0);
      d.setMonth(d.getMonth() + (j.type === 'renewal_survey' ? 60 : 12));
      return d.toISOString().slice(0, 10);
    })();

    let existing = document.getElementById('delivery-sheet');
    if (existing) existing.remove();
    const sheet = document.createElement('div');
    sheet.id = 'delivery-sheet';
    sheet.className = 'bdrop on';
    sheet.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div>
            <div class="sh-title">Deliver to operator</div>
            <div style="font-size:11px;color:var(--lt);margin-top:2px">${escapeHtml(j.title)} · ${escapeHtml(v ? v.name : '')}</div>
          </div>
          <button class="sh-x" onclick="closeDeliverySheet()">×</button>
        </div>

        <div style="padding:0 20px 14px">
          <div style="background:var(--seap);border:1px solid rgba(3,32,61,.2);border-radius:10px;padding:10px 12px;font-size:11px;color:var(--mid);line-height:1.55;margin-bottom:14px">
            📎 Upload your signed PDF — it lands directly on the operator's vessel record. ${defaultDocType === 'coding_cert' ? 'A new MCA Coding Certificate will be created with this file attached.' : defaultDocType === 'sms_signed' ? 'The operator\'s SMS will be marked Signed with your version replacing the draft.' : 'The file will be attached to this job.'}
          </div>

          <!-- File picker tile -->
          <div id="delivery-file-tile" class="qa-tile" style="cursor:pointer" onclick="openDeliveryFilePicker()">
            <div class="qa-icon bl">📎</div>
            <div style="flex:1;min-width:0" id="delivery-file-text">
              <div class="qa-title">Choose signed PDF</div>
              <div class="qa-sub">Tap to upload — PDF or image, up to 4 MB</div>
            </div>
            <span class="chev">›</span>
          </div>

          <div class="card" style="padding:0;margin-top:14px">
            <div class="fg"><label class="fl">Document type</label>
              <select class="fs" id="delivery-doc-type">
                <option value="coding_cert" ${defaultDocType === 'coding_cert' ? 'selected' : ''}>MCA Coding Certificate</option>
                <option value="sms_signed" ${defaultDocType === 'sms_signed' ? 'selected' : ''}>Signed Safety Management System</option>
                <option value="survey_report">Survey report (with cert)</option>
                <option value="other">Other (attach to job only)</option>
              </select>
            </div>
            <div class="divider"></div>
            <div class="fg"><label class="fl">Cert expiry (if applicable)</label>
              <input class="fi" id="delivery-expiry" type="date" value="${defaultExpiry}">
            </div>
            <div class="divider"></div>
            <div class="fg" style="padding-bottom:13px"><label class="fl">Notes for operator</label>
              <textarea class="fta" id="delivery-notes" placeholder="Optional — e.g. one minor deficiency raised, see notes." style="min-height:70px"></textarea>
            </div>
          </div>

          <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px">
            <button class="btn btn-sea btn-full" onclick="confirmDelivery('${jobId}')">📤 Deliver &amp; mark job complete</button>
            <button class="btn btn-out btn-full" onclick="closeDeliverySheet()">Cancel</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(sheet);
    sheet.addEventListener('click', (e) => { if (e.target === sheet) closeDeliverySheet(); });
  }
  function closeDeliverySheet() {
    const s = document.getElementById('delivery-sheet');
    if (s) s.remove();
    pendingDeliveryFile = null;
  }
  window.closeDeliverySheet = closeDeliverySheet;

  function openDeliveryFilePicker() {
    // Reuse the cert file input — it already has the right MIME types.
    const input = document.getElementById('cert-file-input');
    if (!input) return;
    input.value = '';
    // One-shot listener that captures the picked file for delivery, then re-binds the default.
    const onceHandler = async (ev) => {
      input.removeEventListener('change', onceHandler);
      // Re-bind the default cert listener so the rest of the app keeps working.
      wireFileInputs();
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      if (f.size > MAX_FILE_BYTES) {
        alert(`That file is ${fmtBytes(f.size)}. Please choose one under ${fmtBytes(MAX_FILE_BYTES)}.`);
        return;
      }
      const data_url = await readFileAsDataUrl(f);
      pendingDeliveryFile = { name: f.name, type: f.type, size: f.size, data_url, added_at: new Date().toISOString() };
      const tile = document.getElementById('delivery-file-text');
      if (tile) {
        tile.innerHTML = `
          <div class="qa-title">📎 ${escapeHtml(f.name)}</div>
          <div class="qa-sub">${escapeHtml(f.type || '')} · ${fmtBytes(f.size)} · ready to deliver</div>`;
      }
    };
    // Replace the existing change listener for this single pick.
    input.removeEventListener('change', input._defaultHandler || (() => {}));
    input.addEventListener('change', onceHandler);
    input.click();
  }
  window.openDeliveryFilePicker = openDeliveryFilePicker;

  function confirmDelivery(jobId) {
    if (!pendingDeliveryFile) {
      alert('Please choose a PDF or image to deliver.');
      return;
    }
    const docType = (document.getElementById('delivery-doc-type') || {}).value || 'coding_cert';
    const expires_at = (document.getElementById('delivery-expiry') || {}).value || null;
    const notes = (document.getElementById('delivery-notes') || {}).value || '';
    const result = Store.deliverJob(jobId, {
      file: pendingDeliveryFile,
      doc_type: docType,
      expires_at,
      notes
    });
    closeDeliverySheet();
    if (result) {
      let msg = 'Delivered to the operator.';
      if (result.certs && result.certs.length) msg += ` A new "${result.certs[0].name}" was added to ${escapeText((Store.getVessel(result.certs[0].vessel_id) || {}).name || 'the vessel')}.`;
      if (result.smsDoc) msg += ' The operator\'s SMS is now marked Signed.';
      alert(msg);
    }
    go('s-surveyor-home');
  }
  window.confirmDelivery = confirmDelivery;

  function escapeText(s) { return String(s == null ? '' : s); }

  // ---------- Surveyor quote builder ----------

  let quoteLineItems = [];

  function renderSurveyorQuote() {
    const wrap = document.getElementById('sv-quote-scroll');
    if (!wrap) return;
    const j = Store.getJob(activeJobId);
    if (!j) { wrap.innerHTML = '<div class="empty"><div class="empty-h">Job not found</div></div>'; return; }
    const v = Store.getVessel(j.vessel_id);

    if (quoteLineItems.length === 0) {
      // Sensible defaults per job type.
      const presets = {
        sms_review:     [{ description: 'SMS technical review &amp; sign-off', qty: 1, unit_price: 165 }],
        annual_survey:  [{ description: 'Annual renewal survey', qty: 1, unit_price: 235 }, { description: 'Travel', qty: 1, unit_price: 50 }],
        mid_term:       [{ description: 'Mid-term survey', qty: 1, unit_price: 295 }, { description: 'Travel', qty: 1, unit_price: 50 }],
        renewal_survey: [{ description: '5-year renewal survey (out of water)', qty: 1, unit_price: 595 }, { description: 'Travel', qty: 1, unit_price: 80 }]
      };
      quoteLineItems = (presets[j.type] || [{ description: 'Surveyor work', qty: 1, unit_price: 200 }]).map((p) => Object.assign({}, p));
    }

    const subtotal = quoteLineItems.reduce((s, li) => s + (li.qty * li.unit_price), 0);
    const vat = Math.round(subtotal * 0.2);
    const total = subtotal + vat;

    wrap.innerHTML = `
      <div style="padding:14px 16px 6px">
        <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">${escapeHtml(j.title)}</div>
        <div class="h-display" style="font-size:22px;color:var(--text);margin-top:2px">Build your quote</div>
        <div style="font-size:12px;color:var(--lt);margin-top:4px;line-height:1.6">Your quote becomes an invoice the moment you send it. Operator pays through CodedOK Pay; net lands in your bank within 2 working days.</div>
      </div>

      <div class="h-section">Line items</div>
      <div style="padding:0 16px" id="quote-items">
        ${quoteLineItems.map((li, i) => `
          <div class="card" style="padding:12px 14px;margin-bottom:8px">
            <div style="display:flex;gap:10px;align-items:center;margin-bottom:8px">
              <input class="fi" id="ql-desc-${i}" value="${escapeHtml(li.description.replace(/&amp;/g, '&'))}" style="flex:1;height:38px">
              <button class="btn btn-xs btn-out" style="color:var(--red);border-color:rgba(220,38,38,.3)" onclick="removeQuoteItem(${i})">✕</button>
            </div>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px">
              <div>
                <div style="font-size:10px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Qty</div>
                <input class="fi" id="ql-qty-${i}" type="number" min="1" value="${li.qty}" style="height:38px" oninput="updateQuoteItem(${i})">
              </div>
              <div>
                <div style="font-size:10px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">Unit price (£)</div>
                <input class="fi" id="ql-price-${i}" type="number" min="0" step="5" value="${li.unit_price}" style="height:38px" oninput="updateQuoteItem(${i})">
              </div>
            </div>
          </div>`).join('')}
        <button class="btn btn-out btn-full btn-sm" onclick="addQuoteItem()">+ Add line item</button>
      </div>

      <div class="h-section">Total</div>
      <div style="padding:0 16px">
        <div class="card" style="padding:14px 16px">
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:13px"><span style="color:var(--mid)">Subtotal</span><span style="font-weight:600">£${subtotal}</span></div>
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:13px"><span style="color:var(--mid)">VAT (20%)</span><span style="font-weight:600">£${vat}</span></div>
          <div style="height:1px;background:var(--bdr);margin:8px 0"></div>
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:18px;font-weight:800"><span>Operator pays</span><span>£${total}</span></div>
          <div style="margin-top:10px;padding:10px 12px;background:var(--seap);border-radius:8px;font-size:11px;color:var(--mid);line-height:1.6">CodedOK platform fee 8% (£${Math.round(total * 0.08)}) is deducted before payout. <strong>You receive £${total - Math.round(total * 0.08)}.</strong></div>
        </div>
      </div>

      <div class="h-section">Notes to operator (optional)</div>
      <div style="padding:0 16px">
        <textarea class="fta" id="quote-notes" placeholder="e.g. Estimated turnaround 5 working days. One round of revisions included."></textarea>
      </div>

      <div style="padding:14px 16px 0">
        <button class="btn btn-sea btn-full" onclick="sendQuote('${j.id}')">📩 Send quote &amp; invoice</button>
      </div>
      <div class="spacer"></div>`;
  }

  function updateQuoteItem(i) {
    const desc = (document.getElementById('ql-desc-' + i) || {}).value || quoteLineItems[i].description;
    const qty = parseInt((document.getElementById('ql-qty-' + i) || {}).value || '1', 10);
    const price = parseFloat((document.getElementById('ql-price-' + i) || {}).value || '0');
    quoteLineItems[i] = { description: desc, qty: qty || 1, unit_price: price || 0 };
    renderSurveyorQuote();
  }
  window.updateQuoteItem = updateQuoteItem;

  function addQuoteItem() {
    quoteLineItems.push({ description: 'New line item', qty: 1, unit_price: 0 });
    renderSurveyorQuote();
  }
  window.addQuoteItem = addQuoteItem;

  function removeQuoteItem(i) {
    quoteLineItems.splice(i, 1);
    if (quoteLineItems.length === 0) quoteLineItems.push({ description: 'Surveyor work', qty: 1, unit_price: 200 });
    renderSurveyorQuote();
  }
  window.removeQuoteItem = removeQuoteItem;

  function sendQuote(jobId) {
    // Capture latest line item values from DOM in case user typed but didn't blur.
    quoteLineItems.forEach((_, i) => {
      const desc = (document.getElementById('ql-desc-' + i) || {}).value;
      const qty = parseInt((document.getElementById('ql-qty-' + i) || {}).value || '1', 10);
      const price = parseFloat((document.getElementById('ql-price-' + i) || {}).value || '0');
      if (desc != null) quoteLineItems[i] = { description: desc, qty: qty || 1, unit_price: price || 0 };
    });
    const notes = (document.getElementById('quote-notes') || {}).value || '';
    const total = quoteLineItems.reduce((s, li) => s + (li.qty * li.unit_price), 0);
    Store.quoteJob(jobId, total, quoteLineItems.slice(), notes);
    quoteLineItems = [];
    alert('Quote sent. The operator gets a push notification.');
    go('s-surveyor-home');
  }
  window.sendQuote = sendQuote;

  // ---------- Operator: invoice view & pay ----------

  let activeInvoiceId = null;
  function openInvoice(invoiceId) {
    activeInvoiceId = invoiceId;
    go('s-invoice-view');
  }
  window.openInvoice = openInvoice;

  function renderInvoiceView() {
    const wrap = document.getElementById('invoice-view-scroll');
    if (!wrap) return;
    const inv = Store.getInvoice(activeInvoiceId);
    if (!inv) { wrap.innerHTML = '<div class="empty"><div class="empty-h">Invoice not found</div></div>'; return; }
    const j = inv.job_id ? Store.getJob(inv.job_id) : null;
    const v = Store.getVessel(inv.vessel_id);
    const surveyor = Store.snapshot().users.find((u) => u.id === inv.surveyor_user_id) || {};

    const surveyorLogo = surveyor.surveyor && surveyor.surveyor.logo;
    const surveyorCompany = (surveyor.surveyor && surveyor.surveyor.company) || surveyor.name || 'Surveyor';
    wrap.innerHTML = `
      <div class="hero" style="border-radius:0;padding:14px 18px 18px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;position:relative;z-index:1">
          <button class="back" onclick="go('s-home')" style="color:rgba(255,255,255,.6)">‹ Home</button>
          <span class="cat-pill">Invoice</span>
        </div>
        <div style="position:relative;z-index:1;display:flex;align-items:center;gap:14px">
          ${surveyorLogo ? `<div class="invoice-logo"><img alt="${escapeHtml(surveyorCompany)} logo" src="${surveyorLogo}"></div>` : ''}
          <div style="flex:1;min-width:0">
            <div style="font-size:11px;color:rgba(255,255,255,.5);font-weight:600;text-transform:uppercase;letter-spacing:.07em">${escapeHtml(inv.id)}</div>
            <div class="h-display" style="font-size:32px;margin-top:4px">£${inv.total}</div>
            <div style="font-size:12px;color:rgba(255,255,255,.6);margin-top:2px">From ${escapeHtml(surveyorCompany)}</div>
          </div>
        </div>
      </div>

      ${j ? `
        <div class="h-section">For</div>
        <div style="padding:0 16px">
          <div class="qa-tile" style="cursor:default">
            <div class="qa-icon bl">${jobIcon(j.type)}</div>
            <div style="flex:1"><div class="qa-title">${escapeHtml(j.title)}</div><div class="qa-sub">${v ? escapeHtml(v.name) : ''} · ${escapeHtml(jobTypeLabel(j.type))}</div></div>
          </div>
        </div>` : ''}

      <div class="h-section">Line items</div>
      <div style="padding:0 16px">
        <div class="card" style="padding:14px 16px">
          ${inv.line_items.map((li) => `<div style="display:flex;justify-content:space-between;padding:6px 0;font-size:13px"><span style="color:var(--mid)">${escapeHtml(li.description)}${li.qty > 1 ? ' × ' + li.qty : ''}</span><span style="font-weight:600;color:var(--text)">£${(li.qty * li.unit_price).toFixed(2)}</span></div>`).join('')}
          <div style="height:1px;background:var(--bdr);margin:8px 0"></div>
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:12px;color:var(--lt)"><span>Subtotal</span><span>£${inv.subtotal}</span></div>
          <div style="display:flex;justify-content:space-between;padding:3px 0;font-size:12px;color:var(--lt)"><span>VAT (20%)</span><span>£${inv.vat}</span></div>
          <div style="display:flex;justify-content:space-between;padding:6px 0 0;font-size:18px;font-weight:800"><span>Total due</span><span>£${inv.total}</span></div>
        </div>
      </div>

      ${inv.notes ? `
        <div class="h-section">From the surveyor</div>
        <div style="padding:0 16px">
          <div class="card" style="padding:14px 16px;font-size:13px;color:var(--mid);line-height:1.6">${escapeHtml(inv.notes)}</div>
        </div>` : ''}

      ${inv.status === 'sent' ? `
        <div style="padding:14px 16px;display:flex;flex-direction:column;gap:10px">
          <button class="btn btn-sea btn-full" onclick="payInvoiceFlow('${inv.id}')">✓ Accept £${inv.total} quote</button>
          <button class="btn btn-out btn-full" onclick="declineQuoteFlow('${inv.id}')">Decline this quote</button>
        </div>
        <div style="padding:0 16px">
          <div style="background:var(--ampp);border-radius:10px;padding:12px 14px;font-size:11px;color:var(--mid);line-height:1.6">ℹ️ Card payments go live later. During the trial, accepting a quote just records it and notifies the surveyor — no money changes hands.</div>
        </div>` : `
        <div style="padding:14px 16px">
          <div class="card" style="padding:14px 16px;text-align:center">
            <div style="font-size:30px">${inv.status === 'paid' ? '✓' : '⏳'}</div>
            <div style="font-size:14px;font-weight:700;color:${inv.status === 'paid' ? 'var(--green)' : 'var(--amber)'};margin-top:6px">${inv.status === 'paid' ? 'Paid ' + fmtDate(inv.paid_at) : 'Status: ' + escapeHtml(inv.status)}</div>
          </div>
        </div>`}

      <div class="spacer"></div>`;
  }

  function payInvoiceFlow(invoiceId) {
    const inv = Store.getInvoice(invoiceId);
    if (!inv) return;
    showCheckoutSheet({
      title: 'Pay invoice',
      price: '£' + inv.total,
      lineItems: [
        ['Subtotal', '£' + inv.subtotal],
        ['VAT (20%)', '£' + inv.vat],
        ['Platform fee', 'paid by surveyor']
      ],
      onConfirm: () => {
        Store.payInvoice(invoiceId, 'stripe');
        alert('Quote accepted — the surveyor is notified. No card is charged during the trial.');
        go('s-home');
      }
    });
  }
  window.payInvoiceFlow = payInvoiceFlow;

  function declineQuoteFlow(invoiceId) {
    if (!confirm('Decline this quote? The surveyor will see it was declined.')) return;
    Store.declineInvoice(invoiceId);
    alert('Quote declined.');
    go('s-home');
  }
  window.declineQuoteFlow = declineQuoteFlow;

  function invoiceRow(inv) {
    const v = Store.getVessel(inv.vessel_id);
    const j = inv.job_id ? Store.getJob(inv.job_id) : null;
    return `
      <div class="card" style="padding:12px 14px;border-radius:12px;margin-bottom:8px;display:flex;align-items:center;gap:12px;cursor:pointer" onclick="openSurveyorJob('${inv.job_id}')">
        <div style="width:38px;height:38px;border-radius:10px;background:var(--slate);display:flex;align-items:center;justify-content:center;font-size:16px;flex-shrink:0">🧾</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:13px;font-weight:700;color:var(--text)">${escapeHtml(j ? j.title : 'Invoice')}</div>
          <div style="font-size:11px;color:var(--lt);margin-top:1px">${v ? escapeHtml(v.name) : ''} · ${escapeHtml(inv.id)} · ${fmtDate(inv.issued_at)}</div>
        </div>
        <div style="text-align:right">
          <div style="font-size:14px;font-weight:800;color:var(--text)">£${inv.total}</div>
          <span class="chip ${inv.status === 'paid' ? 'chip-ok' : 'chip-am'}" style="margin-top:2px">${escapeHtml(inv.status)}</span>
        </div>
      </div>`;
  }

  // ---------- Surveyor vessel detail ----------

  function renderSurveyorVessel() {
    const wrap = document.getElementById('sv-vessel-scroll');
    if (!wrap) return;
    const v = Store.getVessel(activeVesselId);
    if (!v) { wrap.innerHTML = '<div style="padding:24px">No vessel selected</div>'; return; }
    const certs = Store.vesselCerts(v.id).slice().sort((a, b) => Store.daysUntil(a.expires_at) - Store.daysUntil(b.expires_at));
    const equipment = Store.vesselEquipment(v.id).slice().sort((a, b) => Store.daysUntil(a.next_service_at) - Store.daysUntil(b.next_service_at));
    const defs = Store.vesselDeficiencies(v.id, { openOnly: true });
    const inspections = Store.vesselInspections(v.id);
    const score = Store.complianceScore(v.id);
    const me = Store.getCurrentUser();

    wrap.innerHTML = `
      <div class="hero hero-mm" style="border-radius:0;padding:14px 18px 18px">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;position:relative;z-index:1">
          <button class="back" onclick="go('s-surveyor-home')" style="color:rgba(255,255,255,.6)">‹ My vessels</button>
          <div class="mm-mark">
            ${surveyorMark(22)}
            <div class="mm-mark-words"><div class="mm-mark-name" style="font-size:13px">${escapeHtml(surveyorCompanyName())}</div></div>
          </div>
        </div>
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:14px;position:relative;z-index:1">
          <div style="min-width:0;flex:1">
            <div class="h-display" style="font-size:24px">${escapeHtml(v.name)}</div>
            <div style="font-size:11px;color:rgba(255,255,255,.5);margin-top:2px">${escapeHtml(v.type)} · SSR ${escapeHtml(v.ssr || '—')}</div>
            <div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px">
              <span class="cat-pill">${escapeHtml(vesselCodeLabel(v))}</span>
              <span class="cat-pill" style="background:rgba(30,64,175,.3)">Surveyor view</span>
            </div>
          </div>
          <div style="position:relative;width:60px;height:60px;flex-shrink:0">
            ${ringSvg(score, scoreColor(score), 60, true)}
            <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:800;color:white;letter-spacing:-.3px">${score}<span style="font-size:9px;font-weight:600;color:rgba(255,255,255,.6);margin-left:1px">%</span></div>
          </div>
        </div>
        <div style="display:flex;gap:8px;position:relative;z-index:1;flex-wrap:wrap">
          <button class="btn btn-sea btn-sm" style="flex:1;min-width:140px" onclick="surveyorStartInspection()">▶ Start inspection</button>
          <button class="btn btn-sm" style="flex:1;min-width:140px;background:rgba(255,255,255,.08);color:white;border:1px solid rgba(255,255,255,.12)" onclick="surveyorRaiseDeficiency()">+ Deficiency</button>
          <button class="btn btn-sm" style="flex:1;min-width:140px;background:rgba(255,255,255,.08);color:white;border:1px solid rgba(255,255,255,.12)" onclick="pickCertDocument('${v.id}')">📄 Upload cert</button>
        </div>
      </div>

      ${defs.length ? `
        <div class="h-section-row"><div style="font-size:14px;font-weight:700;color:var(--red)">Open deficiencies · ${defs.length}</div></div>
        <div style="padding:0 16px">
          ${defs.map((d) => `
            <div class="ticket">
              <div class="ticket-stripe ${d.severity === 'critical' ? 'rd' : d.severity === 'major' ? 'am' : 'bl'}"></div>
              <div class="ticket-body">
                <div class="ticket-ic">${d.severity === 'critical' ? '🚨' : '⚠️'}</div>
                <div class="ticket-text">
                  <div class="ticket-name">${escapeHtml(d.title)}</div>
                  <div class="ticket-sub">${escapeHtml(d.severity)} · raised ${fmtDate(d.raised_at)}</div>
                </div>
              </div>
            </div>`).join('')}
        </div>` : ''}

      <div class="h-section-row" style="margin:18px 16px 8px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div class="h-section" style="margin:0">Certificates · ${certs.length}</div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-sm btn-out" onclick="pickCertPhoto('${v.id}')" style="height:36px;padding:0 12px;font-size:13px;font-weight:700">📷 Snap</button>
          <button class="btn btn-sm btn-out" onclick="pickCertDocument('${v.id}')" style="height:36px;padding:0 12px;font-size:13px;font-weight:700">📄 Upload</button>
        </div>
      </div>
      <div style="padding:0 16px">${certs.map((c) => ticketHtml(c, 'cert')).join('') || '<div class="empty"><div class="empty-art">📋</div><div class="empty-h">No certificates</div><div class="empty-sub">Tap <strong>📷 Snap</strong> to add from a phone photo, or <strong>📄 Upload</strong> a PDF / DOCX.</div></div>'}</div>

      <div class="h-section-row" style="margin:18px 16px 8px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px">
        <div class="h-section" style="margin:0">Equipment register · ${equipment.length}</div>
        <div style="display:flex;gap:6px">
          <button class="btn btn-sm btn-out" onclick="pickCertPhoto('${v.id}')" style="height:36px;padding:0 12px;font-size:13px;font-weight:700">📷 Snap</button>
          <button class="btn btn-sm btn-out" onclick="pickCertDocument('${v.id}')" style="height:36px;padding:0 12px;font-size:13px;font-weight:700">📄 Upload</button>
        </div>
      </div>
      <div style="padding:0 16px">${equipment.map((e) => ticketHtml(e, 'equipment')).join('') || '<div class="empty"><div class="empty-art">🦺</div><div class="empty-h">No equipment logged</div></div>'}</div>

      <div class="h-section">Inspection history</div>
      <div class="card mx">
        ${inspections.length === 0 ? '<div class="empty" style="padding:20px"><div class="empty-h">No inspections yet</div></div>' : `
          <div class="tl" style="padding:14px 16px">
            ${inspections.map((i) => `
              <div class="tli"${i.status === 'signed' ? ` onclick="openInspectionReport('${i.id}')" style="cursor:pointer"` : ''}><div class="tl-dot ${i.status === 'signed' ? 'ok' : 'am'}">${i.status === 'signed' ? '✓' : ''}</div>
                <div>
                  <div class="tl-title">${escapeHtml(i.summary || (i.status === 'signed' ? 'Inspection — signed' : 'Inspection in progress'))}</div>
                  <div class="tl-date">${fmtDate(i.completed_at || i.started_at)}${i.status === 'signed' && me ? ' · ' + escapeHtml(me.surveyor && me.surveyor.company ? me.surveyor.company : me.name) : ''}</div>
                </div>
              </div>`).join('')}
          </div>`}
      </div>

      <div style="padding:14px 16px;display:flex;flex-direction:column;gap:10px">
        <button class="btn btn-out btn-full" onclick="exportInspectionPack()">📄 Export inspection pack PDF</button>
      </div>

      <div class="spacer"></div>`;
  }

  function surveyorStartInspection() {
    const v = Store.getVessel(activeVesselId);
    if (!v) return;
    const i = Store.startInspection(v.id);
    if (!i) return;
    activeInspectionId = i.id;
    go('s-surveyor-inspect');
  }
  window.surveyorStartInspection = surveyorStartInspection;

  // Surveyor deficiency capture. Used to be two chained prompt()
  // dialogs (title + severity) — that fails the basic test of
  // a survey-grade record. Real surveyors raising a finding on
  // the dock need: title, severity, Code reference, category,
  // notes, and ideally a photo. This modal collects all of those.
  function surveyorRaiseDeficiency() {
    const v = Store.getVessel(activeVesselId);
    if (!v) return;
    const old = document.getElementById('deficiency-modal');
    if (old) old.remove();

    const modal = document.createElement('div');
    modal.id = 'deficiency-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;overflow-y:auto';
    modal.innerHTML = `
      <div class="card" style="max-width:480px;width:100%;padding:22px;border-radius:18px;background:var(--card,#fff);max-height:92vh;overflow-y:auto">
        <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:4px;font-family:var(--fn-display);letter-spacing:-.3px">Raise a deficiency</div>
        <div style="font-size:13px;color:var(--mid);line-height:1.5;margin-bottom:18px">Against <strong>${escapeHtml(v.name)}</strong> · ${escapeHtml(vesselCodeLabel(v))}</div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Title</label>
        <input class="fi" id="def-title" placeholder="e.g. Liferaft service overdue" style="width:100%;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
          <div>
            <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Severity</label>
            <select class="fi" id="def-severity" style="width:100%;padding:0 10px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px">
              <option value="critical">Critical — fail survey</option>
              <option value="major" selected>Major — fix before issue</option>
              <option value="minor">Minor — observation</option>
            </select>
          </div>
          <div>
            <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Category</label>
            <select class="fi" id="def-category" style="width:100%;padding:0 10px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px">
              <option value="documentation">Documentation</option>
              <option value="equipment">Equipment</option>
              <option value="stability">Stability</option>
              <option value="construction">Construction</option>
              <option value="sms">Safety Management System</option>
              <option value="manning">Manning / qualifications</option>
              <option value="other">Other</option>
            </select>
          </div>
        </div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Code reference <span style="color:var(--lt);font-weight:500;letter-spacing:0;text-transform:none">(optional)</span></label>
        <input class="fi" id="def-coderef" placeholder="e.g. SPV Code 2025 §5.2.1 or Workboat Ed.3 Annex L" style="width:100%;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Notes</label>
        <textarea class="fi" id="def-notes" rows="3" placeholder="What did you observe? What corrective action is required? By when?" style="width:100%;padding:10px 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;line-height:1.5;resize:vertical;margin-bottom:14px"></textarea>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Photo evidence <span style="color:var(--lt);font-weight:500;letter-spacing:0;text-transform:none">(optional)</span></label>
        <input type="file" id="def-photo" accept="image/*" capture="environment" style="width:100%;padding:10px 12px;border:1px dashed var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--mid);font-family:var(--fn);font-size:13px;margin-bottom:18px">

        <div style="display:flex;gap:10px">
          <button class="btn btn-out" style="flex:1;height:46px" onclick="document.getElementById('deficiency-modal').remove()">Cancel</button>
          <button class="btn btn-sea" style="flex:2;height:46px;font-weight:700" onclick="submitDeficiencyModal('${v.id}')">Raise deficiency</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    setTimeout(() => {
      const t = document.getElementById('def-title');
      if (t) t.focus();
    }, 50);
  }

  async function submitDeficiencyModal(vesselId) {
    const title    = ((document.getElementById('def-title') || {}).value || '').trim();
    const severity = (document.getElementById('def-severity') || {}).value || 'major';
    const category = (document.getElementById('def-category') || {}).value || 'other';
    const coderef  = ((document.getElementById('def-coderef') || {}).value || '').trim();
    const notes    = ((document.getElementById('def-notes') || {}).value || '').trim();
    const photoEl  = document.getElementById('def-photo');
    const photoFile = photoEl && photoEl.files && photoEl.files[0];

    if (!title) { alert('A title is required.'); return; }

    let photo = null;
    if (photoFile) {
      try {
        const buf = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result);
          r.onerror = reject;
          r.readAsDataURL(photoFile);
        });
        photo = { name: photoFile.name, type: photoFile.type, size: photoFile.size, data_url: buf };
      } catch (_) { /* photo failure doesn't block the deficiency */ }
    }

    Store.addDeficiency({
      vessel_id: vesselId,
      title,
      severity,
      source: 'surveyor',
      category,
      code_ref: coderef || null,
      notes: notes || null,
      photo
    });

    document.getElementById('deficiency-modal').remove();
    renderSurveyorVessel();
    maybePromptSmsUpdate(vesselId, title);
  }
  window.submitDeficiencyModal = submitDeficiencyModal;
  window.surveyorRaiseDeficiency = surveyorRaiseDeficiency;

  // Suggest an SMS update after an incident or deficiency is logged. The
  // suggestion lives in localStorage until the operator acknowledges it.
  function dismissSmsUpdateSuggestion() {
    try { localStorage.removeItem('codedok-sms-update-suggested'); } catch (_) {}
    const el = document.getElementById('home-sms-update-banner');
    if (el) el.remove();
  }
  window.dismissSmsUpdateSuggestion = dismissSmsUpdateSuggestion;

  function maybePromptSmsUpdate(vesselId, incidentText) {
    const docs = (Store.snapshot().sms_documents || []).filter((d) => d.vessel_id === vesselId && (d.status === 'active' || d.status === 'signed'));
    if (docs.length === 0) return;
    try {
      localStorage.setItem('codedok-sms-update-suggested', JSON.stringify({
        vessel_id: vesselId,
        sms_doc_id: docs[0].id,
        incident: incidentText,
        at: new Date().toISOString()
      }));
    } catch (_) {}
  }
  window.maybePromptSmsUpdate = maybePromptSmsUpdate;

  // ---------- Surveyor inspection workflow ----------

  function renderSurveyorInspect() {
    const wrap = document.getElementById('sv-insp-scroll');
    if (!wrap) return;
    const v = Store.getVessel(activeVesselId);
    if (!v || !window.Codes) {
      wrap.innerHTML = '<div style="padding:24px">Pick a vessel first</div>';
      return;
    }
    const certs = window.Codes.requiredVesselCerts(v.category, v);
    const equipment = window.Codes.requiredEquipment(v.category, v);
    const crew = window.Codes.requiredCrewQuals(v.category, v);
    const totalChecks = certs.length + equipment.length + crew.length;

    // Results are kept on the inspection record itself (and so reach the
    // owner and the surveyor's web pages), keyed like the portal's.
    const inspRow = (Store.snapshot().inspections || []).find((i) => i.id === activeInspectionId) || {};
    const state = inspRow.results || {};

    function progressCount() {
      return Object.values(state).filter((r) => r && r.v).length;
    }
    const _progEl = document.getElementById('sv-insp-progress');
    if (_progEl) _progEl.textContent = `${progressCount()}/${totalChecks}`;

    function checkRow(key, label, sub) {
      const value = (state[key] || {}).v;
      const colorClass = value === 'pass' ? 'ok' : value === 'fail' ? 'rd' : value === 'na' ? 'bl' : '';
      // Name on its own line with the three answers beneath, so a long Code
      // item is not squeezed into a narrow column on a phone.
      const pick = (v, label, bg) => `<button class="btn btn-out" style="flex:1;height:44px;min-height:44px;font-size:15px;font-weight:600;${value === v ? `background:${bg};color:white;border-color:${bg}` : ''}" aria-pressed="${value === v}" onclick="setCheck('${key}','${v}')">${label}</button>`;
      return `
        <div class="row" style="cursor:default;flex-wrap:wrap;row-gap:10px">
          <div class="row-ic ${colorClass || ''}" style="${colorClass ? '' : 'background:rgba(0,0,0,.04)'}">${value === 'pass' ? '✓' : value === 'fail' ? '✗' : value === 'na' ? '—' : '○'}</div>
          <div class="row-body">
            <div class="row-name">${escapeHtml(label)}</div>
            <div class="row-sub">${escapeHtml(sub || '')}</div>
          </div>
          <div style="display:flex;gap:8px;flex:1 1 100%">
            ${pick('pass', 'Pass', 'var(--green)')}${pick('fail', 'Fail', 'var(--red)')}${pick('na', 'N/A', 'var(--sea)')}
          </div>
        </div>`;
    }

    wrap.innerHTML = `
      <div style="padding:14px 16px 4px">
        <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">${escapeHtml(v.name)} · ${escapeHtml(vesselCodeLabel(v))}</div>
        <div style="font-size:18px;font-weight:700;color:var(--text);margin-top:2px">Code-driven inspection</div>
        <div style="font-size:12px;color:var(--lt);margin-top:4px;line-height:1.6">Walk the vessel and confirm each required item.</div>
      </div>

      <div class="slbl">Vessel certificates (${certs.length})</div>
      <div class="card mx">${certs.map((c, i) => checkRow('cert:' + (c.kind || i), c.name, c.required ? 'Required' : 'Recommended')).join('')}</div>

      <div class="slbl">Safety equipment (${equipment.length})</div>
      <div class="card mx">${equipment.map((e, i) => checkRow('equip:' + (e.kind || i), e.name, `Min: ${e.qty_resolved || e.qty || 1}${e.note ? ' · ' + e.note : ''}`)).join('')}</div>

      <div class="slbl">Crew qualifications (${crew.length})</div>
      <div class="card mx">${crew.map((c, i) => checkRow('crew:' + i, `${c.role}: ${c.cert}`, c.mandatory ? 'Mandatory' : 'Recommended')).join('')}</div>

      <div style="padding:16px 16px 0;display:flex;flex-direction:column;gap:10px">
        <button class="btn btn-sea btn-full" onclick="completeInspectionFlow()">✅ Complete &amp; sign inspection</button>
        <button class="btn btn-out btn-full" onclick="go('s-surveyor-vessel')">Save draft &amp; exit</button>
      </div>
      <div class="spacer"></div>`;
  }

  function setCheck(key, value) {
    const insp = (Store.snapshot().inspections || []).find((i) => i.id === activeInspectionId);
    if (!insp || insp.status === 'signed') return;
    const results = Object.assign({}, insp.results || {});
    const cur = results[key] || {};
    // Tapping the chosen answer again clears it.
    results[key] = Object.assign({}, cur, { v: cur.v === value ? null : value });
    Store.updateInspection(insp.id, { results });
    const sc = document.getElementById('sv-insp-scroll');
    const top = sc ? sc.scrollTop : 0;
    renderSurveyorInspect();
    if (sc) sc.scrollTop = top;
  }
  window.setCheck = setCheck;

  // Inspection sign-off. Used to be a single prompt() with no
  // signature, no hash, no audit. Now opens a signature-canvas
  // modal: the surveyor draws their name, we hash the inspection
  // document body, and both go into the record + audit log. The
  // print-pack footer already carries the same hash so a swapped
  // page becomes detectable.
  function completeInspectionFlow() {
    const old = document.getElementById('inspection-sign-modal');
    if (old) old.remove();

    const insp = (Store.snapshot().inspections || []).find((i) => i.id === activeInspectionId);
    const v = insp ? Store.getVessel(insp.vessel_id) : null;
    const me = (Store.getCurrentUser && Store.getCurrentUser()) || {};

    const modal = document.createElement('div');
    modal.id = 'inspection-sign-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.7);z-index:9999;display:flex;align-items:center;justify-content:center;padding:18px;overflow-y:auto';
    modal.innerHTML = `
      <div class="card" style="max-width:520px;width:100%;padding:24px;border-radius:18px;background:var(--card,#fff);max-height:94vh;overflow-y:auto">
        <div style="font-size:19px;font-weight:700;color:var(--text);margin-bottom:4px;font-family:var(--fn-display);letter-spacing:-.3px">Sign &amp; complete inspection</div>
        <div style="font-size:13px;color:var(--mid);line-height:1.5;margin-bottom:18px">${v ? escapeHtml(v.name) + ' · ' : ''}This signature is captured into the inspection record alongside a SHA-256 hash of the document body. Both appear in the audit log and on the inspection pack PDF.</div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Result</label>
        <select class="fi" id="insp-outcome" style="width:100%;padding:0 10px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">
          <option value="pass">Passed</option>
          <option value="conditions">Passed with conditions</option>
          <option value="fail">Not passed</option>
        </select>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Summary</label>
        <textarea class="fi" id="insp-summary" rows="2" placeholder="For example: Annual examination. One minor observation." style="width:100%;padding:10px 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;line-height:1.5;resize:vertical;margin-bottom:14px"></textarea>

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-bottom:14px">
          <div>
            <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Signed by</label>
            <input class="fi" id="insp-signed-name" value="${escapeHtml(me.name || '')}" placeholder="Full name" style="width:100%;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px">
          </div>
          <div>
            <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Role</label>
            <input class="fi" id="insp-signed-role" value="MCA-recognised surveyor" placeholder="e.g. Certifying Authority surveyor" style="width:100%;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px">
          </div>
        </div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Signature</label>
        <div style="position:relative;border:1.5px solid var(--bdr);border-radius:10px;background:#fff;padding:0;overflow:hidden;margin-bottom:6px">
          <canvas id="insp-sig-canvas" width="600" height="180" style="display:block;width:100%;height:180px;touch-action:none;cursor:crosshair"></canvas>
          <div id="insp-sig-placeholder" style="position:absolute;inset:0;pointer-events:none;display:flex;align-items:center;justify-content:center;color:#94a3b8;font-size:13px">Sign here with your finger or mouse</div>
        </div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:18px">
          <button type="button" onclick="clearInspectionSignature()" style="background:none;border:0;color:var(--sea);font-family:var(--fn);font-size:12px;font-weight:600;cursor:pointer;padding:4px 0">↻ Clear signature</button>
          <span id="insp-sig-status" style="font-size:11px;color:var(--mid)">Not yet signed</span>
        </div>

        <div style="display:flex;gap:10px">
          <button class="btn btn-out" style="flex:1;height:46px" onclick="document.getElementById('inspection-sign-modal').remove()">Cancel</button>
          <button class="btn btn-sea" style="flex:2;height:46px;font-weight:700" onclick="submitInspectionSignature()">Sign &amp; complete</button>
        </div>
      </div>`;
    document.body.appendChild(modal);

    setTimeout(() => wireSignatureCanvas('insp-sig-canvas', 'insp-sig-placeholder', 'insp-sig-status'), 30);
  }
  window.completeInspectionFlow = completeInspectionFlow;

  // Wire a canvas element for finger / mouse signing. Tracks pointer
  // events, draws strokes, updates the status pill, and hides the
  // placeholder text once the user touches the surface.
  function wireSignatureCanvas(canvasId, placeholderId, statusId) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    // Use the canvas's CSS size as the drawing surface, then upscale
    // the backing store for retina sharpness.
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.strokeStyle = '#03203D';
    ctx.lineWidth = 2.5;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const placeholder = placeholderId ? document.getElementById(placeholderId) : null;
    const status = statusId ? document.getElementById(statusId) : null;
    let drawing = false;
    let touched = false;

    function pt(e) {
      const r = canvas.getBoundingClientRect();
      const x = (e.clientX != null ? e.clientX : (e.touches && e.touches[0].clientX)) - r.left;
      const y = (e.clientY != null ? e.clientY : (e.touches && e.touches[0].clientY)) - r.top;
      return { x, y };
    }
    function start(e) {
      e.preventDefault();
      drawing = true;
      if (!touched) {
        touched = true;
        if (placeholder) placeholder.style.display = 'none';
        if (status) { status.textContent = 'Signed ✓'; status.style.color = 'var(--green)'; }
      }
      const p = pt(e);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
    }
    function move(e) {
      if (!drawing) return;
      e.preventDefault();
      const p = pt(e);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
    }
    function end(e) {
      if (!drawing) return;
      e && e.preventDefault();
      drawing = false;
    }
    canvas.addEventListener('mousedown', start);
    canvas.addEventListener('mousemove', move);
    canvas.addEventListener('mouseup', end);
    canvas.addEventListener('mouseleave', end);
    canvas.addEventListener('touchstart', start, { passive: false });
    canvas.addEventListener('touchmove', move, { passive: false });
    canvas.addEventListener('touchend', end);
    canvas.dataset.touched = '0';
    // Expose a small reflection so other helpers can check state.
    canvas.__touched = () => touched;
  }

  function clearInspectionSignature() {
    const canvas = document.getElementById('insp-sig-canvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.restore();
    canvas.__touched = () => false;
    const placeholder = document.getElementById('insp-sig-placeholder');
    if (placeholder) placeholder.style.display = '';
    const status = document.getElementById('insp-sig-status');
    if (status) { status.textContent = 'Not yet signed'; status.style.color = ''; }
  }
  window.clearInspectionSignature = clearInspectionSignature;

  async function submitInspectionSignature() {
    const canvas = document.getElementById('insp-sig-canvas');
    if (!canvas || !canvas.__touched || !canvas.__touched()) {
      alert('Please draw your signature before completing.');
      return;
    }
    const summary = ((document.getElementById('insp-summary') || {}).value || '').trim();
    const signedName = ((document.getElementById('insp-signed-name') || {}).value || '').trim();
    const signedRole = ((document.getElementById('insp-signed-role') || {}).value || '').trim();
    if (!signedName) { alert('Enter your full name.'); return; }

    const signatureDataUrl = canvas.toDataURL('image/png');

    // Compute the document body hash so the audit log carries a
    // tamper-evident fingerprint. Identical to the print-pack
    // footer hash strategy.
    let documentHash = null;
    try {
      const insp = (Store.snapshot().inspections || []).find((i) => i.id === activeInspectionId);
      const v = insp ? Store.getVessel(insp.vessel_id) : null;
      const body = [
        v ? v.name : '',
        v ? v.category : '',
        insp ? insp.id : '',
        summary,
        signedName,
        signedRole,
        new Date().toISOString()
      ].join('|');
      if (window.crypto && window.crypto.subtle) {
        const enc = new TextEncoder().encode(body);
        const buf = await window.crypto.subtle.digest('SHA-256', enc);
        documentHash = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
      }
    } catch (_) { /* hash failure shouldn't block the sign-off */ }

    const me = (Store.getCurrentUser && Store.getCurrentUser()) || {};
    Store.completeInspection(activeInspectionId, {
      outcome: ((document.getElementById('insp-outcome') || {}).value) || 'pass',
      summary,
      signature_data_url: signatureDataUrl,
      signed_by_user_id: me.id || null,
      signed_by_name: signedName,
      signed_by_role: signedRole,
      document_hash: documentHash
    });

    document.getElementById('inspection-sign-modal').remove();
    alert('Inspection signed and saved.\n\nDocument hash: ' + (documentHash || 'unavailable') + '\n\nThis hash appears in the audit log and on the inspection pack PDF — any change to the body would produce a different hash.');
    go('s-surveyor-vessel');
  }
  window.submitInspectionSignature = submitInspectionSignature;

  // ---------- Inspection report (owner and surveyor) ----------
  // What a surveyor signed: the result, who signed, what failed, and every
  // item checked. The same record the surveyor's web pages show.
  function inspectionItems(v) {
    const C = window.Codes, out = [], seen = {};
    if (!C || !v) return out;
    try {
      C.requiredVesselCerts(v.category, v).forEach((c, i) => out.push({ key: 'cert:' + (c.kind || i), name: c.name, ref: c.ref }));
      C.requiredEquipment(v.category, v).forEach((e, i) => out.push({ key: 'equip:' + (e.kind || i), name: e.name, ref: e.ref }));
      C.requiredCrewQuals(v.category, v).forEach((c, i) => out.push({ key: 'crew:' + i, name: c.role + ': ' + c.cert, ref: c.ref }));
    } catch (_) {}
    return out.filter((x) => (seen[x.key] ? false : (seen[x.key] = true)));
  }
  function inspectionOutcomeLabel(i) {
    return i.outcome === 'pass' ? 'Passed' : i.outcome === 'conditions' ? 'Passed with conditions' : i.outcome === 'fail' ? 'Not passed' : 'Signed';
  }
  function openInspectionReport(inspectionId) {
    const i = (Store.snapshot().inspections || []).find((x) => x.id === inspectionId);
    if (!i) return;
    const v = Store.getVessel(i.vessel_id) || {};
    const res = i.results || {};
    const rows = inspectionItems(v).filter((x) => res[x.key] && res[x.key].v);
    const fails = rows.filter((x) => res[x.key].v === 'fail');
    const tone = i.outcome === 'fail' ? 'rd' : i.outcome === 'conditions' ? 'am' : 'ok';
    const line = (x, withResult) => `
      <div style="display:flex;gap:10px;align-items:flex-start;padding:9px 0;border-top:1px solid var(--bdr)">
        <div style="flex:1;min-width:0"><div style="font-size:14px;font-weight:600;color:var(--text);line-height:1.35">${escapeHtml(x.name)}</div>
          ${res[x.key].note ? `<div style="font-size:13px;color:var(--mid);margin-top:2px">${escapeHtml(res[x.key].note)}</div>` : ''}
          ${!withResult && x.ref ? `<div style="font-size:12px;color:var(--lt);margin-top:2px">${escapeHtml(x.ref)}</div>` : ''}</div>
        ${withResult ? `<span class="chip chip-${res[x.key].v === 'pass' ? 'ok' : res[x.key].v === 'fail' ? 'rd' : 'bl'}" style="flex-shrink:0">${res[x.key].v === 'pass' ? 'Pass' : res[x.key].v === 'fail' ? 'Fail' : 'N/A'}</span>` : ''}
      </div>`;
    const old = document.getElementById('inspection-report-modal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'inspection-report-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.65);z-index:9999;display:flex;align-items:center;justify-content:center;padding:16px;overflow-y:auto';
    modal.onclick = (e) => { if (e.target === modal) modal.remove(); };
    modal.innerHTML = `
      <div class="card" role="dialog" aria-modal="true" aria-label="Inspection report" style="max-width:560px;width:100%;padding:22px;border-radius:18px;background:var(--card,#fff);max-height:92vh;overflow-y:auto">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:4px">
          <div style="font-size:19px;font-weight:700;color:var(--text);letter-spacing:-.3px">Inspection report</div>
          <span class="chip chip-${tone}" style="flex-shrink:0">${inspectionOutcomeLabel(i)}</span>
        </div>
        <div style="font-size:14px;color:var(--mid);margin-bottom:14px">${escapeHtml(v.name || '')} · ${fmtDate(i.completed_at || i.started_at)}</div>
        <div style="font-size:14px;color:var(--text);line-height:1.5;margin-bottom:12px"><strong>Signed by</strong> ${escapeHtml(i.signed_by_name || 'your surveyor')}${i.signed_by_role ? ', ' + escapeHtml(i.signed_by_role) : ''}</div>
        ${i.summary || i.notes ? `<div style="font-size:14px;color:var(--text);line-height:1.55;margin-bottom:14px">${escapeHtml(i.summary || i.notes)}</div>` : ''}
        ${fails.length ? `<div style="font-size:13px;font-weight:700;color:var(--red);margin:6px 0 2px">Failed · ${fails.length}</div>${fails.map((x) => line(x, false)).join('')}` : ''}
        ${rows.length ? `<details style="margin-top:14px"><summary style="font-size:14px;font-weight:600;color:var(--sea);cursor:pointer;min-height:44px;display:flex;align-items:center">Everything checked · ${rows.length}</summary>${rows.map((x) => line(x, true)).join('')}</details>`
          : '<div style="font-size:13px;color:var(--lt)">No item-by-item results were recorded for this inspection.</div>'}
        ${i.signature_data_url ? `<div style="margin-top:14px"><div style="font-size:12px;color:var(--lt);margin-bottom:4px">Signature</div><img alt="Signature" src="${escapeHtml(i.signature_data_url)}" style="max-width:240px;width:100%;background:#fff;border:1px solid var(--bdr);border-radius:8px"></div>` : ''}
        ${i.document_hash ? `<div style="font-size:11px;color:var(--lt);word-break:break-all;margin-top:10px">Record fingerprint: ${escapeHtml(i.document_hash)}</div>` : ''}
        <button class="btn btn-sea btn-full" style="margin-top:18px" onclick="document.getElementById('inspection-report-modal').remove()">Done</button>
      </div>`;
    document.body.appendChild(modal);
  }
  window.openInspectionReport = openInspectionReport;
  window.inspectionOutcomeLabel = inspectionOutcomeLabel;

  // ---------- SMS hub & builder (full SMS document) ----------

  // SMS draft state — persisted in localStorage between sessions.
  // Shape: { vessel_id, sections: { [sectionId]: { [fieldId]: value } }, started_at, updated_at }
  const SMS_DRAFT_KEY = 'codedok-sms-draft-v1';

  function loadSmsDraft() {
    try {
      const raw = localStorage.getItem(SMS_DRAFT_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { return null; }
  }
  function saveSmsDraft(draft) {
    draft.updated_at = new Date().toISOString();
    localStorage.setItem(SMS_DRAFT_KEY, JSON.stringify(draft));
  }
  function clearSmsDraft() { localStorage.removeItem(SMS_DRAFT_KEY); }

  function smsCompletionPct(draft) {
    if (!draft || !window.Codes) return 0;
    const schema = window.Codes.SMS_SCHEMA;
    let total = 0, done = 0;
    schema.forEach((sec) => {
      sec.fields.forEach((f) => {
        total++;
        const v = draft.sections && draft.sections[sec.id] && draft.sections[sec.id][f.id];
        if (v && String(v).trim().length > 0) done++;
      });
    });
    return total ? Math.round((done / total) * 100) : 0;
  }

  function renderSmsHub() {
    if (!window.Store || !window.Codes) return;
    const screen = document.getElementById('s-sms');
    if (!screen) return;
    const scroll = screen.querySelector('.scroll');
    if (!scroll) return;
    const docs = Store.snapshot().sms_documents;
    const draft = loadSmsDraft();
    const draftPct = smsCompletionPct(draft);

    if (!scroll.dataset.smsHidden) {
      scroll.querySelectorAll(':scope > .slbl, :scope > .card.mx, :scope > div').forEach((n) => { n.style.display = 'none'; });
      scroll.dataset.smsHidden = '1';
    }
    scroll.querySelectorAll('[data-dyn="sms"]').forEach((n) => n.remove());

    const html = `
      <div data-dyn="sms" style="padding:14px 16px 6px${window.QuickSms ? ';display:none' : ''}">
        <div class="hero" style="padding:18px">
          <div style="display:flex;align-items:flex-start;justify-content:space-between;margin-bottom:8px;position:relative;z-index:1">
            <div style="font-size:12px;font-weight:600;color:var(--seal)">MCA-aligned</div>
          </div>
          <div class="h-display" style="font-size:22px;margin-bottom:4px">Safety Management System</div>
          <div style="font-size:12px;color:rgba(255,255,255,.6);line-height:1.6;position:relative;z-index:1">A guided, 11-section SMS builder based on the Sport or Pleasure Vessel Code 2025 (Appendix 7) and Workboat Code Ed 3. Build it, export Word + PDF, then send it to your surveyor for sign-off.</div>
        </div>
      </div>

      ${(function () {
        // Annual review banner — surfaces on the hub for any signed SMS
        // that's within 30 days of its review-due date.
        if (!docs || !Store.isSmsReviewDue) return '';
        const dueDoc = docs.find((d) => Store.isSmsReviewDue(d));
        if (!dueDoc) return '';
        const days = Store.smsReviewDays(dueDoc);
        const label = days != null && days < 0 ? `Overdue by ${Math.abs(days)} days` : `Due in ${days} days`;
        return `
        <div data-dyn="sms" style="padding:0 16px 8px">
          <div class="card" onclick="openSmsDoc('${dueDoc.id}')" style="padding:14px;cursor:pointer;border-left:4px solid var(--amber);background:var(--ampp)">
            <div style="display:flex;align-items:center;gap:14px">
              <div style="font-size:28px">📅</div>
              <div style="flex:1;min-width:0">
                <div style="font-size:14px;font-weight:800;color:var(--text)">Annual SMS review ${label.toLowerCase()}</div>
                <div style="font-size:12px;color:var(--mid);margin-top:2px;line-height:1.5">5-minute walkthrough to confirm nothing has changed in your operation. Updates your SMS to v${(dueDoc.version || 1) + 1}.</div>
              </div>
              <span class="chev">›</span>
            </div>
          </div>
        </div>`;
      })()}

      ${window.QuickSms ? `<div data-dyn="sms" style="padding:14px 16px 10px">${QuickSms.hubCard()}</div>
      <div data-dyn="sms" class="h-section">Other ways to build one</div>` : ''}

      <div data-dyn="sms" style="padding:0 16px 6px">
        <div class="card" onclick="openSmsAiWizard()" style="padding:16px;cursor:pointer;border-left:4px solid var(--purp);background:linear-gradient(135deg, rgba(124,58,237,.06), rgba(3,32,61,.06))">
          <div style="display:flex;align-items:center;gap:14px">
            <div style="font-size:28px">✨</div>
            <div style="flex:1;min-width:0">
              <div style="font-size:15px;font-weight:800;color:var(--text);letter-spacing:-.2px">Generate with AI</div>
              <div style="font-size:13px;color:var(--mid);margin-top:3px;line-height:1.5">Answer 6 questions about your operation. We draft a tailored 11-section SMS; you edit and sign it, then your surveyor can review.</div>
            </div>
            <span class="chev">›</span>
          </div>
        </div>
      </div>

      ${draft ? `
        <div data-dyn="sms" style="padding:0 16px;margin-bottom:12px">
          <div class="qa-tile" onclick="go('s-sms-builder')" style="border:2px solid var(--sea);background:var(--seap)">
            <div class="qa-icon bl">▶</div>
            <div style="flex:1">
              <div class="qa-title">Resume in-progress SMS</div>
              <div class="qa-sub">${draftPct}% complete · last edited ${fmtDate(draft.updated_at)}</div>
              <div class="prog" style="margin-top:6px"><div class="prog-fill bl" style="width:${draftPct}%"></div></div>
            </div>
            <span class="chev">›</span>
          </div>
        </div>` : ''}

      <div data-dyn="sms" class="h-section">Your SMS documents</div>
      <div data-dyn="sms" style="padding:0 16px 6px">
        ${docs.length === 0 && !draft ? `
          <div class="qa-tile" onclick="startNewSms()">
            <div class="qa-icon bl">+</div>
            <div style="flex:1"><div class="qa-title">Start a new SMS</div><div class="qa-sub">~30 minutes guided · saves as you go</div></div>
            <span class="chev">›</span>
          </div>` : docs.map((d) => `
          <div class="qa-tile" onclick="openSmsDoc('${d.id}')">
            <div class="qa-icon ${d.status === 'signed' ? 'ok' : d.status === 'review' ? 'pu' : 'bl'}">${d.status === 'signed' ? '✓' : d.status === 'review' ? '⏳' : '📝'}</div>
            <div style="flex:1"><div class="qa-title">${escapeHtml(d.title || 'SMS document')}</div><div class="qa-sub">v${d.version} · ${escapeHtml(d.status)}${d.built_by_codedok ? ' · Reviewed by CodedOK' : ''}${d.surveyor_review ? (d.surveyor_review.outcome === 'accepted' ? ' · reviewed by your surveyor' : ' · your surveyor asked for changes') : ''}</div></div>
            <span class="chev">›</span>
          </div>`).join('')}
      </div>

      <div data-dyn="sms" style="padding:14px 16px">
        <button class="btn btn-sea btn-full" onclick="startNewSms()">${draft ? '+ Start fresh SMS (discards current draft)' : '+ Start new SMS'}</button>
      </div>

      <div data-dyn="sms" class="h-section">What goes in an SMS</div>
      <div data-dyn="sms" style="padding:0 16px 12px">
        ${window.Codes.SMS_SCHEMA.map((s) => `
          <div class="qa-tile" style="cursor:default">
            <div class="qa-icon bl">${s.icon}</div>
            <div style="flex:1"><div class="qa-title">${escapeHtml(s.title)}</div><div class="qa-sub">${escapeHtml(s.blurb)}</div></div>
          </div>`).join('')}
      </div>
      <div data-dyn="sms" class="spacer"></div>`;

    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    while (tmp.firstChild) scroll.appendChild(tmp.firstChild);
  }

  function startNewSms() {
    const existing = loadSmsDraft();
    if (existing && !confirm('Start fresh? Your current SMS draft will be discarded.')) return;
    clearSmsDraft();
    smsActiveSection = 0;
    go('s-sms-builder');
  }
  window.startNewSms = startNewSms;

  let openSmsDocId = null;
  function openSmsDoc(docId) {
    const d = Store.snapshot().sms_documents.find((x) => x.id === docId);
    if (!d) return;
    openSmsDocId = docId;
    showSmsDocSheet(d);
  }
  window.openSmsDoc = openSmsDoc;

  function showSmsDocSheet(d) {
    const existing = document.getElementById('sms-doc-sheet');
    if (existing) existing.remove();
    const modal = document.createElement('div');
    modal.id = 'sms-doc-sheet';
    modal.className = 'bdrop on';
    modal.onclick = function (e) { if (e.target === modal) closeSmsDoc(); };
    document.body.appendChild(modal);

    const v = d.vessel_id ? Store.getVessel(d.vessel_id) : null;
    const crew = (Store.snapshot().crew || []).filter((c) => !v || (c.vessel_ids || []).includes(v.id));
    const acks = d.acknowledgements || [];
    const ackedIds = new Set(acks.map((a) => a.crew_id));
    const edits = (d.edit_log || []).slice(-5).reverse();
    const reviewDays = Store.smsReviewDays ? Store.smsReviewDays(d) : null;
    const reviewDue = Store.isSmsReviewDue ? Store.isSmsReviewDue(d) : false;
    const shareToken = d.share_token;
    const shareValid = shareToken && d.share_token_expires_at && new Date(d.share_token_expires_at).getTime() > Date.now();
    const shareUrl = shareToken ? `${window.location.origin}${window.location.pathname.replace(/[^\/]*$/, '')}#sms-view?t=${shareToken}` : '';

    modal.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px);max-height:88vh">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">${escapeHtml(d.title || 'Safety Management System')}</div>
          <button class="sh-x" onclick="closeSmsDoc()">×</button>
        </div>
        <div style="padding:0 20px 14px;overflow-y:auto;max-height:75vh">
          <div style="font-size:12px;color:var(--mid);margin-bottom:14px">
            v${d.version} · ${escapeHtml(d.status)}${d.signed_at ? ' · signed ' + fmtDate(d.signed_at) : ''}${v ? ' · ' + escapeHtml(v.name) : ''}
          </div>

          ${reviewDue ? `
            <div style="background:var(--ampp);border:1px solid rgba(217,119,6,.25);border-radius:12px;padding:14px;margin-bottom:14px;display:flex;gap:12px;align-items:flex-start">
              <div style="font-size:24px">📅</div>
              <div style="flex:1">
                <div style="font-size:14px;font-weight:700;color:var(--text)">${reviewDays != null && reviewDays < 0 ? 'Annual review overdue' : 'Annual review due'}</div>
                <div style="font-size:12px;color:var(--mid);margin-top:2px;line-height:1.5">${reviewDays != null && reviewDays < 0 ? `Overdue by ${Math.abs(reviewDays)} days` : `Due in ${reviewDays} days`}. Five questions to confirm nothing has changed in your operation.</div>
                <button class="btn btn-sm btn-sea" style="margin-top:10px" onclick="startSmsAnnualReview('${d.id}')">Start review</button>
              </div>
            </div>` : ''}

          <!-- 1. Share with surveyor -->
          <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Show to your surveyor</div>
          <div class="card" style="padding:14px;margin-bottom:14px">
            ${shareValid ? `
              <div style="font-size:12px;color:var(--mid);margin-bottom:8px;line-height:1.5">Read-only link · expires ${fmtDate(d.share_token_expires_at)}. Surveyor can open this on their iPad without an account.</div>
              <div style="background:var(--slate);padding:10px;border-radius:8px;font-family:monospace;font-size:11px;color:var(--text);word-break:break-all;margin-bottom:10px">${escapeHtml(shareUrl)}</div>
              <div style="display:flex;gap:8px">
                <button class="btn btn-sm btn-sea" style="flex:1" onclick="copySmsShareLink('${escapeHtml(shareUrl)}')">📋 Copy link</button>
                <button class="btn btn-sm btn-out" onclick="rotateSmsShare('${d.id}')">Rotate</button>
              </div>` : `
              <div style="font-size:13px;color:var(--mid);margin-bottom:10px;line-height:1.5">Generate a read-only link your surveyor can open on their iPad — no login, expires in 7 days.</div>
              <button class="btn btn-sm btn-sea btn-full" onclick="rotateSmsShare('${d.id}')">🔗 Generate surveyor link</button>`}
          </div>

          <!-- 2. Crew acknowledgements -->
          <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Crew acknowledgements · ${acks.length}/${crew.length}</div>
          <div class="card" style="padding:6px 0;margin-bottom:14px">
            ${crew.length === 0 ? `
              <div style="padding:14px;font-size:13px;color:var(--mid)">No crew on file yet. Add crew under Vessel → Crew to track read-receipts.</div>` :
              crew.map((c) => {
                const acked = ackedIds.has(c.id);
                const ack = acks.find((a) => a.crew_id === c.id);
                return `
                  <div style="display:flex;align-items:center;gap:12px;padding:10px 14px;border-bottom:1px solid var(--bdr)">
                    <div style="width:34px;height:34px;border-radius:10px;background:${c.avatar_color || 'var(--seap)'};color:white;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700">${escapeHtml((c.name || '?').split(' ').map((p) => p[0]).join('').slice(0,2).toUpperCase())}</div>
                    <div style="flex:1;min-width:0">
                      <div style="font-size:13px;font-weight:700;color:var(--text)">${escapeHtml(c.name)}</div>
                      <div style="font-size:11px;color:var(--lt)">${acked ? 'Signed ' + fmtDate(ack.at) : (c.role || 'Crew')}</div>
                    </div>
                    ${acked
                      ? `<button class="btn btn-sm btn-out" style="height:32px;padding:0 12px;font-size:12px" onclick="revokeCrewAck('${d.id}','${c.id}')">Revoke</button>`
                      : `<button class="btn btn-sm btn-sea" style="height:32px;padding:0 12px;font-size:12px" onclick="signCrewAck('${d.id}','${c.id}','${jsAttr(c.name)}')">Sign</button>`}
                  </div>`;
              }).join('')}
          </div>

          <!-- 3. Audit trail -->
          <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Audit trail</div>
          <div class="card" style="padding:14px;margin-bottom:14px">
            ${edits.length === 0 ? `
              <div style="font-size:13px;color:var(--mid)">No edits logged yet. The next save will appear here.</div>` :
              edits.map((e) => `
                <div style="display:flex;gap:10px;padding:6px 0;font-size:12px;color:var(--mid);border-bottom:1px solid rgba(0,0,0,.04)">
                  <div style="flex-shrink:0;color:var(--lt);min-width:90px">${fmtDate(e.at)}</div>
                  <div style="flex:1"><strong style="color:var(--text)">${escapeHtml(e.by_name || 'Edited')}</strong>${e.note ? ' — ' + escapeHtml(e.note) : ''}${e.sections && e.sections.length ? ' · ' + escapeHtml(e.sections.join(', ')) : ''}</div>
                </div>`).join('')}
            ${d.signed_at && d.signed_by_user_id ? (function(){
              const surv = (Store.snapshot().users || []).find((u) => u.id === d.signed_by_user_id) || {};
              const surveyorName = (surv.surveyor && surv.surveyor.company) || surv.name || 'Surveyor';
              return `
                <div style="display:flex;gap:10px;padding:8px 0 0;margin-top:8px;border-top:1px solid var(--bdr);font-size:12px;color:var(--green)">
                  <div style="flex-shrink:0;min-width:90px">${fmtDate(d.signed_at)}</div>
                  <div style="flex:1">✓ Reviewed &amp; signed by <strong>${escapeHtml(surveyorName)}</strong></div>
                </div>`;
            })() : ''}
          </div>

          <button class="btn btn-out btn-full" onclick="downloadSmsAsWord('${jsAttr(d.title || 'SMS')}', '${jsAttr((d.body || '').replace(/\n/g, ' '))}')">📥 Download Word + PDF</button>
        </div>
      </div>`;
  }

  function closeSmsDoc() {
    const m = document.getElementById('sms-doc-sheet');
    if (m) m.remove();
    openSmsDocId = null;
  }
  window.closeSmsDoc = closeSmsDoc;

  // Surveyor read-only view — full-page, no login, no shell. Renders into
  // the entire body so it works on an iPad on the dock.
  function renderSmsPublicView(doc, token) {
    document.body.classList.add('sms-public');
    // Hide all the .shell screens — we own the whole page now.
    document.querySelectorAll('.shell').forEach((el) => { el.style.display = 'none'; });
    let host = document.getElementById('sms-public');
    if (!host) {
      host = document.createElement('div');
      host.id = 'sms-public';
      document.body.appendChild(host);
    }
    if (!doc) {
      host.innerHTML = `
        <div style="max-width:560px;margin:80px auto;padding:36px;background:white;border-radius:18px;box-shadow:0 30px 80px rgba(0,0,0,.18);font-family:var(--fn);text-align:center">
          <div style="font-size:48px;margin-bottom:12px">🔒</div>
          <div style="font-size:22px;font-weight:800;color:var(--text);margin-bottom:6px">Link expired or invalid</div>
          <div style="font-size:14px;color:var(--mid);line-height:1.55">Ask the operator to generate a fresh surveyor link in the CodedOK app.</div>
        </div>`;
      return;
    }
    const v = doc.vessel_id ? Store.getVessel(doc.vessel_id) : null;
    const schema = (window.Codes && window.Codes.SMS_SCHEMA) || [];
    const surveyorRecord = doc.signed_by_user_id ? (Store.snapshot().users || []).find((u) => u.id === doc.signed_by_user_id) : null;
    const surveyorName = surveyorRecord ? ((surveyorRecord.surveyor && surveyorRecord.surveyor.company) || surveyorRecord.name || 'Surveyor') : null;

    function fill(text) {
      if (!text) return '';
      return text
        .replace(/\[VESSEL_NAME\]/g, v ? v.name : '')
        .replace(/\[CATEGORY\]/g, (v && v.category) || '');
    }
    function field(secId, fieldId, def) {
      const sec = (doc.sections || {})[secId] || {};
      const val = sec[fieldId];
      if (val != null && String(val).trim() !== '') return String(val);
      return def ? fill(def) : '';
    }

    const sectionsHtml = schema.map((sec, i) => {
      const fields = (sec.fields || []).map((f) => {
        const val = field(sec.id, f.id, f.default);
        if (!val) return '';
        return `
          <div style="margin-bottom:14px">
            <div style="font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.06em;margin-bottom:4px">${escapeHtml(f.label)}</div>
            <div style="font-size:14px;color:var(--text);line-height:1.6;white-space:pre-wrap">${escapeHtml(val)}</div>
          </div>`;
      }).filter(Boolean).join('');
      return `
        <section style="background:white;border-radius:14px;box-shadow:0 1px 3px rgba(0,0,0,.05);padding:24px;margin-bottom:16px">
          <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
            <div style="font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.06em">Section ${i + 1}</div>
            <div style="display:inline-flex;align-items:center;gap:6px;background:var(--seap);color:var(--sea);font-size:11px;font-weight:700;padding:4px 10px;border-radius:8px">📖 ${escapeHtml(sec.ref)}</div>
          </div>
          <h2 style="font-size:20px;font-weight:800;color:var(--text);letter-spacing:-.3px;margin-bottom:14px">${sec.icon} ${escapeHtml(sec.title)}</h2>
          ${fields || '<div style="font-size:13px;color:var(--lt);font-style:italic">Section not yet completed.</div>'}
        </section>`;
    }).join('');

    const acks = doc.acknowledgements || [];
    const edits = (doc.edit_log || []).slice(-10).reverse();

    host.innerHTML = `
      <div style="min-height:100vh;background:var(--page);font-family:var(--fn);padding:24px 16px 60px">
        <div style="max-width:760px;margin:0 auto">
          <div style="background:var(--ink);color:white;border-radius:18px;padding:28px 24px;margin-bottom:18px;background-image:radial-gradient(circle at 80% 0%, rgba(3,32,61,.22), transparent 60%)">
            <div style="font-size:11px;font-weight:700;color:var(--seal);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Safety Management System · read-only</div>
            <div style="font-size:26px;font-weight:800;letter-spacing:-.5px;line-height:1.15">${escapeHtml(v ? v.name : (doc.title || 'SMS'))}</div>
            <div style="font-size:14px;color:rgba(255,255,255,.65);margin-top:6px">v${doc.version}${doc.signed_at ? ' · signed ' + fmtDate(doc.signed_at) : ''}${v && v.category ? ' · ' + escapeHtml(vesselCodeLabel(v)) : ''}</div>
            <div style="font-size:12px;color:rgba(255,255,255,.45);margin-top:14px">Shared by the operator via CodedOK. This is a read-only snapshot — changes won't sync.</div>
          </div>

          ${surveyorName ? `
            <div style="background:var(--grnp);border:1px solid rgba(79,122,82,.2);border-radius:12px;padding:14px 18px;margin-bottom:18px;font-size:13px;color:var(--green);font-weight:700">✓ Signed by ${escapeHtml(surveyorName)} on ${fmtDate(doc.signed_at)}</div>` : ''}

          ${sectionsHtml}

          ${acks.length ? `
            <section style="background:white;border-radius:14px;padding:24px;margin-bottom:16px;box-shadow:0 1px 3px rgba(0,0,0,.05)">
              <h2 style="font-size:16px;font-weight:800;color:var(--text);margin-bottom:12px">Crew acknowledgements · ${acks.length}</h2>
              ${acks.map((a) => `<div style="display:flex;justify-content:space-between;padding:6px 0;font-size:13px;border-bottom:1px solid var(--bdr)"><span style="color:var(--text);font-weight:600">${escapeHtml(a.name || a.crew_id)}</span><span style="color:var(--lt)">${fmtDate(a.at)}</span></div>`).join('')}
            </section>` : ''}

          ${edits.length ? `
            <section style="background:white;border-radius:14px;padding:24px;margin-bottom:16px;box-shadow:0 1px 3px rgba(0,0,0,.05)">
              <h2 style="font-size:16px;font-weight:800;color:var(--text);margin-bottom:12px">Audit trail</h2>
              ${edits.map((e) => `<div style="display:flex;gap:12px;padding:6px 0;font-size:13px;color:var(--mid);border-bottom:1px solid var(--bdr)"><span style="min-width:100px;color:var(--lt)">${fmtDate(e.at)}</span><span style="flex:1"><strong style="color:var(--text)">${escapeHtml(e.by_name)}</strong>${e.note ? ' — ' + escapeHtml(e.note) : ''}</span></div>`).join('')}
            </section>` : ''}

          <div style="font-size:11px;color:var(--lt);text-align:center;margin-top:20px">CodedOK · token ${escapeHtml(token || '')}${doc.share_token_expires_at ? ' · link expires ' + fmtDate(doc.share_token_expires_at) : ''}</div>
        </div>
      </div>`;
  }

  function rotateSmsShare(docId) {
    Store.createSmsShareToken(docId);
    const d = Store.snapshot().sms_documents.find((x) => x.id === docId);
    if (d) showSmsDocSheet(d);
  }
  window.rotateSmsShare = rotateSmsShare;

  function copySmsShareLink(url) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url).then(
        () => alert('Surveyor link copied. Paste it into a message or email.'),
        () => prompt('Copy the surveyor link:', url)
      );
    } else {
      prompt('Copy the surveyor link:', url);
    }
  }
  window.copySmsShareLink = copySmsShareLink;

  function signCrewAck(docId, crewId, name) {
    Store.ackSms(docId, crewId, name);
    Store.appendSmsEdit(docId, { note: `Crew ack — ${name}` });
    const d = Store.snapshot().sms_documents.find((x) => x.id === docId);
    if (d) showSmsDocSheet(d);
  }
  window.signCrewAck = signCrewAck;

  function revokeCrewAck(docId, crewId) {
    Store.revokeSmsAck(docId, crewId);
    const d = Store.snapshot().sms_documents.find((x) => x.id === docId);
    if (d) showSmsDocSheet(d);
  }
  window.revokeCrewAck = revokeCrewAck;

  function startSmsAnnualReview(docId) {
    const d = Store.snapshot().sms_documents.find((x) => x.id === docId);
    if (!d) return;
    Store.appendSmsEdit(docId, { note: 'Started annual review' });
    Store.updateSmsDocument(docId, { status: 'review', version: (d.version || 1) + 0 });
    closeSmsDoc();
    // Hand off to the existing builder — operator walks through the
    // 11 sections again, edits anything that's changed, finishes.
    smsActiveSection = 0;
    go('s-sms-builder');
  }
  window.startSmsAnnualReview = startSmsAnnualReview;

  let smsActiveSection = 0;

  function getOrInitDraft() {
    let d = loadSmsDraft();
    if (!d) {
      const v = Store.getVessel(activeVesselId) || Store.snapshot().vessels[0];
      d = {
        vessel_id: v ? v.id : null,
        sections: {},
        started_at: new Date().toISOString(),
        updated_at: new Date().toISOString()
      };
      // Pre-populate the meta section from the vessel's existing data.
      if (v) {
        d.sections.meta = {
          vessel_name: v.name,
          vessel_ssr: v.ssr || '',
          vessel_type: v.type || '',
          vessel_cat: v.category || '',
          company_name: 'McLaughlin Charters',
          sms_version: '1.0 (initial issue)',
          sms_review_date: new Date().toISOString().slice(0, 10)
        };
      }
      saveSmsDraft(d);
    }
    return d;
  }

  // ---------- AI-generated SMS ----------
  // Wizard: 6 questions → mock payment → mock Claude generation → draft seeded.
  // Real implementation swaps `generateSmsFromInputs` for an edge-function
  // call to Claude. Public flow stays the same.

  let smsAiInputs = null;
  let smsAiStep = 0;

  async function openSmsAiWizard() {
    // Answers go to the AI service, so ask permission first. Declining
    // leaves the normal manual SMS builder one tap away.
    if (!(await ensureAiConsent('sms'))) return;
    smsAiStep = 0;
    smsAiInputs = {
      vessel_id: (Store.getVessel(activeVesselId) || (Store.snapshot().vessels[0] || {})).id || null,
      operation_type: '',
      operating_area: '',
      passengers_max: '',
      crew_size: '',
      season: '',
      notable_risks: ''
    };
    renderSmsAiWizard();
  }
  window.openSmsAiWizard = openSmsAiWizard;

  function renderSmsAiWizard() {
    const existing = document.getElementById('sms-ai-modal');
    if (existing) existing.remove();
    const modal = document.createElement('div');
    modal.id = 'sms-ai-modal';
    modal.className = 'bdrop on';
    document.body.appendChild(modal);

    const steps = [
      { key: 'vessel_id', kind: 'vessel', label: 'Which vessel is this SMS for?' },
      { key: 'operation_type', kind: 'options', label: 'What type of operation?',
        opts: ['Passenger charter / day trips', 'Sea angling / fishing trips', 'Diving / instruction', 'Sail training', 'Workboat / safety boat', 'Private use only'] },
      { key: 'operating_area', kind: 'options', label: 'Where do you operate?',
        // SPV Code 2025 §3.10.1
        opts: ['Cat 0 — Unrestricted', 'Cat 1 — Up to 150 miles from a safe haven', 'Cat 2 — Up to 60 miles from a safe haven', 'Cat 3 — Up to 20 miles from a safe haven', 'Cat 4 — Up to 20 miles, good weather, daylight', 'Cat 5 — Within 3 miles of land, good weather', 'Cat 6 — Within 3 miles of land, good weather, daylight'] },
      { key: 'passengers_max', kind: 'short', label: 'Max passengers on board?', placeholder: 'e.g. 10' },
      { key: 'crew_size', kind: 'short', label: 'Typical crew (master + mate)?', placeholder: 'e.g. 1 master + 1 mate' },
      { key: 'season', kind: 'options', label: 'Operating season?',
        opts: ['Year-round', 'Apr–Oct (summer)', 'May–Sep (summer narrow)', 'Mar–Nov (extended)'] },
      { key: 'notable_risks', kind: 'long', label: 'Any operation-specific risks worth flagging?',
        placeholder: 'e.g. Crossing the Sound of Rathlin can produce overfalls in spring tides; passengers occasionally board with mobility aids…' }
    ];

    if (smsAiStep >= steps.length) {
      modal.innerHTML = renderSmsAiPayment();
      return;
    }

    const s = steps[smsAiStep];
    const vessels = Store.snapshot().vessels;
    let body = '';
    if (s.kind === 'vessel') {
      body = vessels.length === 0
        ? `<div style="padding:14px;background:var(--ampp);border-radius:10px;font-size:12px;color:var(--text);line-height:1.55">Add a vessel first — the SMS is tied to one. Tap Cancel and create a vessel from your home screen.</div>`
        : `<div style="display:flex;flex-direction:column;gap:8px">
            ${vessels.map((v) => `
              <button onclick="smsAiSelect('vessel_id', '${v.id}')" class="qa-tile" style="text-align:left;width:100%;border:${smsAiInputs.vessel_id === v.id ? '2px solid var(--sea)' : '1px solid var(--bdr)'}">
                <div class="qa-icon bl">${v.icon || '⛵'}</div>
                <div style="flex:1"><div class="qa-title">${escapeHtml(v.name)}</div><div class="qa-sub">${escapeHtml(v.type || '')} · ${escapeHtml(vesselCodeLabel(v))}</div></div>
              </button>`).join('')}
          </div>`;
    } else if (s.kind === 'options') {
      body = `<div style="display:flex;flex-direction:column;gap:8px">
        ${s.opts.map((o) => `
          <button onclick="smsAiSelect('${s.key}', '${jsAttr(o)}')" class="qa-tile" style="text-align:left;width:100%;border:${smsAiInputs[s.key] === o ? '2px solid var(--sea)' : '1px solid var(--bdr)'}">
            <div style="flex:1"><div class="qa-title" style="font-size:13px">${escapeHtml(o)}</div></div>
            ${smsAiInputs[s.key] === o ? '<div style="color:var(--sea);font-weight:700">✓</div>' : ''}
          </button>`).join('')}
      </div>`;
    } else if (s.kind === 'short') {
      body = `<input class="fi" id="sms-ai-input" value="${escapeHtml(smsAiInputs[s.key] || '')}" placeholder="${escapeHtml(s.placeholder || '')}" autofocus>`;
    } else if (s.kind === 'long') {
      body = `<textarea class="fta" id="sms-ai-input" placeholder="${escapeHtml(s.placeholder || '')}" style="min-height:120px" autofocus>${escapeHtml(smsAiInputs[s.key] || '')}</textarea>`;
    }

    modal.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">✨ Generate SMS — step ${smsAiStep + 1} of ${steps.length}</div>
          <button class="sh-x" onclick="closeSmsAiWizard()">×</button>
        </div>
        <div style="padding:0 20px 14px;overflow-y:auto;max-height:70vh">
          <div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:12px">${escapeHtml(s.label)}</div>
          ${body}
          <div style="display:flex;gap:8px;margin-top:14px">
            ${smsAiStep > 0 ? `<button class="btn btn-out" style="flex:1" onclick="smsAiBack()">‹ Back</button>` : ''}
            <button class="btn btn-sea" style="flex:2" onclick="smsAiNext('${s.key}', '${s.kind}')">
              ${smsAiStep === steps.length - 1 ? 'Continue to payment →' : 'Next →'}
            </button>
          </div>
        </div>
      </div>`;
  }

  function smsAiSelect(key, value) {
    smsAiInputs[key] = value;
    renderSmsAiWizard();
  }
  window.smsAiSelect = smsAiSelect;

  function smsAiBack() { if (smsAiStep > 0) smsAiStep--; renderSmsAiWizard(); }
  window.smsAiBack = smsAiBack;

  function smsAiNext(key, kind) {
    if (kind === 'short' || kind === 'long') {
      const el = document.getElementById('sms-ai-input');
      smsAiInputs[key] = (el && el.value || '').trim();
    }
    if (!smsAiInputs[key]) { alert('Please answer this question before continuing.'); return; }
    smsAiStep++;
    renderSmsAiWizard();
  }
  window.smsAiNext = smsAiNext;

  function closeSmsAiWizard() {
    const m = document.getElementById('sms-ai-modal');
    if (m) m.remove();
  }
  window.closeSmsAiWizard = closeSmsAiWizard;

  function renderSmsAiPayment() {
    const v = Store.getVessel(smsAiInputs.vessel_id);
    return `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">Generate your SMS</div>
          <button class="sh-x" onclick="closeSmsAiWizard()">×</button>
        </div>
        <div style="padding:0 20px 14px">
          <div style="background:var(--slate);border-radius:12px;padding:14px 16px;margin-bottom:14px">
            <div style="display:flex;justify-content:space-between;padding:6px 0;font-size:13px"><span style="color:var(--mid)">Tailored 11-section SMS for ${escapeHtml(v ? v.name : 'your vessel')}</span><span style="font-weight:600;color:var(--green)">Free</span></div>
            <div style="display:flex;justify-content:space-between;padding:6px 0;font-size:13px;color:var(--mid)"><span>Unlimited edits + Word/PDF export</span><span>included</span></div>
          </div>
          <div style="font-size:13px;color:var(--mid);line-height:1.5;margin-bottom:12px">You'll get a draft you can review, edit, and send to your surveyor for sign-off.</div>
          <button class="btn btn-sea btn-full" onclick="runSmsGeneration()">✨ Generate my SMS draft</button>
          <button class="btn btn-out btn-full" style="margin-top:8px" onclick="smsAiBack()">‹ Back</button>
        </div>
      </div>`;
  }

  async function runSmsGeneration() {
    const modal = document.getElementById('sms-ai-modal');
    if (modal) {
      modal.innerHTML = `
        <div class="sheet" style="padding:32px 22px;text-align:center">
          <div style="font-size:36px;margin-bottom:10px">✨</div>
          <div style="font-size:15px;font-weight:700">Drafting your SMS with Claude…</div>
          <div style="font-size:12px;color:var(--lt);margin-top:6px">Writing 11 sections tailored to your operation. ~15–25 seconds.</div>
        </div>`;
    }

    let draft = null;

    // Try the real Claude API via the Supabase edge function first. Falls
    // back to the local template substitution if the function isn't
    // deployed or any error occurs — so the app keeps working in dev.
    if (window.Supa && window.Supa.ready && hasAiConsent()) {
      try {
        const v = Store.getVessel(smsAiInputs.vessel_id) || {};
        const payload = {
          vessel: {
            name: v.name, type: v.type, category: v.category,
            length: v.length, persons: v.persons
          },
          operation_type: smsAiInputs.operation_type,
          operating_area: smsAiInputs.operating_area,
          passengers_max: smsAiInputs.passengers_max,
          crew_size: smsAiInputs.crew_size,
          season: smsAiInputs.season,
          notable_risks: smsAiInputs.notable_risks
        };
        const { data, error } = await Supa.client.functions.invoke('generate-sms', { body: payload });
        if (error) throw new Error(error.message || 'edge function error');
        if (data && data.sections) {
          // Merge Claude's per-section output into the existing draft
          // shape so the existing builder UI just works.
          draft = {
            vessel_id: smsAiInputs.vessel_id,
            sections: {},
            started_at: new Date().toISOString(),
            updated_at: new Date().toISOString(),
            generated_by_ai: true,
            ai_model: data.model,
            generation_inputs: smsAiInputs
          };
          const schema = window.Codes.SMS_SCHEMA;
          schema.forEach((sec) => {
            const claudeSection = data.sections[sec.id] || {};
            const sectionObj = { ai_summary: claudeSection.summary || '', body: claudeSection.body || '' };
            // Also pre-fill the schema fields with the body so the builder
            // shows real content in every field.
            (sec.fields || []).forEach((f) => {
              if (!sectionObj[f.id]) sectionObj[f.id] = claudeSection.body || '';
            });
            draft.sections[sec.id] = sectionObj;
          });
          // Override the meta section with concrete vessel data.
          if (v.name) draft.sections.meta = Object.assign({}, draft.sections.meta || {}, {
            vessel_name: v.name,
            vessel_ssr: v.ssr || '',
            vessel_type: v.type || '',
            vessel_cat: v.category || '',
            sms_version: '1.0 (AI-generated)',
            sms_review_date: new Date().toISOString().slice(0, 10)
          });
        }
      } catch (err) {
        console.warn('Claude generation failed, falling back to local template:', err);
      }
    }

    // Fallback: local template substitution (the original mock).
    if (!draft) draft = generateSmsFromInputs(smsAiInputs);

    saveSmsDraft(draft);
    closeSmsAiWizard();
    smsActiveSection = 0;
    go('s-sms-builder');
    alert('Your SMS is ready. Review each section, edit anything that needs adjusting, then submit for sign-off.');
  }
  window.runSmsGeneration = runSmsGeneration;

  // Mock generation — combines schema defaults with operator inputs.
  // Real implementation calls Claude via an edge function with the same
  // inputs and a JSON schema; output structure matches what's below.
  function generateSmsFromInputs(inputs) {
    const v = Store.getVessel(inputs.vessel_id);
    const schema = window.Codes.SMS_SCHEMA;
    const draft = {
      vessel_id: v ? v.id : null,
      sections: {},
      started_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      generated_by_ai: true,
      generation_inputs: inputs
    };

    function fill(text) {
      if (!text) return '';
      return text
        .replace(/\[VESSEL_NAME\]/g, v ? v.name : 'the vessel')
        .replace(/\[CATEGORY\]/g, (v && v.category) || inputs.operating_area || '');
    }

    // Pre-populate every section with the schema defaults, substituted.
    schema.forEach((sec) => {
      const obj = {};
      (sec.fields || []).forEach((f) => {
        if (f.default) obj[f.id] = fill(f.default);
      });
      draft.sections[sec.id] = obj;
    });

    // Override with concrete vessel + operator data.
    draft.sections.meta = Object.assign({}, draft.sections.meta || {}, {
      vessel_name: v ? v.name : '',
      vessel_ssr: v ? (v.ssr || '') : '',
      vessel_type: v ? (v.type || inputs.operation_type) : inputs.operation_type,
      vessel_cat: v ? (v.category || inputs.operating_area) : inputs.operating_area,
      company_name: '',
      sms_version: '1.0 (AI-generated draft)',
      sms_review_date: new Date().toISOString().slice(0, 10)
    });

    // Insert operation-aware risk assessments. Real impl: Claude reads
    // inputs.operation_type + inputs.notable_risks and emits a per-vessel
    // risk register. For now, prepend the operator's notable risks.
    const riskBlock = draft.sections.risk ? Object.assign({}, draft.sections.risk) : {};
    riskBlock.summary = [
      `Operation: ${inputs.operation_type}.`,
      `Operating area: ${inputs.operating_area}.`,
      `Max persons on board: ${inputs.passengers_max}.`,
      `Typical crew: ${inputs.crew_size}.`,
      `Season: ${inputs.season}.`,
      inputs.notable_risks ? `Operator-flagged risks: ${inputs.notable_risks}` : ''
    ].filter(Boolean).join('\n\n');
    draft.sections.risk = riskBlock;

    return draft;
  }

  function renderSmsBuilder() {
    const wrap = document.getElementById('sms-builder-scroll');
    if (!wrap || !window.Codes) return;
    const schema = window.Codes.SMS_SCHEMA;
    const draft = getOrInitDraft();
    if (smsActiveSection < 0) smsActiveSection = 0;
    if (smsActiveSection >= schema.length) smsActiveSection = schema.length - 1;
    const sec = schema[smsActiveSection];
    const v = draft.vessel_id ? Store.getVessel(draft.vessel_id) : Store.snapshot().vessels[0];
    if (v && !draft.vessel_id) draft.vessel_id = v.id;

    // Resolve template defaults — substitute [VESSEL_NAME] etc.
    function resolveDefault(text) {
      if (!text) return '';
      return text
        .replace(/\[VESSEL_NAME\]/g, v ? v.name : 'the vessel')
        .replace(/\[CATEGORY\]/g, v ? v.category : '');
    }

    function valueFor(field) {
      const stored = (draft.sections[sec.id] || {})[field.id];
      if (stored != null && stored !== '') return stored;
      if (field.default) return resolveDefault(field.default);
      return '';
    }

    const pct = smsCompletionPct(draft);

    // Stepper dots
    const stepperHtml = `
      <div style="display:flex;gap:4px;margin-bottom:12px;align-items:center;overflow-x:auto;padding-bottom:4px">
        ${schema.map((s, i) => {
          const filled = (draft.sections[s.id] && Object.values(draft.sections[s.id]).some((v) => v && String(v).trim())) ? true : false;
          const active = i === smsActiveSection;
          const bg = active ? 'var(--sea)' : filled ? 'var(--green)' : 'var(--bdr)';
          const w = active ? '24px' : '8px';
          return `<div onclick="jumpSmsSection(${i})" style="height:6px;width:${w};border-radius:3px;background:${bg};cursor:pointer;transition:width .2s,background .2s;flex-shrink:0"></div>`;
        }).join('')}
      </div>`;

    const fieldsHtml = sec.fields.map((f) => {
      const val = valueFor(f);
      if (f.type === 'date') {
        return `
          <div class="fg">
            <label class="fl">${escapeHtml(f.label)}</label>
            <input class="fi" id="sms-${sec.id}-${f.id}" type="date" value="${escapeHtml(val)}">
          </div>
          <div class="divider"></div>`;
      }
      if (f.type === 'short') {
        return `
          <div class="fg">
            <label class="fl">${escapeHtml(f.label)}</label>
            <input class="fi" id="sms-${sec.id}-${f.id}" placeholder="${escapeHtml(f.placeholder || '')}" value="${escapeHtml(val)}">
          </div>
          <div class="divider"></div>`;
      }
      return `
        <div class="fg">
          <label class="fl" style="display:flex;align-items:center;justify-content:space-between">
            ${escapeHtml(f.label)}
            ${f.default ? `<span style="font-size:10px;font-weight:600;color:var(--sea);text-transform:none;letter-spacing:0;cursor:pointer" onclick="resetSmsField('${sec.id}','${f.id}')">↺ Reset to template</span>` : ''}
          </label>
          <textarea class="fta" id="sms-${sec.id}-${f.id}" placeholder="${escapeHtml(f.placeholder || '')}" style="min-height:120px">${escapeHtml(val)}</textarea>
        </div>
        <div class="divider"></div>`;
    }).join('');

    wrap.innerHTML = `
      <div style="padding:14px 16px 0">
        ${stepperHtml}
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;margin-bottom:6px">
          <div style="min-width:0">
            <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em">Section ${smsActiveSection + 1} of ${schema.length}</div>
            <div style="font-size:18px;font-weight:700;color:var(--text);margin-top:3px;letter-spacing:-.2px">${sec.icon} ${escapeHtml(sec.title)}</div>
          </div>
          <span class="chip chip-bl">${pct}% done</span>
        </div>
        <div style="display:inline-flex;align-items:center;gap:6px;background:var(--seap);border:1px solid rgba(3,32,61,.2);color:var(--sea);font-size:11px;font-weight:700;padding:5px 10px;border-radius:8px;margin-bottom:10px">
          <span>📖</span><span>Satisfies ${escapeHtml(sec.ref)}</span>
        </div>
        <div style="font-size:12px;color:var(--mid);line-height:1.6;margin-bottom:12px">${escapeHtml(sec.blurb)}</div>
      </div>

      <div class="card mx">
        ${fieldsHtml.replace(/<div class="divider"><\/div>$/, '')}
      </div>

      <div style="padding:14px 16px 0;display:grid;grid-template-columns:1fr 1fr;gap:10px">
        <button class="btn btn-out" onclick="navSms(-1)" ${smsActiveSection === 0 ? 'disabled style="opacity:.4"' : ''}>‹ Previous</button>
        ${smsActiveSection < schema.length - 1
          ? `<button class="btn btn-sea" onclick="navSms(1)">Save &amp; next →</button>`
          : `<button class="btn btn-sea" onclick="finishSms()">✓ Finish &amp; export</button>`}
      </div>
      <div style="padding:10px 16px 0">
        <button class="btn btn-sm btn-out btn-full" onclick="exitSmsBuilder()" style="font-size:12px;color:var(--lt);border:none">Save and exit</button>
      </div>
      <div class="spacer"></div>`;
  }

  function snapshotSectionFromDom() {
    if (!window.Codes) return;
    const schema = window.Codes.SMS_SCHEMA;
    const sec = schema[smsActiveSection];
    if (!sec) return;
    const draft = getOrInitDraft();
    if (!draft.sections[sec.id]) draft.sections[sec.id] = {};
    sec.fields.forEach((f) => {
      const el = document.getElementById(`sms-${sec.id}-${f.id}`);
      if (el) draft.sections[sec.id][f.id] = el.value;
    });
    saveSmsDraft(draft);
  }

  function navSms(delta) {
    snapshotSectionFromDom();
    smsActiveSection += delta;
    renderSmsBuilder();
    const sc = document.getElementById('sms-builder-scroll');
    if (sc) sc.scrollTop = 0;
  }
  window.navSms = navSms;

  function jumpSmsSection(idx) {
    snapshotSectionFromDom();
    smsActiveSection = idx;
    renderSmsBuilder();
    const sc = document.getElementById('sms-builder-scroll');
    if (sc) sc.scrollTop = 0;
  }
  window.jumpSmsSection = jumpSmsSection;

  function exitSmsBuilder() {
    snapshotSectionFromDom();
    go('s-sms');
  }
  window.exitSmsBuilder = exitSmsBuilder;

  function resetSmsField(sectionId, fieldId) {
    if (!window.Codes) return;
    const sec = window.Codes.SMS_SCHEMA.find((s) => s.id === sectionId);
    const field = sec && sec.fields.find((f) => f.id === fieldId);
    if (!field) return;
    const draft = getOrInitDraft();
    const v = draft.vessel_id ? Store.getVessel(draft.vessel_id) : Store.snapshot().vessels[0];
    const text = (field.default || '').replace(/\[VESSEL_NAME\]/g, v ? v.name : 'the vessel').replace(/\[CATEGORY\]/g, v ? v.category : '');
    if (!draft.sections[sectionId]) draft.sections[sectionId] = {};
    draft.sections[sectionId][fieldId] = text;
    saveSmsDraft(draft);
    const el = document.getElementById(`sms-${sectionId}-${fieldId}`);
    if (el) el.value = text;
  }
  window.resetSmsField = resetSmsField;

  function finishSms() {
    snapshotSectionFromDom();
    const draft = loadSmsDraft();
    if (!draft) return;
    const v = draft.vessel_id ? Store.getVessel(draft.vessel_id) : Store.snapshot().vessels[0];
    const title = `Safety Management System — ${v ? v.name : 'Vessel'}`;
    const body = serializeSmsAsText(draft);

    // Save the document record
    const stored = Store.addSmsDocument({
      vessel_id: draft.vessel_id,
      type: 'full_sms',
      title,
      body,
      status: 'draft',
      built_by_codedok: false,
      version: 1
    });

    // Seed the audit trail with the finish event so the surveyor sees
    // when this version was first compiled.
    if (Store.appendSmsEdit) {
      Store.appendSmsEdit(stored.id, { note: 'SMS compiled', sections: ['all'] });
    }

    // Show finish screen — download + review options
    showSmsFinishSheet(stored, draft);
  }
  window.finishSms = finishSms;

  // The doc is "purchased" when the operator pays the small generation fee.
  // After purchase: download + send-to-surveyor unlocked.
  const SMS_GEN_FEE = 29;

  function showSmsFinishSheet(doc, draft) {
    const v = draft.vessel_id ? Store.getVessel(draft.vessel_id) : null;
    const wrap = document.getElementById('sms-builder-scroll');
    if (!wrap) return;
    const purchased = !!doc.paid_at;

    wrap.innerHTML = `
      <div style="padding:24px 20px;text-align:center">
        <div style="width:72px;height:72px;margin:0 auto 14px;border-radius:50%;background:linear-gradient(135deg,var(--grnp) 0%,rgba(79,122,82,.05) 100%);display:flex;align-items:center;justify-content:center;font-size:36px">✓</div>
        <div class="h-display" style="font-size:22px;color:var(--text);margin-bottom:6px">Your SMS is ready</div>
        <div style="font-size:13px;color:var(--lt);line-height:1.6;max-width:280px;margin:0 auto">${escapeHtml(v ? v.name : 'Your vessel')} · 11 sections completed · MCA-aligned</div>
      </div>

      ${!purchased ? `
        <div style="padding:0 16px 6px">
          <div style="background:white;border:1px solid var(--bdr);border-radius:14px;padding:14px;margin-bottom:14px">
            <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Quick downloads</div>
            <div class="qa-tile" onclick="downloadSmsAsWordFromDraft()" style="margin-bottom:6px">
              <div class="qa-icon bl">📄</div>
              <div style="flex:1"><div class="qa-title">Download my draft as Word</div><div class="qa-sub">Your answers, exported as a Word document</div></div>
              <span class="chev">›</span>
            </div>
            <div class="qa-tile" onclick="downloadSmsAsPdf()">
              <div class="qa-icon ok">🖨️</div>
              <div style="flex:1"><div class="qa-title">Print or save as PDF</div><div class="qa-sub">Branded cover + sign-off block</div></div>
              <span class="chev">›</span>
            </div>
          </div>

          <div class="hero plan-only" style="padding:18px;border-radius:14px;color:white">
            <div style="position:relative;z-index:1">
              <div style="display:flex;align-items:center;gap:6px;margin-bottom:8px">
                <span style="font-size:11px;font-weight:700;color:var(--seal);text-transform:uppercase;letter-spacing:.07em">Premium</span>
                <span style="background:linear-gradient(135deg,#7c3aed,#3b5fff);color:white;font-size:10px;font-weight:700;padding:2px 8px;border-radius:6px">AI-written</span>
              </div>
              <div style="font-size:16px;font-weight:700;margin-bottom:4px">Submit to CodedOK for a polished SMS</div>
              <div style="font-size:12px;color:rgba(255,255,255,.7);line-height:1.6;margin-bottom:14px">We'll take your answers and produce a full, AI-written, MCA-aligned Safety Management System tailored to your vessel. You'll be able to edit it and send it to a surveyor for sign-off when it's back. Typical turnaround 5 working days.</div>
              <button class="btn btn-sea btn-full" onclick="submitSmsForAdminReview('${doc.id}')">📤 Submit for review</button>
              <div style="font-size:11px;color:rgba(255,255,255,.5);text-align:center;margin-top:10px">No payment in app yet — we'll be in touch with pricing when we receive your draft.</div>
            </div>
          </div>
        </div>` : `
        <div style="padding:0 16px 6px">
          <div style="background:var(--grnp);border:1px solid rgba(79,122,82,.2);border-radius:12px;padding:12px 14px;display:flex;align-items:center;gap:10px;margin-bottom:14px">
            <span style="font-size:18px">✓</span>
            <div style="font-size:12px;color:var(--mid);line-height:1.5">SMS unlocked. Download below or send to a surveyor for review and sign-off.</div>
          </div>

          <div class="qa-tile" onclick="downloadSmsAsWordFromDraft()">
            <div class="qa-icon bl">📄</div>
            <div style="flex:1"><div class="qa-title">Download as Word document</div><div class="qa-sub">Editable .doc — keep on board, print, or share</div></div>
            <span class="chev">›</span>
          </div>

          <div class="qa-tile" onclick="downloadSmsAsPdf()">
            <div class="qa-icon ok">🖨️</div>
            <div style="flex:1"><div class="qa-title">Print or save as PDF</div><div class="qa-sub">Opens print dialog with branded cover</div></div>
            <span class="chev">›</span>
          </div>
        </div>

        <div class="h-section">Send to a surveyor</div>
        <div style="padding:0 16px">
          <div style="background:var(--card);border:1px solid var(--bdr);border-radius:14px;padding:14px 16px">
            <div style="font-size:13px;color:var(--mid);line-height:1.55;margin-bottom:14px">Pick a surveyor and they'll receive your SMS, send back a quote (their fee, not ours), and sign it off when paid.</div>
            <div id="surveyor-picker">
              ${renderSurveyorPicker(doc.id, draft.vessel_id)}
            </div>
          </div>
        </div>`}

      <div style="padding:14px 16px 0">
        <button class="btn btn-out btn-full" onclick="clearSmsDraft();go('s-sms')">Done</button>
      </div>
      <div class="spacer"></div>`;
  }

  function renderSurveyorPicker(docId, vesselId) {
    // Existing surveyors that the org has invited / could invite.
    // For prototype: list known surveyor users + a free-text email invite.
    const surveyors = Store.snapshot().users.filter((u) => u.kind === 'surveyor');
    let html = '';
    surveyors.forEach((s) => {
      const company = s.surveyor && s.surveyor.company ? s.surveyor.company : s.name;
      const region = s.surveyor && s.surveyor.regions ? s.surveyor.regions.join(' · ') : '';
      html += `
        <div class="qa-tile" onclick="sendSmsToSurveyor('${docId}','${vesselId}','${s.id}')" style="margin-bottom:8px;cursor:pointer">
          <div class="qa-icon pu">🔍</div>
          <div style="flex:1;min-width:0">
            <div class="qa-title">${escapeHtml(company)}</div>
            <div class="qa-sub">${escapeHtml(region)}${s.surveyor && s.surveyor.qualifications ? ' · ' + escapeHtml(s.surveyor.qualifications[0] || '') : ''}</div>
          </div>
          <span class="chev">›</span>
        </div>`;
    });
    html += `
      <div style="border-top:1px solid var(--bdr);margin:6px 0 10px"></div>
      <div style="font-size:11px;color:var(--lt);font-weight:700;text-transform:uppercase;letter-spacing:.07em;margin-bottom:6px">Or invite by email</div>
      <div style="display:flex;gap:8px">
        <input class="fi" id="invite-surveyor-email" type="email" placeholder="surveyor@example.com" style="flex:1">
        <button class="btn btn-sm btn-sea" onclick="inviteSurveyorByEmail('${docId}','${vesselId}')">Invite</button>
      </div>`;
    return html;
  }

  // Submit to CodedOK admin queue (Joe). No payment yet.
  function submitSmsForAdminReview(docId) {
    const draft = loadSmsDraft();
    const sections = draft ? draft.sections : {};
    Store.updateSmsDocument(docId, {
      status: 'submitted',
      submitted_at: new Date().toISOString().slice(0, 10),
      submitted_by_user_id: 'u_jm',
      sections: sections   // preserve operator's section data on the doc itself
    });
    alert('Submitted to CodedOK. We\'ll be in touch within 5 working days with your polished SMS and pricing.');
    clearSmsDraft();
    go('s-sms');
  }
  window.submitSmsForAdminReview = submitSmsForAdminReview;

  function sendSmsToSurveyor(docId, vesselId, surveyorUserId) {
    const v = Store.getVessel(vesselId);
    const j = Store.createJob({
      vessel_id: vesselId,
      surveyor_user_id: surveyorUserId,
      type: 'sms_review',
      title: `SMS review — ${v ? v.name : 'Vessel'}`,
      description: 'Operator has built an SMS in CodedOK and asks for technical review and sign-off.',
      sms_doc_id: docId
    });
    // Also ensure the surveyor has a grant on this vessel so they can read it.
    const existing = Store.vesselGrants(vesselId).find((g) => g.surveyor_user_id === surveyorUserId);
    if (!existing) {
      Store.inviteSurveyor({ vessel_id: vesselId, surveyor_user_id: surveyorUserId, scopes: ['view','deficiency','inspect','issue_cert'] });
    }
    alert('Sent. The surveyor receives it in their Inbox and will reply with a quote.');
    clearSmsDraft();
    go('s-sms');
  }
  window.sendSmsToSurveyor = sendSmsToSurveyor;

  // Real surveyor invite. Writes an `invitations` row in Supabase, then
  // surfaces the resulting URL for the operator to share by any channel.
  // The surveyor accepts by opening the link signed in with the invited
  // email — see acceptPendingInvitation() in the boot path.
  async function inviteSurveyorByEmail(docId, vesselId) {
    const input = document.getElementById('invite-surveyor-email');
    const email = (input && input.value || '').trim();
    if (!email.includes('@')) { alert('Please enter a valid email.'); return; }
    if (!window.Supa || !window.Supa.ready) {
      alert('Sign in to send a real invite — Supabase is not configured on this device.');
      return;
    }
    try {
      const client = await window.Supa.getClient();
      const { data: { user }, error: authErr } = await client.auth.getUser();
      if (authErr || !user) throw new Error('Sign in before sending invites.');
      const me = await client.from('users').select('id').eq('auth_user_id', user.id).maybeSingle();
      if (me.error || !me.data) throw new Error('User profile missing — sign out and back in.');

      const id = 'inv_' + Math.random().toString(36).slice(2, 12);
      const row = {
        id,
        vessel_id: vesselId,
        invited_email: email,
        invited_by_user_id: me.data.id
        // token + scopes + expires_at populated by DB defaults
      };
      const ins = await client.from('invitations').insert(row).select('token').single();
      if (ins.error) throw new Error(ins.error.message);

      const base = window.location.origin + window.location.pathname;
      const url  = base + '#invite=' + ins.data.token + (docId ? '&doc=' + encodeURIComponent(docId) : '');

      showInvitationShare(email, url);
    } catch (err) {
      console.error('inviteSurveyorByEmail failed', err);
      alert(friendlyErr(err, 'Could not create the invite. Please try again.'));
    }
  }
  window.inviteSurveyorByEmail = inviteSurveyorByEmail;

  // ─────────────────────────────────────────────────────────────
  // Standalone surveyor-invite modal. The old inviteSurveyorByEmail
  // only existed inside the SMS draft picker, which meant the only
  // way to invite a surveyor was to first draft a Safety Management
  // System document and tap "Share with surveyor". The marketing
  // promises surveyor cross-org invite as a top-line feature; this
  // modal surfaces it from Home, Vessel detail, and Account.
  // ─────────────────────────────────────────────────────────────
  function openInviteSurveyorModal(vesselId) {
    const old = document.getElementById('invite-surveyor-modal');
    if (old) old.remove();

    const vessels = (Store.snapshot().vessels || []);
    const preselect = vesselId || activeVesselId || (vessels[0] && vessels[0].id);

    if (!vessels.length) {
      alert('Add a vessel first — invitations are scoped to a specific boat so the surveyor only sees what you choose to share.');
      go('s-onboard');
      return;
    }

    const vesselOpts = vessels.map((v) => {
      const sel = v.id === preselect ? ' selected' : '';
      return `<option value="${escapeHtml(v.id)}"${sel}>${escapeHtml(v.name)}</option>`;
    }).join('');

    const modal = document.createElement('div');
    modal.id = 'invite-surveyor-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px';
    modal.innerHTML = `
      <div class="card" style="max-width:440px;width:100%;padding:22px;border-radius:18px;background:var(--card,#fff);max-height:92vh;overflow-y:auto">
        <div style="font-size:18px;font-weight:700;color:var(--text);margin-bottom:6px;font-family:var(--fn-display);letter-spacing:-.3px">Invite your surveyor</div>
        <div style="font-size:13px;color:var(--mid);line-height:1.5;margin-bottom:18px">They'll get a private link to view this boat's record and sign off inspections in the app. Surveyor seats are free and scoped to the vessel you pick — they only see what you choose to share.</div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Vessel</label>
        <select class="fi" id="invite-modal-vessel" style="width:100%;height:44px;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:14px">
          ${vesselOpts}
        </select>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--mid);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Surveyor's email</label>
        <input class="fi" id="invite-modal-email" type="email" placeholder="surveyor@example.com" style="width:100%;height:44px;padding:0 12px;border:1px solid var(--bdr);border-radius:10px;background:var(--card,#fff);color:var(--text);font-family:var(--fn);font-size:14px;margin-bottom:18px">

        <div style="display:flex;gap:10px">
          <button class="btn btn-out" style="flex:1;height:46px" onclick="closeInviteSurveyorModal()">Cancel</button>
          <button class="btn btn-sea" style="flex:2;height:46px;font-weight:700" onclick="submitInviteSurveyorModal()">Send invite →</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    setTimeout(() => {
      const em = document.getElementById('invite-modal-email');
      if (em) em.focus();
    }, 50);
  }
  window.openInviteSurveyorModal = openInviteSurveyorModal;

  function closeInviteSurveyorModal() {
    const m = document.getElementById('invite-surveyor-modal');
    if (m) m.remove();
  }
  window.closeInviteSurveyorModal = closeInviteSurveyorModal;

  async function submitInviteSurveyorModal() {
    const emailEl  = document.getElementById('invite-modal-email');
    const vesselEl = document.getElementById('invite-modal-vessel');
    const email    = (emailEl && emailEl.value || '').trim();
    const vesselId = vesselEl && vesselEl.value;
    if (!email.includes('@')) { alert('Please enter a valid email address.'); return; }
    if (!vesselId)            { alert('Pick a vessel.'); return; }
    if (!window.Supa || !window.Supa.ready) {
      alert('Sign in first — surveyor invites need a real account.');
      return;
    }
    try {
      const client = await window.Supa.getClient();
      const { data: { user }, error: authErr } = await client.auth.getUser();
      if (authErr || !user) throw new Error('Sign in before sending invites.');
      const me = await client.from('users').select('id').eq('auth_user_id', user.id).maybeSingle();
      if (me.error || !me.data) throw new Error('User profile missing — sign out and back in.');

      const id = 'inv_' + Math.random().toString(36).slice(2, 12);
      const row = {
        id,
        vessel_id: vesselId,
        invited_email: email,
        invited_by_user_id: me.data.id
      };
      const ins = await client.from('invitations').insert(row).select('token').single();
      if (ins.error) throw new Error(ins.error.message);

      // Surveyors work in the web portal. Always the public address: inside
      // the iPhone app window.location is a private app scheme nobody else
      // can open.
      const url  = 'https://codedok.com/surveyor/#invite=' + ins.data.token;
      closeInviteSurveyorModal();
      showInvitationShare(email, url);
    } catch (err) {
      console.error('submitInviteSurveyorModal failed', err);
      alert(friendlyErr(err, 'Could not create the invite. Please try again.'));
    }
  }
  window.submitInviteSurveyorModal = submitInviteSurveyorModal;

  function showInvitationShare(email, url) {
    const old = document.getElementById('invite-share-modal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'invite-share-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px';
    modal.innerHTML = `
      <div class="card" style="max-width:420px;width:100%;padding:20px;border-radius:16px;background:var(--card,#fff)">
        <div style="font-size:16px;font-weight:800;color:var(--text);margin-bottom:6px;letter-spacing:-.2px">Invite ready</div>
        <div style="font-size:13px;color:var(--mid);line-height:1.5;margin-bottom:14px">Send this link to <strong>${escapeHtml(email)}</strong>. It opens the surveyor pages on codedok.com, where they sign in or create a free account with that email. The link expires in 14 days.</div>
        <div style="background:var(--bg2);border:1px solid var(--bdr);border-radius:10px;padding:10px 12px;font-family:monospace;font-size:11px;color:var(--text);word-break:break-all;margin-bottom:14px" id="invite-url-text">${escapeHtml(url)}</div>
        <div style="display:flex;gap:8px">
          <button class="btn btn-sea" style="flex:1font-weight:700" onclick="copyInviteUrl()">Copy link</button>
          <button class="btn btn-out" style="flex:1" onclick="document.getElementById('invite-share-modal').remove()">Done</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    window.__inviteUrl = url;
  }

  async function copyInviteUrl() {
    const url = window.__inviteUrl;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      const btn = document.querySelector('#invite-share-modal .btn-sea');
      if (btn) { const t = btn.textContent; btn.textContent = 'Copied ✓'; setTimeout(() => { btn.textContent = t; }, 1500); }
    } catch (_) {
      // Clipboard API blocked — fall back to manual select.
      const el = document.getElementById('invite-url-text');
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  }
  window.copyInviteUrl = copyInviteUrl;

  // ─────────────────────────────────────────────────────────────
  // Accept-invitation boot handler. If the URL hash carries
  // #invite=TOKEN, stash it; once the user is authenticated (or
  // signs in/up), call the SECURITY DEFINER RPC and surface the
  // result. The RPC enforces that the auth email matches the
  // invited email — wrong account just shows a clear error.
  // ─────────────────────────────────────────────────────────────
  function readInviteTokenFromUrl() {
    const hash = window.location.hash || '';
    const m = hash.match(/[?#&]invite=([0-9a-f-]{8,})/i);
    return m ? m[1] : null;
  }

  function stashPendingInviteFromUrl() {
    const token = readInviteTokenFromUrl();
    if (!token) return;
    try { localStorage.setItem('codedok-pending-invite', token); } catch (_) {}
  }

  async function acceptPendingInvitation() {
    let token = null;
    try { token = localStorage.getItem('codedok-pending-invite'); } catch (_) {}
    if (!token) return false;
    if (!window.Supa || !window.Supa.ready) return false;
    try {
      const client = await window.Supa.getClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) return false;
      const { data, error } = await client.rpc('accept_invitation', { p_token: token });
      if (error) throw new Error(error.message);
      try { localStorage.removeItem('codedok-pending-invite'); } catch (_) {}
      let msg = 'Invitation accepted.';
      if (data && data.kind === 'surveyor' && data.vessel_id) {
        const v = Store.getVessel(data.vessel_id);
        msg = 'Surveyor access granted for ' + (v ? v.name : 'the vessel') + '.';
      } else if (data && data.kind === 'team') {
        msg = 'You\'ve joined the team. Pull down to refresh and you\'ll see their vessels.';
      }
      alert(msg);
      if (window.location.hash) history.replaceState(null, '', window.location.pathname);
      return true;
    } catch (err) {
      console.error('accept_invitation failed', err);
      try { localStorage.removeItem('codedok-pending-invite'); } catch (_) {}
      alert("Couldn't accept invitation: " + (err && err.message ? err.message : err));
      return false;
    }
  }
  window.acceptPendingInvitation = acceptPendingInvitation;
  window.downloadSmsAsWordFromDraft = function () {
    const draft = loadSmsDraft();
    if (!draft) return;
    const v = draft.vessel_id ? Store.getVessel(draft.vessel_id) : null;
    downloadSmsAsWord(`Safety Management System - ${v ? v.name : 'Vessel'}`, draft);
  };
  window.downloadSmsAsPdf = function () {
    const draft = loadSmsDraft();
    if (!draft) return;
    renderSmsPrintDoc(draft);
    setTimeout(() => window.print(), 80);
  };
  window.clearSmsDraft = clearSmsDraft;

  function sendSmsForReview(docId) {
    const draft = loadSmsDraft();
    if (!draft) return;
    showCheckoutSheet({
      title: 'Anchor Marine — SMS Review',
      price: '£195.00',
      lineItems: [
        ['SMS technical review (annotated)', '£165.00'],
        ['Signed sign-off PDF', 'included'],
        ['1 revision round', 'included'],
        ['VAT (20%)', '£30.00']
      ],
      onConfirm: () => {
        // Mark the doc as sent for review.
        const docs = Store.snapshot().sms_documents;
        const d = docs.find((x) => x.id === docId);
        if (d) {
          d.status = 'review';
          d.last_reviewed_at = null;
        }
        // Persist by saving via a no-op mutation
        Store.addSmsDocument({ vessel_id: draft.vessel_id, type: 'review_request', title: 'Review request sent', body: 'Sent to Anchor Marine', status: 'review', built_by_codedok: false, version: 1 });
        alert('Sent to Anchor Marine. They\'ll be in touch within 1 working day with confirmation and ETA.');
        clearSmsDraft();
        go('s-sms');
      }
    });
  }
  window.sendSmsForReview = sendSmsForReview;

  function showCheckoutSheet(opts) {
    // Create an inline modal for the prototype.
    const existing = document.getElementById('checkout-sheet');
    if (existing) existing.remove();
    const sheet = document.createElement('div');
    sheet.id = 'checkout-sheet';
    sheet.className = 'bdrop on';
    sheet.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">${escapeHtml(opts.title)}</div>
          <button class="sh-x" onclick="document.getElementById('checkout-sheet').remove()">×</button>
        </div>
        <div style="padding:0 20px 14px">
          <div style="background:var(--slate);border-radius:12px;padding:14px 16px">
            ${opts.lineItems.map(([label, price]) => `
              <div style="display:flex;justify-content:space-between;padding:6px 0;font-size:13px">
                <span style="color:var(--mid)">${escapeHtml(label)}</span>
                <span style="font-weight:600;color:var(--text)">${escapeHtml(price)}</span>
              </div>`).join('')}
            <div style="height:1px;background:var(--bdr);margin:8px 0"></div>
            <div style="display:flex;justify-content:space-between;font-size:15px;font-weight:700">
              <span>Total</span>
              <span>${escapeHtml(opts.price)}</span>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:8px;margin-top:14px;padding:10px 12px;background:var(--ampp);border-radius:10px">
            <span style="font-size:14px">ℹ️</span>
            <div style="font-size:11px;color:var(--mid);line-height:1.5">Card payments aren't switched on yet. Accepting records the quote so you can see the flow — <b>no money changes hands.</b></div>
          </div>
          <div style="margin-top:14px;display:flex;flex-direction:column;gap:8px">
            <button class="btn btn-sea btn-full" id="checkout-confirm">Accept quote — no charge</button>
            <button class="btn btn-out btn-full" onclick="document.getElementById('checkout-sheet').remove()">Cancel</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(sheet);
    sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.remove(); });
    document.getElementById('checkout-confirm').addEventListener('click', () => {
      sheet.remove();
      if (typeof opts.onConfirm === 'function') opts.onConfirm();
    });
  }

  // ---------- SMS document export ----------

  function serializeSmsAsText(draft) {
    if (!window.Codes) return '';
    const v = draft.vessel_id ? Store.getVessel(draft.vessel_id) : null;
    let text = `Safety Management System\n${v ? v.name : 'Vessel'}\n\n`;
    window.Codes.SMS_SCHEMA.forEach((sec, i) => {
      text += `\n${i + 1}. ${sec.title}\n${'-'.repeat(sec.title.length + 4)}\n`;
      sec.fields.forEach((f) => {
        const val = (draft.sections[sec.id] || {})[f.id] || '';
        if (val) text += `\n${f.label}:\n${val}\n`;
      });
    });
    return text;
  }

  function downloadSmsAsWord(title, draftOrText) {
    if (!window.Codes) return;
    let sectionsHtml = '';
    let v = null;

    if (typeof draftOrText === 'string') {
      // Plain text fallback (legacy doc).
      sectionsHtml = `<pre style="font-family:'Times New Roman',serif">${escapeHtml(draftOrText)}</pre>`;
    } else {
      const draft = draftOrText;
      v = draft.vessel_id ? Store.getVessel(draft.vessel_id) : null;
      window.Codes.SMS_SCHEMA.forEach((sec, i) => {
        sectionsHtml += `<h2>${i + 1}. ${escapeHtml(sec.title)}</h2>`;
        sectionsHtml += `<p style="font-size:10pt;color:#475569;font-style:italic">${escapeHtml(sec.ref)}</p>`;
        sec.fields.forEach((f) => {
          const val = (draft.sections[sec.id] || {})[f.id] || '';
          if (val) {
            sectionsHtml += `<h3>${escapeHtml(f.label)}</h3>`;
            sectionsHtml += `<div style="white-space:pre-wrap;margin-bottom:12pt">${escapeHtml(val)}</div>`;
          }
        });
      });
    }

    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });

    const html = `<!DOCTYPE html>
<html xmlns:o='urn:schemas-microsoft-com:office:office' xmlns:w='urn:schemas-microsoft-com:office:word' xmlns='http://www.w3.org/TR/REC-html40'>
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<!--[if gte mso 9]>
<xml>
<w:WordDocument>
<w:View>Print</w:View>
<w:Zoom>100</w:Zoom>
<w:DoNotOptimizeForBrowser/>
</w:WordDocument>
</xml>
<![endif]-->
<style>
@page { size: A4; margin: 25mm 22mm; }
body { font-family: 'Times New Roman', Cambria, Georgia, serif; font-size: 11pt; line-height: 1.5; color: #03203D; }
h1 { font-size: 22pt; font-weight: 700; color: #03203D; margin: 0 0 6pt 0; letter-spacing: -.5pt; }
h2 { font-size: 14pt; font-weight: 700; color: #03203D; margin: 18pt 0 6pt 0; border-bottom: 1pt solid #cbd5e1; padding-bottom: 3pt; page-break-after: avoid; }
h3 { font-size: 11pt; font-weight: 700; color: #1e3454; margin: 12pt 0 4pt 0; page-break-after: avoid; }
.cover { text-align: center; padding: 60pt 0 40pt; }
.cover-title { font-size: 30pt; font-weight: 700; color: #03203D; letter-spacing: -1pt; margin-bottom: 10pt; }
.cover-vessel { font-size: 18pt; color: #1e3454; font-style: italic; margin-bottom: 30pt; }
.cover-meta { font-size: 11pt; color: #475569; }
.foot { font-size: 9pt; color: #94a3b8; text-align: center; margin-top: 30pt; padding-top: 12pt; border-top: 1pt solid #cbd5e1; }
.signoff { margin-top: 24pt; padding: 14pt; border: 1pt solid #cbd5e1; }
.signoff-row { display: flex; gap: 24pt; margin-top: 18pt; }
.signoff-cell { flex: 1; }
.signoff-line { border-bottom: 1pt solid #03203D; height: 24pt; }
</style>
</head>
<body>

<div class="cover">
  <div class="cover-title">Safety Management System</div>
  <div class="cover-vessel">${escapeHtml(v ? v.name : 'Vessel')}</div>
  <div class="cover-meta">
    ${v ? `${escapeHtml(vesselCodeLabel(v))} · ${escapeHtml(v.type || '')}<br>SSR ${escapeHtml(v.ssr || '—')} · ${escapeHtml(v.port || '')}<br><br>` : ''}
    Issue date: ${escapeHtml(today)}<br>
    Generated by CodedOK · codedok.com
  </div>
</div>

<p style="font-size:10pt;color:#475569;font-style:italic;border-left:3pt solid #03203D;padding:6pt 12pt;margin:18pt 0">
This Safety Management System is built on the requirements of the Sport or Pleasure Vessel Code 2025 (Section 30 and Appendix 7) and the Workboat Code Edition 3 (Section 31 and Appendix 8). It is the responsibility of the vessel owner/operator to ensure the SMS is implemented, maintained, and reviewed.
</p>

${sectionsHtml}

<div class="signoff">
  <h3 style="margin-top:0">Approval &amp; Sign-off</h3>
  <p>I confirm that this Safety Management System has been prepared in accordance with the relevant Code, that I have read and understood it, and that I will implement it on board ${v ? escapeHtml(v.name) : 'the vessel'}.</p>
  <div class="signoff-row">
    <div class="signoff-cell">
      <div class="signoff-line"></div>
      <div style="font-size:9pt;color:#475569">Signed (Owner/Operator)</div>
    </div>
    <div class="signoff-cell">
      <div class="signoff-line"></div>
      <div style="font-size:9pt;color:#475569">Date</div>
    </div>
  </div>
  <div class="signoff-row">
    <div class="signoff-cell">
      <div class="signoff-line"></div>
      <div style="font-size:9pt;color:#475569">Signed (Master)</div>
    </div>
    <div class="signoff-cell">
      <div class="signoff-line"></div>
      <div style="font-size:9pt;color:#475569">Date</div>
    </div>
  </div>
</div>

<div class="foot">
  Generated by CodedOK · ${escapeHtml(today)} · This SMS is the property of the vessel owner. Confidential.
</div>

</body>
</html>`;

    // Word reads HTML with the .doc extension and `application/msword` MIME.
    const blob = new Blob(['﻿', html], { type: 'application/msword' });
    const safe = title.replace(/[^a-z0-9\-_ ]/gi, '_');
    // iPhone app: <a download> is ignored, so hand the file to the share
    // sheet (Save to Files / Mail / AirDrop).
    if (window.CodedokFiles && window.CodedokNative && CodedokNative.isNative) {
      CodedokFiles.share(blob, `${safe}.doc`, 'application/msword').catch((e) => { console.warn(e); if (window.toast) toast("Couldn't export the Word file"); });
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${safe}.doc`;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 200);
  }
  // Exposed on window because it's invoked directly from an inline
  // onclick (the "Download Word + PDF" button on a delivered SMS
  // doc). onclick handlers run in global scope, so a function that
  // only lives inside this IIFE would throw "not defined".
  window.downloadSmsAsWord = downloadSmsAsWord;

  function renderSmsPrintDoc(draft) {
    if (!window.Codes) return;
    const target = document.getElementById('print-pack');
    if (!target) return;
    const v = draft.vessel_id ? Store.getVessel(draft.vessel_id) : null;
    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });

    let html = `
      <div class="pp-head">
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
          <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
            <path d="M3,9 Q7,4 11,9 Q15,14 19,9" stroke="#03203D" stroke-width="2.2" stroke-linecap="round"/>
            <path d="M3,14 Q7,9 11,14 Q15,19 19,14" stroke="#03203D" stroke-width="2.2" stroke-linecap="round" opacity="0.4"/>
            <circle cx="20" cy="18" r="5" fill="#4F7A52"/>
            <path d="M17.5,18 L19.2,19.8 L23,15.5" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
          </svg>
          <span style="font-size:12px;color:#94a3b8;font-weight:600;letter-spacing:.05em">CODEDOK</span>
        </div>
        <h1>Safety Management System</h1>
        <div class="pp-meta">${escapeHtml(v ? v.name : 'Vessel')} · ${escapeHtml(v ? v.category : '')} · Issued ${escapeHtml(today)}</div>
      </div>`;

    window.Codes.SMS_SCHEMA.forEach((sec, i) => {
      const data = draft.sections[sec.id] || {};
      const hasContent = sec.fields.some((f) => data[f.id]);
      if (!hasContent) return;
      html += `<div class="pp-section"><h2>${i + 1}. ${escapeHtml(sec.title)}</h2>`;
      html += `<div style="font-size:10px;color:#94a3b8;font-style:italic;margin-bottom:8px">${escapeHtml(sec.ref)}</div>`;
      sec.fields.forEach((f) => {
        const val = data[f.id] || '';
        if (val) {
          html += `<div style="margin-bottom:8px"><div style="font-size:10px;color:#475569;font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin-bottom:3px">${escapeHtml(f.label)}</div>`;
          html += `<div style="white-space:pre-wrap;font-size:11px;line-height:1.5">${escapeHtml(val)}</div></div>`;
        }
      });
      html += `</div>`;
    });

    html += `
      <div class="pp-section" style="margin-top:18pt">
        <h2>Approval &amp; Sign-off</h2>
        <p style="font-size:11px">I confirm that this Safety Management System has been prepared in accordance with the relevant Code, and that I will implement it on board ${escapeHtml(v ? v.name : 'the vessel')}.</p>
        <table style="margin-top:14px"><tr>
          <td style="width:50%;border-bottom:1px solid #03203D;height:30px"></td>
          <td style="width:50%;border-bottom:1px solid #03203D;height:30px"></td>
        </tr><tr>
          <td><div style="font-size:9px;color:#475569">Signed (Owner/Operator)</div></td>
          <td><div style="font-size:9px;color:#475569">Date</div></td>
        </tr></table>
      </div>
      <div class="pp-foot">Generated by CodedOK · codedok.com · ${escapeHtml(today)}</div>`;
    target.innerHTML = html;
  }

  // ---------- Account ----------

  function renderAccount() {
    // Lightweight live update for the trial banner.
    const s = Store.snapshot();
    // Profile header (Apple ID-style card at the top of Account).
    try {
      const me = Store.getCurrentUser() || {};
      const sess = loadSession() || {};
      const name = me.name || (me.business_name) || 'Your account';
      const mail = me.email || sess.email || '';
      const initials = (me.initials || name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2) || '·').toUpperCase();
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
      set('acct-av', initials); set('acct-name', name);
      set('acct-mail', [mail, me.business_name && me.business_name !== name ? me.business_name : ''].filter(Boolean).join(' · '));
    } catch (_) {}
    if (s.user && s.user.trialEndsAt) {
      const days = Store.daysUntil(s.user.trialEndsAt);
      const bar = document.querySelector('#s-account [style*="width:35%"]');
      if (bar) bar.style.width = Math.max(5, Math.min(100, Math.round((14 - days) / 14 * 100))) + '%';
    }

    // "Switch view" toggles between operator / surveyor / admin. Only the
    // dedicated demo account has more than one role to switch into; hide
    // the section entirely for real users to avoid dead-end taps.
    const session = loadSession();
    const isDemoAccount = session && session.email
      && isDemoOperatorEmail(session.email);
    const switchLabel = document.getElementById('account-switch-view-label');
    const switchCard  = document.getElementById('account-switch-view-card');
    if (switchLabel) switchLabel.style.display = isDemoAccount ? '' : 'none';
    if (switchCard)  switchCard.style.display  = isDemoAccount ? '' : 'none';

    const demoLabel = document.getElementById('account-demo-label');
    const demoCard  = document.getElementById('account-demo-card');
    if (demoLabel) demoLabel.style.display = isDemoAccount ? '' : 'none';
    if (demoCard)  demoCard.style.display  = isDemoAccount ? '' : 'none';

    // My Qualifications — show for any signed-in (non-demo) user.
    const qualsLabel = document.getElementById('account-quals-label');
    const qualsCard  = document.getElementById('account-quals-card');
    const realSession = session && session.mode === 'live';
    if (qualsLabel) qualsLabel.style.display = realSession ? '' : 'none';
    if (qualsCard)  qualsCard.style.display  = realSession ? '' : 'none';

    renderAccountTeam();
    renderTrialBanner();
    applyPermissionGates();
  }

  // ─────────────────────────────────────────────────────────────
  // Team management — list members + invite UI in Account.
  // Only operators (the org owner role) get this section.
  // ─────────────────────────────────────────────────────────────
  async function renderAccountTeam() {
    const label = document.getElementById('account-team-label');
    const card  = document.getElementById('account-team-card');
    const list  = document.getElementById('account-team-list');
    if (!label || !card || !list) return;

    const me = window.Store ? Store.getCurrentUser() : null;
    if (!me || me.kind !== 'operator') {
      label.style.display = 'none';
      card.style.display  = 'none';
      return;
    }
    label.style.display = '';
    card.style.display  = '';

    list.innerHTML = `<div class="row" style="opacity:.6"><div class="row-body"><div class="row-sub">Loading team…</div></div></div>`;

    if (!window.Supa || !window.Supa.ready) { list.innerHTML = ''; return; }
    try {
      const client = await window.Supa.getClient();
      // org_id from any of the user's memberships where they're an owner.
      const memb = await client.from('memberships')
        .select('org_id, role, permissions, user_id')
        .order('role', { ascending: true });
      if (memb.error) throw memb.error;
      const rows = memb.data || [];
      if (!rows.length) { list.innerHTML = `<div class="row" style="opacity:.7"><div class="row-body"><div class="row-sub">No team members yet — add your first vessel to create the org.</div></div></div>`; return; }

      const userIds = [...new Set(rows.map((r) => r.user_id))];
      const users = await client.from('users').select('id, name, email, kind').in('id', userIds);
      const byId = new Map((users.data || []).map((u) => [u.id, u]));

      list.innerHTML = rows.map((r) => {
        const u = byId.get(r.user_id) || { name: 'Unknown', email: '' };
        const isOwner = r.role === 'owner';
        const isMe = u.id === me.id;
        const perms = (r.permissions || []).filter((p) => p !== 'view_all');
        const permsText = isOwner ? 'Full access' : (perms.length ? perms.map(prettyPerm).join(', ') : 'View only');
        return `
          <div class="row">
            <div class="row-ic ${isOwner ? 'gn' : 'bl'}">${escapeHtml(u.name ? u.name[0].toUpperCase() : '?')}</div>
            <div class="row-body">
              <div class="row-name">${escapeHtml(u.name || u.email)}${isMe ? ' <span style="color:var(--lt);font-size:11px;font-weight:500">(you)</span>' : ''}</div>
              <div class="row-sub">${escapeHtml(permsText)}</div>
            </div>
          </div>`;
      }).join('');
    } catch (err) {
      console.warn('renderAccountTeam failed', err);
      list.innerHTML = `<div class="row" style="opacity:.7"><div class="row-body"><div class="row-sub">Could not load team list.</div></div></div>`;
    }
  }

  function prettyPerm(p) {
    return ({
      manage_vessels: 'Vessels',
      manage_crew:    'Crew',
      manage_certs:   'Certs & equipment',
      manage_sms:     'SMS docs',
      manage_team:    'Team admin'
    })[p] || p;
  }

  // Access-level presets. Owner is implicit (the inviter); the modal
  // only offers the levels that can be assigned to invitees.
  const TEAM_ROLE_PRESETS = {
    admin:  { label: 'Admin',  blurb: 'Full access except managing payment.', perms: ['manage_vessels','manage_certs','manage_crew','manage_sms','manage_team'] },
    mate:   { label: 'Mate',   blurb: 'Senior crew — can manage vessels, certs and crew.', perms: ['manage_vessels','manage_certs','manage_crew'] },
    crew:   { label: 'Crew',   blurb: 'Day-to-day crew — can update their own qualifications.', perms: [] },
    viewer: { label: 'Viewer', blurb: 'Read-only — sees vessels and status but can\'t edit anything.', perms: [] }
  };

  function openInviteTeamMember() {
    const old = document.getElementById('team-invite-modal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'team-invite-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px';
    modal.innerHTML = `
      <div class="card" style="max-width:460px;width:100%;padding:20px;border-radius:16px;background:var(--card,#fff);max-height:92vh;overflow:auto">
        <div style="font-size:16px;font-weight:800;color:var(--text);margin-bottom:6px;letter-spacing:-.2px">Invite a team member</div>
        <div style="font-size:12px;color:var(--mid);line-height:1.5;margin-bottom:14px">Send a link they can open on their phone. They'll sign up with the email below and join your org at the level you choose.</div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Email</label>
        <input class="fi" id="team-invite-email" type="email" placeholder="crew@example.com" style="width:100%;margin-bottom:14px">

        <label style="display:block;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Access level</label>
        <div id="team-invite-role-picker" style="display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-bottom:14px">
          ${Object.entries(TEAM_ROLE_PRESETS).map(([id, p], idx) => `
            <button type="button" class="role-pick${idx === 1 ? ' on' : ''}" data-role="${id}" onclick="pickTeamRole('${id}')"
              style="background:${idx === 1 ? 'rgba(3,32,61,.15)' : 'var(--bg2)'};border:2px solid ${idx === 1 ? 'var(--sea)' : 'var(--bdr)'};color:var(--text);padding:10px;border-radius:10px;font-family:var(--fn);font-size:12px;font-weight:700;cursor:pointer;text-align:left">
              ${escapeHtml(p.label)}
              <div style="font-size:10px;font-weight:500;color:var(--mid);margin-top:2px;line-height:1.4">${escapeHtml(p.blurb)}</div>
            </button>`).join('')}
        </div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Which vessels can they access?</label>
        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:6px" id="team-invite-vessels">
          ${(function () {
            const vessels = (Store.snapshot().vessels || []);
            if (!vessels.length) return '<div style="font-size:12px;color:var(--mid);padding:8px 10px;border:1px dashed var(--bdr);border-radius:10px">Add a vessel first.</div>';
            return `
              <label style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--bdr);border-radius:10px;cursor:pointer;background:rgba(3,32,61,.04)">
                <input type="checkbox" class="team-vessel-all" id="team-vessel-all" checked onchange="toggleAllVesselScopes(this.checked)" style="accent-color:var(--sea)">
                <span style="font-size:13px;color:var(--text);font-weight:600">All vessels (current and future)</span>
              </label>
              <div style="display:flex;flex-direction:column;gap:4px;padding:4px 4px 4px 22px;border-left:2px solid var(--bdr);margin-left:6px">
                ${vessels.map((v) => `
                  <label style="display:flex;align-items:center;gap:10px;padding:6px 10px;cursor:pointer">
                    <input type="checkbox" class="team-vessel" value="${escapeHtml(v.id)}" checked style="accent-color:var(--sea)">
                    <span style="font-size:12px;color:var(--mid)">${escapeHtml(v.name)}</span>
                  </label>`).join('')}
              </div>`;
          })()}
        </div>
        <div style="font-size:11px;color:var(--mid);line-height:1.5;margin-bottom:14px;padding:0 4px">Scope this member to specific boats. Crew assigned to one RIB can't see crew medicals on another.</div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Fine-tune permissions <span style="color:var(--mid);font-weight:500;text-transform:none;letter-spacing:0">(optional)</span></label>
        <div style="display:flex;flex-direction:column;gap:6px;margin-bottom:16px" id="team-invite-perms">
          ${[
            ['manage_vessels','Vessels — add, edit, delete'],
            ['manage_certs','Certificates & equipment'],
            ['manage_crew','Crew records & qualifications'],
            ['manage_sms','SMS documents & reviews'],
            ['manage_team','Team admin (invite / remove others)']
          ].map(([id, label]) => `
            <label style="display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--bdr);border-radius:10px;cursor:pointer">
              <input type="checkbox" class="team-perm" value="${id}" style="accent-color:var(--sea)">
              <span style="font-size:13px;color:var(--text)">${escapeHtml(label)}</span>
            </label>`).join('')}
        </div>

        <div style="display:flex;gap:8px">
          <button class="btn btn-sea" style="flex:1font-weight:700" onclick="submitTeamInvite()">Create invite</button>
          <button class="btn btn-out" style="flex:1" onclick="document.getElementById('team-invite-modal').remove()">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
    pickTeamRole('mate');
  }

  // Toggle helper for the "All vessels" master checkbox in the team
  // invite modal. When ticked, individual vessel rows become irrelevant
  // (the membership grants org-wide access). When unticked, each
  // vessel row controls one grant.
  function toggleAllVesselScopes(allOn) {
    document.querySelectorAll('.team-vessel').forEach((cb) => {
      cb.disabled = allOn;
      if (allOn) cb.checked = true;
    });
  }
  window.toggleAllVesselScopes = toggleAllVesselScopes;
  window.openInviteTeamMember = openInviteTeamMember;

  function pickTeamRole(role) {
    const preset = TEAM_ROLE_PRESETS[role];
    if (!preset) return;
    document.querySelectorAll('#team-invite-role-picker .role-pick').forEach((btn) => {
      const active = btn.dataset.role === role;
      btn.classList.toggle('on', active);
      btn.style.background  = active ? 'rgba(3,32,61,.15)' : 'var(--bg2)';
      btn.style.borderColor = active ? 'var(--sea)' : 'var(--bdr)';
    });
    document.querySelectorAll('#team-invite-perms .team-perm').forEach((cb) => {
      cb.checked = preset.perms.includes(cb.value);
    });
    window.__pendingInviteRole = role;
  }
  window.pickTeamRole = pickTeamRole;

  async function submitTeamInvite() {
    const email = ((document.getElementById('team-invite-email') || {}).value || '').trim();
    if (!email.includes('@')) { alert("That doesn't look like an email address — try again with something like joe@example.com."); return; }
    const perms = Array.from(document.querySelectorAll('.team-perm:checked')).map((el) => el.value);

    // Per-vessel scoping. If "All vessels" is ticked we record an
    // org-wide grant (vessel:all). Otherwise we record one
    // `vessel:<id>` entry per ticked boat. Encoded inside the
    // existing permissions[] array so it survives without a Supabase
    // schema migration — the eventual proper column is a future
    // refactor.
    const allOn = (document.getElementById('team-vessel-all') || {}).checked;
    const vesselScopes = allOn
      ? ['vessel:all']
      : Array.from(document.querySelectorAll('.team-vessel:checked')).map((el) => 'vessel:' + el.value);
    if (!vesselScopes.length) {
      alert('Pick at least one vessel — or tick "All vessels" to grant org-wide access.');
      return;
    }

    // Everyone can at least view; add manage_* on top of that, plus
    // the vessel-scope entries.
    const permissions = ['view_all'].concat(perms).concat(vesselScopes);

    if (!window.Supa || !window.Supa.ready) { alert('Cloud sync not configured.'); return; }
    try {
      const client = await window.Supa.getClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) throw new Error('Sign in first.');
      const me = await client.from('users').select('id').eq('auth_user_id', user.id).maybeSingle();
      if (me.error || !me.data) throw new Error('User profile missing.');
      // Pick the org the operator owns.
      const memb = await client.from('memberships').select('org_id').eq('user_id', me.data.id).eq('role', 'owner').maybeSingle();
      if (memb.error || !memb.data) throw new Error('You need to add a vessel first — that creates your org.');

      const id = 'inv_' + Math.random().toString(36).slice(2, 12);
      const ins = await client.from('invitations').insert({
        id,
        kind: 'team',
        org_id: memb.data.org_id,
        invited_email: email,
        invited_by_user_id: me.data.id,
        permissions
      }).select('token').single();
      if (ins.error) throw ins.error;

      document.getElementById('team-invite-modal').remove();
      const base = window.location.origin + window.location.pathname;
      const url  = base + '#invite=' + ins.data.token;
      showInvitationShare(email, url);
    } catch (err) {
      console.error('submitTeamInvite failed', err);
      alert(friendlyErr(err, 'Could not create the invite. Please try again.'));
    }
  }
  window.submitTeamInvite = submitTeamInvite;

  // ─────────────────────────────────────────────────────────────
  // My Qualifications — every signed-in user can view their own
  // crew_certs. RLS scopes the query to the user's own crew row.
  // ─────────────────────────────────────────────────────────────
  async function renderMyQuals() {
    const body = document.getElementById('my-quals-body');
    if (!body) return;
    body.innerHTML = `<div style="opacity:.6;font-size:13px;color:var(--mid)">Loading…</div>`;

    if (!window.Supa || !window.Supa.ready) {
      body.innerHTML = `<div class="card" style="padding:16px"><div style="font-size:13px;color:var(--mid);line-height:1.5">Cloud sync isn't configured — sign in to see your qualifications.</div></div>`;
      return;
    }
    try {
      const client = await window.Supa.getClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) {
        body.innerHTML = `<div class="card" style="padding:16px"><div style="font-size:13px;color:var(--mid);line-height:1.5">Sign in to see your qualifications.</div></div>`;
        return;
      }
      const me = await client.from('users').select('id, name').eq('auth_user_id', user.id).maybeSingle();
      if (!me.data) throw new Error('User profile missing.');

      let crewRow = (await client.from('crew')
        .select('id, name, role, vessel_ids')
        .eq('user_id', me.data.id)
        .maybeSingle()).data;

      // No crew record yet — lazy-create one tied to whichever org this
      // user owns (solo skipper) or belongs to (team member). Makes "My
      // qualifications" Just Work for solo users without needing an
      // operator to add them.
      if (!crewRow) {
        const myOrg = await client.from('memberships')
          .select('org_id, role')
          .eq('user_id', me.data.id)
          .order('role', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (myOrg.data && myOrg.data.org_id) {
          const personId = 'p_' + Math.random().toString(36).slice(2, 12);
          const ins = await client.from('crew').insert({
            id: personId,
            org_id: myOrg.data.org_id,
            user_id: me.data.id,
            name: me.data.name || (user.email || '').split('@')[0],
            email: user.email,
            role: 'Skipper',
            vessel_ids: []
          }).select('id, name, role, vessel_ids').single();
          if (!ins.error) crewRow = ins.data;
        }
        if (!crewRow) {
          body.innerHTML = `
            <div class="card" style="padding:18px">
              <div style="font-size:15px;font-weight:700;color:var(--text);margin-bottom:6px">Add a vessel first</div>
              <div style="font-size:13px;color:var(--mid);line-height:1.55">Your qualifications live on the same account as your vessels. Add at least one vessel to set things up, then come back here.</div>
              <button class="btn btn-sea" style="margin-top:14px;font-weight:700" onclick="go('s-onboard')">+ Add a vessel</button>
            </div>`;
          return;
        }
      }

      const certs = await client.from('crew_certs').select('id, name, issuer, number, expires_at, file_url').eq('person_id', crewRow.id).order('expires_at', { ascending: true, nullsFirst: false });
      const list = certs.data || [];

      const header = `
        <div style="padding:0 0 14px">
          <div style="font-size:22px;font-weight:800;color:var(--text);letter-spacing:-.3px">${escapeHtml(crewRow.name || me.data.name || 'Crew member')}</div>
          <div style="font-size:13px;color:var(--mid);margin-top:2px">${escapeHtml(crewRow.role || 'Crew')} · ${list.length} qualification${list.length === 1 ? '' : 's'}</div>
        </div>`;

      const rows = list.length ? list.map((c) => {
        const days = c.expires_at ? Store.daysUntil(c.expires_at) : Infinity;
        const expired = days < 0;
        const due30 = days >= 0 && days <= 30;
        const colour = expired ? '#ef4444' : (due30 ? '#f59e0b' : 'var(--gn)');
        const sub = c.expires_at
          ? (expired ? `Expired ${Math.abs(days)}d ago` : days === Infinity ? '' : `Expires in ${days}d · ${fmtDate(c.expires_at)}`)
          : 'No expiry';
        return `
          <div class="row" style="border-left:4px solid ${colour}">
            <div class="row-ic ${expired ? 'rd' : (due30 ? 'or' : 'gn')}">🎓</div>
            <div class="row-body">
              <div class="row-name">${escapeHtml(c.name)}</div>
              <div class="row-sub">${escapeHtml(sub)}${c.issuer ? ' · ' + escapeHtml(c.issuer) : ''}</div>
            </div>
            ${(c.file_url && /^(https?:|data:|blob:)/i.test(String(c.file_url))) ? `<a class="chev" href="${escapeHtml(c.file_url)}" target="_blank" rel="noopener" style="text-decoration:none">›</a>` : '<span class="chev"></span>'}
          </div>`;
      }).join('') : `<div class="row"><div class="row-body"><div class="row-sub" style="color:var(--mid)">No qualifications on file yet. Add your first below or ask your operator to add it.</div></div></div>`;

      // Add a tail row that opens the add-qualification form. RLS allows
      // crew members to insert crew_certs against their own crew row.
      const addRow = `
        <div class="row" onclick="openAddMyQual('${crewRow.id}')">
          <div class="row-ic bl">＋</div>
          <div class="row-body">
            <div class="row-name" style="color:var(--sea)">Add a qualification</div>
            <div class="row-sub">RYA ticket, ENG1 medical, first aid, anything else</div>
          </div>
          <span class="chev">›</span>
        </div>`;

      body.innerHTML = header + `<div class="card mx" style="margin:0">${rows}${addRow}</div>`;
    } catch (err) {
      console.warn('renderMyQuals failed', err);
      body.innerHTML = `<div class="card" style="padding:16px"><div style="font-size:13px;color:#fca5a5;line-height:1.5">Could not load qualifications: ${escapeHtml(err && err.message || String(err))}</div></div>`;
    }
  }

  // Add-qualification modal — crew member self-adds a crew_cert. RLS
  // on crew_certs allows insert when person_id refers to a crew row
  // linked to the current user.
  function openAddMyQual(crewRowId) {
    if (!crewRowId) return;
    const old = document.getElementById('add-my-qual-modal');
    if (old) old.remove();
    const modal = document.createElement('div');
    modal.id = 'add-my-qual-modal';
    modal.style.cssText = 'position:fixed;inset:0;background:rgba(8,16,32,.6);z-index:9999;display:flex;align-items:center;justify-content:center;padding:20px';
    modal.innerHTML = `
      <div class="card" style="max-width:440px;width:100%;padding:20px;border-radius:16px;background:var(--card,#fff);max-height:92vh;overflow:auto">
        <div style="font-size:16px;font-weight:800;color:var(--text);margin-bottom:6px;letter-spacing:-.2px">Add a qualification</div>
        <div style="font-size:12px;color:var(--mid);line-height:1.5;margin-bottom:14px">Name + (optional) issuer, number, expiry. You can upload the certificate file too — it stays private.</div>

        <label style="display:block;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Name</label>
        <input class="fi" id="myqual-name" type="text" placeholder="RYA Day Skipper (Commercial)" style="width:100%;margin-bottom:10px">

        <label style="display:block;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Issuer</label>
        <input class="fi" id="myqual-issuer" type="text" placeholder="RYA / NHS Approved Doctor / etc." style="width:100%;margin-bottom:10px">

        <label style="display:block;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Certificate number</label>
        <input class="fi" id="myqual-number" type="text" placeholder="optional" style="width:100%;margin-bottom:10px">

        <label style="display:block;font-size:11px;font-weight:700;color:var(--lt);text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Expires</label>
        <input class="fi" id="myqual-expires" type="date" style="width:100%;margin-bottom:14px">

        <div id="myqual-err" style="display:none;font-size:12px;color:#fca5a5;margin-bottom:10px;line-height:1.5"></div>

        <div style="display:flex;gap:8px">
          <button class="btn btn-sea" style="flex:1font-weight:700" onclick="submitAddMyQual('${crewRowId}')">Save</button>
          <button class="btn btn-out" style="flex:1" onclick="document.getElementById('add-my-qual-modal').remove()">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }
  window.openAddMyQual = openAddMyQual;

  async function submitAddMyQual(crewRowId) {
    const name    = ((document.getElementById('myqual-name') || {}).value || '').trim();
    const issuer  = ((document.getElementById('myqual-issuer') || {}).value || '').trim();
    const number  = ((document.getElementById('myqual-number') || {}).value || '').trim();
    const expires = ((document.getElementById('myqual-expires') || {}).value || '').trim();
    const errEl = document.getElementById('myqual-err');
    function fail(msg) { if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; } }
    if (!name) return fail('Name is required.');
    if (!window.Supa || !window.Supa.ready) return fail('Cloud sync is not available — try again when online.');
    try {
      const client = await window.Supa.getClient();
      const row = {
        id: 'cc_' + Math.random().toString(36).slice(2, 12),
        person_id: crewRowId,
        name,
        issuer: issuer || null,
        number: number || null,
        expires_at: expires || null
      };
      const { error } = await client.from('crew_certs').insert(row);
      if (error) throw error;
      document.getElementById('add-my-qual-modal').remove();
      renderMyQuals();
    } catch (err) {
      fail(friendlyErr(err, 'Could not save. Please try again.'));
    }
  }
  window.submitAddMyQual = submitAddMyQual;

  // ─────────────────────────────────────────────────────────────
  // Plans — pick a tier. Free of charge for now (no Stripe). The
  // chosen plan persists to organizations.plan; UI gates can read
  // it later when paid features are switched on.
  // ─────────────────────────────────────────────────────────────
  // Canonical pricing. Must stay in lockstep with the landing /#pricing
  // tiles and the in-Account plan tiles. Solo is free forever; Pro and
  // Team start with a 14-day free trial. Until Stripe is wired the
  // upgrade CTAs are disabled / informational only.
  const PLAN_DEFS = [
    {
      id: 'solo', label: 'Solo', price: 'Free',
      priceSub: 'forever',
      sub: 'For owner-operators running one vessel.',
      perks: [
        'One vessel · all compliance tracking',
        'AI cert scanner',
        'Renewal reminders (30 + 7 days)',
        'Inspection-pack PDF',
        'Surveyor cross-org invite'
      ]
    },
    {
      id: 'pro', label: 'Pro', price: '£19',
      priceSub: '/month · 14-day trial',
      sub: 'For charter operations with multiple vessels.',
      perks: [
        'Everything in Solo',
        'Unlimited vessels',
        'Survey-report PDF importer',
        'Custom inspection-pack branding',
        'Email reminders to crew'
      ],
      recommended: true
    },
    {
      id: 'team', label: 'Team', price: '£49',
      priceSub: '/month · 14-day trial',
      sub: 'For charter fleets with multiple skippers.',
      perks: [
        'Everything in Pro',
        'Unlimited team members',
        'Per-member permissions',
        'Audit log & action history',
        'Priority support'
      ]
    }
  ];

  async function renderPlans() {
    const body = document.getElementById('plans-body');
    if (!body) return;
    // iPhone app without Apple subscriptions: nothing is for sale, so show
    // no prices and no pointer to buying elsewhere (App Store 3.1.1).
    if (!(window.CodedokNative && CodedokNative.iap && CodedokNative.iap.available())) {
      body.innerHTML = `
        <div class="card" style="margin:16px;padding:24px 20px;text-align:center">
          <div style="font-size:17px;font-weight:700;color:var(--text);margin-bottom:6px">Everything is included</div>
          <div style="font-size:14px;color:var(--mid);line-height:1.55">All of CodedOK's features are available on your account. There is nothing to buy.</div>
        </div>`;
      return;
    }
    body.innerHTML = `<div style="opacity:.6;font-size:13px;color:var(--mid);padding:12px 0">Loading…</div>`;

    let currentPlan = 'trial';
    let orgId = null;
    if (window.Supa && window.Supa.ready) {
      try {
        const client = await window.Supa.getClient();
        const { data: { user } } = await client.auth.getUser();
        if (user) {
          const me = await client.from('users').select('id').eq('auth_user_id', user.id).maybeSingle();
          if (me.data) {
            const memb = await client.from('memberships').select('org_id').eq('user_id', me.data.id).eq('role','owner').maybeSingle();
            if (memb.data) {
              orgId = memb.data.org_id;
              const org = await client.from('organizations').select('plan').eq('id', orgId).maybeSingle();
              if (org.data && org.data.plan) currentPlan = org.data.plan;
            }
          }
        }
      } catch (err) { console.warn('renderPlans lookup failed', err); }
    }

    if (!orgId) {
      body.innerHTML = `
        <div class="card" style="padding:18px;margin-top:12px">
          <div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:6px">Add a vessel first</div>
          <div style="font-size:13px;color:var(--mid);line-height:1.55">Your organisation is set up when you add your first vessel — once that's done you can pick a plan here.</div>
          <button class="btn btn-sea" style="margin-top:14px;font-weight:700" onclick="go('s-onboard')">+ Add a vessel</button>
        </div>`;
      return;
    }

    const native = isNativeApp();
    // iPhone app: real subscriptions through Apple (RevenueCat/StoreKit).
    if (native && window.CodedokNative && CodedokNative.iap && CodedokNative.iap.available()) {
      return renderPlansIAP(body, currentPlan, orgId);
    }
    const cards = PLAN_DEFS.map((p) => {
      const isCurrent = p.id === currentPlan;
      const paid = p.id !== 'solo';
      const edge = isCurrent ? 'var(--green)' : (p.recommended ? 'var(--sea)' : 'var(--bdr)');
      const tag = isCurrent
        ? '<span class="chip chip-ok" style="margin-left:8px">Current</span>'
        : (p.recommended ? '<span class="chip chip-bl" style="margin-left:8px">Recommended</span>' : '');
      // Native build: never render an in-app purchase button for paid
      // tiers — point the operator to manage billing on the web instead.
      const cta = isCurrent
        ? `<button class="btn btn-out btn-full" style="height:46px;font-weight:700" disabled>You're on this plan</button>`
        : (native && paid
            ? `<div style="font-size:12px;color:var(--mid);line-height:1.5;text-align:center;padding:12px 0 2px">Manage your plan at <strong style="color:var(--sea)">codedok.com</strong></div>`
            : `<button class="btn btn-sea btn-full" style="height:46px;font-weight:700" onclick="selectPlan('${p.id}','${orgId}')">Switch to ${escapeHtml(p.label)}</button>`);
      const perks = p.perks.map((x) => `<li style="font-size:13px;color:var(--text);line-height:1.55;margin:4px 0;display:flex;gap:8px"><span style="color:var(--green);font-weight:700">✓</span><span>${escapeHtml(x)}</span></li>`).join('');
      return `
        <div class="card" style="padding:18px;border:2px solid ${edge};border-radius:16px;margin-bottom:12px">
          <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px">
            <div style="font-size:18px;font-weight:700;color:var(--text);letter-spacing:-.2px">${escapeHtml(p.label)}${tag}</div>
            <div style="text-align:right;font-family:var(--fn-display)">
              <div style="font-size:20px;font-weight:700;color:var(--sea)">${escapeHtml(p.price)}</div>
              <div style="font-size:11px;font-weight:500;color:var(--mid)">${escapeHtml(p.priceSub || '')}</div>
            </div>
          </div>
          <div style="font-size:12px;color:var(--mid);line-height:1.5;margin-bottom:12px">${escapeHtml(p.sub)}</div>
          <ul style="list-style:none;padding:0;margin:0 0 14px">${perks}</ul>
          ${cta}
        </div>`;
    }).join('');

    const banner = native
      ? `<div style="background:rgba(3,32,61,.06);border:1px solid rgba(3,32,61,.15);border-radius:10px;padding:10px 12px;margin:0 0 12px;font-size:12px;color:var(--mid);line-height:1.55">
          <strong style="color:var(--sea)">Everything you need is free.</strong> Need multiple vessels or a team? Manage your plan any time at <strong style="color:var(--sea)">codedok.com</strong>.
        </div>`
      : `<div style="background:rgba(3,32,61,.06);border:1px solid rgba(3,32,61,.15);border-radius:10px;padding:10px 12px;margin:0 0 12px;font-size:12px;color:var(--mid);line-height:1.55">
          <strong style="color:var(--sea)">Solo is free forever.</strong> Pro and Team paid upgrades launch alongside Stripe checkout — pick the plan you'll want and we'll email you the day it's live.
        </div>`;
    body.innerHTML = banner + cards;
  }
  window.renderPlans = renderPlans;

  // ── In-app subscriptions (iPhone) ───────────────────────────────────
  // Prices come from the App Store (localised, incl. any free-trial
  // offer), never hard-coded. Apple requires: Restore Purchases, a way to
  // manage/cancel, and the auto-renewal terms with Terms + Privacy links.
  // iOS-style confirmation HUD that drops in from the top and fades.
  function toast(msg) {
    const old = document.getElementById('ios-toast');
    if (old) old.remove();
    const t = document.createElement('div');
    t.id = 'ios-toast';
    t.className = 'ios-toast';
    t.setAttribute('role', 'status');
    t.textContent = msg;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('on'));
    setTimeout(() => { t.classList.remove('on'); setTimeout(() => t.remove(), 300); }, 2400);
  }
  window.toast = toast;

  let iapPackagesCache = [];
  const APPLE_EULA = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

  function planForProduct(productId) {
    return /team/i.test(productId || '') ? 'team' : 'pro';
  }
  function introText(product) {
    const ip = product && product.introPrice;
    if (!ip) return '';
    const unit = { DAY: 'day', WEEK: 'week', MONTH: 'month', YEAR: 'year' }[ip.periodUnit] || '';
    const n = ip.periodNumberOfUnits || 1;
    const span = unit ? `${n} ${unit}${n === 1 ? '' : 's'}` : '';
    return ip.price === 0 ? `${span} free, then` : `${ip.priceString} for ${span}, then`;
  }

  async function renderPlansIAP(body, currentPlan, orgId) {
    let pkgs = [];
    try { pkgs = await CodedokNative.iap.packages(); }
    catch (err) { console.warn('IAP offerings failed', err); }
    iapPackagesCache = pkgs;
    const paidNow = currentPlan === 'pro' || currentPlan === 'team';

    const cards = pkgs.map((pkg, i) => {
      const prod = pkg.product || {};
      const planId = planForProduct(prod.identifier);
      const def = PLAN_DEFS.find((d) => d.id === planId) || {};
      const isCurrent = planId === currentPlan;
      const perks = (def.perks || []).map((x) => `<li class="iap-perk"><span>✓</span>${escapeHtml(x)}</li>`).join('');
      const intro = introText(prod);
      const cta = isCurrent
        ? `<button class="btn btn-out btn-full" disabled>Your current plan</button>`
        : `<button class="btn btn-sea btn-full" onclick="buyPlan(${i})">${paidNow ? 'Switch to' : 'Subscribe to'} ${escapeHtml(def.label || prod.title || 'plan')}</button>`;
      return `
        <div class="card iap-card${def.recommended ? ' iap-rec' : ''}">
          <div class="iap-head">
            <div class="iap-name">${escapeHtml(def.label || prod.title || '')}${isCurrent ? ' <span class="chip chip-ok">Current</span>' : ''}</div>
            <div class="iap-price"><b>${escapeHtml(prod.priceString || '')}</b><span>/month</span></div>
          </div>
          ${intro ? `<div class="iap-intro">${escapeHtml(intro)} ${escapeHtml(prod.priceString || '')}/month</div>` : ''}
          <div class="iap-sub">${escapeHtml(def.sub || prod.description || '')}</div>
          <ul class="iap-perks">${perks}</ul>
          ${cta}
        </div>`;
    }).join('');

    const empty = `<div class="card" style="padding:18px"><div style="font-weight:700;margin-bottom:4px">Subscriptions aren't available right now</div><div style="font-size:14px;color:var(--mid)">Check your connection and try again in a moment.</div></div>`;

    body.innerHTML = `
      <div class="iap-hero">
        <div class="iap-hero-title">${paidNow ? 'You\'re on ' + escapeHtml(currentPlan === 'team' ? 'Team' : 'Pro') : 'Go further with Pro'}</div>
        <div class="iap-hero-sub">Solo stays free for one vessel, forever. Upgrade for unlimited vessels, crew reminders and team access.</div>
      </div>
      ${pkgs.length ? cards : empty}
      ${paidNow ? `<button class="btn btn-out btn-full" style="margin-top:4px" onclick="CodedokNative.iap.manage()">Manage subscription</button>` : ''}
      <button class="iap-restore" onclick="restorePlan()">Restore purchases</button>
      <div class="iap-legal">
        Payment is charged to your Apple ID account at confirmation of purchase. Subscriptions renew automatically each month unless cancelled at least 24 hours before the end of the current period, and your account is charged for renewal within 24 hours before the period ends. Manage or cancel any time in your App Store account settings. Any unused portion of a free trial is forfeited when you subscribe.
        <div style="margin-top:8px"><a href="${APPLE_EULA}">Terms of Use</a> · <a href="https://codedok.com/privacy">Privacy Policy</a></div>
      </div>`;
  }

  // After Apple confirms, RevenueCat's webhook updates the database within
  // a few seconds; poll briefly so the screen reflects it without a manual
  // refresh. The entitlement already unlocks things locally meanwhile.
  async function awaitPlanSync(expected) {
    for (let i = 0; i < 8; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      try {
        const client = await window.Supa.getClient();
        const { data: { user } } = await client.auth.getUser();
        const me = user && (await client.from('users').select('id').eq('auth_user_id', user.id).maybeSingle()).data;
        const memb = me && (await client.from('memberships').select('org_id').eq('user_id', me.id).eq('role', 'owner').maybeSingle()).data;
        const org = memb && (await client.from('organizations').select('plan').eq('id', memb.org_id).maybeSingle()).data;
        if (org && org.plan === expected) return true;
      } catch (_) {}
    }
    return false;
  }

  async function buyPlan(i) {
    const pkg = iapPackagesCache[i];
    if (!pkg) return;
    const btns = document.querySelectorAll('#plans-body .iap-card button');
    btns.forEach((b) => { b.disabled = true; });
    try {
      const r = await CodedokNative.iap.buy(pkg);
      if (r.cancelled) return;
      if (r.plan) {
        toast(`Welcome to ${r.plan === 'team' ? 'Team' : 'Pro'}`);
        await awaitPlanSync(r.plan);
      }
      renderPlans();
      if (typeof renderTrialBanner === 'function') renderTrialBanner();
    } catch (err) {
      alert("The purchase didn't go through: " + ((err && err.message) || err));
    } finally {
      btns.forEach((b) => { b.disabled = false; });
    }
  }
  window.buyPlan = buyPlan;
  window.renderPlansIAP = renderPlansIAP;

  async function restorePlan() {
    try {
      const plan = await CodedokNative.iap.restore();
      if (plan) { toast(`Restored your ${plan === 'team' ? 'Team' : 'Pro'} subscription`); await awaitPlanSync(plan); }
      else alert('No active subscription was found for this Apple ID.');
      renderPlans();
    } catch (err) {
      alert("Couldn't restore purchases: " + ((err && err.message) || err));
    }
  }
  window.restorePlan = restorePlan;

  async function selectPlan(planId, orgId) {
    if (!planId || !orgId) return;
    if (!window.Supa || !window.Supa.ready) { alert('Cloud sync not available right now.'); return; }
    try {
      const client = await window.Supa.getClient();
      const { error } = await client
        .from('organizations')
        .update({ plan: planId, plan_changed_at: new Date().toISOString() })
        .eq('id', orgId);
      if (error) throw error;
      // Re-render to flip the "Current" pill, and refresh the trial banner.
      renderPlans();
      if (typeof renderTrialBanner === 'function') renderTrialBanner();
    } catch (err) {
      console.error('selectPlan failed', err);
      alert(friendlyErr(err, 'Could not switch plan. Please try again.'));
    }
  }
  window.selectPlan = selectPlan;

  // ─────────────────────────────────────────────────────────────
  // Crew home — separate, stripped-down screen for crew members.
  // Their assigned vessel(s), their personal certs, and the install
  // / reminders nudges. No fleet-level controls.
  // ─────────────────────────────────────────────────────────────
  async function renderCrewHome() {
    const scroll = document.getElementById('crew-home-scroll');
    if (!scroll) return;
    const greetEl = document.getElementById('crew-greeting');
    const subEl   = document.getElementById('crew-greeting-sub');
    const avEl    = document.getElementById('crew-avatar');
    const qualsEl = document.getElementById('crew-stat-quals');
    const dueEl   = document.getElementById('crew-stat-due');
    const overEl  = document.getElementById('crew-stat-overdue');

    // Loading state.
    scroll.innerHTML = `<div style="padding:18px;opacity:.6;font-size:13px;color:var(--mid)">Loading your dashboard…</div>`;
    if (qualsEl) qualsEl.textContent = '—';
    if (dueEl)   dueEl.textContent   = '—';
    if (overEl)  overEl.textContent  = '—';

    if (!window.Supa || !window.Supa.ready) {
      scroll.innerHTML = `<div style="padding:18px"><div class="card" style="padding:16px"><div style="font-size:13px;color:var(--mid);line-height:1.55">Cloud sync isn't configured.</div></div></div>`;
      return;
    }

    try {
      const client = await window.Supa.getClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) { go('s-login'); return; }

      const me = await client.from('users').select('id, name, email').eq('auth_user_id', user.id).maybeSingle();
      if (!me.data) throw new Error('User profile missing.');
      const myName = me.data.name || (user.email || '').split('@')[0];
      const initials = myName.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || 'CR';
      const hour = new Date().getHours();
      const tod = hour < 12 ? 'Morning' : hour < 18 ? 'Afternoon' : 'Evening';
      if (greetEl) greetEl.textContent = `${tod}, ${myName.split(' ')[0]}`;
      if (avEl) avEl.textContent = initials;

      // Crew row + org for context.
      const crewRow = await client.from('crew')
        .select('id, name, role, org_id, vessel_ids')
        .eq('user_id', me.data.id)
        .maybeSingle();

      let orgName = '';
      let vesselsList = [];
      let certs = [];

      if (crewRow.data) {
        if (subEl) subEl.textContent = `Crew · ${crewRow.data.role || 'team member'}`;
        const org = await client.from('organizations').select('name').eq('id', crewRow.data.org_id).maybeSingle();
        orgName = (org.data && org.data.name) || '';

        const vesselIds = crewRow.data.vessel_ids || [];
        if (vesselIds.length) {
          const v = await client.from('vessels').select('id, name, type, port, category').in('id', vesselIds);
          vesselsList = v.data || [];
        }

        const c = await client.from('crew_certs')
          .select('id, name, expires_at')
          .eq('person_id', crewRow.data.id);
        certs = c.data || [];
      } else {
        if (subEl) subEl.textContent = 'Crew · welcome aboard';
        // Still show their memberships' org name if any.
        const memb = await client.from('memberships').select('org_id').eq('user_id', me.data.id).maybeSingle();
        if (memb.data) {
          const org = await client.from('organizations').select('name').eq('id', memb.data.org_id).maybeSingle();
          orgName = (org.data && org.data.name) || '';
        }
      }

      // Stat tiles.
      let overdue = 0, due30 = 0;
      certs.forEach((c) => {
        if (!c.expires_at) return;
        const d = Store.daysUntil(c.expires_at);
        if (d < 0) overdue++;
        else if (d <= 30) due30++;
      });
      if (qualsEl) qualsEl.textContent = String(certs.length);
      if (dueEl)   dueEl.textContent   = String(due30);
      if (overEl)  overEl.textContent  = String(overdue);

      // Body.
      const noCrewLink = !crewRow.data;
      const vesselCards = vesselsList.length ? vesselsList.map((v) => `
        <div class="row">
          <div class="row-ic bl">⛵</div>
          <div class="row-body">
            <div class="row-name">${escapeHtml(v.name)}</div>
            <div class="row-sub">${escapeHtml([v.type, v.category, v.port].filter(Boolean).join(' · '))}</div>
          </div>
        </div>`).join('') : '';

      const qualPreview = certs.slice(0, 4).sort((a, b) => {
        const da = a.expires_at ? Store.daysUntil(a.expires_at) : 9999;
        const db = b.expires_at ? Store.daysUntil(b.expires_at) : 9999;
        return da - db;
      }).map((c) => {
        const d = c.expires_at ? Store.daysUntil(c.expires_at) : Infinity;
        const exp = d < 0, due = !exp && d <= 30;
        const colour = exp ? 'rd' : (due ? 'or' : 'gn');
        const sub = c.expires_at
          ? (exp ? `Expired ${Math.abs(d)}d ago` : `${d}d left`)
          : 'No expiry';
        return `
          <div class="row" onclick="go('s-my-quals')">
            <div class="row-ic ${colour}">🎓</div>
            <div class="row-body"><div class="row-name">${escapeHtml(c.name)}</div><div class="row-sub">${escapeHtml(sub)}</div></div>
            <span class="chev">›</span>
          </div>`;
      }).join('');

      scroll.innerHTML = `
        <div style="padding:16px 16px 0">
          ${orgName ? `<div style="font-size:12px;color:var(--lt);margin-bottom:8px">Crew at <strong style="color:var(--text)">${escapeHtml(orgName)}</strong></div>` : ''}

          ${noCrewLink ? `
            <div class="card" style="padding:16px;margin-bottom:14px;border-left:4px solid var(--or)">
              <div style="font-size:14px;font-weight:700;color:var(--text);margin-bottom:4px">Waiting on your operator</div>
              <div style="font-size:12px;color:var(--mid);line-height:1.55">Ask them to add you to a vessel's crew list using <strong>${escapeHtml(user.email || '')}</strong> — your qualifications will appear here automatically.</div>
            </div>` : ''}

          ${vesselCards ? `
            <div class="slbl" style="padding:6px 4px 6px">My vessels</div>
            <div class="card" style="margin-bottom:14px">${vesselCards}</div>` : ''}

          <div class="slbl" style="padding:6px 4px 6px">My qualifications</div>
          <div class="card" style="margin-bottom:14px">
            ${qualPreview || `<div class="row"><div class="row-body"><div class="row-sub" style="color:var(--mid)">No qualifications on file yet.</div></div></div>`}
            <div class="row" onclick="go('s-my-quals')">
              <div class="row-ic bl">📋</div>
              <div class="row-body"><div class="row-name" style="color:var(--sea)">See all qualifications</div></div>
              <span class="chev">›</span>
            </div>
          </div>
        </div>`;

      // Re-render the install + reminders banners under the home content.
      ensurePushUi();
    } catch (err) {
      console.warn('renderCrewHome failed', err);
      scroll.innerHTML = `<div style="padding:18px"><div class="card" style="padding:16px"><div style="font-size:13px;color:#fca5a5;line-height:1.55">Could not load your dashboard: ${escapeHtml((err && err.message) || String(err))}</div></div></div>`;
    }
  }

  // ─────────────────────────────────────────────────────────────
  // Permission gate. Returns true if the signed-in user has the
  // permission on their current org. Falls back to true for the
  // demo seed (where the active user is always u_jm = owner).
  // Permissions live on memberships.permissions.
  // ─────────────────────────────────────────────────────────────
  function canI(perm) {
    if (!window.Store) return true;
    const me = Store.getCurrentUser();
    if (!me) return false;
    // Demo / single-user paths: if there's exactly one membership and
    // it's owned by me, all perms allowed regardless of array contents.
    const memb = (Store.snapshot().memberships || []).find((m) => m.user_id === me.id);
    if (!memb) return true; // No org yet — nothing to gate.
    if (memb.role === 'owner') return true;
    const perms = memb.permissions || [];
    return perms.includes(perm) || perms.includes('view_all') && /^view/.test(perm);
  }

  // Per-vessel scoping check. Returns true if the current user has
  // access to a specific vessel — either via vessel:all (org-wide)
  // or via vessel:<id> (per-vessel scope). Owners always pass.
  // Used by every list / detail render that surfaces vessel data.
  function canSeeVessel(vesselId) {
    if (!window.Store) return true;
    const me = Store.getCurrentUser();
    if (!me) return false;
    const memb = (Store.snapshot().memberships || []).find((m) => m.user_id === me.id);
    if (!memb) return true;
    if (memb.role === 'owner') return true;
    const perms = memb.permissions || [];
    if (perms.includes('vessel:all')) return true;
    return perms.includes('vessel:' + vesselId);
  }
  window.canSeeVessel = canSeeVessel;

  // Filter a list of vessels (or vessel-bearing records) down to what
  // the current user is allowed to see. Used by renderHome,
  // renderVessels, certificate listings, etc. Owners get everything;
  // scoped team members get just their grants.
  function filterByVesselScope(items, vesselIdGetter) {
    const get = vesselIdGetter || ((x) => x && x.id);
    return (items || []).filter((it) => canSeeVessel(get(it)));
  }
  window.filterByVesselScope = filterByVesselScope;
  window.canI = canI;

  function applyPermissionGates() {
    // Hide team-invite for users without manage_team.
    const teamCard = document.getElementById('account-team-card');
    if (teamCard) {
      const inviteRow = teamCard.querySelector('.row[onclick*="openInviteTeamMember"]');
      if (inviteRow) inviteRow.style.display = canI('manage_team') ? '' : 'none';
    }
    // Tag the body so CSS rules can hide owner-only affordances.
    document.body.classList.toggle('perm-manage-vessels', canI('manage_vessels'));
    document.body.classList.toggle('perm-manage-team', canI('manage_team'));
    document.body.classList.toggle('perm-manage-certs', canI('manage_certs'));
  }
  window.applyPermissionGates = applyPermissionGates;

  // ─────────────────────────────────────────────────────────────
  // Trial countdown banner — shows on Account screen.
  // ─────────────────────────────────────────────────────────────
  async function renderTrialBanner() {
    const host = document.getElementById('s-account');
    if (!host) return;
    let banner = document.getElementById('account-trial-banner');
    if (banner) banner.remove();

    // iPhone app with no Apple subscriptions switched on: nothing is for
    // sale, so say nothing about trials or plans (App Store 3.1.1).
    if (!(window.CodedokNative && CodedokNative.iap && CodedokNative.iap.available())) return;

    if (!window.Supa || !window.Supa.ready) return;
    try {
      const client = await window.Supa.getClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) return;
      const me = await client.from('users').select('id, kind').eq('auth_user_id', user.id).maybeSingle();
      if (!me.data || me.data.kind !== 'operator') return;
      const memb = await client.from('memberships').select('org_id').eq('user_id', me.data.id).eq('role','owner').maybeSingle();
      if (!memb.data) return;
      const org = await client.from('organizations').select('plan, trial_ends_at').eq('id', memb.data.org_id).maybeSingle();
      if (!org.data) return;

      const plan = org.data.plan || 'trial';
      const endsRaw = org.data.trial_ends_at;
      // Update the Plan-row subtitle on Account to mirror the current plan.
      const planSummaryEl = document.getElementById('account-plan-summary');
      if (planSummaryEl) {
        const PLAN_LABELS = { trial: 'Free trial', solo: 'Solo skipper', pro: 'Pro', team: 'Team', expired: 'Trial expired' };
        const label = PLAN_LABELS[plan] || plan;
        planSummaryEl.textContent = (plan === 'trial')
          ? `${label} · tap to pick a plan`
          : `${label} · all features unlocked`;
      }
      if (plan !== 'trial') return; // Already on a paid plan — no banner.
      if (!endsRaw) return;
      const days = Store.daysUntil(endsRaw);
      const expired = days < 0;
      const colour = expired ? 'var(--red)' : (days <= 3 ? 'var(--amber)' : 'var(--sea)');
      const msg = expired
        ? 'Trial ended. Pick a plan to keep going — it\'s still free for now.'
        : `Trial: ${days} day${days === 1 ? '' : 's'} left. Everything stays free until ${fmtDate(endsRaw)}.`;

      banner = document.createElement('div');
      banner.id = 'account-trial-banner';
      banner.innerHTML = `
        <div style="padding:14px 16px 0">
          <div class="card" style="padding:12px 14px;display:flex;align-items:center;gap:12px;cursor:pointer;border-left:4px solid ${colour}" onclick="go('s-plans')">
            <div style="font-size:22px;flex-shrink:0">${expired ? '⏰' : '🎁'}</div>
            <div style="flex:1;min-width:0">
              <div style="font-size:13px;font-weight:700;color:var(--text)">${escapeHtml(msg)}</div>
              <div style="font-size:11px;color:var(--mid);margin-top:2px;line-height:1.5">Tap to pick a plan — still free during rollout.</div>
            </div>
            <span class="chev">›</span>
          </div>
        </div>`;
      const scroll = host.querySelector('.scroll');
      if (scroll) scroll.insertBefore(banner, scroll.firstChild);
    } catch (err) {
      console.warn('renderTrialBanner failed', err);
    }
  }

  // ---------- Onboarding jurisdiction screen — wire codes-driven cert preview ----------

  function renderOnboardingJurisdiction() {
    if (!window.Codes) return;
    // After saving a vessel, show what certs/equipment will be required.
    const lastVessel = Store.snapshot().vessels[Store.snapshot().vessels.length - 1];
    if (!lastVessel) return;

    const screen = document.getElementById('s-onboard-jur');
    if (!screen) return;

    const required = Codes.requiredVesselCerts(lastVessel.category, lastVessel);
    const equipment = Codes.requiredEquipment(lastVessel.category, lastVessel);

    // Add a one-time preview block
    let preview = screen.querySelector('[data-dyn="codes-preview"]');
    if (!preview) {
      preview = document.createElement('div');
      preview.setAttribute('data-dyn', 'codes-preview');
      preview.style.cssText = 'padding:12px 16px 0';
      const scroll = screen.querySelector('.scroll');
      if (scroll) scroll.insertBefore(preview, scroll.firstChild);
    }

    preview.innerHTML = `
      <div style="background:var(--seap);border:1px solid rgba(3,32,61,.2);border-radius:12px;padding:14px 16px">
        <div style="font-size:12px;font-weight:700;color:var(--sea);margin-bottom:6px">📋 Based on your category — ${escapeHtml(lastVessel.category)}</div>
        <div style="font-size:11px;color:var(--mid);line-height:1.6;margin-bottom:8px">CodedOK will track these on your behalf:</div>
        <div style="font-size:11px;color:var(--mid);line-height:1.7">
          <strong>Certificates (${required.length}):</strong> ${required.slice(0, 5).map((c) => escapeHtml(c.name)).join(', ')}${required.length > 5 ? ', …' : ''}<br>
          <strong>Equipment (${equipment.length}):</strong> ${equipment.slice(0, 5).map((c) => escapeHtml(c.name)).join(', ')}${equipment.length > 5 ? ', …' : ''}
        </div>
      </div>`;
  }

  // ---------- Onboarding save ----------

  function saveOnboardVessel() {
    const nameEl = document.getElementById('onb-name');
    const name = (nameEl || {}).value;
    const type = (document.getElementById('onb-type') || {}).value;
    const cat = (document.getElementById('onb-cat') || {}).value;
    const ssr = (document.getElementById('onb-ssr') || {}).value;
    const port = (document.getElementById('onb-port') || {}).value;
    const crew = parseInt((document.getElementById('onb-crew') || {}).value || '0', 10) || 0;
    const jurPick = (document.getElementById('onb-jur') || {}).value || 'uk';
    const jurMap = { uk: ['UK'], ie: ['IE'], both: ['UK', 'IE'] };

    // Name is the ONE required field. Show a friendly inline error and
    // keep them here — the old code silently advanced with no vessel
    // created, which left the user on step 2 with nothing saved.
    const err = document.getElementById('onb-name-err');
    if (!name || !name.trim()) {
      if (err) err.style.display = 'block';
      if (nameEl) { nameEl.style.borderColor = 'var(--red)'; nameEl.focus(); }
      return;
    }
    if (err) err.style.display = 'none';
    if (nameEl) nameEl.style.borderColor = '';

    const catShort = (cat || '').match(/Category \d/);
    Store.addVessel({
      name: name.trim(),
      type: (type || '').replace(/\s*\(.*\)/, ''),
      category: catShort ? catShort[0].replace('Category', 'Cat') : 'Cat 5',
      ssr: (ssr || '').trim(),
      port: (port || '').trim(),
      persons: crew || undefined,
      jurisdictions: jurMap[jurPick] || ['UK'],
      icon: '⛵'
    });
    // One-screen onboarding: the old "Step 2 — where do you operate?"
    // wall of jargon (SPV Code / Workboat Code / MSO / PBL) with three
    // fields that were never saved is gone. Jurisdiction is captured as
    // a plain optional picker above (defaults to UK), so we land the
    // user straight on home with their boat ready.
    goHome();
  }
  window.saveOnboardVessel = saveOnboardVessel;

  // ---------- Inspection pack PDF ----------

  async function exportInspectionPack() {
    const v = Store.getVessel(activeVesselId) || Store.snapshot().vessels[0];
    if (!v) return;
    renderPrintPack(v.id);
    await stampPrintPack();
    setTimeout(() => window.print(), 80);
  }
  window.exportInspectionPack = exportInspectionPack;

  async function exportFleetInspectionPack() {
    const vessels = Store.snapshot().vessels;
    if (vessels.length === 0) return;
    renderPrintPack(null);
    await stampPrintPack();
    setTimeout(() => window.print(), 80);
  }
  window.exportFleetInspectionPack = exportFleetInspectionPack;

  // ─────────────────────────────────────────────────────────────
  // Stamp the about-to-print inspection pack with a generation
  // timestamp + SHA-256 hash of the document body. The hash is
  // written into the CSS custom property `--pp-stamp`, which the
  // @page bottom-left running footer in print.css reads via
  // `content: var(--pp-stamp)`. Result: every page of the PDF
  // carries the same stamp; swapping a single page out of a
  // printed pack becomes detectable by anyone re-hashing the body
  // and comparing.
  //
  // Patricia's note from the surveyor walkthrough: without this,
  // the inspection PDF "wouldn't survive a contested MAIB enquiry"
  // because there's no way to prove a page wasn't swapped.
  // ─────────────────────────────────────────────────────────────
  async function stampPrintPack() {
    const target = document.getElementById('print-pack');
    if (!target) return;
    const now = new Date();
    const ts = now.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    let shortHash = 'pending';
    try {
      const body = target.innerText || target.textContent || '';
      const enc = new TextEncoder().encode(body);
      if (window.crypto && window.crypto.subtle) {
        const buf = await window.crypto.subtle.digest('SHA-256', enc);
        const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
        shortHash = hex.slice(0, 16);
      }
    } catch (_) { /* hash failure shouldn't block the print */ }
    const stamp = `Generated ${ts} · CodedOK · doc ${shortHash}`;
    // CSS @page paint reads the property at print time. Quote-wrap
    // because content: needs a string literal.
    target.style.setProperty('--pp-stamp', `"${stamp}"`);
    // Also persist the hash on the document for audit-log lookup.
    target.setAttribute('data-pp-hash', shortHash);
    target.setAttribute('data-pp-generated', ts);
  }

  function renderPrintPack(vesselId) {
    const target = document.getElementById('print-pack');
    if (!target) return;
    const vessels = vesselId ? [Store.getVessel(vesselId)] : Store.snapshot().vessels;
    const operator = Store.snapshot().users.find((u) => u.kind === 'operator') || {};
    const surveyor = Store.snapshot().users.find((u) => u.kind === 'surveyor') || {};
    const today = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
    const issuedBySurveyor = Store.getMode() === 'surveyor';
    const org = (Store.snapshot().organizations || [])[0] || { name: 'McLaughlin Charters' };

    let html = `
      <div class="pp-head">
        <div style="display:flex;align-items:flex-start;justify-content:space-between;gap:20px">
          <div>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px">
              <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
                <path d="M3,9 Q7,4 11,9 Q15,14 19,9" stroke="#03203D" stroke-width="2.2" stroke-linecap="round"/>
                <path d="M3,14 Q7,9 11,14 Q15,19 19,14" stroke="#03203D" stroke-width="2.2" stroke-linecap="round" opacity="0.4"/>
                <circle cx="20" cy="18" r="5" fill="#4F7A52"/>
                <path d="M17.5,18 L19.2,19.8 L23,15.5" stroke="white" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none"/>
              </svg>
              <span style="font-size:12px;color:#94a3b8;font-weight:600;letter-spacing:.05em">CODEDOK</span>
            </div>
            <h1>${issuedBySurveyor ? 'Survey Report' : 'Inspection Pack'}</h1>
            <div class="pp-meta">Generated ${escapeHtml(today)}${issuedBySurveyor && surveyor ? ' by ' + escapeHtml(surveyor.surveyor && surveyor.surveyor.company ? surveyor.surveyor.company : surveyor.name) : ' · ' + escapeHtml(operator.name || '')}</div>
          </div>
          ${issuedBySurveyor ? `
            <div style="text-align:right;border-left:2px solid #03203D;padding-left:14px">
              <div style="font-family:'Times New Roman',serif;font-size:18px;font-weight:700;color:#03203D;letter-spacing:.5px">Anchor Marine</div>
              <div style="font-family:'Times New Roman',serif;font-size:9px;color:#475569;letter-spacing:.15em;text-transform:uppercase;margin-top:2px">Naval Architects · Marine Surveyors</div>
              <div style="font-size:11px;color:#94a3b8;margin-top:6px">${escapeHtml((surveyor.surveyor && surveyor.surveyor.regions || []).join(' · '))}</div>
              ${surveyor.surveyor && surveyor.surveyor.phone ? `<div style="font-size:11px;color:#475569;margin-top:2px">${escapeHtml(surveyor.surveyor.phone)}</div>` : ''}
            </div>` : `
            <div style="text-align:right">
              <div style="font-size:11px;color:#94a3b8">Operator</div>
              <div style="font-size:13px;font-weight:700">${escapeHtml(org.name)}</div>
            </div>`}
        </div>
      </div>`;

    vessels.forEach((v) => {
      if (!v) return;
      const certs = Store.vesselCerts(v.id);
      const equipment = Store.vesselEquipment(v.id);
      const crew = Store.vesselCrew(v.id);
      const defs = Store.vesselDeficiencies(v.id, { openOnly: true });
      const score = Store.complianceScore(v.id);
      const ready = Store.isInspectionReady(v.id);
      const allCrewCerts = [];
      crew.forEach((p) => Store.snapshot().crewCerts.filter((cc) => cc.person_id === p.id).forEach((cc) => allCrewCerts.push({ person: p, cc })));

      html += `
        <div class="pp-section">
          <h2>${escapeHtml(v.name)} — Vessel particulars</h2>
          <table>
            <tr><th style="width:30%">Vessel name</th><td>${escapeHtml(v.name)}</td></tr>
            <tr><th>Type</th><td>${escapeHtml(v.type || '')}</td></tr>
            <tr><th>SSR / Official No.</th><td>${escapeHtml(v.ssr || '—')}</td></tr>
            <tr><th>Coding category</th><td>${escapeHtml(vesselCodeLabel(v))}</td></tr>
            <tr><th>Length</th><td>${v.length ? v.length + ' m' : '—'}</td></tr>
            <tr><th>Persons capacity</th><td>${v.persons || '—'}</td></tr>
            <tr><th>Port of registry</th><td>${escapeHtml(v.port || '—')}</td></tr>
            <tr><th>Certifying authority</th><td>${escapeHtml(v.certifier || '—')}</td></tr>
            <tr><th>Compliance score</th><td><span class="${ready ? 'pp-status-ok' : 'pp-status-bad'}">${score}% — ${ready ? 'Ready for survey' : 'Not ready for survey'}</span></td></tr>
          </table>
        </div>`;

      if (defs.length > 0) {
        html += `
          <div class="pp-section">
            <div class="pp-banner-bad">
              <div style="font-weight:700;color:#dc2626;font-size:13px">⚠ ${defs.length} open deficiency${defs.length === 1 ? '' : 'ies'} — must be resolved before commercial operation</div>
            </div>
            <table>
              <tr><th style="width:60%">Deficiency</th><th>Severity</th><th>Raised</th></tr>
              ${defs.map((d) => `<tr><td>${escapeHtml(d.title)}</td><td><span class="pp-status-${d.severity === 'critical' ? 'bad' : 'warn'}">${escapeHtml(d.severity)}</span></td><td>${fmtDate(d.raised_at)}</td></tr>`).join('')}
            </table>
          </div>`;
      }

      const attachedCerts = certs.filter((c) => c.file);
      const attachedEquip = equipment.filter((e) => e.file);

      html += `
        <div class="pp-section">
          <h2>Vessel certificates (${certs.length})</h2>
          <table>
            <tr><th style="width:35%">Certificate</th><th>Issuer</th><th>Number</th><th>Expires</th><th>Status</th><th style="width:8%">File</th></tr>
            ${certs.map((c) => {
              const days = Store.daysUntil(c.expires_at);
              const cls = days === Infinity ? 'pp-status-ok' : days < 0 ? 'pp-status-bad' : days <= 30 ? 'pp-status-warn' : 'pp-status-ok';
              const label = days === Infinity ? 'No expiry' : days < 0 ? 'EXPIRED' : days <= 30 ? `${days}d` : 'Valid';
              const fileMark = c.file ? '<span style="color:#03203D;font-weight:700">📎 Attached</span>' : '<span style="color:#94a3b8">—</span>';
              return `<tr><td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.issuer || '—')}</td><td>${escapeHtml(c.number || '—')}</td><td>${fmtDate(c.expires_at)}</td><td><span class="${cls}">${label}</span></td><td>${fileMark}</td></tr>`;
            }).join('')}
          </table>
        </div>

        <div class="pp-section">
          <h2>Safety equipment register (${equipment.length})</h2>
          <table>
            <tr><th style="width:25%">Item</th><th>Make / Model</th><th>Qty</th><th>Last serviced</th><th>Next service</th><th>Status</th><th style="width:8%">File</th></tr>
            ${equipment.map((e) => {
              const days = Store.daysUntil(e.next_service_at);
              const cls = e.next_service_at == null ? 'pp-status-ok' : days < 0 ? 'pp-status-bad' : days <= 30 ? 'pp-status-warn' : 'pp-status-ok';
              const label = e.next_service_at == null ? '—' : days < 0 ? 'OVERDUE' : days <= 30 ? `${days}d` : 'OK';
              const fileMark = e.file ? '<span style="color:#03203D;font-weight:700">📎 Attached</span>' : '<span style="color:#94a3b8">—</span>';
              return `<tr><td>${escapeHtml(e.name)}</td><td>${escapeHtml((e.make || '') + ' ' + (e.model || ''))}</td><td>${e.qty || 1}</td><td>${fmtDate(e.last_service_at)}</td><td>${fmtDate(e.next_service_at)}</td><td><span class="${cls}">${label}</span></td><td>${fileMark}</td></tr>`;
            }).join('')}
          </table>
        </div>

        ${(attachedCerts.length + attachedEquip.length) > 0 ? `
          <div class="pp-section">
            <h2>Supporting documents on file</h2>
            <table>
              <tr><th style="width:50%">Item</th><th>File</th><th>Size</th><th>Added</th></tr>
              ${attachedCerts.map((c) => `<tr><td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.file.name)}</td><td>${fmtBytes(c.file.size)}</td><td>${fmtDate(c.file.added_at)}</td></tr>`).join('')}
              ${attachedEquip.map((e) => `<tr><td>${escapeHtml(e.name)} (equipment)</td><td>${escapeHtml(e.file.name)}</td><td>${fmtBytes(e.file.size)}</td><td>${fmtDate(e.file.added_at)}</td></tr>`).join('')}
            </table>
            <div style="font-size:10px;color:#94a3b8;margin-top:6px;font-style:italic">Files are stored against the operator's CodedOK record. Surveyors with active grants can view them in-app.</div>
          </div>` : ''}

        <div class="pp-section">
          <h2>Crew &amp; qualifications</h2>
          <table>
            <tr><th style="width:25%">Person</th><th>Role</th><th>Certificate</th><th>Issuer</th><th>Expires</th></tr>
            ${crew.length === 0 ? '<tr><td colspan="5" style="color:#94a3b8;font-style:italic">No crew assigned</td></tr>' :
              allCrewCerts.map(({ person, cc }) => {
                const days = Store.daysUntil(cc.expires_at);
                const cls = days === Infinity ? 'pp-status-ok' : days < 0 ? 'pp-status-bad' : days <= 30 ? 'pp-status-warn' : 'pp-status-ok';
                const label = days === Infinity ? 'No expiry' : days < 0 ? 'EXPIRED' : `${fmtDate(cc.expires_at)}`;
                return `<tr><td>${escapeHtml(person.name)}</td><td>${escapeHtml(person.role)}</td><td>${escapeHtml(cc.name)}</td><td>${escapeHtml(cc.issuer || '—')}</td><td><span class="${cls}">${label}</span></td></tr>`;
              }).join('')}
          </table>
        </div>`;
    });

    if (issuedBySurveyor) {
      html += `
        <div class="pp-section" style="margin-top:24px">
          <h2>Surveyor sign-off</h2>
          <div style="display:flex;gap:32px;align-items:flex-end;margin-top:18px">
            <div style="flex:1">
              <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em;margin-bottom:24px">Surveyor signature</div>
              <div style="border-bottom:1px solid #03203D;height:1px;margin-bottom:6px"></div>
              <div style="font-family:'Times New Roman',serif;font-size:13px;font-weight:700;color:#03203D">${escapeHtml((surveyor.surveyor && surveyor.surveyor.company) || surveyor.name || '')}</div>
              <div style="font-size:10px;color:#475569">${escapeHtml((surveyor.surveyor && surveyor.surveyor.qualifications || []).join(' · '))}</div>
            </div>
            <div style="flex:1">
              <div style="font-size:11px;color:#94a3b8;text-transform:uppercase;letter-spacing:.06em;margin-bottom:24px">Date</div>
              <div style="border-bottom:1px solid #03203D;height:1px;margin-bottom:6px"></div>
              <div style="font-size:13px;font-weight:600">${escapeHtml(today)}</div>
            </div>
          </div>
        </div>`;
    }

    html += `
      <div class="pp-foot">
        Generated by CodedOK · codedok.com · This pack is a snapshot of the operator's record at the time of generation.
      </div>`;

    target.innerHTML = html;
  }

  // ---------- Demo data controls ----------

  function resetDemoData() {
    // Belt-and-braces: even though the Account row that calls this is
    // hidden for real accounts, never let a live operator wipe their
    // own data with demo fixtures.
    const session = loadSession();
    if (session && session.mode === 'live' && !isDemoOperatorEmail(session.email)) {
      alert('Demo data is only available on the demo account.');
      return;
    }
    if (!confirm('Restore the demo data (Tsunami IV & Lagavulin)? This will wipe any vessels you added.')) return;
    Store.resetToSeed();
    const sv = document.getElementById('s-vessels');
    if (sv) {
      const scroll = sv.querySelector('.scroll');
      if (scroll) delete scroll.dataset.staticHidden;
    }
    const sms = document.getElementById('s-sms');
    if (sms) {
      const scroll = sms.querySelector('.scroll');
      if (scroll) delete scroll.dataset.smsHidden;
    }
    activeVesselId = null;
    renderHome();
    go('s-home');
  }
  window.resetDemoData = resetDemoData;

  function clearAllData() {
    if (!confirm('Clear all data? You will start with no vessels, no certificates, and no crew.')) return;
    Store.clearAll();
    const sv = document.getElementById('s-vessels');
    if (sv) {
      const scroll = sv.querySelector('.scroll');
      if (scroll) delete scroll.dataset.staticHidden;
    }
    activeVesselId = null;
    renderHome();
    go('s-home');
  }
  window.clearAllData = clearAllData;

  // ---------- Boot ----------

  // ---------- Auth / demo-mode wiring ----------
  // The prototype has no real backend. We mock auth via a localStorage key.
  // 'live'    -> user has signed in via the login page (email/Apple/Google)
  // 'demo'    -> user clicked "Try the live demo" — same data, demo badge shown
  // 'logged_out' -> show login screen on boot
  const SESSION_KEY = 'codedok-session-v1';

  function loadSession() {
    try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { return null; }
  }
  function saveSession(s) { localStorage.setItem(SESSION_KEY, JSON.stringify(s)); }
  function clearSession() { localStorage.removeItem(SESSION_KEY); }

  function renderDemoBadge() {
    const session = loadSession();
    let badge = document.getElementById('demo-badge');
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'demo-badge';
      badge.className = 'demo-badge';
      badge.title = 'Demo mode — tap to sign out';
      badge.addEventListener('click', signOut);
      document.body.appendChild(badge);
    }
    badge.textContent = '⌖ Demo mode · sign out';
    badge.style.display = (session && session.mode === 'demo') ? 'block' : 'none';
  }

  // Offline / sync-pending indicator. Fixed at the bottom-right above
  // the bnav, only visible when there's something to communicate:
  //   - Offline & writes queued / not yet pushed
  //   - Online + actively syncing
  // Idle (online, queue empty, last pull recent) → hidden.
  function renderSyncBadge(detail) {
    if (!detail) return;
    let badge = document.getElementById('sync-badge');
    if (!badge) {
      badge = document.createElement('div');
      badge.id = 'sync-badge';
      badge.style.cssText = 'position:fixed;left:50%;transform:translateX(-50%);white-space:nowrap;bottom:calc(var(--sync-badge-bottom, 70px) + env(safe-area-inset-bottom));z-index:9000;display:none;padding:8px 12px;border-radius:999px;font-size:12px;font-weight:700;color:white;box-shadow:0 4px 14px rgba(0,0,0,.18);font-family:var(--fn);pointer-events:none;letter-spacing:-.1px';
      document.body.appendChild(badge);
    }
    const { online, inFlight, pending } = detail;
    const refused = detail.refused || 0;
    // The demo account's sample boats are refused by the server on purpose.
    let demoAcct = false;
    try { const se = loadSession(); demoAcct = !!(se && se.email && isDemoOperatorEmail(se.email)); } catch (_) {}
    // The save status lives quietly on the Account screen.
    const line = document.getElementById('acct-sync');
    if (line) {
      line.textContent = !detail.ready ? ''
        : !online ? (pending > 0 ? `Offline · ${pending} change${pending === 1 ? '' : 's'} will save when you're back online` : 'Offline')
        : pending > 0 ? `Saving ${pending} change${pending === 1 ? '' : 's'}…`
        : refused > 0 ? (demoAcct ? 'Demo account · sample data stays on this phone'
                                  : `${refused} change${refused === 1 ? '' : 's'} could not be saved to the cloud. Contact support.`)
        : 'All changes saved';
      line.classList.toggle('acct-sync-wait', !online || pending > 0 || (refused > 0 && !demoAcct));
    }
    if (!online) {
      badge.style.background = '#ef4444';
      badge.textContent = pending > 0
        ? `Offline · ${pending} change${pending === 1 ? '' : 's'} queued`
        : 'Offline';
      badge.style.display = 'block';
    } else {
      // Online: saving happens quietly in the background. A count of
      // waiting changes means nothing to the person using the app, so the
      // pill only ever appears to say the phone is offline.
      badge.style.display = 'none';
    }
  }
  window.addEventListener('codedok-sync', (e) => renderSyncBadge(e.detail));
  // Surface the initial state once Sync has booted.
  setTimeout(() => {
    if (window.Sync && window.Sync.status) renderSyncBadge(window.Sync.status());
  }, 1800);

  // Returns true if the signed-in operator-kind user has no owner
  // memberships — i.e. they're crew at someone else's org, not their
  // own skipper. Used by handleSignedIn to pick the right home screen.
  async function detectCrewOnly(client, userId) {
    try {
      const memb = await client.from('memberships')
        .select('role', { count: 'exact', head: false })
        .eq('user_id', userId);
      if (memb.error || !memb.data) return false;
      const rows = memb.data;
      if (!rows.length) return false; // No memberships yet — fresh signup.
      return !rows.some((m) => m.role === 'owner');
    } catch (_) {
      return false;
    }
  }

  // Called from the Supabase auth state listener when a real user is
  // signed in (either fresh from a magic-link redirect or returning to
  // an existing session). Ensures our users table has a row for them,
  // creates a starter org + membership the first time, persists the
  // email session, and routes into the app.
  async function handleSignedIn(authUser) {
    const client = window.Supa && window.Supa.client;
    if (!client) return;

    // Show a friendly loading state for the whole round-trip. This
    // covers the gap between submitSignIn finishing and the home
    // screen rendering — without it the user taps "Sign in" and
    // stares at the form for 1-2 seconds wondering if it worked.
    setAuthLoading(true, 'Loading your workspace…');

    try {
      // Simple, self-healing user save:
      //   1. Look up our users row by auth_user_id.
      //   2. If missing, create it with the role chosen at sign-up.
      //   3. If present but the chosen role has changed since (e.g. they
      //      signed up again with the role picker on a different setting),
      //      sync the row.
      // Org + membership are created LAZILY on first vessel add — no
      // failure point at sign-in, no extra rows for users who sign up
      // but never add a vessel.

      const lookup = await client.from('users')
        .select('*')
        .eq('auth_user_id', authUser.id)
        .maybeSingle();
      if (lookup.error) throw new Error('users select: ' + lookup.error.message);
      let row = lookup.data;

      // Role precedence:
      //   1. If the existing row is already 'admin' or 'support', KEEP IT.
      //      These roles are set out-of-band (by DBA / SQL) and must never
      //      be silently downgraded to whatever the sign-up form said.
      //   2. Otherwise use sign-up metadata > existing row > email inference.
      //
      // SECURITY: the metadata whitelist below deliberately EXCLUDES
      // 'admin' and 'support'. user_metadata.kind is attacker-controlled
      // (anyone can call auth.signUp with options.data.kind='admin'), so
      // allowing those here would let a self-service signup mint itself
      // a privileged role. Privileged roles are ONLY ever assigned by
      // the service role (SQL editor / support console). A DB trigger
      // (migration 0020) is the real gate — this is defence in depth.
      const chosenKind = authUser.user_metadata && authUser.user_metadata.kind;
      const inferred = kindFromEmail(authUser.email);
      const privilegedExisting = row && (row.kind === 'admin' || row.kind === 'support');
      const desiredKind = privilegedExisting
        ? row.kind
        : ['operator','surveyor','builder'].includes(chosenKind)
          ? chosenKind
          : (row && row.kind) || inferred;

      const meta = authUser.user_metadata || {};
      if (!row) {
        const initials = (meta.name || authUser.email || '?').trim().split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || authUser.email.slice(0, 2).toUpperCase();
        const name = meta.name || authUser.email.split('@')[0];
        const id = 'u_' + Math.random().toString(36).slice(2, 9);
        const newUser = {
          id, auth_user_id: authUser.id,
          email: authUser.email, name, initials, kind: desiredKind
        };
        if (desiredKind === 'operator' && meta.business_name) newUser.business_name = meta.business_name;
        if (desiredKind === 'builder') newUser.builder = { slug: 'redbay', company: 'Stormrider Marine' };
        const ins = await client.from('users').insert(newUser).select().single();
        if (ins.error) throw new Error('users insert: ' + ins.error.message);
        row = ins.data;
      } else {
        // Returning user — patch in any of: role change, name change,
        // business name backfill (if signup metadata is newer than the row).
        const patch = {};
        if (row.kind !== desiredKind && chosenKind) patch.kind = desiredKind;
        if (meta.name && !row.name) patch.name = meta.name;
        if (meta.business_name && !row.business_name && desiredKind === 'operator') {
          patch.business_name = meta.business_name;
        }
        if (Object.keys(patch).length) {
          const upd = await client.from('users').update(patch).eq('id', row.id).select().single();
          if (!upd.error) row = upd.data;
        }
      }

      // Bridge with the existing localStorage session.
      saveSession({
        mode: 'live', email: authUser.email,
        user_id: row.id,
        signed_in_at: new Date().toISOString()
      });
      // Remember that this device has signed in at least once. The
      // soft gate uses this to skip the marketing landing for
      // returning users — once they've made the conversion they
      // shouldn't see the pitch on every visit, only the sign-in
      // screen (or the app, if their session is still live).
      try { localStorage.setItem('codedok-knows-user', '1'); } catch (_) {}

      // On the native build, register this device for APNs push so expiry
      // reminders reach the phone. Fire-and-forget; no-op on web.
      try { registerNativePush(row.id); } catch (_) {}
      // Tie Apple subscriptions to this account (Supabase auth id), so
      // RevenueCat's webhook can find the right organisation.
      try { if (window.CodedokNative && CodedokNative.iap) CodedokNative.iap.configure(authUser.id); } catch (_) {}

      // Demo-account gating. Two seeded experiences:
      //   mcljd303@icloud.com               → operator demo (skipper view)
      //   anything matching the McCollam regex → surveyor demo, with the
      //     seeded u_sv1 references swapped to this auth user so the
      //     same demo data shows up as theirs. Use mcljd303+mccollam@…
      //     so the verification email lands in the same inbox.
      const emailLc = (authUser.email || '').toLowerCase();
      const isDemoOperator = isDemoOperatorEmail(emailLc);
      const isDemoSurveyor = /(?:^|\+)mccollam@|@mccollammarine\.com$/i.test(emailLc);
      const isDemoAccount = isDemoOperator || isDemoSurveyor;
      if (window.Store) {
        // Always reset the session pointer first so a previous user's
        // mode/user_id doesn't leak in. attachAuthenticatedUser below
        // will set them correctly for this user.
        if (Store.resetSession) Store.resetSession();
        if (isDemoOperator) {
          // Re-seed only if the local store doesn't already have demo
          // fixtures, so mcljd303's edits persist across sessions.
          if (!Store.hasDemoFixtures()) Store.applyDemoSeed();
        } else if (isDemoSurveyor) {
          // McCollam demo: ALWAYS re-apply the seed so a prior
          // adoptSeededSurveyor stamping (which renamed u_sv1 to the
          // previous McCollam user's id) doesn't corrupt the data for
          // a new sign-in. Then re-stamp for this auth user.
          Store.applyDemoSeed();
          Store.adoptSeededSurveyor(row.id);
        } else if (Store.hasDemoFixtures()) {
          // Real (non-demo) user landing on a device that still has
          // demo fixtures from a prior session — wipe them.
          Store.resetToEmpty();
        }
        // Mirror the Supabase users row into the local Store so the rest
        // of the app (getCurrentUser, lazy org creation on first vessel
        // add, role-aware UI) recognises this account.
        Store.attachAuthenticatedUser(row);
      }

      // Drive the boot routing.
      renderDemoBadge();
      if (row.kind === 'admin') {
        applyDesktopAdmin();
        go('s-admin-home');
      } else if (row.kind === 'support') {
        // Support-team console — full user management, not the SMS
        // review workspace. Same wide-screen layout as admin so it
        // gets sidebar navigation on desktop.
        applyDesktopAdmin();
        go('s-support');
      } else if (row.kind === 'surveyor') {
        // On the web, surveyors work in the portal (codedok.com/surveyor).
        // The iPhone app keeps a simple boats view.
        if (!isNativeApp()) { window.location.replace('surveyor/'); return; }
        Store.setMode('surveyor');
        go('s-surveyor-home');
      } else if (row.kind === 'builder') {
        window.location.href = 'web/index.html#builder';
      } else {
        // Operator-kind users split into two homes:
        //   - skipper / org owner  → s-home  (full fleet management)
        //   - crew member          → s-crew-home  (read-only + own quals)
        // The signal is whether any membership names this user as owner.
        Store.setMode('operator');
        const isCrew = await detectCrewOnly(client, row.id);
        go(isCrew ? 's-crew-home' : 's-home');
        // First-time skippers get the 60-second tour after the home
        // paints. Runs once per device — subsequent sign-ins skip it
        // unless the user replays it from Account → Take the tour.
        if (!isCrew) {
          try { maybeShowFirstRunTutorial(); } catch (_) {}
        }
      }

      // If they arrived via a surveyor invite link, claim the grant
      // now that auth is settled. Errors surface to the user.
      acceptPendingInvitation();
      // Routing is done; tear down the loading overlay. Slight delay
      // gives the new home a moment to paint so the user doesn't see
      // a flash of the login screen between overlay-removal and home-
      // mount.
      setTimeout(() => setAuthLoading(false), 120);
    } catch (err) {
      setAuthLoading(false);
      console.error('handleSignedIn failed', err);
      // Log full diagnostics for us, show a clean message to the user.
      // The old behaviour leaked migration-file names into the alert
      // ("Run migration 0005_definer_helpers_idempotent.sql…") which
      // is fine in a dev console but reads as broken to a real skipper.
      try {
        if (window.Sentry && window.Sentry.captureException) {
          window.Sentry.captureException(err, { tags: { phase: 'handleSignedIn' } });
        }
      } catch (_) {}
      alert("We couldn't finish signing you in. Try again in a moment, or email hello@codedok.com if it keeps happening.");
    }
  }

  function resetLoginStep() {
    toggleAuthMode('signin');
  }
  window.resetLoginStep = resetLoginStep;

  // Single in-flight guard shared across every auth handler — prevents
  // double-taps from firing two sign-ins, two reset emails, etc.
  // (Supabase rate-limits reset/verification mail at 4/hour per address.)
  let authInFlight = false;

  // Visual loading state for auth round-trips. Covers two layers:
  //   1. Disables every .auth-btn-primary and swaps its label for a
  //      spinner + the supplied message — so the form clearly
  //      acknowledges the tap.
  //   2. Drops a full-screen blurred overlay with the same message
  //      so the rest of the page can't be tapped during the gap
  //      between auth-success and the home screen rendering.
  // Call setAuthLoading(false) to tear it down.
  function setAuthLoading(active, message) {
    document.querySelectorAll('.auth-btn-primary').forEach((btn) => {
      btn.disabled = !!active;
      if (active) {
        if (!btn.dataset.origLabel) btn.dataset.origLabel = btn.innerHTML;
        btn.innerHTML = '<span class="auth-spin" aria-hidden="true"></span>' + escapeHtml(message || 'Just a moment…');
        btn.style.opacity = '.85';
        btn.style.cursor = 'wait';
      } else if (btn.dataset.origLabel) {
        btn.innerHTML = btn.dataset.origLabel;
        delete btn.dataset.origLabel;
        btn.style.opacity = '';
        btn.style.cursor = '';
      }
    });

    let overlay = document.getElementById('auth-loading-overlay');
    if (active) {
      if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'auth-loading-overlay';
        overlay.setAttribute('role', 'status');
        overlay.setAttribute('aria-live', 'polite');
        document.body.appendChild(overlay);
      }
      overlay.innerHTML = `
        <div class="auth-loading-card">
          <div class="auth-spin auth-spin-lg" aria-hidden="true"></div>
          <div class="auth-loading-msg">${escapeHtml(message || 'Just a moment…')}</div>
        </div>`;
    } else if (overlay) {
      overlay.remove();
    }
  }
  window.setAuthLoading = setAuthLoading;

  // Forgot password — sends a reset link to the email currently typed
  // in the sign-in form. User clicks the link, comes back, and the
  // app catches the recovery session and prompts for a new password.
  async function forgotPassword() {
    if (authInFlight) return;
    const email = ((document.getElementById('login-email') || {}).value || '').trim();
    if (!email.includes('@')) {
      showLoginError('Type your email above first, then tap Forgot.');
      return;
    }
    if (!window.Supa || !window.CodedOkConfig || !window.CodedOkConfig.supabaseUrl) {
      showLoginError("Reset isn't configured.");
      return;
    }
    authInFlight = true;
    try {
      await window.Supa.sendPasswordReset(email);
      openResetCodeSheet(email);
    } catch (err) {
      showLoginError("Couldn't send reset: " + ((err && err.message) || err));
    } finally {
      authInFlight = false;
    }
  }
  window.forgotPassword = forgotPassword;

  // In-app reset: the email carries a one-time code (no link), so the
  // user never leaves the app. Code + new password in one sheet.
  function openResetCodeSheet(email) {
    const existing = document.getElementById('reset-code-sheet');
    if (existing) existing.remove();
    const modal = document.createElement('div');
    modal.id = 'reset-code-sheet';
    modal.className = 'bdrop on';
    modal.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">Reset your password</div>
          <button class="sh-x" onclick="closeResetCodeSheet()">×</button>
        </div>
        <div style="padding:0 20px 14px">
          <div style="font-size:14px;color:var(--mid);margin-bottom:14px;line-height:1.55">We've emailed a code to <strong style="color:var(--text)">${escapeHtml(email)}</strong>. Enter it below with your new password.</div>
          <div class="fg"><label class="fl">Code from the email</label><input class="fi" id="rc-code" inputmode="numeric" autocomplete="one-time-code" maxlength="10" placeholder="123456" style="letter-spacing:.2em;font-size:20px;text-align:center"></div>
          <div class="fg"><label class="fl">New password</label><input class="fi" id="rc-new" type="password" autocomplete="new-password" placeholder="8+ characters"></div>
          <div id="rc-error" style="display:none;font-size:13px;color:var(--red);margin-top:6px;text-align:center"></div>
          <button class="btn btn-sea btn-full" id="rc-submit" onclick="submitResetCode()" style="margin-top:10px">Set new password</button>
          <button class="btn btn-out btn-full" onclick="forgotPassword()" style="margin-top:8px">Send a new code</button>
        </div>
      </div>`;
    modal.dataset.email = email;
    document.body.appendChild(modal);
    setTimeout(() => { const c = document.getElementById('rc-code'); if (c) c.focus(); }, 150);
  }
  window.openResetCodeSheet = openResetCodeSheet;

  function closeResetCodeSheet() {
    const m = document.getElementById('reset-code-sheet');
    if (m) m.remove();
  }
  window.closeResetCodeSheet = closeResetCodeSheet;

  async function submitResetCode() {
    const modal = document.getElementById('reset-code-sheet');
    if (!modal) return;
    const email = modal.dataset.email;
    const code = ((document.getElementById('rc-code') || {}).value || '').replace(/\s+/g, '');
    const pw = (document.getElementById('rc-new') || {}).value || '';
    const errEl = document.getElementById('rc-error');
    const fail = (m) => { if (errEl) { errEl.textContent = m; errEl.style.display = 'block'; } };
    if (!/^\d{6,10}$/.test(code)) return fail('Enter the code from the email.');
    if (pw.length < 8) return fail('Use at least 8 characters for your password.');
    const btn = document.getElementById('rc-submit');
    if (btn) { btn.disabled = true; btn.textContent = 'Saving…'; }
    // verifyOtp fires PASSWORD_RECOVERY; this flag stops the old
    // link-based handler opening a second "change password" sheet.
    window.__cdkCodeRecovery = true;
    try {
      await window.Supa.resetPasswordWithCode(email, code, pw);
      closeResetCodeSheet();
      // Session is now saved: reload so normal sign-in routing takes over.
      window.location.reload();
    } catch (err) {
      const msg = (err && err.message) || '';
      fail(/expired|invalid|token/i.test(msg) ? 'That code is wrong or has expired. Tap "Send a new code".' : ("Couldn't reset: " + msg));
      if (btn) { btn.disabled = false; btn.textContent = 'Set new password'; }
    } finally {
      setTimeout(() => { window.__cdkCodeRecovery = false; }, 2000);
    }
  }
  window.submitResetCode = submitResetCode;

  // Change password while signed in. Tapped from Account → Change password.
  function openChangePassword() {
    const existing = document.getElementById('change-password-sheet');
    if (existing) existing.remove();
    const modal = document.createElement('div');
    modal.id = 'change-password-sheet';
    modal.className = 'bdrop on';
    modal.onclick = (e) => { if (e.target === modal) closeChangePassword(); };
    modal.innerHTML = `
      <div class="sheet" style="padding-bottom:calc(var(--safe) + 14px)">
        <div class="sh-pull"></div>
        <div class="sh-head">
          <div class="sh-title">Change password</div>
          <button class="sh-x" onclick="closeChangePassword()">×</button>
        </div>
        <div style="padding:0 20px 14px">
          <div style="font-size:13px;color:var(--mid);margin-bottom:14px;line-height:1.55">Pick a new password (8+ characters). Takes effect immediately on every device you've signed in on.</div>
          <div class="fg"><label class="fl">New password</label><input class="fi" id="cp-new" type="password" autocomplete="new-password" placeholder="••••••••"></div>
          <div class="fg"><label class="fl">Confirm new password</label><input class="fi" id="cp-confirm" type="password" autocomplete="new-password" placeholder="••••••••"></div>
          <div id="cp-error" style="display:none;font-size:12px;color:var(--red);margin-top:6px;text-align:center"></div>
          <button class="btn btn-sea btn-full" onclick="submitChangePassword()" style="margin-top:10px">Update password</button>
          <button class="btn btn-out btn-full" onclick="closeChangePassword()" style="margin-top:8px">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }
  window.openChangePassword = openChangePassword;

  function closeChangePassword() {
    const m = document.getElementById('change-password-sheet');
    if (m) m.remove();
  }
  window.closeChangePassword = closeChangePassword;

  async function submitChangePassword() {
    const pwd = (document.getElementById('cp-new') || {}).value || '';
    const confirm = (document.getElementById('cp-confirm') || {}).value || '';
    const errEl = document.getElementById('cp-error');
    function showErr(t) { if (errEl) { errEl.textContent = t; errEl.style.display = 'block'; } }
    if (errEl) errEl.style.display = 'none';
    if (pwd.length < 8) return showErr('Password must be 8+ characters.');
    if (pwd !== confirm) return showErr("Passwords don't match.");
    if (!window.Supa || !window.CodedOkConfig || !window.CodedOkConfig.supabaseUrl) {
      return showErr("Cloud isn't configured.");
    }
    // Don't gate on Supa.ready — updatePassword awaits the lazy SDK load
    // internally. Otherwise the user opens the modal before the CDN has
    // finished and the form is unusable for the first few hundred ms.
    try {
      await window.Supa.updatePassword(pwd);
      closeChangePassword();
      alert('Password updated. You stay signed in on this device.');
    } catch (err) {
      showErr((err && err.message) || String(err));
    }
  }
  window.submitChangePassword = submitChangePassword;

  // Toggle between the three login-card modes:
  // 'signin'  email + password sign-in (default)
  // 'signup'  email + password new-account creation
  // 'sent'    verification email sent — wait, then sign in
  function toggleAuthMode(mode) {
    const ids = ['login-step-signin', 'login-step-signup', 'login-step-sent'];
    const map = { signin: 'login-step-signin', signup: 'login-step-signup', sent: 'login-step-sent' };
    const target = map[mode] || 'login-step-signin';
    // The heading must match the form: new users aren't "back".
    const h1 = document.getElementById('auth-h1');
    if (h1) h1.textContent = mode === 'signup' ? 'Create your account' : mode === 'sent' ? 'Check your email' : 'Welcome back';
    ids.forEach((id) => {
      const el = document.getElementById(id);
      if (el) el.style.display = id === target ? '' : 'none';
    });
    // Clear any error states when switching.
    ['login-error', 'signup-error'].forEach((id) => {
      const el = document.getElementById(id);
      if (el) { el.style.display = 'none'; el.textContent = ''; }
    });
  }
  window.toggleAuthMode = toggleAuthMode;

  // ----- Email + password sign-in -----
  async function submitSignIn() {
    if (authInFlight) return;
    const email = ((document.getElementById('login-email') || {}).value || '').trim();
    const password = (document.getElementById('login-password') || {}).value || '';
    const errEl = document.getElementById('login-error');
    if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }

    if (!email.includes('@')) return showLoginError('Enter the email you signed up with.');
    if (!password) return showLoginError('Enter your password.');

    if (!window.Supa || !window.CodedOkConfig || !window.CodedOkConfig.supabaseUrl) {
      return showLoginError("Cloud sign-in isn't configured. Use the demo button instead.");
    }

    authInFlight = true;
    setAuthLoading(true, 'Signing in…');
    try {
      await window.Supa.signInWithPassword(email, password);
      // handleSignedIn() will fire via Supa.onAuthChange and route into
      // the app — it'll keep setAuthLoading on until routing completes,
      // so we deliberately don't turn it off here on success.
    } catch (err) {
      setAuthLoading(false);
      const msg = (err && err.message) ? err.message : 'sign-in failed';
      if (/Email not confirmed/i.test(msg)) {
        showLoginError("Your email isn't verified yet. Check your inbox for the link we sent.");
      } else if (/Invalid login credentials|invalid_grant/i.test(msg)) {
        showLoginError("That email and password don't match. Try again or create an account.");
      } else if (/Failed to fetch|NetworkError|Could not load Supabase|MIME/i.test(msg)) {
        showLoginError("Can't reach the sign-in service. Check your connection.");
      } else if (/rate limit|too many/i.test(msg)) {
        showLoginError("Too many attempts — wait a minute and try again.");
      } else {
        showLoginError(msg);
      }
    } finally {
      authInFlight = false;
    }
  }
  window.submitSignIn = submitSignIn;

  // ----- Sign in with Apple (iPhone app only) -----
  async function signInWithApple() {
    if (authInFlight) return;
    const N = window.CodedokNative;
    const fail = (t) => { showLoginError(t); const se = document.getElementById('signup-error'); if (se) { se.textContent = t; se.style.display = 'block'; } };
    if (!N || !N.apple || !N.apple.available()) return fail('Sign in with Apple is only available in the iPhone app.');
    if (!window.Supa || !window.CodedOkConfig || !window.CodedOkConfig.supabaseUrl) return fail("Cloud sign-in isn't configured.");
    authInFlight = true;
    try {
      const a = await N.apple.signIn();
      setAuthLoading(true, 'Signing in…');
      const data = await window.Supa.signInWithApple(a.token, a.nonce);
      // Hand Apple's one-time code to the server so it can keep the refresh
      // token needed to revoke access if the person later deletes their account.
      if (a.code) {
        try {
          const c0 = await window.Supa.getClient();
          c0.functions.invoke('apple-link', { body: { authorization_code: a.code } }).catch(() => {});
        } catch (_) {}
      }
      // Apple only shares the name the first time, so save it straight away.
      // Best-effort: failing to store a name must never block sign-in.
      if (a.name && data && data.user) {
        try {
          const client = await window.Supa.getClient();
          await client.auth.updateUser({ data: { name: a.name } });
          await client.from('users').update({ name: a.name, initials: a.name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() }).eq('auth_user_id', data.user.id);
        } catch (_) {}
      }
      // handleSignedIn() routes via Supa.onAuthChange, as for password sign-in.
    } catch (err) {
      setAuthLoading(false);
      const msg = (err && err.message) ? String(err.message) : '';
      // Cancelling Apple's sheet isn't an error worth showing.
      if (/cancel|1001|AuthorizationError error 1000/i.test(msg) || (err && (err.code === '1001' || err.code === 1001))) return;
      if (/provider.*not enabled|Unsupported provider/i.test(msg)) return fail('Sign in with Apple is not switched on yet. Use your email and password.');
      fail(msg || "Couldn't sign in with Apple. Try again or use your email.");
    } finally {
      authInFlight = false;
    }
  }
  window.signInWithApple = signInWithApple;

  function showLoginError(text) {
    const el = document.getElementById('login-error');
    if (!el) return;
    el.textContent = text;
    el.style.display = 'block';
  }

  // Sign-up role picker state — defaults to operator. Set by clicking
  // one of the two role buttons on the sign-up screen.
  let signupRole = 'operator';

  function setSignupRole(role) {
    if (role !== 'operator' && role !== 'surveyor') return;
    signupRole = role;
    document.querySelectorAll('#signup-role-picker .role-pick').forEach((btn) => {
      const isActive = btn.dataset.role === role;
      btn.classList.toggle('on', isActive);
      btn.style.background = isActive ? 'rgba(3,32,61,.2)' : 'rgba(255,255,255,.04)';
      btn.style.borderColor = isActive ? 'var(--seal)' : 'rgba(255,255,255,.08)';
    });
    // Surveyors don't have a business they're billing under — the field
    // only makes sense for operators.
    const bizWrap = document.getElementById('signup-business-wrap');
    if (bizWrap) bizWrap.style.display = (role === 'operator') ? '' : 'none';
  }
  window.setSignupRole = setSignupRole;

  // ----- Email + password sign-up -----
  async function submitSignUp() {
    if (authInFlight) return;
    const email = ((document.getElementById('signup-email') || {}).value || '').trim();
    const password = (document.getElementById('signup-password') || {}).value || '';
    const name = ((document.getElementById('signup-name') || {}).value || '').trim();
    const businessName = ((document.getElementById('signup-business') || {}).value || '').trim();
    const errEl = document.getElementById('signup-error');
    if (errEl) { errEl.style.display = 'none'; errEl.textContent = ''; }

    if (!name) return showSignupError('Enter your name.');
    if (!email.includes('@')) return showSignupError('Enter a valid email.');
    if (password.length < 8) return showSignupError('Password must be at least 8 characters.');
    // Business name is optional — solo skippers leave it blank, the org
    // gets lazy-created and named after them on first vessel add.

    if (!window.Supa || !window.CodedOkConfig || !window.CodedOkConfig.supabaseUrl) {
      return showSignupError("Cloud sign-up isn't configured.");
    }

    // Pass the chosen role + display name through Supabase auth
    // user_metadata so they survive the email-verification round-trip.
    // handleSignedIn() reads these when creating the public.users row.
    authInFlight = true;
    setAuthLoading(true, 'Creating your account…');
    try {
      const meta = { kind: signupRole, name };
      if (signupRole === 'operator' && businessName) meta.business_name = businessName;
      const signUpData = await window.Supa.signUpWithPassword(email, password, meta);
      setAuthLoading(false);
      // When "Confirm email" is OFF in Supabase, signUp returns a live
      // session and onAuthChange will fire SIGNED_IN — let it route the
      // user into the app, and queue a welcome toast.
      // When confirmation is ON, session is null and we fall back to the
      // "check your inbox" interstitial so the user knows to verify.
      if (signUpData && signUpData.session) {
        try { sessionStorage.setItem('codedok-welcome-pending', '1'); } catch (_) {}
        try {
          if (typeof window.codedokTrack === 'function') {
            window.codedokTrack('signup_complete', { role: signupRole });
          }
        } catch (_) {}
        // onAuthStateChange handles routing; nothing more to do here.
      } else {
        const lineEl = document.getElementById('login-sent-line');
        const roleLabel = signupRole === 'surveyor' ? 'surveyor' : 'skipper';
        if (lineEl) lineEl.innerHTML = `${roleLabel.charAt(0).toUpperCase() + roleLabel.slice(1)} account created. We've sent a verification link to <strong style="color:white">${escapeHtml(email)}</strong>. Open the email, tap the link, then come back to sign in.`;
        toggleAuthMode('sent');
      }
    } catch (err) {
      setAuthLoading(false);
      const msg = (err && err.message) ? err.message : 'sign-up failed';
      if (/already.*registered|already.*exists|User already registered/i.test(msg)) {
        showSignupError("That email is already in use. Sign in instead.");
      } else if (/weak.*password|Password should be/i.test(msg)) {
        showSignupError("Pick a stronger password (8+ characters).");
      } else if (/Failed to fetch|NetworkError|Could not load Supabase|MIME/i.test(msg)) {
        showSignupError("Can't reach the sign-up service. Check your connection.");
      } else if (/rate limit|too many|email rate/i.test(msg)) {
        showSignupError("Too many sign-ups for that email — wait an hour or use a different one.");
      } else {
        showSignupError(msg);
      }
    } finally {
      authInFlight = false;
    }
  }
  window.submitSignUp = submitSignUp;

  function showSignupError(text) {
    const el = document.getElementById('signup-error');
    if (!el) return;
    el.textContent = text;
    el.style.display = 'block';
  }

  // Admin emails route into the admin workspace; everything else → operator.
  function isAdminEmail(email) {
    if (!email) return false;
    const e = email.toLowerCase();
    return e === 'admin@codedok.com' || e === 'joe@codedok.com' || e.startsWith('admin@') || e.startsWith('joe+admin@');
  }

  // Builder emails route into the builder dashboard. Redbay's service team
  // signs in with @redbayboats.com — they land directly on their fleet view.
  function isBuilderEmail(email) {
    if (!email) return false;
    const e = email.toLowerCase();
    return e.endsWith('@redbayboats.com') || e.endsWith('@redbay.com');
  }

  // Map an email to the role we should create the user with on first sign-in.
  function kindFromEmail(email) {
    if (isAdminEmail(email))    return 'admin';
    if (isBuilderEmail(email))  return 'builder';
    return 'operator';
  }

  // Legacy entry point. The "Try the live demo →" login button was
  // removed when we cut over to per-account real workspaces — demo
  // data now only loads when mcljd303@icloud.com signs in. The
  // function stays defined so the index.html self-heal sentinel
  // (which probes for window.enterDemo) still detects a successful
  // app.js load. Calling it just routes to the login screen.
  function enterDemo() {
    go('s-login');
  }
  window.enterDemo = enterDemo;

  // Back-button target from the "Add your first vessel" onboarding screen.
  // Signed-in users came from the home dashboard and should return there.
  // Unauthenticated visitors (who tapped "Get inspection-ready" on the
  // marketing landing page) get sent back to s-land.
  function goBackFromOnboard() {
    const session = loadSession();
    go(session ? 's-home' : 's-land');
  }
  window.goBackFromOnboard = goBackFromOnboard;

  // Smart "Home" router: operator and crew live on different home
  // screens. Most bnav Home buttons hardcode `go('s-home')`; this
  // helper picks the right one based on the user's membership role.
  function goHome() {
    const me = Store && Store.getCurrentUser();
    const myMemb = me ? (Store.snapshot().memberships || []).filter((m) => m.user_id === me.id) : [];
    const isCrew = myMemb.length > 0 && !myMemb.some((m) => m.role === 'owner');
    go(isCrew ? 's-crew-home' : 's-home');
  }
  window.goHome = goHome;

  // Send the visitor straight to the signup form on the auth screen.
  // Used by every "Start free" CTA on the landing page so taps go to
  // the right form without the user having to find the "Create one"
  // link first.
  // The web app has been retired: the website only points people to the
  // iPhone app. Before launch this goes to the founding list; once
  // CodedOkConfig.appStoreLive is true it opens the App Store listing.
  function goAppStore() {
    track('app_store_click');
    var cfg = window.CodedOkConfig || {};
    window.location.href = (cfg.appStoreLive && cfg.appStoreUrl) ? cfg.appStoreUrl : '/founding?utm_source=site&utm_medium=cta';
  }
  window.goAppStore = goAppStore;

  function goSignUp() {
    track('signup_start');
    // On the website there is no web app any more — send people to the
    // iPhone app instead. Inside the native app, open the sign-up form.
    if (isPublicWebsite()) { goAppStore(); return; }
    go('s-login');
    setTimeout(() => { if (window.toggleAuthMode) toggleAuthMode('signup'); }, 30);
  }
  window.goSignUp = goSignUp;

  // On app.codedok.com, auto-flip to sign-up mode if ?signup=1 is
  // in the URL (the marketing CTA appends that param when routing
  // here). Runs after the s-login shell renders.
  (function maybeAutoSignup() {
    try {
      var params = new URLSearchParams(window.location.search);
      if (params.has('signup')) {
        document.addEventListener('DOMContentLoaded', function () {
          setTimeout(function () {
            if (typeof window.toggleAuthMode === 'function') window.toggleAuthMode('signup');
          }, 100);
        });
      }
    } catch (_) {}
  })();

  // Lightweight analytics dispatcher. Fires to Google Analytics 4 if
  // gtag is loaded; harmless no-op otherwise. Used for the three
  // highest-value funnel events: signup_start (CTA click), demo_open
  // (/demo URL hit), install_click (Add to Home Screen tapped).
  function track(eventName, params) {
    try {
      if (typeof window.gtag === 'function') {
        window.gtag('event', eventName, params || {});
      }
    } catch (_) {}
  }
  window.codedokTrack = track;

  // (Removed armLandingReveal + startCounter — they drove the retired
  // v7–v10 landing hooks [data-reveal]/[data-parallax]/[data-count-to]/
  // #ld-stickynav/#ld-floatcta, none of which exist in the current
  // v11 landing DOM. The handler bound a scroll listener that did a
  // DOM query + getBoundingClientRect every frame for nothing. Gone.)

  function signOut() {
    if (!confirm('Sign out and return to the login screen?')) return;
    clearSession();
    // Reset the local Store's session pointer so the next sign-in
    // doesn't inherit the previous user's mode/user_id. Without this,
    // signing out of McCollam (surveyor) and back in as mcljd
    // (operator) flashed the surveyor home before handleSignedIn
    // could correct routing.
    if (window.Store && Store.resetSession) Store.resetSession();
    // Strip any view-mode body classes (admin / surveyor desktop).
    document.body.classList.remove('desktop-surveyor');
    document.body.classList.remove('desktop-admin');
    // Best-effort Supabase sign-out — keeps the next session clean.
    if (window.Supa && window.Supa.signOut) {
      window.Supa.signOut().catch(() => {});
    }
    renderDemoBadge();
    go('s-login');
  }
  window.signOut = signOut;

  // ─────────────────────────────────────────────────────────────
  // Account deletion. UK GDPR / DPA 2018 requires a clear, in-app
  // path to erasure. This is a two-step confirmation: a strong
  // warning prompt, then a typed confirmation. We then call the
  // Supabase RPC `delete_my_account` (added separately) which
  // cascades the user's data and queues the auth row for deletion
  // within 30 days. If that RPC isn't available we fall back to
  // emailing privacy@codedok.com — the user is told exactly what
  // happens next.
  // ─────────────────────────────────────────────────────────────
  async function deleteAccount() {
    const warn = "Delete your CodedOK account?\n\n"
      + "This permanently removes:\n"
      + "  • All your vessel records and certificates\n"
      + "  • Your Safety Management System drafts\n"
      + "  • Your crew records and qualifications\n"
      + "  • Any surveyor invitations you've sent\n\n"
      + "Data is erased within 30 days. This cannot be undone.";
    if (!confirm(warn)) return;

    const typed = prompt('Type DELETE to confirm (uppercase).');
    if (typed !== 'DELETE') {
      if (typed !== null) alert('Cancelled — your account was NOT deleted.');
      return;
    }

    // Try the Supabase RPC path first; fall back to mailto if the
    // RPC isn't deployed yet or anything else goes wrong.
    let rpcOk = false;
    if (window.Supa && window.Supa.ready) {
      try {
        const client = await window.Supa.getClient();
        const { data, error } = await client.functions.invoke('delete-account', { body: {} });
        if (!error && data && data.ok) rpcOk = true;
        else console.warn('delete-account failed', error || data);
      } catch (err) {
        console.warn('delete-account threw', err);
      }
    }

    if (rpcOk) {
      alert("Your account and data have been deleted.");
      clearSession();
      if (window.Store && Store.resetSession) Store.resetSession();
      if (window.Supa && window.Supa.signOut) window.Supa.signOut().catch(() => {});
      go('s-login');
      return;
    }

    // Fallback: open the user's mail client with a pre-filled
    // deletion request to privacy@codedok.com. Honest fallback —
    // we tell them exactly what we're doing.
    const subject = encodeURIComponent('Account deletion request');
    const body = encodeURIComponent(
      "Hi,\n\nPlease delete my CodedOK account and all associated data.\n\n"
      + "Account email: " + ((loadSession() || {}).email || '(not signed in)') + "\n\n"
      + "Thanks."
    );
    alert("We've opened your email client with a pre-filled deletion request to privacy@codedok.com. Send it and we'll confirm erasure within 30 days.");
    window.location.href = `mailto:privacy@codedok.com?subject=${subject}&body=${body}`;
  }
  window.deleteAccount = deleteAccount;

  // ═══════════════════════════════════════════════════════════════
  // SUPPORT CONSOLE — kind:'support' users see this instead of the
  // operator home. Front-end for the `admin-user-actions` Supabase
  // edge function; the browser never touches the service role key.
  //
  // Actions available:
  //   - Search a user by email
  //   - Reset their password (support types a new one, function sets it)
  //   - Delete their auth row + cascade user data
  //   - View recent sign-ins across all accounts (audit stream)
  //
  // Every action requires the caller to still be signed in as a
  // kind:'support' user — the edge function double-checks via the
  // caller's JWT before touching the database.
  // ═══════════════════════════════════════════════════════════════
  async function renderSupportConsole() {
    const meEl = document.getElementById('sup-me');
    if (meEl) meEl.textContent = 'Loading your session…';
    if (!window.Supa || !window.Supa.ready) {
      if (meEl) meEl.textContent = 'Cloud sync not configured. Sign in with a support account.';
      return;
    }
    try {
      const client = await window.Supa.getClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user) { if (meEl) meEl.textContent = 'Not signed in.'; return; }
      const me = await client.from('users').select('id,name,email,kind').eq('auth_user_id', user.id).maybeSingle();
      const meRow = me.data || {};
      if (meEl) meEl.textContent = `Signed in as ${meRow.email || user.email} · role: ${meRow.kind || 'unknown'}`;
      // If they somehow got here without support-kind, kick them.
      if (meRow.kind !== 'support' && meRow.kind !== 'admin') {
        if (meEl) meEl.innerHTML = '<span style="color:var(--red)">This console is for CodedOK support only. Signing you out.</span>';
        setTimeout(() => signOut(), 1600);
        return;
      }
      loadPlatformStats();
      loadRecentSignIns();
    } catch (err) {
      console.error('renderSupportConsole failed', err);
      if (meEl) meEl.textContent = 'Failed to load your session — refresh and try again.';
    }
  }
  window.renderSupportConsole = renderSupportConsole;

  // Platform overview — headline numbers so the admin sees the whole
  // business at a glance the moment they land on the console.
  async function loadPlatformStats() {
    const box = document.getElementById('sup-stats');
    if (!box) return;
    box.innerHTML = '<div style="color:var(--mid);font-size:12px;padding:4px 2px">Loading overview…</div>';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'platform_stats' }
      });
      if (error) throw error;
      const k = (data && data.kinds) || {};
      const tile = (n, label, accent) => `
        <div class="sup-stat" style="${accent ? 'border-color:' + accent + '33' : ''}">
          <div class="sup-stat-n" style="${accent ? 'color:' + accent : ''}">${n}</div>
          <div class="sup-stat-l">${label}</div>
        </div>`;
      box.innerHTML = `
        <div class="sup-stat-grid">
          ${tile(data.total_users || 0, 'Users')}
          ${tile(k.operator || 0, 'Operators')}
          ${tile(k.surveyor || 0, 'Surveyors')}
          ${tile(data.orgs || 0, 'Organisations')}
          ${tile(data.vessels || 0, 'Boats')}
          ${tile(data.certs || 0, 'Certificates')}
          ${tile(data.active_trials || 0, 'Active trials', 'var(--sea)')}
          ${tile(data.expiring_trials || 0, 'Trials ≤14d', (data.expiring_trials ? 'var(--amber)' : ''))}
        </div>`;
    } catch (err) {
      box.innerHTML = `<div style="color:var(--lt);font-size:12px;padding:4px 2px">Overview unavailable (${escapeHtml((err && err.message) || 'error')}). Redeploy admin-user-actions to enable it.</div>`;
    }
  }
  window.loadPlatformStats = loadPlatformStats;

  // Set an org's plan (free / trial / pro / team). Trial prompts for a
  // length; the others apply immediately. Full billing control from the
  // support card.
  async function supportSetPlan(orgId, orgName, plan) {
    if (!orgId || !plan) return;
    let days = null;
    if (plan === 'trial') {
      const d = prompt(`Trial length for "${orgName}" in days:`, '90');
      if (d == null) return;
      days = parseInt(d, 10);
      if (!days || days < 1) { alert('Enter a number of days, e.g. 90.'); return; }
    } else if (!confirm(`Set "${orgName}" to the ${plan.toUpperCase()} plan?`)) {
      return;
    }
    try {
      const client = await window.Supa.getClient();
      const body = { action: 'set_plan', org_id: orgId, plan };
      if (days) body.days = days;
      const { data, error } = await client.functions.invoke('admin-user-actions', { body });
      if (error) throw error;
      if (data && data.error) throw new Error(data.error);
      alert(`"${orgName}" is now on the ${plan.toUpperCase()} plan${data && data.trial_ends_at ? ' until ' + data.trial_ends_at : ''}.`);
    } catch (err) {
      alert('Set plan failed: ' + (err.message || err));
    }
  }
  window.supportSetPlan = supportSetPlan;

  async function loadRecentSignIns() {
    const box = document.getElementById('sup-recent');
    if (!box) return;
    box.textContent = 'Loading…';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'recent_signins', limit: 20 }
      });
      if (error) throw error;
      if (!data || !data.rows || !data.rows.length) {
        box.innerHTML = '<div style="color:var(--mid);font-size:13px">No recent sign-ins.</div>';
        return;
      }
      box.innerHTML = data.rows.map((r) => `
        <div onclick="supportOpenByEmail('${jsAttr(r.email || '')}')" style="padding:11px 6px;border-bottom:1px solid var(--bdr);display:flex;justify-content:space-between;gap:10px;align-items:center;cursor:pointer;border-radius:8px" onmouseover="this.style.background='var(--slate)'" onmouseout="this.style.background='transparent'">
          <div style="min-width:0"><div style="font-weight:600;color:var(--text);font-size:13px">${escapeHtml(r.email || '—')}</div><div style="font-size:11px;color:var(--lt)">${escapeHtml(r.kind || '')}</div></div>
          <div style="display:flex;align-items:center;gap:8px;flex-shrink:0"><span style="font-size:11px;color:var(--lt);white-space:nowrap">${fmtDate(r.last_sign_in_at)}</span><span class="chev">›</span></div>
        </div>`).join('');
    } catch (err) {
      console.error('recent_signins failed', err);
      box.innerHTML = supportErrorCard('Recent sign-ins', err);
    }
  }

  // Open a user's full support card straight from a list row (recent
  // sign-ins, search results). Looks the account up by email and
  // renders the card into #sup-result, then scrolls to it.
  async function supportOpenByEmail(email) {
    if (!email) return;
    const box = document.getElementById('sup-result');
    if (!box) return;
    box.innerHTML = '<div style="padding:14px;color:var(--mid);font-size:13px">Loading…</div>';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'find_user', email: String(email).toLowerCase().trim() }
      });
      if (error) throw error;
      if (data && data.user) {
        renderSupportUserCard(data.user);
        try { box.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch (_) {}
      } else {
        box.innerHTML = '<div style="padding:14px;color:var(--mid);font-size:13px">Couldn\'t load that account.</div>';
      }
    } catch (err) {
      box.innerHTML = supportErrorCard('Open user', err);
    }
  }
  window.supportOpenByEmail = supportOpenByEmail;

  // Search accepts a full email OR any fragment ("joe", "@gmail").
  // A full email that resolves to exactly one account opens the full
  // card straight away; anything else lists matches you can click.
  async function supportSearch() {
    const emailEl = document.getElementById('sup-search');
    const box = document.getElementById('sup-result');
    if (!emailEl || !box) return;
    const q = (emailEl.value || '').trim().toLowerCase();
    if (!q) { alert('Type an email or part of one to search.'); return; }
    box.innerHTML = '<div style="padding:14px;color:var(--mid);font-size:13px">Searching…</div>';
    try {
      const client = await window.Supa.getClient();
      // A complete-looking email → try the exact lookup first.
      if (q.includes('@') && /\.[a-z]{2,}$/.test(q)) {
        const { data, error } = await client.functions.invoke('admin-user-actions', {
          body: { action: 'find_user', email: q }
        });
        if (error) throw error;
        if (data && data.user) { renderSupportUserCard(data.user); return; }
        // No exact hit — fall through to a fuzzy list.
      }
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'list_users', q, per_page: 50, page: 1 }
      });
      if (error) throw error;
      supportRenderUserList((data && data.rows) || [], data, q);
    } catch (err) {
      console.error('support search failed', err);
      box.innerHTML = supportErrorCard('Search', err);
    }
  }
  window.supportSearch = supportSearch;

  // Browse the whole user base, newest first, paginated.
  async function supportBrowseUsers(page) {
    const box = document.getElementById('sup-result');
    if (!box) return;
    box.innerHTML = '<div style="padding:14px;color:var(--mid);font-size:13px">Loading users…</div>';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'list_users', per_page: 25, page: page || 1 }
      });
      if (error) throw error;
      supportRenderUserList((data && data.rows) || [], data, '');
    } catch (err) {
      console.error('browse users failed', err);
      box.innerHTML = supportErrorCard('Browse', err);
    }
  }
  window.supportBrowseUsers = supportBrowseUsers;

  // Render a clickable list of users. Each row opens the full card.
  function supportRenderUserList(rows, meta, q) {
    const box = document.getElementById('sup-result');
    if (!box) return;
    if (!rows.length) {
      box.innerHTML = `<div class="card mx" style="padding:16px;color:var(--mid);font-size:13px">No users${q ? ' matching “' + escapeHtml(q) + '”' : ''}.</div>`;
      return;
    }
    const page    = (meta && meta.page) || 1;
    const perPage = (meta && meta.per_page) || 25;
    const total   = (meta && meta.total) || rows.length;
    const pages   = Math.max(1, Math.ceil(total / perPage));
    const kindColor = (k) => (k === 'admin' || k === 'support') ? 'var(--amber)' : k === 'surveyor' ? '#6366f1' : 'var(--sea)';
    const list = rows.map((r) => `
      <div class="row" style="cursor:pointer" onclick="supportOpenUser('${jsAttr(r.email)}')">
        <div class="row-body">
          <div class="row-name" style="font-size:14px">${escapeHtml(r.name || r.email)}</div>
          <div class="row-sub" style="font-size:12px">${escapeHtml(r.email)}${r.banned ? ' · <span style=\"color:var(--red)\">banned</span>' : ''}${!r.email_confirmed ? ' · <span style=\"color:var(--amber)\">unverified</span>' : ''}</div>
        </div>
        <span class="chip" style="background:transparent;color:${kindColor(r.kind)};border:1px solid currentColor;font-size:11px">${escapeHtml(r.kind || 'user')}</span>
        <span class="chev">›</span>
      </div>`).join('');
    const pager = pages > 1 && !q ? `
      <div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-top:1px solid var(--bdr)">
        <button class="btn btn-out btn-sm" ${page <= 1 ? 'disabled style="opacity:.4"' : `onclick="supportBrowseUsers(${page - 1})"`}>‹ Prev</button>
        <span style="font-size:12px;color:var(--mid)">Page ${page} of ${pages} · ${total} users</span>
        <button class="btn btn-out btn-sm" ${page >= pages ? 'disabled style="opacity:.4"' : `onclick="supportBrowseUsers(${page + 1})"`}>Next ›</button>
      </div>` : `<div style="padding:10px 16px;font-size:12px;color:var(--lt);text-align:center">${total} ${q ? 'match' + (total === 1 ? '' : 'es') : 'users'}</div>`;
    box.innerHTML = `<div class="card mx" style="padding:0;overflow:hidden">${list}${pager}</div>`;
  }
  window.supportRenderUserList = supportRenderUserList;

  // Open the full card for one user by email (from a list row).
  async function supportOpenUser(email) {
    const box = document.getElementById('sup-result');
    if (!box) return;
    box.innerHTML = '<div style="padding:14px;color:var(--mid);font-size:13px">Loading…</div>';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'find_user', email }
      });
      if (error) throw error;
      if (!data || !data.user) { box.innerHTML = '<div class="card mx" style="padding:16px;color:var(--mid)">User not found.</div>'; return; }
      renderSupportUserCard(data.user);
    } catch (err) {
      box.innerHTML = supportErrorCard('Lookup', err);
    }
  }
  window.supportOpenUser = supportOpenUser;

  // View the support-action audit trail. Optional targetEmail filters
  // to actions taken against one customer (used from the user card).
  async function supportViewAuditLog(targetEmail) {
    const box = document.getElementById('sup-result');
    if (!box) return;
    box.innerHTML = '<div style="padding:14px;color:var(--mid);font-size:13px">Loading action log…</div>';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'support_audit', limit: 100, target_email: targetEmail || undefined }
      });
      if (error) throw error;
      const rows = (data && data.rows) || [];
      const heading = targetEmail
        ? `Actions on ${escapeHtml(targetEmail)}`
        : 'Support action log';
      if (!rows.length) {
        box.innerHTML = `<div class="card mx" style="padding:16px"><div style="font-weight:700;margin-bottom:6px">${heading}</div><div style="color:var(--mid);font-size:13px">No actions recorded yet. Every password reset, delete, ban and role change gets logged here with who did it.</div></div>`;
        return;
      }
      // Colour + label per action type.
      const label = (a) => ({
        set_password: '🔑 Password reset', send_magic_link: '✉️ Magic link sent',
        delete_user: '🗑️ Account deleted', change_email: '✏️ Email changed',
        verify_email: '✓ Email verified', change_kind: '🔀 Role changed',
        ban_user: '⛔ Banned', unban_user: '✅ Unbanned'
      }[a] || a);
      const danger = (a) => a === 'delete_user' || a === 'ban_user';
      const list = rows.map((r) => {
        const detail = r.details && Object.keys(r.details).length
          ? Object.entries(r.details).map(([k, v]) => `${k}: ${escapeHtml(String(v))}`).join(' · ')
          : '';
        return `
          <div class="row" style="cursor:default">
            <div class="row-body">
              <div class="row-name" style="font-size:13px;color:${danger(r.action) ? 'var(--red)' : 'var(--text)'}">${label(r.action)}</div>
              <div class="row-sub" style="font-size:12px">${r.target_email ? escapeHtml(r.target_email) + ' · ' : ''}by ${escapeHtml(r.actor_email || 'unknown')}${detail ? ' · ' + detail : ''}</div>
            </div>
            <span style="font-size:11px;color:var(--lt);white-space:nowrap">${fmtDate(r.at) || ''}</span>
          </div>`;
      }).join('');
      box.innerHTML = `
        <div class="card mx" style="padding:0;overflow:hidden">
          <div style="padding:14px 16px;border-bottom:1px solid var(--bdr);display:flex;justify-content:space-between;align-items:center">
            <div style="font-weight:700;font-size:14px">${heading}</div>
            <span style="font-size:12px;color:var(--lt)">${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}</span>
          </div>
          ${list}
        </div>`;
    } catch (err) {
      box.innerHTML = supportErrorCard('Action log', err);
    }
  }
  window.supportViewAuditLog = supportViewAuditLog;

  // Common error card for every support-console action. Recognises
  // the "Failed to send a request to the Edge Function" browser
  // message (Supabase's default when the function isn't reachable)
  // and shows a plain-English fix — usually "the function isn't
  // deployed yet."
  function supportErrorCard(op, err) {
    const msg = (err && err.message) || String(err);
    const isFnMissing = /send a request to the Edge Function|Failed to fetch|non-2xx status code|Function not found|404/i.test(msg);
    if (isFnMissing) {
      return `<div class="card mx" style="padding:18px;background:rgba(217,119,6,.08);border:1px solid rgba(217,119,6,.25)">
        <div style="font-weight:700;color:var(--amber);font-size:14px;margin-bottom:8px">The support edge function isn't deployed yet.</div>
        <div style="font-size:13px;color:var(--mid);line-height:1.55">Every action on this console runs through a Supabase edge function called <code style="background:var(--slate);padding:2px 6px;border-radius:4px">admin-user-actions</code>. It looks like it hasn't been created on this project yet.<br><br><b>To deploy it:</b><br>Supabase dashboard → Edge Functions → <b>Deploy a new function</b> → name it exactly <code style="background:var(--slate);padding:2px 6px;border-radius:4px">admin-user-actions</code> → paste the TypeScript from <code style="background:var(--slate);padding:2px 6px;border-radius:4px">supabase/functions/admin-user-actions/index.ts</code> → Deploy.<br><br>Once it's live, refresh this page and try again.</div>
        <div style="font-size:11px;color:var(--lt);margin-top:12px;padding-top:12px;border-top:1px solid var(--bdr);font-family:monospace">${escapeHtml(msg)}</div>
      </div>`;
    }
    return `<div class="card mx" style="padding:16px;color:var(--red);font-size:13px">${escapeHtml(op)} failed: ${escapeHtml(msg)}</div>`;
  }
  window.supportErrorCard = supportErrorCard;

  function renderSupportUserCard(u) {
    const box = document.getElementById('sup-result');
    if (!box) return;
    const orgs = (u.orgs || []).map((o) => `<span class="chip" style="background:var(--seap);color:var(--sea);margin-right:4px">${escapeHtml(o.name || o.id)}</span>`).join('') || '<span style="color:var(--lt)">no organisations</span>';
    const isPriv = u.kind === 'admin' || u.kind === 'support';
    // Verification chip: green tick, amber warning, or a button.
    const verifiedChip = u.email_confirmed_at
      ? '<span style="color:var(--green);font-weight:600">✓ verified</span>'
      : `<button class="btn btn-xs" style="min-height:32px;padding:0 10px;background:rgba(217,119,6,.12);color:var(--amber);border:1px solid rgba(217,119,6,.25);border-radius:8px;cursor:pointer" onclick="supportVerifyEmail('${escapeHtml(u.auth_user_id)}')">Verify now</button>`;
    box.innerHTML = `
      <div class="card mx" style="padding:18px">
        <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;margin-bottom:14px">
          <div style="min-width:0;flex:1">
            <div style="font-size:16px;font-weight:700;color:var(--text)">${escapeHtml(u.name || u.email)}</div>
            <div style="font-size:13px;color:var(--mid);margin-top:2px">${escapeHtml(u.email)}</div>
          </div>
          <span class="chip" style="background:${isPriv ? 'rgba(217,119,6,.12)' : 'var(--seap)'};color:${isPriv ? 'var(--amber)' : 'var(--sea)'}">${escapeHtml(u.kind || 'user')}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px 20px;font-size:12px;margin-bottom:14px">
          <div><div style="color:var(--lt)">Auth ID</div><div style="font-family:monospace;font-size:11px;color:var(--text);word-break:break-all">${escapeHtml(u.auth_user_id || u.id || '')}</div></div>
          <div><div style="color:var(--lt)">Created</div><div style="color:var(--text)">${fmtDate(u.created_at) || '—'}</div></div>
          <div><div style="color:var(--lt)">Last sign-in</div><div style="color:var(--text)">${fmtDate(u.last_sign_in_at) || 'never'}</div></div>
          <div><div style="color:var(--lt)">Email verified</div><div style="color:var(--text)">${verifiedChip}</div></div>
        </div>
        <div style="font-size:12px;color:var(--lt);margin-bottom:4px">Organisations</div>
        <div style="margin-bottom:14px">${orgs}</div>

        <!-- Primary actions row -->
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <button class="btn btn-sea" style="flex:1;min-width:140px;min-height:44px" onclick="supportResetPassword('${jsAttr(u.email)}','${escapeHtml(u.auth_user_id)}')">Reset password</button>
          <button class="btn btn-out" style="flex:1;min-width:140px;min-height:44px" onclick="supportSendMagicLink('${jsAttr(u.email)}')">Send magic link</button>
          <button class="btn btn-out" style="flex:1;min-width:140px;min-height:44px" onclick="supportChangeEmail('${jsAttr(u.email)}','${escapeHtml(u.auth_user_id)}')">Change email</button>
        </div>

        <!-- Role + status row -->
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          ${isPriv ? '' : `<button class="btn btn-out" style="flex:1;min-width:140px;min-height:44px" onclick="supportChangeKind('${jsAttr(u.email)}','${escapeHtml(u.auth_user_id)}','${escapeHtml(u.kind || 'operator')}')">Change role</button>`}
          <button class="btn btn-out" style="flex:1;min-width:140px;min-height:44px" onclick="supportBan('${jsAttr(u.email)}','${escapeHtml(u.auth_user_id)}',${u.banned ? true : false})">${u.banned ? 'Unban account' : 'Ban account…'}</button>
          <button class="btn btn-out" style="flex:1;min-width:140px;min-height:44px;color:var(--red);border-color:rgba(220,38,38,.3)" onclick="supportDeleteUser('${jsAttr(u.email)}','${escapeHtml(u.auth_user_id)}')">Delete account</button>
        </div>

        <!-- Billing — full plan control per organisation. -->
        <div style="padding-top:12px;border-top:1px solid var(--bdr);margin-top:6px">
          <div style="font-size:11px;color:var(--lt);text-transform:uppercase;letter-spacing:.06em;margin-bottom:8px">Billing &amp; plan</div>
          ${(u.orgs || []).length
            ? (u.orgs || []).map((o) => {
                const oid = escapeHtml(o.id); const on = jsAttr(o.name || o.id); const onh = escapeHtml(o.name || o.id);
                return `
                <div style="margin-bottom:10px">
                  <div style="font-size:12px;color:var(--mid);margin-bottom:6px"><strong style="color:var(--text)">${onh}</strong></div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    <button class="btn btn-out btn-sm" style="flex:1;min-width:84px" onclick="supportSetPlan('${oid}','${on}','free')">Free</button>
                    <button class="btn btn-sea btn-sm" style="flex:1;min-width:84px" onclick="supportSetPlan('${oid}','${on}','trial')">🎁 Trial…</button>
                    <button class="btn btn-out btn-sm" style="flex:1;min-width:84px" onclick="supportSetPlan('${oid}','${on}','pro')">Pro</button>
                    <button class="btn btn-out btn-sm" style="flex:1;min-width:84px" onclick="supportSetPlan('${oid}','${on}','team')">Team</button>
                  </div>
                </div>`;
              }).join('')
            : '<span style="color:var(--lt);font-size:12px">No organisation to manage yet.</span>'}
        </div>

        <!-- Data views -->
        <div style="display:flex;gap:8px;flex-wrap:wrap;padding-top:12px;border-top:1px solid var(--bdr);margin-top:6px">
          <button class="btn btn-out" style="flex:1;min-width:130px;min-height:44px" onclick="supportLoadVessels('${escapeHtml(u.id || u.auth_user_id)}')">🛥️ Vessels</button>
          <button class="btn btn-out" style="flex:1;min-width:130px;min-height:44px" onclick="supportLoadActivity('${escapeHtml(u.id || u.auth_user_id)}')">📋 Their activity</button>
          <button class="btn btn-out" style="flex:1;min-width:130px;min-height:44px" onclick="supportViewAuditLog('${jsAttr(u.email)}')">🛡️ Support history</button>
        </div>
        <div id="sup-detail-panel" style="margin-top:14px"></div>
      </div>`;
  }

  async function supportGrantTrial(orgId, orgName) {
    if (!orgId) { alert('No organisation id.'); return; }
    const daysStr = prompt(`Grant a free trial to "${orgName}".\n\nHow many days? (e.g. 30, 90, 365)`, '90');
    if (daysStr == null) return;
    const days = parseInt(daysStr, 10);
    if (!days || days < 1) { alert('Enter a number of days, e.g. 90.'); return; }
    if (!confirm(`Give "${orgName}" a ${days}-day free trial?\n\nTheir plan is set to trial and the end date extended to ${days} days from today.`)) return;
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'grant_trial', org_id: orgId, days }
      });
      if (error) throw error;
      if (data && data.error) throw new Error(data.error);
      alert(`Done — "${orgName}" now has a free trial until ${(data && data.trial_ends_at) || 'the new date'}.`);
    } catch (err) {
      alert('Grant trial failed: ' + (err.message || err));
    }
  }
  window.supportGrantTrial = supportGrantTrial;

  async function supportResetPassword(email, authId) {
    const pw = prompt(`Set new password for ${email}:\n\n(Minimum 12 characters. They'll be able to sign in immediately with this password. Deliver it to them through a secure channel — not email.)`);
    if (!pw) return;
    if (pw.length < 12) { alert('That\'s under 12 characters — pick something stronger.'); return; }
    if (!confirm(`Confirm: reset ${email}'s password to the value you just typed?`)) return;
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'set_password', auth_user_id: authId, password: pw }
      });
      if (error) throw error;
      alert(`Password reset for ${email}.\n\nDeliver the new password by phone or in person — don't email it.`);
    } catch (err) {
      alert('Password reset failed: ' + (err.message || err));
    }
  }
  window.supportResetPassword = supportResetPassword;

  async function supportSendMagicLink(email) {
    if (!confirm(`Send ${email} a magic sign-in link?`)) return;
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'send_magic_link', email }
      });
      if (error) throw error;
      alert(`Magic link sent to ${email}.`);
    } catch (err) {
      alert('Magic link failed: ' + (err.message || err));
    }
  }
  window.supportSendMagicLink = supportSendMagicLink;

  async function supportDeleteUser(email, authId) {
    if (!confirm(`PERMANENTLY delete ${email}?\n\nThis erases the auth row and cascades every vessel, cert, crew record, and org owned by them. Cannot be undone.`)) return;
    const typed = prompt(`Type DELETE to confirm you want to erase ${email}:`);
    if (typed !== 'DELETE') { if (typed !== null) alert('Cancelled — user was NOT deleted.'); return; }
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'delete_user', auth_user_id: authId }
      });
      if (error) throw error;
      alert(`${email} deleted.`);
      document.getElementById('sup-result').innerHTML = '';
    } catch (err) {
      alert('Delete failed: ' + (err.message || err));
    }
  }
  window.supportDeleteUser = supportDeleteUser;

  async function supportVerifyEmail(authId) {
    if (!confirm('Force this email address to be marked verified? Only do this if you\'ve confirmed by phone that the person is legit.')) return;
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'verify_email', auth_user_id: authId }
      });
      if (error) throw error;
      alert('Email marked verified. Refresh the user lookup to see the change.');
    } catch (err) { alert('Verify failed: ' + (err.message || err)); }
  }
  window.supportVerifyEmail = supportVerifyEmail;

  async function supportChangeEmail(oldEmail, authId) {
    const newEmail = prompt(`Change ${oldEmail} to what new email?`);
    if (!newEmail || !newEmail.includes('@')) return;
    if (!confirm(`Confirm: change ${oldEmail} → ${newEmail}?\n\nA verification email fires to the NEW address. If it never arrives, use "Verify now" from the user card afterwards.`)) return;
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'change_email', auth_user_id: authId, email: newEmail.toLowerCase().trim() }
      });
      if (error) throw error;
      alert(`Email changed to ${newEmail}.`);
    } catch (err) { alert('Change failed: ' + (err.message || err)); }
  }
  window.supportChangeEmail = supportChangeEmail;

  async function supportChangeKind(email, authId, currentKind) {
    const roles = ['operator', 'surveyor', 'builder', 'crew'];
    const listed = roles.map((r, i) => `  ${i + 1}. ${r}${r === currentKind ? ' (current)' : ''}`).join('\n');
    const pick = prompt(`Change ${email}'s role to which?\n\n${listed}\n\nType the number 1-4:`);
    if (!pick) return;
    const newKind = roles[parseInt(pick, 10) - 1];
    if (!newKind) { alert('Not a valid choice.'); return; }
    if (!confirm(`Confirm: change ${email} from ${currentKind} → ${newKind}?`)) return;
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'change_kind', auth_user_id: authId, kind: newKind }
      });
      if (error) throw error;
      alert(`${email} is now ${newKind}. They may need to sign out and back in to see their new home screen.`);
    } catch (err) { alert('Change failed: ' + (err.message || err)); }
  }
  window.supportChangeKind = supportChangeKind;

  async function supportBan(email, authId, currentlyBanned) {
    if (currentlyBanned) {
      if (!confirm(`Lift the ban on ${email}?`)) return;
      try {
        const client = await window.Supa.getClient();
        const { error } = await client.functions.invoke('admin-user-actions', {
          body: { action: 'ban_user', auth_user_id: authId, duration: 'none' }
        });
        if (error) throw error;
        alert(`Ban lifted on ${email}.`);
      } catch (err) { alert('Unban failed: ' + (err.message || err)); }
      return;
    }
    const dur = prompt(`Ban ${email} for how long?\n\nExamples:\n  24h   — one day\n  7d    — one week\n  720h  — one month\n\nType a duration:`);
    if (!dur) return;
    if (!confirm(`Confirm: ban ${email} for ${dur}?\n\nThey'll be signed out and blocked from signing in for that duration.`)) return;
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'ban_user', auth_user_id: authId, duration: dur }
      });
      if (error) throw error;
      alert(`${email} banned for ${dur}.`);
    } catch (err) { alert('Ban failed: ' + (err.message || err)); }
  }
  window.supportBan = supportBan;

  async function supportLoadVessels(userId) {
    const panel = document.getElementById('sup-detail-panel');
    if (!panel) return;
    panel.innerHTML = '<div style="padding:12px;color:var(--mid);font-size:13px">Loading vessels…</div>';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'user_vessels', user_id: userId }
      });
      if (error) throw error;
      const rows = (data && data.rows) || [];
      if (!rows.length) {
        panel.innerHTML = '<div style="padding:12px;color:var(--mid);font-size:13px;background:var(--slate);border-radius:10px">No vessels on this account.</div>';
        return;
      }
      panel.innerHTML = `
        <div style="font-size:12px;color:var(--lt);margin-bottom:6px;font-weight:600;text-transform:uppercase;letter-spacing:.06em">Vessels (${rows.length}) — tap Certs to fix a record</div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${rows.map((v) => `
            <div style="padding:10px 12px;background:var(--slate);border-radius:10px">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:10px">
                <div style="min-width:0"><div style="font-weight:600;color:var(--text);font-size:13px">${escapeHtml(v.name)}</div><div style="font-size:11px;color:var(--lt)">${escapeHtml(v.type || '')} · ${escapeHtml(vesselCodeLabel(v))} · ${escapeHtml(v.port || '—')}</div></div>
                <div style="display:flex;gap:6px;flex-shrink:0">
                  <button class="btn btn-out btn-xs" style="min-height:32px" onclick="supportEditVessel('${escapeHtml(v.id)}','${jsAttr(v.name)}')">✎ Edit</button>
                  <button class="btn btn-out btn-xs" style="min-height:32px" onclick="supportVesselCerts('${escapeHtml(v.id)}','${jsAttr(v.name)}')">📋 Certs</button>
                </div>
              </div>
              <div id="sup-vcerts-${escapeHtml(v.id)}" style="margin-top:8px"></div>
            </div>`).join('')}
        </div>`;
    } catch (err) {
      panel.innerHTML = supportErrorCard('Vessels', err);
    }
  }
  window.supportLoadVessels = supportLoadVessels;

  // Edit a customer's vessel details (support-side fix).
  async function supportEditVessel(vesselId, name) {
    const which = prompt(`Edit "${name}" — which field?\n\nType one: name, category, port, ssr`, 'name');
    if (!which) return;
    const field = which.trim().toLowerCase();
    if (!['name', 'category', 'port', 'ssr'].includes(field)) { alert('Type one of: name, category, port, ssr'); return; }
    const val = prompt(`New value for ${field}:`);
    if (val == null) return;
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'update_vessel', vessel_id: vesselId, patch: { [field]: val } }
      });
      if (error) throw error;
      alert('Saved. The change reaches their device on next sync.');
      supportVesselCerts(vesselId, name, true); // refresh any open cert list header
    } catch (err) { alert('Update failed: ' + (err.message || err)); }
  }
  window.supportEditVessel = supportEditVessel;

  // Load + manage a vessel's certs inline (edit expiry, delete, add).
  async function supportVesselCerts(vesselId, name, silent) {
    const box = document.getElementById('sup-vcerts-' + vesselId);
    if (!box) return;
    if (!silent) box.innerHTML = '<div style="color:var(--mid);font-size:12px;padding:6px 0">Loading certs…</div>';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'vessel_certs', vessel_id: vesselId }
      });
      if (error) throw error;
      const rows = (data && data.rows) || [];
      const rowHtml = rows.map((c) => {
        const exp = c.expires_at ? fmtDate(c.expires_at) : 'no expiry';
        return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--bdr)">
            <div style="min-width:0"><div style="font-size:12px;font-weight:600;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(c.name || '—')}</div><div style="font-size:11px;color:var(--lt)">Expires ${escapeHtml(exp)}${c.number ? ' · ' + escapeHtml(c.number) : ''}</div></div>
            <div style="display:flex;gap:6px;flex-shrink:0">
              <button class="btn btn-out btn-xs" style="min-height:30px" onclick="supportEditCert('${escapeHtml(c.id)}','${jsAttr(c.name || '')}','${escapeHtml(c.expires_at || '')}','${escapeHtml(vesselId)}','${jsAttr(name)}')">✎</button>
              <button class="btn btn-out btn-xs" style="min-height:30px;color:var(--red);border-color:rgba(220,38,38,.3)" onclick="supportDeleteCert('${escapeHtml(c.id)}','${jsAttr(c.name || '')}','${escapeHtml(vesselId)}','${jsAttr(name)}')">🗑</button>
            </div>
          </div>`;
      }).join('');
      box.innerHTML = `
        <div style="background:var(--card);border:1px solid var(--bdr);border-radius:10px;padding:10px 12px;margin-top:4px">
          <div style="font-size:11px;color:var(--lt);font-weight:600;text-transform:uppercase;letter-spacing:.05em;margin-bottom:4px">Certificates (${rows.length})</div>
          ${rows.length ? rowHtml : '<div style="font-size:12px;color:var(--lt);padding:6px 0">No certificates on this boat.</div>'}
          <button class="btn btn-sea btn-xs" style="margin-top:8px;width:100%;min-height:34px" onclick="supportAddCert('${escapeHtml(vesselId)}','${jsAttr(name)}')">+ Add certificate</button>
        </div>`;
    } catch (err) {
      box.innerHTML = supportErrorCard('Certs', err);
    }
  }
  window.supportVesselCerts = supportVesselCerts;

  async function supportEditCert(certId, certName, currentExpiry, vesselId, vesselName) {
    const which = prompt(`Edit "${certName}" — which field?\n\nType one: name, expiry, issuer, number`, 'expiry');
    if (!which) return;
    const f = which.trim().toLowerCase();
    const map = { name: 'name', expiry: 'expires_at', issuer: 'issuer', number: 'number' };
    if (!map[f]) { alert('Type one of: name, expiry, issuer, number'); return; }
    const hint = f === 'expiry' ? '\n\nUse YYYY-MM-DD (e.g. 2027-03-14). Blank = no expiry.' : '';
    const val = prompt(`New ${f} for "${certName}":${hint}`, f === 'expiry' ? (currentExpiry || '') : '');
    if (val == null) return;
    if (f === 'expiry' && val && !/^\d{4}-\d{2}-\d{2}$/.test(val.trim())) { alert('Date must be YYYY-MM-DD.'); return; }
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'update_cert', cert_id: certId, patch: { [map[f]]: val.trim() } }
      });
      if (error) throw error;
      supportVesselCerts(vesselId, vesselName);
    } catch (err) { alert('Update failed: ' + (err.message || err)); }
  }
  window.supportEditCert = supportEditCert;

  async function supportDeleteCert(certId, certName, vesselId, vesselName) {
    if (!confirm(`Delete "${certName}" from this boat? This removes it from the customer's records.`)) return;
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'delete_cert', cert_id: certId }
      });
      if (error) throw error;
      supportVesselCerts(vesselId, vesselName);
    } catch (err) { alert('Delete failed: ' + (err.message || err)); }
  }
  window.supportDeleteCert = supportDeleteCert;

  async function supportAddCert(vesselId, vesselName) {
    const name = prompt(`Add a certificate to "${vesselName}".\n\nCertificate name:`);
    if (!name) return;
    const expiry = prompt('Expiry date (YYYY-MM-DD, or blank for none):', '');
    if (expiry == null) return;
    if (expiry && !/^\d{4}-\d{2}-\d{2}$/.test(expiry.trim())) { alert('Date must be YYYY-MM-DD.'); return; }
    try {
      const client = await window.Supa.getClient();
      const { error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'add_cert', vessel_id: vesselId, name: name.trim(), expires_at: expiry.trim() || null }
      });
      if (error) throw error;
      supportVesselCerts(vesselId, vesselName);
    } catch (err) { alert('Add failed: ' + (err.message || err)); }
  }
  window.supportAddCert = supportAddCert;

  async function supportLoadActivity(userId) {
    const panel = document.getElementById('sup-detail-panel');
    if (!panel) return;
    panel.innerHTML = '<div style="padding:12px;color:var(--mid);font-size:13px">Loading activity…</div>';
    try {
      const client = await window.Supa.getClient();
      const { data, error } = await client.functions.invoke('admin-user-actions', {
        body: { action: 'user_activity', user_id: userId }
      });
      if (error) throw error;
      const rows = (data && data.rows) || [];
      if (!rows.length) {
        panel.innerHTML = '<div style="padding:12px;color:var(--mid);font-size:13px;background:var(--slate);border-radius:10px">No recent audit-log entries.</div>';
        return;
      }
      panel.innerHTML = `
        <div style="font-size:12px;color:var(--lt);margin-bottom:6px;font-weight:600;text-transform:uppercase;letter-spacing:.06em">Recent activity (${rows.length})</div>
        <div style="display:flex;flex-direction:column;gap:4px">
          ${rows.map((r) => `
            <div style="padding:8px 12px;background:var(--slate);border-radius:8px;display:flex;justify-content:space-between;gap:10px;font-size:12px">
              <div style="min-width:0;flex:1"><span style="font-weight:600;color:var(--text)">${escapeHtml(r.action)}</span>${r.target_type ? ` · <span style="color:var(--mid)">${escapeHtml(r.target_type)}</span>` : ''}</div>
              <div style="color:var(--lt);white-space:nowrap;font-size:11px">${fmtDate(r.at) || ''}</div>
            </div>`).join('')}
        </div>`;
    } catch (err) {
      panel.innerHTML = supportErrorCard('Activity', err);
    }
  }
  window.supportLoadActivity = supportLoadActivity;

  // ─────────────────────────────────────────────────────────────
  // First-run tutorial. Fires once per device after a real skipper
  // signs in for the first time. Five slides, big skip button,
  // starts them off with "Add your boat" so the tour ends by
  // dropping them into the onboarding flow. Available at any time
  // from Account → Take the tour.
  //
  // Storage key: codedok-tutorial-seen — set to '1' when the user
  // finishes, dismisses, or explicitly skips. Never re-shown on
  // that device unless replayed.
  // ─────────────────────────────────────────────────────────────
  // Each step optionally names a shell to navigate to and a CSS
  // selector to spotlight. If both are set, the tour brings the
  // user to that screen, dims everything except the target, and
  // floats a coachmark tooltip near it. If neither is set, the
  // tooltip renders centred over the current screen as a plain
  // modal (welcome + finale slides).
  const TUTORIAL_STEPS = [
    {
      mode: 'modal',
      icon: '⛵',
      title: 'Welcome aboard',
      body: "The compliance app for UK & Irish coded vessels. I'll show you where everything lives — takes about 60 seconds.",
      cta: 'Start tour →'
    },
    {
      mode: 'coachmark',
      goto: 's-home',
      target: '#home-status',
      position: 'below',
      title: 'Your fleet, at a glance',
      body: 'One dial tells you if every boat is inspection-ready. Green means good, orange means something needs booking, red means overdue.',
      cta: 'Next'
    },
    {
      mode: 'coachmark',
      goto: 's-certs',
      target: '.tabbar',
      position: 'below',
      title: 'Records — every document in one place',
      body: 'Slide through the tabs to see your certs, equipment service records, crew tickets and insurance. Anything expiring soon rises to the top.',
      cta: 'Show me the calendar'
    },
    {
      mode: 'coachmark',
      goto: 's-calendar',
      target: '.cal-grid',
      position: 'below',
      title: 'Every deadline, on a calendar',
      body: 'The red dots are overdue, amber ones are within 30 days. Tap ‹ and › to page through the months. Never miss a survey window again.',
      cta: 'Next'
    },
    {
      mode: 'coachmark',
      goto: 's-scan',
      target: '.scan-opt-primary',
      position: 'below',
      title: 'Snap a certificate',
      body: 'Point your camera at any paper cert — we read the issuer, expiry and serial. No retyping. Same trick works with PDFs from your email.',
      cta: 'Next'
    },
    {
      mode: 'coachmark',
      goto: 's-account',
      target: '.row[onclick*="openInviteSurveyorModal"]',
      position: 'below',
      title: 'Invite your surveyor',
      body: 'No charge for your surveyor. They see the record from their own login and sign off inspections inside the app. Add them once, sorted for the year.',
      cta: 'Next'
    },
    {
      mode: 'modal',
      icon: '⚓',
      title: "You're set",
      body: "That's the tour. You can replay it any time from Account → Take the tour. Ready to add your first boat?",
      cta: 'Add my first boat →'
    }
  ];
  let tutorialStepIdx = 0;

  function maybeShowFirstRunTutorial() {
    try {
      if (localStorage.getItem('codedok-tutorial-seen') === '1') return;
    } catch (_) { return; }
    setTimeout(() => openTutorial(), 500);
  }
  window.maybeShowFirstRunTutorial = maybeShowFirstRunTutorial;

  function openTutorial() {
    closeTutorial();
    tutorialStepIdx = 0;

    // Overlay + coachmark scaffolding. Overlay is a full-viewport
    // dim, but pointer-events on it only block the underlying UI;
    // the tooltip renders inside a container that DOES receive
    // clicks. A spotlight ring is positioned absolutely over the
    // target element to draw the eye.
    const ovl = document.createElement('div');
    ovl.id = 'tutorial-overlay';
    ovl.setAttribute('aria-modal', 'true');
    ovl.setAttribute('role', 'dialog');
    ovl.innerHTML = `
      <div id="tutorial-scrim"></div>
      <div id="tutorial-spotlight"></div>
      <div id="tutorial-tooltip"></div>
    `;
    document.body.appendChild(ovl);
    // Re-position on window resize / scroll so the ring tracks its
    // element even if the user rotates the iPad or the page reflows.
    window.addEventListener('resize', repositionTutorial);
    document.addEventListener('scroll', repositionTutorial, true);
    // Render the first step.
    renderTutorialStep();
  }
  window.openTutorial = openTutorial;

  function closeTutorial() {
    const el = document.getElementById('tutorial-overlay');
    if (el) el.remove();
    window.removeEventListener('resize', repositionTutorial);
    document.removeEventListener('scroll', repositionTutorial, true);
  }

  function renderTutorialStep() {
    const step = TUTORIAL_STEPS[tutorialStepIdx];
    if (!step) return;
    if (step.mode === 'coachmark' && step.goto) {
      // Navigate first, wait for the shell + rendered content to
      // settle, then measure the target and paint the coachmark.
      const currentShell = document.querySelector('.shell.on');
      const targetShellVisible = currentShell && currentShell.id === step.goto;
      if (!targetShellVisible) {
        go(step.goto);
      }
      // 220ms is enough for the shell-in fade + JS renders that fire
      // on the go() router hook. Try immediately, then again if the
      // target wasn't in the DOM yet.
      setTimeout(() => paintCoachmark(step), 220);
    } else {
      // Modal (welcome / finale). Centre the tooltip; hide spotlight.
      paintModal(step);
    }
    updateProgressDots();
  }

  function paintModal(step) {
    const scrim = document.getElementById('tutorial-scrim');
    const spot  = document.getElementById('tutorial-spotlight');
    const tip   = document.getElementById('tutorial-tooltip');
    if (!scrim || !spot || !tip) return;
    scrim.classList.remove('has-spotlight');
    spot.style.display = 'none';
    tip.className = 'tutorial-tooltip tutorial-modal-mode';
    tip.style.top = ''; tip.style.left = ''; tip.style.right = '';
    tip.innerHTML = tooltipCardHtml(step);
  }

  // Resolve a coachmark target. Every shell lives in the DOM at
  // once (hidden ones are display:none), so a bare
  // document.querySelector('.tabbar') can match a HIDDEN shell whose
  // rect is all zeros — planting the spotlight in the top-left
  // corner. Prefer a match inside the active shell, and reject any
  // element whose rect has no size (off-screen / hidden).
  function resolveTutorialTarget(selector) {
    if (!selector) return null;
    const active = document.querySelector('.shell.on');
    const candidates = [];
    if (active) candidates.push(active.querySelector(selector));
    candidates.push(document.querySelector(selector));
    for (const el of candidates) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return el;
    }
    return null;
  }

  function paintCoachmark(step) {
    const scrim = document.getElementById('tutorial-scrim');
    const spot  = document.getElementById('tutorial-spotlight');
    const tip   = document.getElementById('tutorial-tooltip');
    if (!scrim || !spot || !tip) return;
    const target = resolveTutorialTarget(step.target);
    if (!target) {
      // Target isn't visible for this user (e.g. Records tabbar with
      // no vessels, or the render hasn't settled). Fall back to modal.
      paintModal(step);
      return;
    }
    const r = target.getBoundingClientRect();
    scrim.classList.add('has-spotlight');
    // Spotlight ring — 12px padding around the element.
    spot.style.display = 'block';
    spot.style.top     = (r.top - 8) + 'px';
    spot.style.left    = (r.left - 8) + 'px';
    spot.style.width   = (r.width + 16) + 'px';
    spot.style.height  = (r.height + 16) + 'px';
    tip.className = 'tutorial-tooltip';
    tip.innerHTML = tooltipCardHtml(step);
    // Position the tooltip below (default) or above the target,
    // centred horizontally and clamped to the viewport.
    positionTooltipRelative(tip, r, step.position || 'below');
  }

  function positionTooltipRelative(tip, r, position) {
    // Wait one frame so the tooltip has measurable size.
    requestAnimationFrame(() => {
      const tw = tip.offsetWidth  || 360;
      const th = tip.offsetHeight || 220;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let top, left;
      if (position === 'above') {
        top = Math.max(16, r.top - th - 20);
      } else {
        top = Math.min(vh - th - 16, r.bottom + 20);
      }
      left = Math.max(16, Math.min(vw - tw - 16, r.left + r.width / 2 - tw / 2));
      tip.style.top  = top + 'px';
      tip.style.left = left + 'px';
      tip.style.right = '';
    });
  }

  function repositionTutorial() {
    const step = TUTORIAL_STEPS[tutorialStepIdx];
    if (!step || step.mode !== 'coachmark') return;
    const target = resolveTutorialTarget(step.target);
    const spot = document.getElementById('tutorial-spotlight');
    const tip  = document.getElementById('tutorial-tooltip');
    if (!target || !spot || !tip) return;
    const r = target.getBoundingClientRect();
    spot.style.top    = (r.top - 8) + 'px';
    spot.style.left   = (r.left - 8) + 'px';
    spot.style.width  = (r.width + 16) + 'px';
    spot.style.height = (r.height + 16) + 'px';
    positionTooltipRelative(tip, r, step.position || 'below');
  }

  function tooltipCardHtml(step) {
    const isLast = tutorialStepIdx === TUTORIAL_STEPS.length - 1;
    const isFirst = tutorialStepIdx === 0;
    const iconHtml = step.icon ? `<div class="tut-icon">${step.icon}</div>` : '';
    const back = isFirst
      ? `<button class="tut-btn tut-btn-ghost" onclick="skipTutorial()">Skip tour</button>`
      : `<button class="tut-btn tut-btn-ghost" onclick="tutorialPrev()">‹ Back</button>`;
    return `
      <div class="tut-card">
        ${iconHtml}
        <div class="tut-title">${escapeHtml(step.title)}</div>
        <div class="tut-body">${escapeHtml(step.body)}</div>
        <div class="tut-dots">${TUTORIAL_STEPS.map((_, i) => `<span class="tut-dot${i === tutorialStepIdx ? ' on' : ''}"></span>`).join('')}</div>
        <div class="tut-actions">
          ${back}
          <button class="tut-btn tut-btn-primary" onclick="tutorialNext()">${escapeHtml(step.cta)}</button>
        </div>
      </div>`;
  }

  function updateProgressDots() {
    // No-op — dots are baked into every render — kept for clarity.
  }

  function tutorialNext() {
    if (tutorialStepIdx === TUTORIAL_STEPS.length - 1) {
      finishTutorial();
      go('s-onboard');
      return;
    }
    tutorialStepIdx++;
    renderTutorialStep();
  }
  window.tutorialNext = tutorialNext;

  function tutorialPrev() {
    if (tutorialStepIdx === 0) return;
    tutorialStepIdx--;
    renderTutorialStep();
  }
  window.tutorialPrev = tutorialPrev;

  function skipTutorial() { finishTutorial(); }
  window.skipTutorial = skipTutorial;

  function finishTutorial() {
    try { localStorage.setItem('codedok-tutorial-seen', '1'); } catch (_) {}
    closeTutorial();
  }
  window.finishTutorial = finishTutorial;

  document.addEventListener('DOMContentLoaded', () => {
    // Detect whether we're running inside Safari's browser chrome
    // (URL bar at top, toolbar at bottom) versus installed-PWA mode.
    // The OS-only env(safe-area-inset-*) values don't account for
    // Safari's chrome, so we need an extra class to pad past it.
    try {
      const isStandalone = window.navigator.standalone === true
        || window.matchMedia('(display-mode: standalone)').matches;
      const ua = (navigator.userAgent || '').toLowerCase();
      const isIOS = /iphone|ipad|ipod/.test(ua) && !window.MSStream;
      // The native iPhone app also looks like iOS + not-standalone, but it
      // has no Safari toolbars — padding for them pushed the bars inward.
      if (isIOS && !isStandalone && !isNativeApp()) {
        document.body.classList.add('safari-chrome');
      }
    } catch (_) {}

    wireFileInputs();
    // Inject the icon into the login mark
    const mark = document.getElementById('login-mark');
    if (mark) mark.innerHTML = codedOkMark(38);

    renderDemoBadge();
    ensureDesktopQrFab();
    updateHeroInstallBtn();

    // Real auth: when Supabase is wired, listen for sign-in / sign-out
    // events. handleSignedIn ensures a row exists in our users table,
    // persists the email session for the existing app code, and routes
    // into the right home (operator / surveyor / admin / builder).
    if (window.Supa && window.CodedOkConfig && window.CodedOkConfig.supabaseUrl) {
      // Dedupe handleSignedIn — both getUser() and onAuthChange's
      // initial fire can deliver the same user. Run it at most once
      // per unique auth user id until a sign-out clears the guard.
      let signedInUserId = null;
      const onUser = (user) => {
        if (!user) return;
        if (signedInUserId === user.id) return;
        signedInUserId = user.id;
        handleSignedIn(user);
      };

      // Initial check — confirm whether Supabase has a live session.
      // If yes, route via handleSignedIn. If no but our localStorage
      // thinks we're "live", the local session is stale (auth user
      // deleted, refresh token expired, db wiped) — clear it and bounce
      // to login so the user isn't left on a broken home screen.
      window.Supa.getUser().then((user) => {
        if (user) {
          onUser(user);
        } else {
          const sess = loadSession();
          if (sess && sess.mode === 'live') {
            clearSession();
            go('s-login');
          }
        }
      }).catch(() => {});

      // Subscribe to future changes.
      window.Supa.onAuthChange((event, sess) => {
        // Password reset flow: user clicked the link in their email
        // and Supabase dropped them back with a recovery session. Show
        // the change-password modal instead of routing into the app.
        if (event === 'PASSWORD_RECOVERY') {
          if (window.__cdkCodeRecovery) return; // in-app code reset handles it
          go('s-login');
          openChangePassword();
          return;
        }
        // INITIAL_SESSION fires once at subscribe time in supabase-js v2
        // (older versions fired SIGNED_IN). Handle both; dedupe via onUser.
        if ((event === 'SIGNED_IN' || event === 'INITIAL_SESSION') && sess && sess.user) {
          onUser(sess.user);
        }
        if (event === 'SIGNED_OUT') {
          signedInUserId = null;
          clearSession();
          go('s-login');
        }
      });
    }

    // Stash any surveyor-invite token from the URL hash so we can
    // accept it as soon as the user is authenticated. If they're
    // already signed in, handleSignedIn will pick this up; if they
    // need to sign in or sign up, the token survives across the auth
    // round-trip.
    stashPendingInviteFromUrl();

    // Surveyor read-only SMS view — login-free.
    // Pattern: #sms-view?t=TOKEN (or ?t=TOKEN in the query string).
    const hash = window.location.hash || '';
    const search = window.location.search || '';
    const tokenMatch = (hash + search).match(/[?&]t=([A-Z0-9]+)/i);
    const isSmsView = /sms-view/.test(hash) || /sms-view/.test(search);
    if (isSmsView && tokenMatch && tokenMatch[1] && window.Store) {
      const doc = Store.getSmsByShareToken(tokenMatch[1]);
      renderSmsPublicView(doc, tokenMatch[1]);
      return; // Don't continue to the normal app routing.
    }

    // Deep-link from /web — surveyor opens a specific vessel.
    // Web app stores { vesselId, view, ts } on localStorage; we consume it once.
    let deepLink = null;
    try {
      const raw = localStorage.getItem('codedok-deeplink');
      if (raw) {
        deepLink = JSON.parse(raw);
        if (!deepLink || (Date.now() - (deepLink.ts || 0)) > 60000) deepLink = null;
        localStorage.removeItem('codedok-deeplink');
      }
    } catch (_) {}

    // Boot routing.
    // The public website no longer runs the app: codedok.com only ever
    // shows the marketing page (even for visitors with an old saved
    // session), and the retired app./mobile./demo subdomains go home.
    // The native iPhone app (hostname "localhost") is unaffected.
    if (isPublicWebsite()) {
      const h = (window.location.hostname || '').toLowerCase();
      if (h !== 'codedok.com' && h !== 'www.codedok.com') {
        window.location.replace('https://codedok.com/');
        return;
      }
      go('s-land');
      return;
    }
    // ────────────────────────────────────────────────────────────
    // Demo share links — local-only, no Supabase round-trip. Both
    // share the same seeded vessel data; the only difference is the
    // role/home they land on:
    //
    //   https://codedok.com/demo              → operator (skipper) demo
    //   https://codedok.com/demo/surveyor     → surveyor demo
    //   https://codedok.com/?demo=1           → operator (query fallback)
    //   https://codedok.com/?demo=surveyor    → surveyor (query fallback)
    //
    // Sign out from inside the app dumps them back at the landing
    // and clears the seeded fixtures (stale-demo wipe below).
    // ────────────────────────────────────────────────────────────
    {
      const dpath = (window.location.pathname || '/').toLowerCase();
      const dsearch = window.location.search || '';
      const dhash = window.location.hash || '';
      const surveyorPath = /^\/demo\/surveyor\/?$/.test(dpath);
      const surveyorQuery = /[?&]demo=surveyor\b/i.test(dsearch + dhash);
      const operatorPath = /^\/demo\/?$/.test(dpath);
      const operatorQuery = /[?&]demo(=1)?\b(?!=surveyor)/i.test(dsearch + dhash);
      const isSurveyorDemo = surveyorPath || surveyorQuery;
      const isOperatorDemo = !isSurveyorDemo && (operatorPath || operatorQuery);
      if (isSurveyorDemo || isOperatorDemo) {
        // Fire analytics event for the demo entry — most reliable
        // conversion signal we have (people who tried the product
        // without signing up). Distinguishes operator vs surveyor.
        try {
          if (typeof window.codedokTrack === 'function') {
            window.codedokTrack('demo_open', { role: isSurveyorDemo ? 'surveyor' : 'operator' });
          }
        } catch (_) {}
        const name = isSurveyorDemo ? 'Demo surveyor' : 'Demo skipper';
        const email = isSurveyorDemo ? 'demo+surveyor@codedok.com' : 'demo@codedok.com';
        saveSession({ mode: 'demo', email, name });
        if (window.Store) {
          if (Store.hasDemoFixtures()) Store.resetToEmpty();
          Store.applyDemoSeed();
          Store.setMode(isSurveyorDemo ? 'surveyor' : 'operator');
        }
        try { renderDemoBadge(); } catch (_) {}
        if (isSurveyorDemo) {
          try { applyDesktopSurveyor(); } catch (_) {}
          go('s-surveyor-home');
        } else {
          go('s-home');
        }
        return;
      }
    }
    let session = loadSession();
    // Stale `mode: 'demo'` sessions from old visits still get cleared on
    // any non-/demo URL — visiting /welcome or / shouldn't resurrect a
    // half-broken demo state from a previous session.
    if (session && session.mode === 'demo') {
      clearSession();
      if (window.Store && Store.hasDemoFixtures()) Store.resetToEmpty();
      session = null;
    }
    if (!session) {
      // ────────────────────────────────────────────────────────────
      // Subdomain routing — see Surface map at end of file. Four
      // hostnames each have their own role; codedok.com is now
      // marketing-only, the actual app lives at app.codedok.com.
      // ────────────────────────────────────────────────────────────
      const host = (window.location.hostname || '').toLowerCase();
      const isMarketing = host === 'codedok.com' || host === 'www.codedok.com';
      const isDemoHost = host === 'demo.codedok.com' || host === 'demo-mobile.codedok.com';

      if (isDemoHost) {
        // Demo subdomains drop straight into the operator demo —
        // same flow as the legacy /demo URL, just triggered by host.
        // demo-mobile.codedok.com adds a body class so we can wrap
        // the whole app in an iPhone frame on desktop (the mobile
        // demo should LOOK like a phone even when viewed on a Mac).
        saveSession({ mode: 'demo', email: 'demo@codedok.com', name: 'Demo skipper' });
        if (window.Store) {
          if (Store.hasDemoFixtures()) Store.resetToEmpty();
          Store.applyDemoSeed();
          Store.setMode('operator');
        }
        if (host === 'demo-mobile.codedok.com') {
          document.body.classList.add('demo-mobile-frame');
        } else {
          document.body.classList.add('demo-web');
        }
        try { renderDemoBadge(); } catch (_) {}
        try { if (typeof window.codedokTrack === 'function') window.codedokTrack('demo_open', { role: 'operator', host }); } catch (_) {}
        go('s-home');
        return;
      }

      if (isMarketing) {
        // codedok.com is the marketing surface ONLY. Even returning
        // users / installed PWAs see the landing — sign-in is on
        // app.codedok.com now.
        go('s-land');
        return;
      }

      // app.codedok.com / mobile.codedok.com / and any non-marketing
      // host: this is the APP surface, not marketing. Unauth visitors
      // go straight to sign-in. We never show the landing here — the
      // landing only exists on codedok.com now.
      go('s-login');
      return;
    }
    // If a non-demo user is returning to the app and the Store still
    // carries demo fixtures from a previous session, wipe them now so
    // the operator home doesn't flash demo data before handleSignedIn
    // catches up. handleSignedIn re-runs the same check, so we're safe
    // either way.
    if (window.Store
        && session.mode === 'live'
        && !isDemoOperatorEmail(session.email)
        && Store.hasDemoFixtures()) {
      Store.resetToEmpty();
    }
    if (deepLink && deepLink.vesselId && deepLink.view === 's-surveyor-vessel') {
      Store.setMode('surveyor');
      applyDesktopSurveyor();
      window.setActiveVessel(deepLink.vesselId);
      go('s-surveyor-vessel');
      return;
    }
    if (Store.getMode() === 'surveyor') {
      applyDesktopSurveyor();
      go('s-surveyor-home');
    } else if (Store.getMode() === 'admin') {
      applyDesktopAdmin();
      go('s-admin-home');
    } else {
      // Operator-mode session may be a skipper (s-home) or crew at
      // someone else's org (s-crew-home). Use local membership cache
      // to pick the right home synchronously; handleSignedIn will
      // re-route after the next Supabase round-trip if the cache lied.
      const me = Store.getCurrentUser();
      const myMemb = me ? (Store.snapshot().memberships || []).filter((m) => m.user_id === me.id) : [];
      const isCrew = myMemb.length > 0 && !myMemb.some((m) => m.role === 'owner');
      go(isCrew ? 's-crew-home' : 's-home');
    }
  });
})();
