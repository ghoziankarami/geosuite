function escapeHtml(s) {
  if (s === null || s === undefined) return '';
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}

function csvSafeCell(v) {
  if (v === null || v === undefined) return '';
  let s = String(v);
  // Formula-injection guard. A leading = + - @ (or tab/CR) is executed as a formula by
  // Excel/Sheets. BUT a plain finite number (e.g. -31.2, +5, 1.2e-3) is NOT a formula —
  // prefixing it corrupts numeric data (negative elevations, etc). Only guard non-numbers.
  const isPlainNumber = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(s);
  if (!isPlainNumber && /^[=+\-@\t\r]/.test(s)) s = "'" + s; // formula-injection guard
  if (/[",\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';  // RFC4180 quoting
  return s;
}

// RFC4180 CSV header quoting without prefixing '='/'+'; preserves exact column names on roundtrip.
function csvHeaderCell(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

function fmtNum(v, sig) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  const digits = sig || 4;
  const a = Math.abs(n);
  // Deliberately NOT routed through fmtNum again - this is the base case.
  if (a >= 1e7 || a < 1e-4) return n.toExponential(3);
  const decimals = Math.max(0, Math.min(10, digits - 1 - Math.floor(Math.log10(a))));
  return n.toFixed(decimals).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

// The desktop shell owns the bridge. Cross-origin web embeds have no access.
function orebitFileApi() {
  try {
    const api = window.pywebview?.api || window.parent?.pywebview?.api;
    return typeof api?.save_file === 'function' ? api : null;
  } catch { return null; }
}

async function orebitSaveFile(filename, content, mime) {
  filename = filename || 'download.txt';
  let b64 = null, raw = null;
  if (typeof content === 'string' && content.startsWith('data:')) {
    const comma = content.indexOf(',');
    const meta = comma >= 0 ? content.slice(0, comma) : '';
    const payload = comma >= 0 ? content.slice(comma + 1) : content;
    if (/;base64/i.test(meta)) { b64 = payload; }
    else { raw = decodeURIComponent(payload); }
    if (!mime) { const mm = meta.match(/^data:([^;,]+)/); if (mm) mime = mm[1]; }
  } else { raw = content; }
  try {
    const api = orebitFileApi();
    if (api) {
      const b64out = b64 || btoa(unescape(encodeURIComponent(raw == null ? '' : raw)));
      const res = await api.save_file(filename, b64out, mime || 'application/octet-stream');
      if (!res) return false;
      if (String(res).startsWith('ERROR:')) throw Error(res);
      if (typeof toast === 'function') toast(t('flow.savedPath').replace('{path}', () => res), 'good');
      return true;
    }
  } catch (e) {
    console.warn('[orebit] Desktop save failed', e);
    if (typeof toast === 'function') toast(t('flow.saveFailed'), 'bad');
    return false;
  }
  const blob = b64 != null
    ? (function(){ const bin = atob(b64); const arr = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return new Blob([arr], { type: mime || 'application/octet-stream' }); })()
    : new Blob([raw == null ? '' : raw], { type: mime || 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
  return true;
}

function downloadFile(filename, content, mime) {
  // OrebitHandoff.capture() runs an existing export and takes the file it
  // produces instead of saving it (module-to-module handoff, below).
  if (typeof window !== 'undefined' && typeof window.__orebitCaptureDownload === 'function') {
    window.__orebitCaptureDownload(filename, content, mime);
    return true;
  }
  const record = !window._orebitSkipRecord && window._recordExport;
  return orebitSaveFile(filename, content, mime).then(saved => {
    if (saved && typeof record === 'function') {
      try {
        record.call(window, 'FILE', 'Export: ' + filename, { filename, mime, content });
      } catch (e) { console.warn('recordExport', e); }
    }
    return saved;
  });
}

function _blobToB64(blob) {
  // Returns a FULL data: URL (e.g. data:application/zip;base64,UEsD...) so
  // orebitSaveFile parses the payload as base64. A bare base64 string would be
  // re-encoded (btoa) → double-encoded corrupt file.
  return new Promise(function (resolve, reject) {
    var fr = new FileReader();
    fr.onload = function () { resolve(String(fr.result)); };
    fr.onerror = reject;
    fr.readAsDataURL(blob);
  });
}

function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'name' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function dbPut(record, opts) {
  return OrebitProjectStore.put(record, opts);
}

async function dbGet(name) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(name);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function dbGetAll() {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbDelete(name) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(name);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

function ensurePlotly() {
  return window._plotlyReady;
}

// ---- Module-to-module handoff (web build and installed app) ----
// Core -> Assay -> Resource used to mean: export a CSV, find it in Downloads,
// open the next module, upload it. The three modules share one origin, so the
// file the existing export would have written is handed over through
// IndexedDB instead, and the next module feeds it into its own upload input --
// the same import path, report and checks as a manual upload, nothing new to
// trust. The Desktop EXEs use a short-lived file bridge through pywebview; the web
// build keeps using same-origin IndexedDB.
var OrebitHandoff = (function () {
  // The old desktop (one EXE per module) hands data over through the wrapper's file bridge. The single-origin
  // desktop (window.__OREBIT_RT__.single) keeps all three modules in one origin and uses the web's same-window path.
  var LEGACY_DESKTOP = typeof window !== 'undefined' && !!window.__OREBIT_RT__ && !window.__OREBIT_RT__.single;
  var DB = 'orebit-handoff', STORE = 'handoff', MAX_AGE_MS = 30 * 60 * 1000, DOMAIN_MAX = 8 * 1024 * 1024, SOURCE_MAX = 32 * 1024 * 1024;
  // S8: an accepted geological-domain solid rides with the CSV. Core supplies it through
  // window.__orebitDomainHandoff; Assay forwards what it received. Receivers treat it as data to check.
  var received = null, boundDataset = null, boundSample = false, pendingDomain = null, receivedContexts = [], pendingSource = null;
  var pendingCheckpointReturn = null, returnedCheckpointReturn = null;
  var domainJob=0, domainValidation=Promise.resolve();
  var SAMPLE_STORE='orebit.sample.handoff';
  function sampleStored(){
    try{
      if(sessionStorage.getItem(SAMPLE_STORE)==='1')return true;
      var raw=localStorage.getItem(SAMPLE_STORE); if(!raw)return false;
      var stamp=JSON.parse(raw)&&JSON.parse(raw).t;
      return typeof stamp==='number'&&(Date.now()-stamp)<600000;
    }catch(e){return false;}
  }
  function clearSample(){
    try{sessionStorage.removeItem(SAMPLE_STORE);localStorage.removeItem(SAMPLE_STORE);}catch(e){}
    window.__orebitSampleHandoff=false;
  }
  // The rail Check mark and the Resource handoff notice both read this flag, so it
  // must reflect the dataset that is actually active. A sample handoff sets it; any
  // own-data activation clears it (storage included) so an upload never keeps the
  // sample's Check or its duplicate notice. A plain sample boot is left untouched.
  function markSampleHandoff() { window.__orebitSampleHandoff = true; }
  function activeIsSample() { return typeof window.__isSampleData === 'function' && !!window.__isSampleData(); }
  // A Core entry point that changes the active data (open saved project, upload,
  // classify) recomputes STATE.usingSample; it calls this so the sample marker
  // follows that decision instead of a stale sample stamp.
  function syncSampleMarker(isSample){ if(isSample) markSampleHandoff(); else clearSample(); }
  if (typeof window !== 'undefined') {
    // A sample handoff carries &sample=1 and a short-lived localStorage token; both
    // survive the Core -> Assay -> Resource chain and any new tab. Any manual file
    // pick or drop means own data, so the sample checked state must not persist.
    window.__orebitSampleHandoff = /[?&]sample=1(&|$)/.test(location.search) || sampleStored();
    document.addEventListener('change', function (e) {
      // The handoff import dispatches an untrusted change on its own file input;
      // only a real user choice means own data.
      if (!e.isTrusted) return;
      if (e.target && e.target.matches && e.target.matches('input[type=file]')) clearSample();
    }, true);
    document.addEventListener('drop', function (e) {
      var files=e.dataTransfer&&e.dataTransfer.files;
      if(files&&files.length)clearSample();
    }, true);
  }
  var awaitingHandoff = false;
  var handoffWindows = Object.create(null);
  var importSources = new WeakMap();
  function currentDomain() { return typeof DATA !== 'undefined' && DATA === boundDataset ? received : null; }
  // Attach geometry only after the normal import gate activates the exact CSV
  // delivered with it. Tokens remain private and cannot survive dataset switches.
  function bindTextImport(input, files) {
    if (pendingDomain && files.length === 1 && files[0].name === pendingDomain.name && files[0].text === pendingDomain.text)
      importSources.set(input, pendingDomain);
    return input;
  }
  function bindFileImport(input, file) {
    if (pendingDomain && file === pendingDomain.file) importSources.set(input, pendingDomain);
    return input;
  }
  function inheritImport(from, to) {
    var token = importSources.get(from);
    if (token) importSources.set(to, token);
    return to;
  }
  function activated(input, dataset, projectContexts, projectDomain) {
    var token = importSources.get(input), record = pendingDomain;
    window.OrebitShellBridge?.datasetActivated?.(!!record && token === record);
    domainJob++;domainValidation=Promise.resolve();
    received = null; boundDataset = null; boundSample = false; pendingDomain = null; receivedContexts = []; returnedCheckpointReturn=null;
    if (Array.isArray(projectContexts) && projectContexts.length) receivedContexts = projectContexts.slice();
    if (typeof OrebitRevision !== 'undefined') OrebitRevision.consume(record && token === record && record.rev != null ? record.rev : null);
    if (record && token === record) {
      boundDataset = dataset;
      boundSample = !!record.sample;
      if (record.sample) markSampleHandoff(); else clearSample();
      acceptDomain(record.domain,record);
      if (record.source) receivedContexts = [record.source];
      try { window.dispatchEvent(new CustomEvent('orebit-handoff-activated')); } catch (e) { /* ignore */ }
    } else if (projectDomain) {
      boundDataset = dataset;
      acceptDomain(JSON.stringify(projectDomain));
      clearSample();
      if (!awaitingHandoff && typeof window.OrebitQuickRun?.clear === 'function') window.OrebitQuickRun.clear();
    } else {
      // Own uploads (pick or drop) land here; the sample boot does too. Clear only
      // when the active dataset is no longer the sample, so an upload never keeps
      // the sample's Check mark or notice while a plain sample boot is left alone.
      if (!activeIsSample()) clearSample();
      if (!awaitingHandoff && typeof window.OrebitQuickRun?.clear === 'function') window.OrebitQuickRun.clear();
      showDomain();
      try { window.dispatchEvent(new CustomEvent('orebit-domain-handoff', {detail:null})); } catch (e) { /* ignore */ }
    }
    if(pendingCheckpointReturn){var queued=pendingCheckpointReturn;pendingCheckpointReturn=null;
      setTimeout(function(){receiveAssayCheckpointReturn(queued);},0);}
  }
  function sourcePayload(file, target) {
    if(file.source){
      return validateProjectHandoffContext(file.source,file.name,file.text,target==='Resource'?'Assay':'Core').then(function(){
        var text=JSON.stringify(file.source);
        if(new TextEncoder().encode(text).length>SOURCE_MAX)throw Error('HANDOFF_SOURCE_CONTEXT_TOO_LARGE');
        return text;
      });
    }
    if (target !== 'Assay' || typeof window.__orebitSourceHandoff !== 'function' ||
        !/^drillhole-clean(?:-cropped)?\.csv$/i.test(file.name) ||
        !/^# orebit-schema=v1 source=phase1-core/m.test(file.text)) return Promise.resolve(null);
    return Promise.resolve().then(function () { return window.__orebitSourceHandoff(file); }).then(function (context) {
      var text = context ? JSON.stringify(context) : null;
      if (text && text.length > SOURCE_MAX) throw Error('HANDOFF_SOURCE_CONTEXT_TOO_LARGE');
      return text;
    });
  }
  function domainPayload(file) {
    var provide = typeof window.__orebitDomainHandoff === 'function' ? window.__orebitDomainHandoff : currentDomain;
    var mine=domainJob,coreRevision=window.OrebitCoreDomain?.sourceRevision();
    return domainValidation.then(() => provide(file)).then(async function (p) {
      if(p&&window.__orebitDomainReviewText)p=Object.assign({},p,{estimationReviewText:window.__orebitDomainReviewText});
      if(mine!==domainJob||coreRevision!==window.OrebitCoreDomain?.sourceRevision())throw Error('HANDOFF_SOURCE_CHANGED');
      var text = p ? JSON.stringify(p) : null;
      if(text&&text.length>DOMAIN_MAX)throw Error('HANDOFF_DOMAIN_TOO_LARGE');
      if(p?.handoff?.readiness==='validated'){
        var verified=await reviewedGeologicalSnapshot(p);
        if(mine!==domainJob||coreRevision!==window.OrebitCoreDomain?.sourceRevision())throw Error('HANDOFF_SOURCE_CHANGED');
        if(!verified){p=JSON.parse(text);p.handoff={...p.handoff,readiness:'stale',volume:null};return JSON.stringify(p);}
      }
      return text;
    });
  }
  function acceptDomain(text, sourceFile) {
    var mine=++domainJob,dataset=boundDataset;
    received = null;
    if (typeof text !== 'string' || text.length > DOMAIN_MAX) return;
    var p;
    try { p = JSON.parse(text); if (!p || p.schemaVersion !== 1 || !Array.isArray(p.domains))return; } catch (e) { return; }
    showDomain();
    domainValidation=Promise.resolve().then(async function(){
      var membership=p.intervalMembership;
      if (/^drillhole-clean\.csv$/i.test(sourceFile?.name || '') && membership?.sourceExportRevision) {
        // The normal Assay owner orders/renames columns. Retain the incoming
        // CSV binding, then bind this verified packet to that activated view.
        var body=JSON.parse(JSON.stringify(membership));delete body.revision;
        var original=parseResultToColsRows(parseDrillholeCSV(sourceFile.text,{delimiter:'comma',decimal:'dot'}));
        if (membership.revision!==await _opcSha256(body) ||
            membership.sourceExportRevision!==await _opcSha256(sourceFile.text) ||
            membership.sourceRevision!==await _opcAssayDataRevision(original)) throw Error('ESTIMATION_MEMBERSHIP_SOURCE_MISMATCH');
        membership.sourceRevision=await _opcAssayDataRevision(dataset);
        delete membership.revision;membership.revision=await _opcSha256(membership);
      }
      var verified=p.handoff?.readiness==='validated'?await reviewedGeologicalSnapshot(p):null;
      if(mine!==domainJob||dataset!==boundDataset)return;
      if(!verified&&p.handoff?.readiness==='validated')p.handoff={...p.handoff,readiness:'stale',volume:null};
      received=verified||_opcFreezeGeologicalSnapshot(p);showDomain();
      try{window.dispatchEvent(new CustomEvent('orebit-domain-handoff',{detail:received}));}catch(e){/* ignore */}
    }).catch(function(){
      if(mine!==domainJob||dataset!==boundDataset)return;
      p.handoff={...p.handoff,readiness:'stale',volume:null};received=_opcFreezeGeologicalSnapshot(p);showDomain();
      try{window.dispatchEvent(new CustomEvent('orebit-domain-handoff',{detail:received}));}catch(e){/* ignore */}
    });
  }
  // Receiver notice: what arrived and its readiness when Core sent it. Imported names are escaped.
  function showDomain() {
    var box = document.getElementById('domainHandoffNote');
    if (!box) return;
    box.hidden = !received;
    if (!received) { box.innerHTML = ''; return; }
    var esc = function (v) { return String(v).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); };
    var h = received.handoff || {}, state = ['validated', 'stale', 'invalid'].indexOf(h.readiness) >= 0 ? h.readiness : 'invalid';
    var codes = received.domains.map(function (d) { return esc(d.code); }).join(', ');
    if (received.estimationReviewText) codes += ' · ' + esc(received.estimationReviewText);
    var vol = state === 'validated' && Number.isFinite(h.volume) ? ' · ' + Math.round(h.volume).toLocaleString('en-US') + ' m³' : '';
    var isResource = !!document.getElementById('blockModelContent');
    var applied = isResource && state === 'validated' && window.__resourceBlockSupport && window.__resourceBlockSupport.received === received;
    var note = applied ? 'dom.handoff.noteApplied' : 'dom.handoff.note';
    box.dataset.readiness = state;
    box.innerHTML = '<strong data-i18n="dom.handoff.title">Geological domain from Core</strong> '
      + '<span class="domain-handoff-codes">' + codes + vol + '</span> · '
      + '<span data-i18n="dom.handoff.' + state + '"></span>'
      + '<p data-i18n="' + note + '"></p>';
    if (typeof translateTree === 'function') translateTree(box);
  }
  function available() {
    try { return !!window.__OREBIT_RT__ || typeof indexedDB !== 'undefined'; } catch (e) { return false; }
  }
  function db() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function (e) { var d = e.target.result; if (!d.objectStoreNames.contains(STORE)) d.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function put(target, rec) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(rec, target);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  function take(target) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(STORE, 'readwrite'), st = tx.objectStore(STORE), got = null;
        var g = st.get(target);
        g.onsuccess = function () { got = g.result || null; st.delete(target); };
        tx.oncomplete = function () { resolve(got && (Date.now() - got.ts) < MAX_AGE_MS ? got : null); };
        tx.onerror = function () { reject(tx.error); };
      });
    });
  }
  // Journey workspace: the last state of a module the user stepped away from in this window, so a return with
  // the same input can restore its decisions instead of starting again from the forwarded CSV.
  var WORKSPACE_MAX_AGE_MS = 12 * 60 * 60 * 1000;
  function workspaceSave(module, key, bundle) {
    if (!/^(Assay|Resource)$/.test(module) || typeof key !== 'string' || !bundle) return Promise.resolve(false);
    return put('Workspace:' + module, { key: key, bundle: bundle, ts: Date.now() }).then(function () { return true; });
  }
  function workspaceLoad(module, key) {
    return db().then(function (d) {
      return new Promise(function (resolve, reject) {
        var tx = d.transaction(STORE, 'readonly'), g = tx.objectStore(STORE).get('Workspace:' + module);
        g.onsuccess = function () { var r = g.result || null; resolve(r && r.key === key && Date.now() - r.ts < WORKSPACE_MAX_AGE_MS ? r.bundle : null); };
        g.onerror = function () { reject(g.error); };
      });
    });
  }
  // Give the page a chance to record its workspace before this window navigates to another module.
  function beforeLeave() {
    try {
      return Promise.resolve(typeof window.__orebitBeforeLeave === 'function' ? window.__orebitBeforeLeave() : null)
        .catch(function (error) { console.warn('[journey workspace]', error); });
    } catch (error) { console.warn('[journey workspace]', error); return Promise.resolve(); }
  }
  // Run an export function and capture the file it would have downloaded.
  function capture(exportFn) {
    var got = null;
    window.__orebitCaptureDownload = function (name, content) { if (!got) got = { name: name, text: String(content) }; };
    try { exportFn(); } finally { window.__orebitCaptureDownload = null; }
    return got;
  }
  // target: 'Assay' | 'Resource'. Web opens the next page; Desktop stores
  // a short-lived CSV and opens the sibling EXE if it is installed.
  function sourceStateKey(){
    if(typeof DATA!=='undefined')return JSON.stringify({
      columns:DATA.cols||DATA.columns,
      rows:DATA.rows,
      units:DATA.units||{},
      treatmentDecisions:typeof window._treatmentDecisions==='object'?window._treatmentDecisions:null,
      estimationSpec:window.OrebitAssayWorkflow?.serialise?.()?.estimationSpec||null,
      domain:received?.handoff||null
    });
    if(typeof STATE!=='undefined')return JSON.stringify([
      STATE.collar,STATE.survey,STATE.assay,STATE.geology,STATE.units,STATE.crs,
      window.OrebitCoreScope?.record(),
      window.OrebitCoreDomain?.sourceRevision?.(),
      window.OrebitCoreDomain?.interpretationRevision?.(),
      STATE.bdlMode,
      !!window._coreUseProvidedXYZ
    ]);
    return null;
  }
  function send(target, exportFn, quiet) {
    // UX-REV-1: remember how this handoff was made so a downstream tab can ask for a refresh.
    if (typeof OrebitRevision !== 'undefined') OrebitRevision.register(target, function () { return send(target, exportFn, true); });
    // A single-origin desktop window cannot open a second window for the next module: continue in this one.
    if (window.__OREBIT_RT__ && window.__OREBIT_RT__.single && !quiet) return sendFile(target, capture(exportFn), null, false);
    return sendFile(target, capture(exportFn), quiet ? null : undefined, quiet);
  }
  // UX-QUICK-1: the same handoff, continued in this window instead of a new tab.
  function sendSameWindow(target, exportFn, panel) {
    if (typeof OrebitRevision !== 'undefined') OrebitRevision.register(target, function () { return send(target, exportFn, true); });
    return sendFile(target, capture(exportFn), null, false, panel);
  }
  function sendCoreProject(project, openedWindow, panel) {
    if (!project || project.sourcePhase !== 'Core' || !openedWindow || (panel != null && ![2, 14].includes(panel))) return Promise.reject(Error('CORE_PROJECT_HANDOFF_INVALID'));
    return Promise.resolve().then(function () { return validateProjectCapsule(project); }).then(function () {
      var text=JSON.stringify(project);
      if(new TextEncoder().encode(text).length>SOURCE_MAX)throw Error('CORE_PROJECT_HANDOFF_TOO_LARGE');
      var bytes=new Uint8Array(24);window.crypto.getRandomValues(bytes);
      var token='core-'+Array.from(bytes,function(b){return b.toString(16).padStart(2,'0');}).join('');
      return put('CoreProject:'+token,{schema:'orebit-core-project-handoff',project:project,ts:Date.now()}).then(function(){
        return openedWindow===window?beforeLeave():null;
      }).then(function(){
        openedWindow.location.href='Core.html?coreHandoff='+encodeURIComponent(token)+(panel?'&journeyStage='+encodeURIComponent(panel):'');
        return true;
      });
    }).catch(function(error){if(openedWindow!==window)try{openedWindow.close();}catch(e){/* closed popup */}throw error;});
  }
  function takeCoreProject() {
    var token=new URLSearchParams(location.search).get('coreHandoff');
    if(!token)return Promise.resolve(null);
    try{history.replaceState(null,'',location.pathname);}catch(e){/* keep the token private from the address bar */}
    if(!/^core-[a-z0-9-]{8,80}$/.test(token))return Promise.reject(Error('CORE_PROJECT_HANDOFF_INVALID'));
    return take('CoreProject:'+token).then(function(record){
      if(!record||record.schema!=='orebit-core-project-handoff'||record.project?.sourcePhase!=='Core')throw Error('CORE_PROJECT_HANDOFF_MISSING');
      return validateProjectCapsule(record.project).then(function(){return record.project;});
    });
  }
  function sendProjectSameWindow(target, project, panel) {
    if (LEGACY_DESKTOP || target !== 'Assay' || ![3, 7, 11].includes(panel) || !project || project.sourcePhase !== 'Assay') return Promise.resolve(false);
    return validateProjectCapsule(project).then(function () {
      var text = JSON.stringify(project);
      if (new TextEncoder().encode(text).length > SOURCE_MAX) throw Error('PROJECT_STAGE_HANDOFF_TOO_LARGE');
      var bytes = new Uint8Array(24); window.crypto.getRandomValues(bytes);
      var token = 'stage-' + Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
      return put('ProjectStage:' + token, { schema: 'orebit-project-stage-handoff', target: target, panel: panel, project: project, ts: Date.now() }).then(beforeLeave).then(function () {
        window.location.href = target + '.html?projectHandoff=' + encodeURIComponent(token);
        return true;
      });
    });
  }
  function takeProjectSameWindow(target) {
    var token = new URLSearchParams(location.search).get('projectHandoff');
    if (!token) return Promise.resolve(null);
    try { history.replaceState(null, '', location.pathname); } catch (e) { /* keep the token private from the address bar */ }
    if (!/^stage-[a-f0-9]{48}$/.test(token)) return Promise.reject(Error('PROJECT_STAGE_HANDOFF_INVALID'));
    return take('ProjectStage:' + token).then(function (record) {
      if (!record || target !== 'Assay' || record.schema !== 'orebit-project-stage-handoff' || record.target !== target || ![3, 7, 11].includes(record.panel) || !record.project || record.project.sourcePhase !== 'Assay') throw Error('PROJECT_STAGE_HANDOFF_INVALID');
      return validateProjectCapsule(record.project).then(function () { return { project: record.project, panel: record.panel }; });
    });
  }
  function sendFile(target,file,openedWindow,quiet,panel) {
    if(!['Assay','Resource'].includes(target)||!file||typeof file.name!=='string'||typeof file.text!=='string'||!file.name||!file.text)return Promise.resolve(false);
    var job=domainJob,key=sourceStateKey();
    function current(){if(job!==domainJob||sourceStateKey()!==key||typeof file.isCurrent==='function'&&!file.isCurrent())throw Error('HANDOFF_SOURCE_CHANGED');}

    if (LEGACY_DESKTOP) {
      var api = window.pywebview && window.pywebview.api;
      if (!api || typeof api.send_handoff !== 'function') {
        downloadFile(file.name, file.text, 'text/csv');
        if (typeof toast === 'function') toast('Desktop bridge unavailable; CSV exported for manual import.', 'bad');
        return Promise.resolve(false);
      }
      return Promise.all([domainPayload(file), sourcePayload(file, target)]).then(function (payloads) {
        current();
        var domain = payloads[0], source = payloads[1];
        if (source) return api.send_handoff(target, file.name, file.text, domain, source);
        return domain ? api.send_handoff(target, file.name, file.text, domain) : api.send_handoff(target, file.name, file.text);
      }).then(function (result) {
        if (!result || !result.ok) {
          if (typeof toast === 'function') toast('Handoff failed: ' + (result && result.error || 'unknown error'), 'bad');
          return false;
        }
        if (!result.launched && typeof toast === 'function')
          toast('Handoff ready. Open Orebit-' + target + '.exe within 30 minutes to import.', 'good');
        return true;
      }).catch(function (err) {
        if (typeof toast === 'function') toast('Handoff failed: ' + (err && err.message || err), 'bad');
        return false;
      });
    }
    var w = openedWindow === undefined ? null : openedWindow;
    if(openedWindow === undefined && !quiet)try { w = window.open('', '_blank'); } catch (e) { w = null; }
    var sampleSource = !!((typeof window.__isSampleData === 'function' && window.__isSampleData()) || boundSample || window.__orebitSampleHandoff);
    if (sampleSource) { try{sessionStorage.setItem(SAMPLE_STORE,'1');}catch(e){} }
    var activeMode = (typeof window.OrebitJourney === 'object' && typeof window.OrebitJourney.mode === 'function')
      ? window.OrebitJourney.mode()
      : (function(){ try { return localStorage.getItem('orebit.journeyMode.v1') === 'detailed' ? 'detailed' : 'quick'; } catch (e) { return 'quick'; } })();
    var quickPending = !!(window.OrebitQuickRun && typeof window.OrebitQuickRun.pending === 'function' && window.OrebitQuickRun.pending());
    var explicitDetailedHandoff = activeMode === 'detailed' && target === 'Resource' && !quickPending && !panel;
    var effPanel = panel || (explicitDetailedHandoff ? 1 : 0);
    var url = target + '.html?handoff=1' + (sampleSource ? '&sample=1' : '') + (activeMode === 'detailed' && !quickPending ? '&mode=detailed' : '') + (explicitDetailedHandoff ? '&noAutoCompute=1' : '') + (effPanel ? '&journeyStage=' + encodeURIComponent(effPanel) : '');
    return Promise.all([domainPayload(file), sourcePayload(file, target)]).then(function (payloads) {
      current();
      var rev = typeof OrebitRevision !== 'undefined' ? OrebitRevision.touch() : null;
      return put(target, { name: file.name, text: file.text, domain: payloads[0], source: payloads[1], rev: rev, ts: Date.now(),
        sample: sampleSource });
    }).then(function () {
      if (quiet) return true; // refresh for an already-open tab: store only, never navigate
      if (w) { handoffWindows[target] = w; w.location.href = url; return true; }
      return beforeLeave().then(function () { window.location.href = url; return true; });
    }, function (err) {
      if (w) try { w.close(); } catch (e) { /* ignore */ }
      if (typeof toast === 'function') toast('Could not hand the data over (' + (err && err.message || err) + '). Use the CSV export instead.', 'bad');
      return false;
    });
  }
  function sendEDAReference(reference) {
    return Promise.resolve().then(function () { return validateAssayEDAReference(reference); }).then(function () {
      var outgoing = reference, text = JSON.stringify(outgoing);
      if (new TextEncoder().encode(text).length > 4 * 1024 * 1024) {
        return compactAssayEDAReference(reference, 50).then(function (compact) {
          outgoing = compact; text = JSON.stringify(outgoing);
          if (new TextEncoder().encode(text).length > 4 * 1024 * 1024) throw Error('EDA_REFERENCE_TOO_LARGE');
          return transmitEDAReference(outgoing, text);
        });
      }
      return transmitEDAReference(outgoing, text);
    });
  }
  function sendAssayCheckpointReturn(packet) {
    return Promise.resolve().then(function () { return validateAssayCheckpointReturn(packet); }).then(function () {
      var text = JSON.stringify(packet);
      if (new TextEncoder().encode(text).length > DOMAIN_MAX) throw Error('ASSAY_CHECKPOINT_RETURN_TOO_LARGE');
      if (LEGACY_DESKTOP) {
        var api = window.pywebview && window.pywebview.api;
        if (!api || typeof api.send_assay_checkpoint_return !== 'function') throw Error('ASSAY_CHECKPOINT_RETURN_BRIDGE_UNAVAILABLE');
        return api.send_assay_checkpoint_return(text).then(function (result) {
          return result && result.ok ? {ok:true,status:'pending'} : {ok:false,error:result && result.error};
        });
      }
      var assay = handoffWindows.Assay;
      if (!assay || assay.closed) {
        downloadFile('Orebit-Assay-checkpoint-return.json', JSON.stringify(packet, null, 2), 'application/json');
        return {ok:false,error:'ASSAY_CHECKPOINT_RETURN_TAB_UNAVAILABLE',recovery:'download'};
      }
      var requestId = 'assay-return-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      return new Promise(function (resolve) {
        var done=false, timer=setTimeout(function(){finish({ok:false,error:'ASSAY_CHECKPOINT_RETURN_ACK_TIMEOUT'});},8000);
        function finish(result){if(done)return;done=true;clearTimeout(timer);window.removeEventListener('message',onAck);resolve(result);}
        function onAck(event){if(event.origin!==location.origin||event.data?.type!=='orebit-assay-checkpoint-return-ack'||event.data.requestId!==requestId)return;finish(event.data);}
        window.addEventListener('message',onAck);
        try { assay.postMessage({type:'orebit-assay-checkpoint-return',requestId,packet},location.origin); }
        catch(error){finish({ok:false,error:'ASSAY_CHECKPOINT_RETURN_POST_FAILED'});}
      }).then(function(result){
        if(!result.ok){downloadFile('Orebit-Assay-checkpoint-return.json',JSON.stringify(packet,null,2),'application/json');result.recovery='download';}
        return result;
      });
    });
  }
  function receiveDesktopAssayCheckpointReturn() {
    if (!LEGACY_DESKTOP) return;
    var tries=0,timer=setInterval(function(){
      var api=window.pywebview&&window.pywebview.api;
      if(api&&typeof api.take_assay_checkpoint_return==='function'){
        clearInterval(timer);
        api.take_assay_checkpoint_return().then(function(text){
          if(!text)return;
          var packet=typeof text==='string'?JSON.parse(text):text;
          return receiveAssayCheckpointReturn(packet);
        }).catch(function(error){console.warn('[Assay checkpoint return]',error);});
      } else if(++tries>=50) clearInterval(timer);
    },200);
  }
  function receiveAssayCheckpointReturn(packet) {
    if(typeof DATA==='undefined'||!DATA?.rows?.length||!receivedContexts.length){
      pendingCheckpointReturn=packet;
      window.OrebitAssayWorkflow?.setCheckpointReturnStatus({status:'pending'});
      return Promise.resolve({ok:true,status:'pending'});
    }
    return window.OrebitAssayWorkflow.receiveCheckpointReturn(packet);
  }
  function recordAssayCheckpointReturn(packet){returnedCheckpointReturn=packet?JSON.parse(JSON.stringify(packet)):null;return returnedCheckpointReturn;}
  function restoreAssayCheckpointReturn(packet){return receiveAssayCheckpointReturn(packet);}
  function importAssayCheckpointReturnFile(file) {
    if(!file||file.size>DOMAIN_MAX)return Promise.reject(Error('ASSAY_CHECKPOINT_RETURN_TOO_LARGE'));
    return file.text().then(function(text){
      if(new TextEncoder().encode(text).length>DOMAIN_MAX)throw Error('ASSAY_CHECKPOINT_RETURN_TOO_LARGE');
      return receiveAssayCheckpointReturn(JSON.parse(text));
    });
  }
  if(typeof window!=='undefined'&&typeof window.addEventListener==='function'){
    window.addEventListener('message',async function(event){
      if(event.origin!==location.origin||event.data?.type!=='orebit-assay-checkpoint-return')return;
      var result;
      try { result=await receiveAssayCheckpointReturn(event.data.packet); }
      catch(error){result={ok:false,error:error.code||error.message||'ASSAY_CHECKPOINT_RETURN_REJECTED'};}
      try { event.source?.postMessage({type:'orebit-assay-checkpoint-return-ack',requestId:event.data.requestId,...result},event.origin); } catch(error){/* closed target */}
    });
    window.addEventListener('load',receiveDesktopAssayCheckpointReturn,{once:true});
  }
  function transmitEDAReference(reference, text) {
      if (LEGACY_DESKTOP) {
        var api = window.pywebview && window.pywebview.api;
        if (!api || typeof api.send_eda_reference !== 'function') throw Error('EDA_REFERENCE_DESKTOP_BRIDGE_UNAVAILABLE');
        return api.send_eda_reference(text).then(function (result) {
          return result && result.ok ? {ok:true,status:reference.proposal.summaryOnly?'summary-only':'pending'} : {ok:false,error:result && result.error};
        });
      }
      var opener = window.opener;
      if (!opener || opener.closed) {
        downloadFile('Orebit-Assay-EDA-reference.json', JSON.stringify(reference, null, 2), 'application/json');
        return {ok:false,error:'EDA_REFERENCE_OPENER_UNAVAILABLE',recovery:'download',status:reference.proposal.summaryOnly?'summary-only':null};
      }
      var requestId = 'eda-' + Date.now() + '-' + Math.random().toString(36).slice(2);
      return new Promise(function (resolve) {
        var done = false;
        var timer = setTimeout(function () { finish({ok:false,error:'EDA_REFERENCE_ACK_TIMEOUT'}); }, 8000);
        function finish(result) {
          if (done) return; done = true; clearTimeout(timer);
          window.removeEventListener('message', onAck); resolve(result);
        }
        function onAck(event) {
          if (event.origin !== location.origin || event.data?.type !== 'orebit-assay-eda-reference-ack' || event.data.requestId !== requestId) return;
          finish(event.data);
        }
        window.addEventListener('message', onAck);
        try { opener.postMessage({type:'orebit-assay-eda-reference',requestId,reference}, location.origin); }
        catch (error) { finish({ok:false,error:'EDA_REFERENCE_POST_FAILED'}); }
      }).then(function (result) {
        if (!result.ok) {
          downloadFile('Orebit-Assay-EDA-reference.json', JSON.stringify(reference, null, 2), 'application/json');
          result.recovery = 'download';
        }
        return result;
      });
  }
  function receiveDesktopAssayReference() {
    if (!LEGACY_DESKTOP) return;
    var tries = 0, timer = setInterval(function () {
      var api = window.pywebview && window.pywebview.api;
      if (api && typeof api.take_eda_reference === 'function') {
        clearInterval(timer);
        api.take_eda_reference().then(function (text) {
          if (!text) return;
          var reference = typeof text === 'string' ? JSON.parse(text) : text;
          return window.OrebitCoreEDAReference.receive(reference);
        }).catch(function (error) { console.warn('[Core EDA reference]', error); });
      } else if (++tries >= 50) clearInterval(timer);
    }, 200);
  }
  function stageRecord(rec, source, navigate) {
    var input = document.getElementById('fileInput');
    if (!input || typeof DataTransfer === 'undefined') return false;
    var dt = new DataTransfer();
    var file = new File([rec.text], rec.name, { type: 'text/csv' });
    pendingSource = source;
    pendingDomain = {name:rec.name,text:rec.text,domain:rec.domain,file:file,source:source,rev:rec.rev,sample:!!rec.sample};
    dt.items.add(file);
    input.files = dt.files;
    window.__orebitHandoffRefresh = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
    if (navigate && typeof showTab === 'function') { try { showTab(2); } catch (e) { /* ignore */ } }
    return true;
  }
  function importRecord(rec,target) {
    if (!rec) return Promise.resolve(false);
    var verifiedSource = Promise.resolve(null);
    if (rec.source) {
      verifiedSource = Promise.resolve().then(function () {
        var context = typeof rec.source === 'string' ? JSON.parse(rec.source) : rec.source;
        if (typeof validateProjectHandoffContext !== 'function') throw Error('PROJECT_CONTEXT_VALIDATOR_UNAVAILABLE');
        return validateProjectHandoffContext(context,rec.name,rec.text,target==='Resource'?'Assay':'Core');
      }).catch(function (error) { console.warn('[handoff] source context rejected; importing CSV without parent context', error); return null; });
    }
    return verifiedSource.then(function (source) { return stageRecord(rec, source, true); });
  }
  // Unified shell handoff: the shell already verified both frames are same-origin
  // and speak orebit-shell-v1, so the record is staged through the same import
  // gate without the IndexedDB token or an automatic tab change.
  function ingestRecord(rec) {
    if (!rec || typeof rec.text !== 'string' || !rec.text) return Promise.resolve(false);
    return Promise.resolve(true).then(function () { return stageRecord(rec, rec.source || null, false); });
  }
  // Web consumes the IndexedDB record only when explicitly opened by handoff.
  // Desktop checks its own short-lived record once after pywebview is ready.
  function receive(target, force) {
    if (LEGACY_DESKTOP) {
      if (target !== 'Assay' && target !== 'Resource') return;
      var started = false, tries = 0;
      var timer = setInterval(function () {
        var api = window.pywebview && window.pywebview.api;
        if (api && typeof api.take_handoff === 'function') {
          clearInterval(timer);
          if (started) return;
          started = true;
          api.take_handoff().then(function (rec) {
            if (rec) setTimeout(function () { importRecord(rec,target); }, 600);
          }).catch(function (e) { console.warn('[handoff]', e); });
        } else if (++tries >= 50) clearInterval(timer);
      }, 200);
      return;
    }
    if (!available() || (!force && !/[?&]handoff=1(&|$)/.test(location.search))) return;
    if (/[?&]noAutoCompute=1(&|$)/.test(location.search)) window.__resourceNoAutoCompute = true;
    awaitingHandoff = true;
    var go = function () {
      take(target).then(function (rec) {
        try { history.replaceState(null, '', location.pathname); } catch (e) { /* ignore */ }
        return importRecord(rec, target);
      }).then(function (ok) {
        awaitingHandoff = false;
        try { window.dispatchEvent(new CustomEvent('orebit-handoff-settled')); } catch (e) {}
        if (!ok && typeof window.OrebitQuickRun?.clear === 'function') window.OrebitQuickRun.clear();
      }).catch(function (e) {
        awaitingHandoff = false;
        try { window.dispatchEvent(new CustomEvent('orebit-handoff-settled')); } catch (e) {}
        if (typeof window.OrebitQuickRun?.clear === 'function') window.OrebitQuickRun.clear();
        console.warn('[handoff]', e);
      });
    };
    var delay = window.OrebitQuickRun && typeof window.OrebitQuickRun.pending === 'function' && window.OrebitQuickRun.pending() ? 0 : 600;
    if (force) go();
    else if (document.readyState === 'complete') setTimeout(go, delay);
    else window.addEventListener('load', function () { setTimeout(go, delay); });
  }
  return { available: available, isPending: function () { return !!awaitingHandoff; }, sourceStateKey: sourceStateKey, capture: capture, send: send, sendSameWindow: sendSameWindow, sendProjectSameWindow: sendProjectSameWindow, takeProjectSameWindow: takeProjectSameWindow, sendFile:sendFile, receive: receive, ingestRecord: ingestRecord,
    bindTextImport:bindTextImport, bindFileImport:bindFileImport, inheritImport:inheritImport, activated:activated,
    domainReady:function(){return domainValidation;}, domain: currentDomain, contexts: function () { return receivedContexts.slice(); }, showDomain: showDomain,
    fromSample:function(dataset){return !!dataset && dataset === boundDataset && boundSample;},
    boundFromSample:function(){return !!boundSample;},
    syncSampleMarker:syncSampleMarker,
    sendEDAReference: sendEDAReference, sendCoreProject:sendCoreProject, takeCoreProject:takeCoreProject, workspaceSave: workspaceSave, workspaceLoad: workspaceLoad, receiveDesktopAssayReference: receiveDesktopAssayReference,
    sendAssayCheckpointReturn:sendAssayCheckpointReturn, receiveDesktopAssayCheckpointReturn:receiveDesktopAssayCheckpointReturn,
    receiveAssayCheckpointReturn:receiveAssayCheckpointReturn, importAssayCheckpointReturnFile:importAssayCheckpointReturnFile,
    recordAssayCheckpointReturn:recordAssayCheckpointReturn, restoreAssayCheckpointReturn:restoreAssayCheckpointReturn,
    checkpointReturnRecord:function(){return returnedCheckpointReturn?JSON.parse(JSON.stringify(returnedCheckpointReturn)):null;},
    acceptReturnedDomain:async function(domain){
      if(typeof DATA==='undefined')return false;
      var dataset=DATA,mine=++domainJob,pending=reviewedGeologicalSnapshot(domain);
      domainValidation=pending.then(function(){},function(){});
      var verified=await pending;
      if(!verified||DATA!==dataset||mine!==domainJob)return false;
      boundDataset=DATA;received=verified;showDomain();
      try{window.dispatchEvent(new CustomEvent('orebit-domain-handoff',{detail:received}));}catch(e){/* ignore */}
      return true;
    } };
})();

var OrebitProjectStore = (function () {
  var knownVersions = new Map();
  function track(name, version) {
    if (typeof name === 'string' && name) knownVersions.set(name, Number.isInteger(version) ? version : 0);
  }
  function untrack(name) {
    if (typeof name === 'string' && name) knownVersions.delete(name);
  }
  function expected(name) {
    return typeof name === 'string' && knownVersions.has(name) ? knownVersions.get(name) : null;
  }
  async function put(record, opts) {
    if (!record || typeof record.name !== 'string' || !record.name) {
      var bad = new Error('PROJECT_NAME_INVALID');
      bad.code = 'PROJECT_NAME_INVALID';
      throw bad;
    }
    var db = await openDB();
    var o = opts || {};
    return new Promise(function (resolve, reject) {
      var tx = db.transaction(STORE_NAME, 'readwrite');
      var store = tx.objectStore(STORE_NAME);
      var conflicted = false;
      var savedVersion = null;
      var getReq = store.get(record.name);
      getReq.onsuccess = function () {
        var existing = getReq.result;
        var existingVersions = (existing && existing.versions) || [];
        var latestN = (existing && existing.latest) || 0;
        if (o.expectedVersion != null && existing && latestN !== o.expectedVersion) {
          conflicted = true;
          try { tx.abort(); } catch (e) { /* abort rejects below */ }
          var err = new Error('PROJECT_MULTITAB_CONFLICT:' + record.name);
          err.code = 'PROJECT_MULTITAB_CONFLICT';
          reject(err);
          return;
        }
        var newVersion = {
          version: latestN + 1,
          timestamp: new Date().toISOString(),
          data: record,
        };
        savedVersion = newVersion.version;
        var versions = existingVersions.concat([newVersion]).slice(-3);
        var versionedRecord = Object.assign({}, record, {
          versions: versions,
          latest: newVersion.version,
        });
        store.put(versionedRecord);
      };
      tx.oncomplete = function () {
        if (!conflicted && o.trackVersion !== false && savedVersion != null) track(record.name, savedVersion);
        if (!conflicted) resolve(savedVersion);
      };
      tx.onerror = function () { if (!conflicted) reject(tx.error); };
      tx.onabort = function () {
        if (!conflicted) reject(tx.error || new Error('PROJECT_STORE_ABORTED'));
      };
    });
  }
  return { track: track, untrack: untrack, expected: expected, put: put };
})();
