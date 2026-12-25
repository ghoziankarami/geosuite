/* AI-03: Optional user-endpoint AI chat drawer (`window.OrebitChat`).
   Off by default, zero network calls at boot or before consent, single-host CSP,
   memory-only API key unless explicitly remembered, per-message raw-row opt-in,
   strict OrebitCommands-only tool execution, and zero innerHTML usage. */
(function () {
  'use strict';

  const KEY_ENABLED = 'orebit.aiChat.enabled.v1';
  const KEY_ORIGIN = 'orebit.aiChat.cspOrigin.v1';
  const KEY_ENDPOINT = 'orebit.aiChat.endpoint.v1';
  const KEY_MODEL = 'orebit.aiChat.model.v1';
  const KEY_REMEMBER = 'orebit.aiChat.rememberKey.v1';
  const KEY_APIKEY = 'orebit.aiChat.apiKey.v1'; // pragma: allowlist secret
  const KEY_REOPEN = 'orebit.aiChat.reopenOnce.v1';
  const KEY_HANDOFF_TX = 'orebit.aiChat.handoffTranscript.v1';
  const KEY_HANDOFF_GOAL = 'orebit.aiChat.handoffGoal.v1';
  const KEY_PKCE_VERIFIER = 'orebit.aiChat.pkceVerifier.v1';
  const OPENROUTER_ORIGIN = 'https://openrouter.ai';
  const OPENROUTER_AUTH_URL = 'https://openrouter.ai/auth';
  const OPENROUTER_ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';
  const OPENROUTER_FREE_MODEL = 'openrouter/free';
  const MAX_TOOL_TURNS = 8;
  const MAX_HISTORY = 10;
  const MAX_IMG_BYTES = 4 * 1024 * 1024;
  const MAX_IMGS = 3;

  const PRESETS = [
    { id: 'ollama', label: 'Ollama', endpoint: 'http://127.0.0.1:11434/v1/chat/completions', model: 'qwen2.5:7b' },
    { id: 'lmstudio', label: 'LM Studio', endpoint: 'http://127.0.0.1:1234/v1/chat/completions', model: 'local-model' },
    { id: 'openai', label: 'OpenAI', endpoint: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o-mini' },
    { id: 'openrouter', label: 'OpenRouter (Free)', endpoint: OPENROUTER_ENDPOINT, model: OPENROUTER_FREE_MODEL }
  ];

  const MODULE_CHIPS = {
    Core: [{ key: 'chipCore1' }, { key: 'chipCore2' }, { key: 'chipCore3' }],
    Assay: [{ key: 'chipAssay1' }, { key: 'chipAssay2' }, { key: 'chipAssay3' }],
    Resource: [{ key: 'chipResource1' }, { key: 'chipResource2' }, { key: 'chipResource3' }]
  };

  function detectModule() {
    if (typeof STATE !== 'undefined' && typeof _p1RunValidationChecks === 'function') return 'Core';
    if (typeof availableElements === 'function' && typeof primaryElement === 'function') return 'Assay';
    if (typeof setupState !== 'undefined' && typeof resourceSummarySettings === 'function') return 'Resource';
    const path = (typeof location !== 'undefined' && location.pathname) ? location.pathname : '';
    const m = path.match(/(Core|Assay|Resource)\.html$/i);
    if (!m) return 'Core';
    const low = m[1].toLowerCase();
    return low === 'core' ? 'Core' : low === 'assay' ? 'Assay' : 'Resource';
  }

  let inMemoryApiKey = '';
  let rawRowsApprovedOrigin = null;
  let customMode = false;
  let isOpen = false;
  let isSending = false;
  let openerEl = null;
  let ui = null;
  const transcript = [];
  const history = [];
  let pendingFiles = [];
  let pendingImages = [];
  let pendingHandoffGoal = null;
  let pkceStatusMsg = '';

  function base64Url(bytes) {
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  async function generatePkcePair() {
    const raw = new Uint8Array(32);
    crypto.getRandomValues(raw);
    const verifier = base64Url(raw);
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    return { verifier, challenge: base64Url(new Uint8Array(digest)) };
  }

  async function startOpenRouterPkce() {
    if (!window.crypto || !window.crypto.subtle || typeof location === 'undefined' || !/^https?:$/.test(location.protocol)) {
      pkceStatusMsg = tr('freeConnectHttpOnly');
      syncUiState();
      return;
    }
    try {
      const { verifier, challenge } = await generatePkcePair();
      try {
        sessionStorage.setItem(KEY_PKCE_VERIFIER, verifier);
        sessionStorage.setItem(KEY_REOPEN, '1');
      } catch (e) {}
      lsSet(KEY_ENABLED, '1');
      lsSet(KEY_ORIGIN, OPENROUTER_ORIGIN);
      lsSet(KEY_ENDPOINT, OPENROUTER_ENDPOINT);
      lsSet(KEY_MODEL, OPENROUTER_FREE_MODEL);
      const callbackUrl = location.origin + location.pathname;
      const authUrl = OPENROUTER_AUTH_URL +
        '?callback_url=' + encodeURIComponent(callbackUrl) +
        '&code_challenge=' + encodeURIComponent(challenge) +
        '&code_challenge_method=S256';
      window.location.assign(authUrl);
    } catch (err) {
      pkceStatusMsg = tr('freeConnectErr') + (err?.message || String(err));
      syncUiState();
    }
  }

  async function handlePkceCallback() {
    if (typeof location === 'undefined' || !location.search) return false;
    const params = new URLSearchParams(location.search);
    const code = params.get('code');
    if (!code) return false;
    let verifier = null;
    try {
      verifier = sessionStorage.getItem(KEY_PKCE_VERIFIER);
      sessionStorage.removeItem(KEY_PKCE_VERIFIER);
    } catch (e) {}
    params.delete('code');
    const qs = params.toString();
    try { window.history.replaceState(null, '', location.pathname + (qs ? '?' + qs : '') + location.hash); } catch (e) {}
    if (!verifier) return false;
    const origin = activeCspOrigin();
    if (!origin || !isOriginAllowed(origin)) {
      pkceStatusMsg = tr('freeConnectCspErr');
      open(null);
      return true;
    }
    open(null);
    pkceStatusMsg = tr('freeConnecting');
    syncUiState();
    try {
      const res = await fetch(origin + '/api/v1/auth/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
        redirect: 'error',
        credentials: 'omit',
        cache: 'no-store'
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      if (!data || typeof data.key !== 'string' || !data.key.trim()) {
        throw new Error('No key returned by provider.');
      }
      inMemoryApiKey = data.key.trim();
      if (ui) {
        ui.apiKeyInput.value = inMemoryApiKey;
        if (ui.rememberBox.checked) {
          lsSet(KEY_REMEMBER, '1');
          lsSet(KEY_APIKEY, inMemoryApiKey);
        }
      }
      pkceStatusMsg = tr('freeConnected');
    } catch (err) {
      pkceStatusMsg = tr('freeConnectErr') + (err?.message || String(err));
    }
    syncUiState();
    return true;
  }

  function lsGet(k) {
    try { return localStorage.getItem(k); } catch (e) { return null; }
  }
  function lsSet(k, v) {
    try { localStorage.setItem(k, String(v)); } catch (e) {}
  }
  function lsRemove(k) {
    try { localStorage.removeItem(k); } catch (e) {}
  }

  // Enforce memory-only key at boot unless explicitly opted in.
  if (lsGet(KEY_REMEMBER) === '1') {
    inMemoryApiKey = lsGet(KEY_APIKEY) || '';
  } else {
    lsRemove(KEY_APIKEY);
  }

  function tr(key, vars, fallback) {
    let text = null;
    if (typeof window.__t === 'function') {
      const candidate = window.__t('chat.' + key);
      if (candidate && candidate !== 'chat.' + key) text = candidate;
    } else if (typeof t === 'function') {
      const candidate = t('chat.' + key);
      if (candidate && candidate !== 'chat.' + key) text = candidate;
    }
    if (!text) text = fallback || key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll('{' + k + '}', String(v));
      }
    }
    return text;
  }

  function validateEndpointUrl(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return { ok: false, empty: true, reason: '' };
    const inv = () => ({ ok: false, empty: false, reason: tr('invalidUrl') });
    if (/[\s;,*'"\\]/.test(trimmed)) return inv();
    let u;
    try { u = new URL(trimmed); } catch (e) { return inv(); }
    if (u.username || u.password || !u.origin || u.origin === 'null' || /[\s;,*'"\\]/.test(u.origin)) return inv();
    const isHttps = u.protocol === 'https:';
    const isLoopbackHttp = u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost');
    if (!isHttps && !isLoopbackHttp) return inv();
    u.pathname=u.pathname.replace(/\/v1\/?$/,'/v1/chat/completions');
    return { ok: true, href: u.href, origin: u.origin };
  }

  function selfOrigin() {
    if (typeof window.location === 'object' && window.location.origin && window.location.origin !== 'null') {
      return window.location.origin;
    }
    return null;
  }

  function activeCspOrigin() {
    return (typeof window.__OREBIT_CSP_CHAT_ORIGIN__ === 'string' && window.__OREBIT_CSP_CHAT_ORIGIN__)
      ? window.__OREBIT_CSP_CHAT_ORIGIN__ : null;
  }

  function isOriginAllowed(origin) {
    if (!origin || origin === 'null') return false;
    const self = selfOrigin();
    const csp = activeCspOrigin();
    return (self !== null && origin === self) || (csp !== null && origin === csp);
  }

  function isChatActive() {
    return lsGet(KEY_ENABLED) === '1' && !!activeCspOrigin();
  }

  function el(tag, attrs, text) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v === undefined || v === null) continue;
        if (k === 'className') node.className = v;
        else if (k === 'type' || k === 'id' || k === 'placeholder' || k === 'value' || k === 'autocomplete') node[k] = v;
        else node.setAttribute(k, String(v));
      }
    }
    if (text !== undefined && text !== null) node.textContent = String(text);
    return node;
  }

  const toWireName = n => String(n || '').replace(/\./g, '_');

  function buildToolsPayload() {
    if (!window.OrebitCommands || typeof window.OrebitCommands.list !== 'function') {
      return { tools: [], wireToCmd: new Map() };
    }
    const wireToCmd = new Map();
    const tools = window.OrebitCommands.list().map(cmd => {
      const properties = {};
      const required = [];
      const params = cmd.params || {};
      for (const [pName, spec] of Object.entries(params)) {
        const prop = { type: spec.type || 'string' };
        if (spec.type === 'array') prop.items = spec.items || {};
        if (spec.description) prop.description = spec.description;
        if (Array.isArray(spec.enum)) prop.enum = spec.enum.slice();
        properties[pName] = prop;
        if (spec.required) required.push(pName);
      }
      const wire = toWireName(cmd.name);
      wireToCmd.set(wire, cmd.name);
      return {
        type: 'function',
        function: {
          name: wire,
          description: '[' + cmd.kind + '] ' + (cmd.title || cmd.name),
          parameters: {
            type: 'object',
            properties,
            required
          }
        }
      };
    });
    return { tools, wireToCmd };
  }

  async function gatherSummaryContext() {
    if (!window.OrebitCommands || typeof window.OrebitCommands.run !== 'function') return {};
    const names = new Set((window.OrebitCommands.list() || []).map(c => c.name));
    const ctx = {};
    for (const cmdName of ['project.summary', 'validation.findings', 'estimate.settings', 'estimate.result']) {
      if (!names.has(cmdName)) continue;
      // Never pass raw/includeRaw in initial context.
      ctx[cmdName] = await window.OrebitCommands.run(cmdName, {});
    }
    return ctx;
  }

  function appendInline(p, s) {
    const rx = /(\*\*[^*\n]+\*\*|\*[^*\n]+\*|`[^`\n]+`)/g; let l = 0, m;
    while ((m = rx.exec(s))) {
      if (m.index > l) p.appendChild(document.createTextNode(s.slice(l, m.index)));
      const t = m[0], k = t.startsWith('**') ? 2 : 1, n = document.createElement(k === 2 ? 'strong' : t[0] === '*' ? 'em' : 'code');
      n.textContent = t.slice(k, -k); p.appendChild(n); l = rx.lastIndex;
    }
    if (l < s.length) p.appendChild(document.createTextNode(s.slice(l)));
  }

  function renderMarkdown(text) {
    const root = el('div', { className: 'orebit-chat-md' }), lines = String(text || '').replace(/\r\n?/g, '\n').split('\n'), ce = document.createElement.bind(document);
    const isTbl = j => j + 1 < lines.length && /^\|.*\|$/.test(lines[j].trim()) && /^\|[\s:|-]+\|$/.test(lines[j + 1].trim());
    const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(c => c.trim());
    for (let i = 0; i < lines.length;) {
      const ln = lines[i], trm = ln.trim();
      if (!trm) { i++; continue; }
      if (trm.startsWith('```')) {
        i++; const c = []; while (i < lines.length && !lines[i].trim().startsWith('```')) c.push(lines[i++]); if (i < lines.length) i++;
        const pre = ce('pre'), cd = ce('code'); cd.textContent = c.join('\n'); pre.appendChild(cd); root.appendChild(pre); continue;
      }
      if (isTbl(i)) {
        const tbl = el('table', { className: 'orebit-chat-tbl' }), thd = ce('thead'), thr = ce('tr'), tbd = ce('tbody'), w = el('div', { className: 'orebit-chat-tbl-wrap' });
        for (const h of cells(lines[i])) { const th = ce('th'); appendInline(th, h); thr.appendChild(th); }
        thd.appendChild(thr); tbl.append(thd, tbd); i += 2;
        while (i < lines.length && /^\|.*\|$/.test(lines[i].trim())) { const tr = ce('tr'); for (const v of cells(lines[i++])) { const td = ce('td'); appendInline(td, v); tr.appendChild(td); } tbd.appendChild(tr); }
        w.appendChild(tbl); root.appendChild(w); continue;
      }
      const hm = ln.match(/^#{1,4}\s+(.+)$/), ulm = !hm && /^[-*]\s+/.test(ln), olm = !hm && !ulm && /^\d+\.\s+/.test(ln);
      if (hm) { const h = ce('h4'); appendInline(h, hm[1].trim()); root.appendChild(h); i++; continue; }
      if (ulm || olm) {
        const lst = ce(ulm ? 'ul' : 'ol'), rx = ulm ? /^[-*]\s+/ : /^\d+\.\s+/;
        while (i < lines.length && rx.test(lines[i])) { const li = ce('li'); appendInline(li, lines[i++].replace(rx, '')); lst.appendChild(li); }
        root.appendChild(lst); continue;
      }
      const p = ce('p'); let first = true;
      while (i < lines.length && lines[i].trim() && !lines[i].trim().startsWith('```') && !/^(#{1,4}\s+|[-*]\s+|\d+\.\s+)/.test(lines[i]) && !isTbl(i)) {
        if (!first) p.appendChild(ce('br')); appendInline(p, lines[i++]); first = false;
      }
      root.appendChild(p);
    }
    return root;
  }

  function renderAttachments() {
    if (!ui) return;
    const bar = ui.attachBar; bar.replaceChildren(); bar.hidden = !pendingFiles.length && !pendingImages.length;
    const addRm = fn => { const b = el('button', { type: 'button', 'aria-label': 'Remove' }, '×'); b.addEventListener('click', fn); return b; };
    pendingImages.forEach((im, idx) => {
      const chip = el('span', { className: 'orebit-chat-attach-chip' }), img = el('img', { className: 'orebit-chat-thumb', alt: im.name }); img.src = im.url;
      chip.append(img, document.createTextNode(im.name), addRm(() => { pendingImages.splice(idx, 1); renderAttachments(); syncUiState(); }));
      bar.appendChild(chip);
    });
    pendingFiles.forEach((f, idx) => {
      const chip = el('span', { className: 'orebit-chat-attach-chip' }, f.file.name + (f.rows != null ? ' (' + f.rows + ')' : ''));
      chip.appendChild(addRm(() => { pendingFiles.splice(idx, 1); window.__orebitChatFiles = pendingFiles.map(x => x.file); renderAttachments(); syncUiState(); }));
      bar.appendChild(chip);
    });
  }

  async function handleFileSelect(fileList) {
    let addedCsv = false;
    for (const file of Array.from(fileList || [])) {
      if (/^image\/(png|jpeg|webp)$/i.test(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name)) {
        if (pendingImages.length >= MAX_IMGS || file.size > MAX_IMG_BYTES) continue;
        const url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result || '')); r.onerror = rej; r.readAsDataURL(file); }).catch(() => '');
        if (url) pendingImages.push({ name: file.name, url });
      } else if (/\.(csv|txt)$/i.test(file.name)) {
        const sample = await file.slice(0, 65536).text().catch(() => ''), lines = sample.split(/\r?\n/).filter(Boolean);
        const cols = lines[0] ? lines[0].split(',').map(c => c.trim().replace(/^"|"$/g, '')).slice(0, 20) : [];
        let rows = Math.max(0, lines.length - 1);
        if (file.size <= 2097152 && file.size > 65536) rows = Math.max(0, (await file.text().catch(() => sample)).split(/\r?\n/).filter(Boolean).length - 1);
        pendingFiles.push({ file, cols, rows });
        addedCsv = true;
      }
    }
    if (addedCsv) window.__orebitChatFiles = pendingFiles.map(x => x.file);
    renderAttachments(); syncUiState();
  }

  function renderMessages() {
    if (!ui) return;
    const box = ui.messagesBox; box.replaceChildren();
    if (!transcript.length && !isSending) {
      box.appendChild(el('p', { className: 'orebit-chat-empty' }, tr('emptyHint')));
      return;
    }
    for (const item of transcript) {
      const card = el('div', { className: 'orebit-chat-msg', 'data-chat-role': item.role }), head = el('div', { className: 'orebit-chat-msg-head' });
      const badgeText = item.role === 'tool-result' ? tr('toolBadge') : item.role === 'model' ? tr('modelBadge') : tr('userBadge');
      head.appendChild(el('span', { className: 'orebit-chat-role-badge' }, badgeText));
      if (item.toolName) head.appendChild(el('span', null, item.toolName + (item.ok === true ? ' ✓' : item.ok === false ? ' ✗' : '')));
      card.appendChild(head);
      if (item.files?.length) {
        const fRow = el('div', { className: 'orebit-chat-attach-bar' });
        item.files.forEach(fn => fRow.appendChild(el('span', { className: 'orebit-chat-attach-chip' }, fn)));
        card.appendChild(fRow);
      }
      if (item.images?.length) {
        const tRow = el('div', { className: 'orebit-chat-msg-thumbs' });
        item.images.forEach(im => { const img = el('img', { alt: im.name || 'image' }); img.src = im.url; tRow.appendChild(img); });
        card.appendChild(tRow);
      }
      if (item.plotImage?.url) {
        const pCard = el('div', { className: 'orebit-chat-plot-card' });
        const img = el('img', { className: 'orebit-chat-plot-img', alt: item.plotImage.title || 'GeoSuite chart' });
        img.src = item.plotImage.url;
        const foot = el('div', { className: 'orebit-chat-plot-foot' });
        const cap = el('span', null, item.plotImage.title || 'Plot');
        const fname = String(item.plotImage.title || 'geosuite-plot').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-|-$/g, '') || 'geosuite-plot';
        const dl = el('a', { className: 'orebit-chat-btn', href: item.plotImage.url, download: fname + '.png' }, tr('downloadPng', null, 'Download PNG'));
        foot.append(cap, dl);
        pCard.append(img, foot);
        card.appendChild(pCard);
      }
      if (item.text) card.appendChild(item.role === 'model' ? renderMarkdown(item.text) : el('p', { className: 'orebit-chat-msg-body' }, item.text));
      if (item.jsonText) {
        const det = el('details', { className: 'orebit-chat-json-details' });
        det.append(el('summary', null, 'JSON'), el('pre', { className: 'orebit-chat-msg-json' }, item.jsonText));
        card.appendChild(det);
      }
      box.appendChild(card);
    }
    if (isSending) box.appendChild(el('div', { id: 'orebitChatThinking', className: 'orebit-chat-thinking' }, tr('thinking')));
    box.scrollTop = box.scrollHeight;
  }

  function syncUiState() {
    if (!ui) return;
    const active = isChatActive();
    ui.titleEl.textContent = tr('title');
    ui.panel.setAttribute('aria-label', tr('ariaLabel'));
    ui.closeBtn.setAttribute('aria-label', tr('close'));
    ui.clearBtn.textContent = tr('clear');
    ui.clearBtn.hidden = !transcript.length;
    ui.disableBtn.textContent = tr('disable');
    ui.disableBtn.hidden = !active && !lsGet(KEY_ENABLED);
    ui.statusBadge.textContent = active ? tr('statusOn') : tr('statusOff');
    ui.statusBadge.className = 'orebit-mcp-badge' + (active ? ' on' : '');

    ui.configSummary.textContent = tr('configSummary');
    ui.freeTitle.textContent = tr('freeTitle');
    ui.freeDesc.textContent = tr('freeDesc');
    ui.freeBtn.textContent = tr('freeBtn');
    ui.freeStatus.textContent = pkceStatusMsg;
    ui.freeStatus.hidden = !pkceStatusMsg;
    ui.presetsLabel.textContent = tr('presetsLabel');
    const epVal = ui.endpointInput.value.trim();
    const modVal = ui.modelInput.value.trim();
    const isFixedPreset = PRESETS.some(p => epVal === p.endpoint && modVal === p.model);
    const isCustomActive = customMode || (!!epVal && !isFixedPreset);
    for (const item of ui.presetBtns) {
      item.btn.classList.toggle('is-active', !customMode && epVal === item.spec.endpoint && modVal === item.spec.model);
    }
    ui.customBtn.textContent = tr('presetCustom');
    ui.customBtn.classList.toggle('is-active', isCustomActive);
    ui.customHint.textContent = tr('customHint');
    ui.customHint.hidden = !isCustomActive;
    ui.chipsLabel.textContent = tr('chipsLabel');
    for (const item of ui.chipBtns) {
      item.btn.textContent = tr(item.spec.key);
    }
    ui.endpointLabel.textContent = tr('endpointLabel');
    ui.endpointInput.placeholder = tr('endpointPlaceholder');
    ui.modelLabel.textContent = tr('modelLabel');
    ui.modelInput.placeholder = tr('modelPlaceholder');
    ui.apiKeyLabel.textContent = tr('bearerLabel');
    ui.apiKeyInput.placeholder = tr('bearerPlaceholder');
    ui.rememberText.textContent = tr('rememberKey');
    ui.rememberWarn.textContent = tr('rememberKeyWarn');
    ui.rememberWarn.hidden = !ui.rememberBox.checked;
    ui.inputLabel.textContent = tr('inputLabel');
    ui.promptInput.placeholder = tr('inputPlaceholder');
    ui.sendBtn.textContent = isSending ? tr('sending') : tr('send');

    const check = validateEndpointUrl(ui.endpointInput.value);
    const allowed = check.ok && isOriginAllowed(check.origin);
    const displayOrigin = check.ok ? check.origin : '—';

    ui.configErr.textContent = (!check.ok && !check.empty) ? check.reason : '';
    ui.configErr.hidden = !(!check.ok && !check.empty);

    const sb=(sh,ok,tx,at,as,rs)=>{ui.cspBanner.hidden=!sh;ui.cspBanner.className='orebit-chat-banner'+(ok?' ok':'');if(tx)ui.cspBannerText.textContent=tx;if(at)ui.allowHostBtn.textContent=at;ui.allowHostBtn.hidden=!as;ui.reloadBtn.hidden=!rs;};
    if(check.empty)sb(1,0,tr('enableHint'),tr('enableChatBtn'),1,0);
    else if(check.ok&&!allowed)sb(1,0,tr('cspNeedReload',{origin:check.origin}),tr('allowHostBtn'),1,0);
    else if(activeCspOrigin()&&lsGet(KEY_ENABLED)!=='1'){ui.reloadBtn.textContent=tr('reloadBtn');sb(1,0,tr('disabledNotice'),0,0,1);}
    else if(allowed)sb(1,1,tr('cspActive',{origin:check.origin}),0,0,0);
    else sb(0);

    const beforeFirstSend = transcript.length === 0;
    ui.disclosure.classList.toggle('is-consented', !beforeFirstSend);
    ui.disclosure.hidden = !allowed;
    ui.disclosureTitle.textContent = beforeFirstSend
      ? tr('disclosureTitle', { origin: displayOrigin })
      : tr('disclosureHost', { origin: displayOrigin }) + ' · OrebitCommands';
    ui.disclosureList.hidden = !beforeFirstSend;
    [tr('disclosureHost', { origin: displayOrigin }), tr('disclosurePrompt'), tr('disclosureSummary'), tr('disclosureTools')].forEach((s, i) => { ui.discItems[i].textContent = s; });

    ui.attachBtn.title = tr('attachHint');
    ui.attachBtn.setAttribute('aria-label', tr('attachHint'));
    const showCont = !!pendingHandoffGoal && active;
    ui.continueBar.hidden = !showCont;
    if (showCont) {
      const m = detectModule();
      ui.continueText.textContent = tr('continueReady', { module: m }, 'Handoff arrived in ' + m + '. Ready to continue.');
      ui.continueBtn.textContent = '\u25B6 ' + tr('continueBtn', null, 'Continue');
    }
    ui.sendBtn.disabled = isSending || !allowed;
    renderMessages();
  }

  function hasOpenModalDialog() {
    return Array.from(document.querySelectorAll('[role="dialog"][aria-modal="true"]')).some(d => {
      if (d.inert || d.closest('[inert]') || d.hasAttribute('hidden')) return false;
      if (d.id === 'mobileNavDrawer' && !d.classList.contains('show')) return false;
      if (d.classList.contains('obh-panel') && !d.classList.contains('obh-on')) return false;
      const st = getComputedStyle(d);
      if (st.display === 'none' || st.visibility === 'hidden') return false;
      const r = d.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
  }

  function ensurePanel() {
    if (ui) return ui;
    const panel = el('aside', {
      id: 'orebitChatPanel',
      className: 'orebit-chat-panel',
      role: 'complementary',
      hidden: ''
    });

    const head = el('div', { className: 'orebit-chat-head' });
    const titleEl = el('h2', { id: 'orebitChatTitle' });
    const statusBadge = el('span', { id: 'orebitChatStatusBadge', className: 'orebit-mcp-badge' });
    const headActs = el('div', { className: 'orebit-chat-head-acts' });
    const clearBtn = el('button', { type: 'button', id: 'orebitChatClearBtn', className: 'orebit-chat-btn', hidden: '' });
    const disableBtn = el('button', { type: 'button', id: 'orebitChatDisableBtn', className: 'orebit-chat-btn' });
    const closeBtn = el('button', { type: 'button', id: 'orebitChatCloseBtn', className: 'orebit-chat-btn orebit-chat-close' }, '×');
    headActs.append(clearBtn, disableBtn, closeBtn);
    head.append(titleEl, statusBadge, headActs);

    const body = el('div', { className: 'orebit-chat-body' });

    const configDetails = el('details', { id: 'orebitChatConfig', className: 'orebit-chat-config', open: '' });
    const configSummary = el('summary');
    const form = el('div', { className: 'orebit-chat-form' });

    const freeCard = el('div', { id: 'orebitChatFreeCard', className: 'orebit-chat-free-card' });
    const freeTitle = el('strong', { className: 'orebit-chat-free-title' });
    const freeDesc = el('p', { className: 'orebit-chat-free-desc' });
    const freeBtn = el('button', { type: 'button', id: 'orebitChatFreeConnectBtn', className: 'orebit-chat-btn primary' });
    const freeStatus = el('p', { id: 'orebitChatFreeStatus', className: 'orebit-chat-hint', role: 'status', hidden: '' });
    freeBtn.addEventListener('click', () => { startOpenRouterPkce(); });
    freeCard.append(freeTitle, freeDesc, freeBtn, freeStatus);

    const presetsWrap = el('div', { className: 'orebit-chat-presets' });
    const presetsLabel = el('span', { className: 'orebit-chat-presets-lbl' });
    const presetsRow = el('div', { className: 'orebit-chat-preset-row' });
    const presetBtns = PRESETS.map(p => {
      const b = el('button', { type: 'button', className: 'orebit-chat-preset-btn', 'data-chat-preset': p.id }, p.label);
      b.addEventListener('click', () => {
        customMode = false;
        endpointInput.value = p.endpoint;
        modelInput.value = p.model;
        syncUiState();
      });
      presetsRow.appendChild(b);
      return { spec: p, btn: b };
    });
    const customBtn = el('button', { type: 'button', className: 'orebit-chat-preset-btn', 'data-chat-preset': 'custom' }, 'Custom');
    const customHint = el('p', { id: 'orebitChatCustomHint', className: 'orebit-chat-hint', hidden: '' });
    customBtn.addEventListener('click', () => {
      customMode = true;
      const curEp = endpointInput.value.trim();
      const curMod = modelInput.value.trim();
      const matched = PRESETS.find(p => p.endpoint === curEp);
      if (matched) {
        endpointInput.value = '';
        if (curMod === matched.model) modelInput.value = '';
      }
      syncUiState();
      endpointInput.focus({ preventScroll: true });
    });
    presetsRow.appendChild(customBtn);
    presetsWrap.append(presetsLabel, presetsRow, customHint);

    const epWrap = el('div', { className: 'orebit-chat-field' });
    const endpointLabel = el('label', { for: 'orebitChatEndpoint' });
    const endpointInput = el('input', { id: 'orebitChatEndpoint', type: 'url', autocomplete: 'off', value: lsGet(KEY_ENDPOINT) || '' });
    epWrap.append(endpointLabel, endpointInput);

    const modelWrap = el('div', { className: 'orebit-chat-field' });
    const modelLabel = el('label', { for: 'orebitChatModel' });
    const modelInput = el('input', { id: 'orebitChatModel', type: 'text', autocomplete: 'off', value: lsGet(KEY_MODEL) || '' });
    modelWrap.append(modelLabel, modelInput);

    const keyWrap = el('div', { className: 'orebit-chat-field' });
    const apiKeyLabel = el('label', { for: 'orebitChatApiKey' });
    const apiKeyInput = el('input', { id: 'orebitChatApiKey', type: 'password', autocomplete: 'off', value: inMemoryApiKey });
    keyWrap.append(apiKeyLabel, apiKeyInput);

    const rememberLbl = el('label', { className: 'orebit-chat-check', for: 'orebitChatRememberKey' });
    const rememberBox = el('input', { id: 'orebitChatRememberKey', type: 'checkbox' });
    rememberBox.checked = lsGet(KEY_REMEMBER) === '1';
    const rememberText = el('span');
    rememberLbl.append(rememberBox, rememberText);
    const rememberWarn = el('p', { id: 'orebitChatRememberWarn', className: 'orebit-chat-hint', role: 'alert', hidden: '' });

    const configErr = el('p', { id: 'orebitChatConfigErr', className: 'orebit-chat-err', hidden: '' });

    const cspBanner = el('div', { id: 'orebitChatCspBanner', className: 'orebit-chat-banner', hidden: '' });
    const cspBannerText = el('span');
    const allowHostBtn = el('button', { type: 'button', id: 'orebitChatAllowHostBtn', className: 'orebit-chat-btn primary', hidden: '' });
    const reloadBtn = el('button', { type: 'button', id: 'orebitChatReloadBtn', className: 'orebit-chat-btn', hidden: '' });
    cspBanner.append(cspBannerText, allowHostBtn, reloadBtn);

    form.append(freeCard, presetsWrap, epWrap, modelWrap, keyWrap, rememberLbl, rememberWarn, configErr, cspBanner);
    configDetails.append(configSummary, form);

    const disclosure = el('div', { id: 'orebitChatDisclosure', className: 'orebit-chat-disclosure' });
    const disclosureTitle = el('strong');
    const disclosureList = el('ul', { id: 'orebitChatDisclosureList', className: 'orebit-chat-disclosure-list' });
    const discItems = [0, 1, 2, 3].map(() => { const li = el('li'); disclosureList.appendChild(li); return li; });
    disclosure.append(disclosureTitle, disclosureList);

    const chipsWrap = el('div', { className: 'orebit-chat-chips' });
    const chipsLabel = el('span', { className: 'orebit-chat-chips-lbl' });
    const chipsRow = el('div', { className: 'orebit-chat-chips-row' });
    const chipSpecs = MODULE_CHIPS[detectModule()] || MODULE_CHIPS.Core;
    const chipBtns = chipSpecs.map(c => {
      const b = el('button', { type: 'button', className: 'orebit-chat-chip', 'data-chat-chip': c.key });
      b.addEventListener('click', () => {
        promptInput.value = b.textContent;
        promptInput.focus({ preventScroll: true });
      });
      chipsRow.appendChild(b);
      return { spec: c, btn: b };
    });
    chipsWrap.append(chipsLabel, chipsRow);

    const messagesBox = el('div', { id: 'orebitChatMessages', className: 'orebit-chat-messages', 'aria-live': 'polite' });
    body.append(configDetails, disclosure, chipsWrap, messagesBox);

    const foot = el('div', { className: 'orebit-chat-foot' });

    const continueBar = el('div', { id: 'orebitChatContinueBar', className: 'orebit-chat-continue-bar', hidden: '' });
    const continueText = el('span', { className: 'orebit-chat-continue-text' });
    const continueBtn = el('button', { type: 'button', id: 'orebitChatContinueBtn', className: 'orebit-chat-btn primary' });
    continueBar.append(continueText, continueBtn);

    const attachBar = el('div', { id: 'orebitChatAttachBar', className: 'orebit-chat-attach-bar', hidden: '' });
    const fileInput = el('input', { id: 'orebitChatFileInput', type: 'file', multiple: '', accept: '.csv,.txt,image/png,image/jpeg,image/webp', hidden: '' });
    const compose = el('div', { className: 'orebit-chat-compose' });
    const attachBtn = el('button', { type: 'button', id: 'orebitChatAttachBtn', className: 'orebit-chat-btn orebit-chat-attach-btn' }, '📎');
    const inputLabel = el('label', { for: 'orebitChatInput' });
    inputLabel.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;';
    const promptInput = el('textarea', { id: 'orebitChatInput', rows: '2' });
    const sendBtn = el('button', { type: 'button', id: 'orebitChatSendBtn', className: 'orebit-chat-btn primary' });
    compose.append(attachBtn, fileInput, inputLabel, promptInput, sendBtn);
    foot.append(continueBar, attachBar, compose);

    panel.append(head, body, foot);
    document.body.appendChild(panel);

    ui = {
      panel, titleEl, statusBadge, clearBtn, disableBtn, closeBtn,
      configDetails, configSummary, freeCard, freeTitle, freeDesc, freeBtn, freeStatus,
      presetsLabel, presetBtns, customBtn, customHint,
      endpointLabel, endpointInput, modelLabel, modelInput, apiKeyLabel, apiKeyInput,
      rememberBox, rememberText, rememberWarn, configErr, cspBanner, cspBannerText, allowHostBtn, reloadBtn,
      disclosure, disclosureTitle, disclosureList, discItems,
      chipsLabel, chipBtns,
      messagesBox, continueBar, continueText, continueBtn, attachBar, fileInput, attachBtn, inputLabel, promptInput, sendBtn
    };

    continueBtn.addEventListener('click', () => {
      if (!pendingHandoffGoal) return;
      const goal = pendingHandoffGoal;
      pendingHandoffGoal = null;
      try { sessionStorage.removeItem(KEY_HANDOFF_GOAL); } catch (e) {}
      ui.promptInput.value = 'Continue workflow.autoEstimate in ' + detectModule() +
        (goal.element ? ' (element: ' + goal.element + ')' : '') +
        (goal.mode ? ' (mode: ' + goal.mode + ')' : '');
      syncUiState();
      sendMessage();
    });

    closeBtn.addEventListener('click', () => close(true));
    clearBtn.addEventListener('click', () => { transcript.length = 0; history.length = 0; renderMessages(); syncUiState(); });
    disableBtn.addEventListener('click', disableChat);
    attachBtn.addEventListener('click', () => fileInput.click());
    fileInput.addEventListener('change', () => { const fs = fileInput.files; handleFileSelect(fs); fileInput.value = ''; });
    reloadBtn.addEventListener('click', () => window.location.reload());
    endpointInput.addEventListener('input', () => syncUiState());
    modelInput.addEventListener('input', () => {
      if (isChatActive()) lsSet(KEY_MODEL, modelInput.value.trim());
    });
    apiKeyInput.addEventListener('input', () => {
      inMemoryApiKey = apiKeyInput.value;
      if (rememberBox.checked) {
        lsSet(KEY_REMEMBER, '1');
        lsSet(KEY_APIKEY, inMemoryApiKey);
      } else {
        lsRemove(KEY_APIKEY);
      }
    });
    rememberBox.addEventListener('change', () => {
      if (rememberBox.checked) {
        lsSet(KEY_REMEMBER, '1');
        if (inMemoryApiKey) lsSet(KEY_APIKEY, inMemoryApiKey);
      } else {
        lsRemove(KEY_REMEMBER);
        lsRemove(KEY_APIKEY);
      }
      syncUiState();
    });
    allowHostBtn.addEventListener('click', () => {
      const check = validateEndpointUrl(endpointInput.value);
      if (check.empty) { configDetails.open = 1; configErr.textContent = tr('needEndpointHint'); configErr.hidden = 0; endpointInput.focus({ preventScroll: 1 }); return; }
      if (!check.ok) { syncUiState(); return; }
      lsSet(KEY_ENABLED, '1');
      lsSet(KEY_ORIGIN, check.origin);
      lsSet(KEY_ENDPOINT, check.href);
      lsSet(KEY_MODEL, modelInput.value.trim());
      if (rememberBox.checked) {
        lsSet(KEY_REMEMBER, '1');
        if (inMemoryApiKey) lsSet(KEY_APIKEY, inMemoryApiKey);
      } else {
        lsRemove(KEY_REMEMBER);
        lsRemove(KEY_APIKEY);
      }
      try { sessionStorage.setItem(KEY_REOPEN, '1'); } catch (e) {}
      window.location.reload();
    });
    sendBtn.addEventListener('click', () => { sendMessage(); });
    promptInput.addEventListener('keydown', e => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !sendBtn.disabled) {
        e.preventDefault();
        sendMessage();
      }
    });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape' && isOpen) {
        if (hasOpenModalDialog()) return;
        e.preventDefault();
        close(true);
      }
    });

    syncUiState();
    return ui;
  }

  function disableChat() {
    lsRemove(KEY_ENABLED);
    lsRemove(KEY_ORIGIN);
    lsRemove(KEY_APIKEY);
    lsRemove(KEY_REMEMBER);
    inMemoryApiKey = '';
    rawRowsApprovedOrigin = null;
    pkceStatusMsg = '';
    history.length = 0;
    pendingFiles = [];
    pendingImages = [];
    pendingHandoffGoal = null;
    try { sessionStorage.removeItem(KEY_HANDOFF_GOAL); } catch (e) {}
    window.__orebitChatFiles = [];
    if (ui) {
      ui.apiKeyInput.value = '';
      ui.rememberBox.checked = false;
      renderAttachments();
    }
    if (typeof window.__orebitRefreshProfileMenu === 'function') {
      try { window.__orebitRefreshProfileMenu(); } catch (e) {}
    }
    if (typeof window.__orebitSyncAiHeaderBtn === 'function') {
      try { window.__orebitSyncAiHeaderBtn(); } catch (e) {}
    }
    syncUiState();
  }

  function open(opener) {
    ensurePanel();
    if (opener) openerEl = opener;
    isOpen = true;
    ui.panel.hidden = false;
    if (isChatActive() && transcript.length) ui.configDetails.open = false;
    syncUiState();
    (isChatActive() ? ui.promptInput : ui.endpointInput).focus({ preventScroll: true });
  }

  function close(restoreFocus) {
    if (!ui || !isOpen) return;
    isOpen = false;
    ui.panel.hidden = true;
    if (restoreFocus && openerEl && openerEl.isConnected) {
      openerEl.focus({ preventScroll: true });
    }
  }

  function toggle(opener) {
    if (isOpen) close(true); else open(opener);
  }

  function isOpenRouterOrigin(origin) {
    return origin === OPENROUTER_ORIGIN || (typeof window !== 'undefined' && window.__OREBIT_TEST_OPENROUTER_ORIGIN__ === origin);
  }

  function isOpenRouterPolicyErr(err) {
    return err && (err.status === 400 || err.status === 404 || err.status === 422) &&
      /data[_ ]?policy|data_collection|zero data retention|privacy/i.test(err.message || '');
  }

  async function approveSessionRawRows(origin) {
    if (rawRowsApprovedOrigin === origin) return true;
    if (typeof orebitConfirm !== 'function') return false;
    const isId = document.documentElement.lang === 'id';
    const ok = await orebitConfirm(tr('rawSessionConfirm', { origin }), {
      okText: isId ? 'Konfirmasi' : 'Confirm',
      cancelText: isId ? 'Batal' : 'Cancel',
      initialFocus: 'cancel'
    });
    if (ok === true && isChatActive() && isOriginAllowed(origin)) {
      rawRowsApprovedOrigin = origin;
      return true;
    }
    return false;
  }

  async function postCompletions(endpointCheck, payload) {
    const recheck = validateEndpointUrl(endpointCheck.href);
    if (!recheck.ok || !isOriginAllowed(recheck.origin) || recheck.origin !== endpointCheck.origin) {
      throw new Error('Target origin does not match approved single-host CSP.');
    }
    const headers = { 'Content-Type': 'application/json' };
    if (inMemoryApiKey) headers.Authorization = 'Bearer ' + inMemoryApiKey;
    let cspErr=null,res;
    const ev='securitypolicyviolation',onCsp=e=>{if((e.violatedDirective||e.effectiveDirective||'').includes('connect-src'))cspErr=e.blockedURI||'';};
    document.addEventListener(ev,onCsp);
    try{res=await fetch(recheck.href,{method:'POST',headers,body:JSON.stringify(payload),redirect:'error',credentials:'omit',cache:'no-store'});}
    catch(e){await new Promise(r=>setTimeout(r,20));if(cspErr!==null)throw new Error('Blocked by CSP (connect-src): '+(cspErr||recheck.origin));throw e;}
    finally{document.removeEventListener(ev,onCsp);}
    if(!res.ok){
      const t=await res.text().catch(()=>'');let d=t;
      try{const j=JSON.parse(t);d=j?.error?.message||j?.message||t;}catch(e){}
      d=String(d||'').trim().slice(0,160);
      throw Object.assign(new Error('HTTP '+res.status+(d?': '+d:'')),{status:res.status});
    }
    return await res.json();
  }

  function pushHistory(role, content) {
    history.push({ role, content });
    while (history.length > MAX_HISTORY) history.shift();
  }

  function exportHandoff() {
    return transcript.slice(-12).map(it => ({
      role: it.role,
      text: it.text || undefined,
      toolName: it.toolName || undefined,
      ok: it.ok,
      files: it.files || undefined
    }));
  }

  async function sendMessage() {
    if (!ui || isSending) return;
    const rawPrompt = ui.promptInput.value.trim();
    const hasFiles = pendingFiles.length > 0;
    const hasImages = pendingImages.length > 0;
    if (!rawPrompt && !hasFiles && !hasImages) return;

    const endpointCheck = validateEndpointUrl(ui.endpointInput.value);
    if (!endpointCheck.ok || !isOriginAllowed(endpointCheck.origin)) {
      syncUiState();
      return;
    }

    const prompt = rawPrompt || tr('attachDefaultPrompt');
    const imgs = pendingImages.slice();
    const fileMeta = pendingFiles.map(f => ({ name: f.file.name, rows: f.rows, cols: f.cols }));
    pendingImages = [];
    pendingFiles = [];
    renderAttachments();

    ui.promptInput.value = '';
    isSending = true;
    transcript.push({ role: 'user', text: prompt, images: imgs.length ? imgs : undefined, files: fileMeta.length ? fileMeta.map(f => f.name) : undefined });
    syncUiState();

    try {
      const model = ui.modelInput.value.trim() || 'gpt-4o-mini';
      const { tools, wireToCmd } = buildToolsPayload();
      const summaryContext = await gatherSummaryContext();
      const systemPrompt =
        'You are the interactive Orebit GeoSuite assistant across Core -> Assay -> Resource. ' +
        'You can actively drive the app using OrebitCommands tools (underscore wire names such as workflow_autoEstimate, ui_stages, ui_setMode, stage_open, stage_run, data_importAttached, data_loadSample, data_prepare, setup_setElement, setup_setCutoff, setup_setMethod, setup_setBlockSize, setup_setDensity, estimate_run, estimate_cancel, module_handoff, plot_capture, and plot_custom). ' +
        'When the user attaches CSV files or asks to build/run a resource estimate end-to-end, prefer workflow_autoEstimate rather than asking them to click through manually. ' +
        'Use plot_capture to render existing GeoSuite Plotly/3D/canvas views directly in chat, or plot_custom to generate custom line/bar/scatter charts (e.g. grade-tonnage curves) inside chat. ' +
        'Never claim you can only analyze when an OrebitCommands tool can act. ' +
        'Approvals, reviews, top-cut, repair, delete and file exports always need a human click: those tools are rejected on purpose, so never call them as a workaround. ' +
        'Never answer such a request with "I can\'t" or a bare refusal. Do every safe part yourself (allowed setup, run and navigation tools), then use stage_open to open the exact stage where the final button lives (Assay Top-Cut = stage 9; Core Export = 13; Assay Report = 13; Resource Handoff Report = 12; call ui_stages if unsure). If a rejected tool result has a remedy, follow it. ' +
        'Then tell the user in plain words what is ready and which button to click, for example: "I opened Top-Cut. Enter 3% Ni and click Apply, then click Export PDF on the Report stage." If the stage is in another module, say which module to open. ' +
        'Never cite internal document sections, section numbers, spec names or requirement IDs to the user. ' +
        'Never invent project numbers; cite verified tool outputs and respond clearly in the user language.';
      let fileNote = '';
      if (fileMeta.length) {
        fileNote = '\n\nAttached CSV files ready for data_importAttached (no raw rows sent):\n' +
          fileMeta.map(f => `- ${f.name} (${f.rows} rows, cols: ${f.cols.join(', ')})`).join('\n');
      }
      const userText = prompt + fileNote + '\n\nActive module summary (no raw rows):\n' + JSON.stringify(summaryContext);
      const userContent = imgs.length
        ? [{ type: 'text', text: userText }].concat(imgs.map(im => ({ type: 'image_url', image_url: { url: im.url } })))
        : userText;
      const priorMsgs = history.slice();
      const apiMessages = [
        { role: 'system', content: systemPrompt },
        ...priorMsgs,
        { role: 'user', content: userContent }
      ];

      let completed = false;
      let toolsDropped = false;
      const isOR = isOpenRouterOrigin(endpointCheck.origin);
      const makePayload = (withTools) => {
        const p = withTools ? { model, messages: apiMessages, tools } : { model, messages: apiMessages };
        if (isOR) p.provider = { data_collection: 'deny' };
        return p;
      };
      const checkOrPolicy = (e) => {
        if (isOR && isOpenRouterPolicyErr(e)) throw new Error(tr('openRouterPolicyDenied'));
      };
      for (let turn = 0; turn < MAX_TOOL_TURNS; turn++) {
        let data;
        try {
          data = await postCompletions(endpointCheck, makePayload(tools.length && !toolsDropped));
        } catch (err) {
          checkOrPolicy(err);
          if (turn || (err.status !== 400 && err.status !== 422)) throw err;
          if (imgs.length) {
            apiMessages[apiMessages.length - 1] = { role: 'user', content: userText };
            try {
              data = await postCompletions(endpointCheck, makePayload(tools.length > 0));
            } catch (err2) {
              checkOrPolicy(err2);
              if ((err2.status !== 400 && err2.status !== 422) || !tools.length) throw err2;
              toolsDropped = true;
              data = await postCompletions(endpointCheck, makePayload(false));
            }
          } else {
            toolsDropped = tools.length > 0;
            try { data = await postCompletions(endpointCheck, makePayload(false)); }
            catch (err3) { checkOrPolicy(err3); throw err3; }
          }
        }
        const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
        const msg = choice && choice.message ? choice.message : null;
        if (!msg) throw new Error('Malformed chat completion response.');

        const calls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
        if (!calls.length) {
          const replyText = String(msg.content || '') + (toolsDropped ? '\n\n*(Note: endpoint rejected tool definitions; running text-only.)*' : '');
          pushHistory('user', prompt + fileNote);
          pushHistory('assistant', replyText);
          transcript.push({ role: 'model', text: replyText });
          renderMessages();
          completed = true;
          break;
        }

        apiMessages.push({
          role: 'assistant',
          content: msg.content || null,
          tool_calls: calls
        });
        if (msg.content) {
          transcript.push({ role: 'model', text: String(msg.content) });
          renderMessages();
        }

        for (const call of calls) {
          const fn = call && call.function ? call.function : {};
          const fnName = String(fn.name || '').trim();
          const cmdName = wireToCmd.get(fnName) || fnName;
          let parsedArgs = {};
          let parseError = null;
          if (typeof fn.arguments === 'string' && fn.arguments.trim()) {
            try { parsedArgs = JSON.parse(fn.arguments); } catch (e) {
              parseError = { ok: false, reason: 'Invalid JSON arguments for tool call.' };
            }
          } else if (fn.arguments && typeof fn.arguments === 'object') {
            parsedArgs = fn.arguments;
          }

          let result;
          if (parseError) {
            result = parseError;
          } else if (!parsedArgs || typeof parsedArgs !== 'object' || Array.isArray(parsedArgs)) {
            result = { ok: false, reason: 'Tool arguments must be a JSON object.' };
          } else if (!window.OrebitCommands || typeof window.OrebitCommands.run !== 'function') {
            result = { ok: false, reason: 'OrebitCommands is unavailable.' };
          } else if ((parsedArgs.raw === true || parsedArgs.includeRaw === true) &&
                     window.OrebitCommands.list().some(c => c.name === cmdName && c.kind === 'read')) {
            const approved = await approveSessionRawRows(endpointCheck.origin);
            result = approved
              ? await window.OrebitCommands.run(cmdName, parsedArgs, { skipRawConfirm: true })
              : { ok: false, reason: tr('rawBlocked') };
          } else {
            result = await window.OrebitCommands.run(cmdName, parsedArgs);
          }

          const imgKey = result && result.ok && result.data && result.data.imageKey;
          const capturedUrl = (imgKey && window.__orebitChatCapturedPlots) ? window.__orebitChatCapturedPlots[imgKey] : null;
          transcript.push({
            role: 'tool-result',
            toolName: cmdName,
            ok: !!(result && result.ok),
            plotImage: capturedUrl ? { url: capturedUrl, title: (result.data && (result.data.title || result.data.plot)) || cmdName } : undefined,
            jsonText: JSON.stringify(result, null, 2)
          });
          renderMessages();
          apiMessages.push({
            role: 'tool',
            tool_call_id: String(call.id || fnName),
            name: fnName,
            content: JSON.stringify(result)
          });
        }
      }

      if (!completed) {
        transcript.push({ role: 'model', text: tr('maxTurns') });
        renderMessages();
      }
    } catch (err) {
      transcript.push({ role: 'model', text: tr('errorPrefix') + ((err && err.message) ? err.message : String(err)) + (location?.protocol === 'https:' ? ' ' + tr('httpsCorsNote') : '') });
      renderMessages();
    } finally {
      isSending = false;
      syncUiState();
    }
  }

  function refreshI18n() {
    if (ui) syncUiState();
  }

  function boot() {
    let reopen = false;
    try {
      reopen = sessionStorage.getItem(KEY_REOPEN) === '1';
      if (reopen) sessionStorage.removeItem(KEY_REOPEN);
      const savedGoal = sessionStorage.getItem(KEY_HANDOFF_GOAL);
      if (savedGoal) {
        const parsedGoal = JSON.parse(savedGoal);
        if (parsedGoal && typeof parsedGoal === 'object') pendingHandoffGoal = parsedGoal;
      }
      const savedTx = sessionStorage.getItem(KEY_HANDOFF_TX);
      if (savedTx) {
        sessionStorage.removeItem(KEY_HANDOFF_TX);
        const arr = JSON.parse(savedTx);
        if (Array.isArray(arr)) {
          arr.forEach(item => {
            if (item && typeof item === 'object' && ['user', 'model', 'tool-result'].includes(item.role)) transcript.push(item);
          });
        }
      }
    } catch (e) {}
    handlePkceCallback().then(handled => {
      if (!handled && reopen && isChatActive()) {
        open(null);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', boot);
  } else {
    boot();
  }

  window.OrebitChat = Object.freeze({
    open,
    close,
    toggle,
    isOpen: () => isOpen,
    isActive: isChatActive,
    exportHandoff,
    refreshI18n
  });
})();
