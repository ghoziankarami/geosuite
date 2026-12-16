function initTheme() {
  let saved = 'light';
  try { saved = localStorage.getItem('orebit-theme') || localStorage.getItem('theme') || 'light'; } catch(e) {}
  if (saved === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
    document.body.classList.add('dark');
  }
}

// Native scrollable regions do not consistently react to arrow keys across
// browsers when focus is on a generic landmark. Keep keyboard access explicit
// for long schema tables while leaving touch and pointer scrolling native.
document.addEventListener('keydown', event => {
  const region = event.target.closest?.('.schema-keyboard-scroll');
  if (!region || !['ArrowRight', 'ArrowLeft'].includes(event.key)) return;
  const max = region.scrollWidth - region.clientWidth;
  if (max <= 0) return;
  event.preventDefault();
  const step = Math.max(80, Math.round(region.clientWidth * 0.7));
  region.scrollLeft = Math.max(0, Math.min(max, region.scrollLeft + (event.key === 'ArrowRight' ? step : -step)));
});

function toggleTheme() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark' ||
                 document.body.classList.contains('dark');
  const previousTokens = typeof plotTokenSnapshot === 'function' ? plotTokenSnapshot() : null;
  // Support both mechanisms (P1 uses data-theme, P2/P3 use body class)
  document.documentElement.setAttribute('data-theme', isDark ? 'light' : 'dark');
  document.body.classList.toggle('dark', !isDark);
  try { localStorage.setItem('orebit-theme', isDark ? 'light' : 'dark'); } catch(e) {}
  // Existing figures follow the new tokens; a phase re-render below may replace some.
  if (typeof restylePlots === 'function') {
    try { restylePlots(previousTokens); } catch(e) { console.warn('[Orebit] Plot restyle error:', e); }
  }
  if (typeof window.__onThemeChange === 'function') {
    try { window.__onThemeChange(); } catch(e) { console.warn('[Orebit] Theme change callback error:', e); }
  }
}

// `action` is optional: {label, onClick}. Added 2026-09-08 for Resource's
// export-preflight toasts ("No block grid yet. Run Tab 5 first.") — plain
// text that named a tab and gave no way to get there, same dead end the
// Validation panel had before a click-through existed for it. A toast auto-
// dismisses, so the button gets a longer window (6s vs 3s) to be clicked.
function toast(msg, kind = 'info', action) {
  const div = document.createElement('div');
  const colors = { info: 'var(--info)', good: 'var(--good)', warn: 'var(--warn)', bad: 'var(--bad)' };
  div.className = 'toast toast-' + kind;
  div.setAttribute('role', 'status');
  div.style.cssText = `position:fixed;bottom:16px;right:16px;background:${colors[kind] || '#0f172a'};color:white;padding:12px 16px;border-radius:8px;z-index:9999;font-size:13px;font-weight:500;box-shadow:0 20px 25px -5px rgba(15,23,42,0.18),0 8px 10px -6px rgba(15,23,42,0.08);max-width:min(420px,calc(100vw - 32px));animation:toastSlide 200ms cubic-bezier(0.16,1,0.3,1);`;
  if (action && action.label && typeof action.onClick === 'function') {
    const span = document.createElement('span');
    span.textContent = msg;
    div.appendChild(span);
    const btn = document.createElement('button');
    btn.textContent = action.label;
    btn.style.cssText = 'display:block;margin-top:8px;background:rgba(255,255,255,0.18);color:white;border:1px solid rgba(255,255,255,0.4);border-radius:6px;padding:4px 10px;font-size:12px;font-weight:600;cursor:pointer;';
    btn.onclick = () => { action.onClick(); div.remove(); };
    div.appendChild(btn);
  } else {
    div.textContent = msg;
  }
  document.body.appendChild(div);
  const dismissDelay = action ? 6000 : 3000;
  setTimeout(() => { div.style.transition='opacity 200ms,transform 200ms'; div.style.opacity='0'; div.style.transform='translateY(8px)'; }, dismissDelay - 300);
  setTimeout(() => div.remove(), dismissDelay);
}

const _dialogFocusStack = [];
function _visibleFocusTarget(el) {
  return !!el?.isConnected && !el.disabled && !el.closest('[inert]') &&
    el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
}
function _dialogFocusables(container) {
  return Array.from(container.querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]'
  )).filter(el => el.tabIndex >= 0 && _visibleFocusTarget(el));
}
function _dialogOpener(el) {
  // These menus close before opening their dialog. Return to their visible trigger.
  if (el?.closest('.orebit-help-menu')) return document.querySelector('button.orebit-help-bubble');
  if (el?.closest('.orebit-profile-menu')) return document.querySelector('button.orebit-avatar');
  return el;
}
function trapFocus(container, options = {}) {
  if (_dialogFocusStack.at(-1)?.container === container) releaseFocus(container, false);
  if (_focusTrapHandler && _focusTrapContainer) _focusTrapContainer.removeEventListener('keydown', _focusTrapHandler);
  const entry = {container, opener:_dialogOpener(options.opener || document.activeElement)};
  entry.handler = function(e) {
    if (e.key === 'Escape' && options.close) {
      e.preventDefault(); e.stopPropagation(); options.close(); return;
    }
    if (e.key !== 'Tab') return;
    const controls = _dialogFocusables(container), first = controls[0], last = controls.at(-1);
    if (!first) {e.preventDefault(); return;}
    if (e.shiftKey && (document.activeElement === first || !container.contains(document.activeElement))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !container.contains(document.activeElement))) {
      e.preventDefault(); first.focus();
    }
  };
  _dialogFocusStack.push(entry);
  _focusTrapContainer = container; _focusTrapHandler = entry.handler;
  container.addEventListener('keydown', entry.handler);
  const first = _visibleFocusTarget(options.initialFocus) ? options.initialFocus : _dialogFocusables(container)[0];
  first?.focus({preventScroll:true});
}

function releaseFocus(container, restore = true) {
  const index = container ? _dialogFocusStack.findIndex(entry => entry.container === container) : _dialogFocusStack.length - 1;
  if (index < 0) return;
  const [entry] = _dialogFocusStack.splice(index, 1);
  entry.container.removeEventListener('keydown', entry.handler);
  if (_focusTrapContainer !== entry.container) return;
  const parent = _dialogFocusStack.at(-1);
  _focusTrapContainer = parent?.container || null; _focusTrapHandler = parent?.handler || null;
  if (parent) parent.container.addEventListener('keydown', parent.handler);
  if (restore) {
    const target = _visibleFocusTarget(entry.opener) && (!parent || parent.container.contains(entry.opener))
      ? entry.opener : parent && _dialogFocusables(parent.container)[0];
    target?.focus({preventScroll:true});
  }
}

// Owners retain their existing close/remove and confirmation callbacks. Observe
// only the overlay's parent so owner refreshes/removals also release the trap.
function openModalDialog(container, options = {}) {
  container.setAttribute('role','dialog'); container.setAttribute('aria-modal','true');
  if (options.labelledby) container.setAttribute('aria-labelledby',options.labelledby);
  else if (options.label) container.setAttribute('aria-label',options.label);
  const overlay = options.overlay || container;
  overlay.__dialogOpener = _dialogOpener(options.opener || document.activeElement);
  const observer = new MutationObserver(() => {
    if (!overlay.isConnected) {observer.disconnect(); releaseFocus(container);}
  });
  observer.observe(overlay.parentNode, {childList:true});
  trapFocus(container, {...options, opener:overlay.__dialogOpener});
}

// Embedded browsers may reject native prompts; retain explicit rename/cancel there.
function promptBundleFilename(defaultName) {
  if (typeof orebitFileApi === 'function' && orebitFileApi()) return defaultName;
  try { return window.prompt('Export bundle as:', defaultName); } catch (e) {}
  return new Promise(resolve => {
    const id=document.documentElement.lang==='id', overlay=document.createElement('div');
    const form=document.createElement('form'), label=document.createElement('label'), input=document.createElement('input');
    const actions=document.createElement('div'), cancel=document.createElement('button'), save=document.createElement('button');
    overlay.id='bundleFilenameDialog';overlay.className='orebit-modal-overlay';form.className='orebit-modal modal-body';
    label.htmlFor='bundleFilename';label.textContent=id?'Nama file':'File name';
    input.id='bundleFilename';input.required=true;input.style.width='100%';input.value=defaultName;
    cancel.id='bundleFilenameCancel';cancel.type='button';cancel.className='btn secondary';cancel.textContent=id?'Batal':'Cancel';
    save.id='bundleFilenameSave';save.type='submit';save.className='btn btn-primary';save.textContent=id?'Ekspor':'Export';
    actions.style.cssText='display:flex;justify-content:flex-end;gap:8px;margin-top:16px';
    actions.append(cancel,save);form.append(label,input,actions);overlay.append(form);
    const finish=value=>{overlay.remove();releaseFocus(form);resolve(value)};
    cancel.onclick=()=>finish(null);
    form.onsubmit=e=>{e.preventDefault();input.value.trim()?finish(input.value):(input.value='',input.reportValidity())};
    const opener=document.activeElement;document.body.append(overlay);
    openModalDialog(form,{label:id?'Ekspor bundle':'Export bundle',overlay,opener,initialFocus:input,close:()=>finish(null)});input.select();
  });
}

// A series colour shown as a swatch, so the label beside it stays in readable body text.
function colorSwatch(color) {
  return '<span aria-hidden="true" style="display:inline-block;width:10px;height:10px;margin-right:6px;border-radius:2px;background:' + color + ';"></span>';
}

// Dashboard share bars: [label, value] pairs, largest first. The categorical plot
// tokens keep neighbouring bars distinct and readable in both themes; red (c3)
// is skipped so no category reads as an error.
function shareBarsHtml(entries, total, showCount) {
  const max = entries.length ? entries[0][1] || 1 : 1;
  return '<div style="display:flex;flex-direction:column;gap:6px;">' + entries.map((e, i) => {
    const label = escapeHtml(String(e[0])), pct = total ? 100 * e[1] / total : 0;
    return '<div style="display:flex;align-items:center;gap:8px;font-size:12px;">'
      + '<span style="flex:0 0 120px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:500;" title="' + label + '">' + label + '</span>'
      + '<span style="flex:1;height:20px;background:var(--border);border-radius:5px;overflow:hidden;"><span style="display:block;height:100%;width:' + Math.max(14, 100 * e[1] / max).toFixed(1) + '%;background:var(--plot-c' + [1, 2, 4, 5, 7, 6][i % 6] + ');"></span></span>'
      + '<span style="flex:0 0 76px;text-align:right;font-family:var(--font-mono);font-size:11px;color:var(--fg-mute);">' + (showCount ? e[1].toLocaleString('en-US') + ' · ' : '') + pct.toFixed(0) + '%</span>'
      + '</div>';
  }).join('') + '</div>';
}

// Shown once, after the first completed export. Support is voluntary and one-time.
function maybeShowSupportMoment() {
  // The first export of a session should simply succeed; the voluntary support
  // moment waits for a later export, so it never interrupts the first result.
  try {
    if (sessionStorage.getItem('orebit_support_export_v1') !== '1') {
      sessionStorage.setItem('orebit_support_export_v1', '1');
      return;
    }
  } catch (e) { return; }
  try {
    if (localStorage.getItem('orebit_support_moment_v1') === '1') return;
    localStorage.setItem('orebit_support_moment_v1', '1');
  } catch (e) { return; }
  const id = document.documentElement.lang === 'id';
  const d = document.createElement('div'); d.id = 'orebit-support-moment';
  d.style.cssText = 'position:fixed;inset:0;z-index:100000;background:rgba(15,23,42,.38);display:flex;align-items:center;justify-content:center;padding:20px;';
  d.innerHTML = '<div style="position:relative;max-width:390px;width:100%;background:var(--bg-card);color:var(--fg);border:1px solid var(--border);border-radius:14px;padding:24px;box-shadow:0 16px 50px rgba(0,0,0,.22);font:14px/1.55 var(--font-sans)">'
    + '<button type="button" class="support-close-btn" aria-label="' + (id ? 'Tutup' : 'Close') + '" style="position:absolute;right:8px;top:6px;width:36px;height:36px;border:0;background:none;color:var(--fg-mute);font-size:22px;cursor:pointer">×</button>'
    + '<div style="font-size:12px;text-transform:uppercase;letter-spacing:.08em;color:var(--accent);font-weight:700;margin-bottom:8px">' + (id ? 'Export selesai' : 'Export complete') + '</div>'
    + '<h2 id="supportMomentTitle" style="margin:0 0 8px;font-size:20px">' + (id ? 'Terbantu oleh Orebit?' : 'Orebit helped?') + '</h2>'
    + '<p style="margin:0 0 18px;color:var(--fg-mute)">' + (id ? 'Dukung tool, dokumentasi, dan infrastruktur secara sukarela. Sekali saja—tidak ada langganan.' : 'Support the tools, documentation, and infrastructure. One-time and voluntary—no subscription.') + '</p>'
    + '<a href="https://saweria.co/orebitindonesia" target="_blank" rel="noopener" style="display:inline-block;background:var(--accent);color:var(--bg);text-decoration:none;border-radius:8px;padding:10px 16px;font-weight:700">' + (id ? 'Dukung Orebit →' : 'Support Orebit →') + '</a>'
    + '<button type="button" class="support-dismiss-btn" style="margin-left:10px;border:0;background:none;color:var(--fg-mute);cursor:pointer;padding:10px 4px">' + (id ? 'Nanti' : 'Not now') + '</button></div>';
  document.body.appendChild(d);
  const close = () => d.remove();
  d.querySelector('.support-close-btn').addEventListener('click', close);
  d.querySelector('.support-dismiss-btn').addEventListener('click', close);
  openModalDialog(d.firstElementChild, {labelledby: 'supportMomentTitle', overlay: d, close});
}

function openHelp() {
  const ov = document.getElementById('helpOverlay');
  if (ov) { ov.classList.add('open'); trapFocus(ov, {close:closeHelp}); }
}

function closeHelp() {
  const ov = document.getElementById('helpOverlay');
  if (ov) { ov.classList.remove('open'); releaseFocus(ov); }
}

function openGlossary() {
  renderGlossaryList('');
  const ov = document.getElementById('glossaryOverlay');
  if (ov) { ov.classList.add('open'); ov.querySelector('[role="dialog"]').setAttribute('aria-modal','true'); trapFocus(ov, {close:closeGlossary}); }
}

function closeGlossary() {
  const ov = document.getElementById('glossaryOverlay');
  if (ov) { ov.classList.remove('open'); releaseFocus(ov); }
  const i = document.getElementById('glossarySearch'); if (i) i.value = '';
}

function filterGlossary(q) { renderGlossaryList(q || ''); }

let _tourOpener = null;
let _tourReturnTab = 1;
let _tourFromActive = false;

function _tourPickTarget(candidates) {
  const list = Array.isArray(candidates) ? candidates : [candidates];
  for (const sel of list) {
    if (!sel) continue;
    const el = document.querySelector(sel);
    if (!el) continue;
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return sel;
  }
  return list.find(Boolean) || null;
}

function _tourQuickSteps() {
  const isCore = document.getElementById('coreCheckSummary') !== null || document.getElementById('coreCheckSummaryImport') !== null;
  const isRes = document.getElementById('blockModelContent') !== null;
  if (isCore) {
    const ownData = document.body.classList.contains('core-own-data');
    const blockedSample = typeof window.OrebitCoreRepair?.candidate === 'function' && !!window.OrebitCoreRepair.candidate();
    const s2BodyKey = blockedSample ? 'tour.quick.s2.bodyBlocked' : ownData ? 'tour.quick.s2.bodyOwn' : 'tour.quick.s2.bodyReady';
    const s1Tab = ownData ? 2 : 1;
    const s2Tab = ownData ? 2 : 1;
    return [
      {
        titleKey: 'tour.quick.s1.title',
        bodyKey: 'tour.quick.s1.body',
        tab: s1Tab,
        candidates: ['#tab1 .workflow-actions [data-action-role="next"]', '#dropzone', '#journeyBar [data-journey-stage="1"]'],
        target: '#journeyBar [data-journey-stage="1"]',
      },
      {
        titleKey: 'tour.quick.s2.title',
        bodyKey: s2BodyKey,
        tab: s2Tab,
        candidates: ['#coreCheckSummary:not([hidden])', '#coreCheckSummaryImport:not([hidden])', '#journeyBar [data-journey-stage="2"]'],
        target: '#journeyBar [data-journey-stage="2"]',
      },
      {
        titleKey: 'tour.quick.s3.title',
        bodyKey: 'tour.quick.s3.body',
        tab: 1,
        candidates: ['#coreCheckSummary [data-check-action="estimate"]', '#coreCheckSummaryImport [data-check-action="estimate"]', '#tab1 .workflow-actions [data-check-action="estimate"]', '#journeyBar [data-journey-stage="3"]'],
        target: '#journeyBar [data-journey-stage="3"]',
      },
      {
        titleKey: 'tour.quick.s4.title',
        bodyKey: 'tour.quick.s4.body',
        tab: 1,
        candidates: ['#journeyBar [data-journey-stage="4"]', '#journeyBar [data-journey-stage="3"]'],
        target: '#journeyBar [data-journey-stage="4"]',
      },
    ];
  }
  if (isRes) {
    return [
      {
        titleKey: 'tour.quick.res.s1.title',
        bodyKey: 'tour.quick.res.s1.body',
        tab: 1,
        candidates: ['#resultSummary .result-summary-essentials-table', '#resultSummary', '#journeyBar [data-journey-stage="3"]'],
        target: '#journeyBar [data-journey-stage="3"]',
      },
      {
        titleKey: 'tour.quick.res.s2.title',
        bodyKey: 'tour.quick.res.s2.body',
        tab: 1,
        candidates: ['#resultSummary [data-summary-choose-element]', '#resultSummary .result-summary-details', '#resultSummary', '#journeyBar [data-journey-stage="3"]'],
        target: '#journeyBar [data-journey-stage="3"]',
      },
      {
        titleKey: 'tour.quick.res.s3.title',
        bodyKey: 'tour.quick.res.s3.body',
        tab: 1,
        candidates: ['#resultSummaryEstimate', '#resultSummary [data-summary-recalculate]', '#resultSummary .result-summary-actions', '#journeyBar [data-journey-stage="3"]'],
        target: '#journeyBar [data-journey-stage="3"]',
      },
      {
        titleKey: 'tour.quick.res.s4.title',
        bodyKey: 'tour.quick.res.s4.body',
        tab: 1,
        candidates: ['#resultSummaryPlots', '#resultSummary[data-state="ready"]', '#resultSummary', '#journeyMode', '#journeyBar [data-journey-stage="4"]'],
        target: '#journeyBar [data-journey-stage="4"]',
      },
    ];
  }
  return [
    {
      titleKey: 'tour.quick.assay.s1.title',
      bodyKey: 'tour.quick.assay.s1.body',
      tab: 1,
      candidates: ['#tab1 .workflow-actions', '#tab1 .workflow-dashboard', '#journeyBar [data-journey-stage="1"]'],
      target: '#journeyBar [data-journey-stage="1"]',
    },
    {
      titleKey: 'tour.quick.assay.s2.title',
      bodyKey: 'tour.quick.assay.s2.body',
      tab: 8,
      candidates: ['#tab8 .workflow-insight', '#tab8 .workflow-related', '#journeyBar [data-journey-stage="2"]'],
      target: '#journeyBar [data-journey-stage="2"]',
    },
    {
      titleKey: 'tour.quick.assay.s3.title',
      bodyKey: 'tour.quick.assay.s3.body',
      tab: 7,
      candidates: ['#tab7 .workflow-actions', '#tab7 .workflow-insight', '#journeyBar [data-journey-stage="3"]'],
      target: '#journeyBar [data-journey-stage="3"]',
    },
    {
      titleKey: 'tour.quick.assay.s4.title',
      bodyKey: 'tour.quick.assay.s4.body',
      tab: 13,
      candidates: ['#tab13 .workflow-actions', '#tab13 .workflow-insight', '#journeyBar [data-journey-stage="4"]'],
      target: '#journeyBar [data-journey-stage="4"]',
    },
  ];
}

function _tourDetailedSteps() {
  if (!window.__BASE_TOUR_STEPS && Array.isArray(window.TOUR_STEPS)) {
    window.__BASE_TOUR_STEPS = window.TOUR_STEPS.map(s => ({ ...s }));
  }
  const base = (window.__BASE_TOUR_STEPS || window.TOUR_STEPS || []).map(s => ({ ...s }));
  if (window.__tourPhaseId === 'p1' && base.length >= 2) {
    const blockedSample = typeof window.OrebitCoreRepair?.candidate === 'function' && !!window.OrebitCoreRepair.candidate();
    const ownData = document.body.classList.contains('core-own-data');
    if (ownData) {
      base[1].titleKey = 'tour.p1.s2.titleOwn';
      base[1].bodyKey = 'tour.p1.s2.bodyOwn';
    } else if (!blockedSample) {
      base[1].titleKey = 'tour.p1.s2.titleReady';
      base[1].bodyKey = 'tour.p1.s2.bodyReady';
    }
  }
  return base;
}

function _tourBuildSteps() {
  return document.body.classList.contains('journey-quick') ? _tourQuickSteps() : _tourDetailedSteps();
}

function _tourStartIndex(steps, returnTab, fromActive) {
  if (!fromActive || !steps.length) return 0;
  if (document.body.classList.contains('journey-quick')) {
    const cur = Number(document.querySelector('#journeyBar [aria-current="step"]')?.dataset?.journeyStage || 1);
    return Math.max(0, Math.min(steps.length - 1, cur - 1));
  }
  const exact = steps.findIndex(s => s.tab === returnTab);
  if (exact >= 0) return exact;
  const stage = window.OrebitJourney?.stageOf?.(returnTab);
  if (stage) {
    const sameStage = steps.findIndex(s => s.tab && window.OrebitJourney?.stageOf?.(s.tab) === stage);
    if (sameStage >= 0) return sameStage;
  }
  return 0;
}

function startTour(options = {}) {
  if (window._tourActive) return;
  _tourOpener = _dialogOpener(document.activeElement);
  _tourReturnTab = Array.from(document.querySelectorAll('nav.tabs .tab')).findIndex(b=>b.classList.contains('active')) + 1;
  _tourFromActive = !!(options && options.fromActive);
  const steps = _tourBuildSteps();
  window.TOUR_STEPS = steps;
  _tourIdx = _tourStartIndex(steps, _tourReturnTab, _tourFromActive);
  window._tourActive = true;
  _tourRender();
  const card = document.getElementById('tourCard');
  card.setAttribute('aria-modal','true');
  trapFocus(card);
  localStorage.setItem('orebit-tour-seen-' + (window.__tourPhaseId || 'x'), '1');
}

function _tourPosition() {
  if (!window._tourActive) return;
  const step = window.TOUR_STEPS[_tourIdx], card=document.getElementById('tourCard'), spot=document.getElementById('tourSpotlight');
  const target=step?.target ? document.querySelector(step.target) : null;
  let rect=target?.getBoundingClientRect();
  if(rect && (!rect.width || !rect.height || rect.top<0 || rect.bottom>innerHeight || rect.left<0 || rect.right>innerWidth)) rect=null;
  const width=card.getBoundingClientRect().width, height=card.getBoundingClientRect().height, gap=12;
  let left=(innerWidth-width)/2, top=(innerHeight-height)/2;
  if(rect){
    left=rect.left;
    if(rect.bottom+gap+height<=innerHeight-gap)top=rect.bottom+gap;
    else if(rect.top-gap-height>=gap)top=rect.top-gap-height;
    spot.style.cssText=`display:block;top:${Math.max(0,rect.top-4)}px;left:${Math.max(0,rect.left-4)}px;width:${Math.min(innerWidth,rect.width+8)}px;height:${rect.height+8}px`;
  } else spot.style.display='none';
  card.style.left=Math.max(gap,Math.min(innerWidth-width-gap,left))+'px';
  card.style.top=Math.max(gap,Math.min(innerHeight-height-gap,top))+'px';
}
function _tourRender() {
  if (!window._tourActive) return;
  const steps = _tourBuildSteps();
  window.TOUR_STEPS = steps;
  const step = steps[_tourIdx];
  if (!step) return;
  const active=Array.from(document.querySelectorAll('nav.tabs .tab')).findIndex(b=>b.classList.contains('active'))+1;
  // Tour visits visible controls only. It never clicks Apply, Compute or Review.
  if(step.tab && active!==step.tab && typeof showTab==='function')showTab(step.tab);
  if(step.candidates)step.target=_tourPickTarget(step.candidates);
  const targetEl=step.target?document.querySelector(step.target):null;
  const detailsParent=targetEl?.closest('details:not([open])');
  if(detailsParent)detailsParent.open=true;
  const card=document.getElementById('tourCard');
  document.getElementById('tourOverlay').classList.add('open');
  document.getElementById('tourStepInfo').textContent=window.__t('tour.stepInfo').replace('{n}',_tourIdx+1).replace('{total}',steps.length);
  document.getElementById('tourTitle').textContent=step.titleKey?window.__t(step.titleKey):step.title;
  document.getElementById('tourBody').textContent=step.bodyKey?window.__t(step.bodyKey):step.body;
  document.getElementById('tourPrev').textContent=window.__t('tour.prev');
  document.getElementById('tourPrev').style.display=_tourIdx>0?'':'none';
  document.getElementById('tourNext').textContent=window.__t(_tourIdx===steps.length-1?'tour.done':'tour.next');
  card.style.display='';
  targetEl?.scrollIntoView({block:'center',behavior:'instant'});
  _tourPosition();
  requestAnimationFrame(_tourPosition);
  document.getElementById('tourNext').focus({preventScroll:true});
}
window.addEventListener('resize',_tourPosition);
window.addEventListener('scroll',_tourPosition,{passive:true});

function tourNext() {
  if (_tourIdx < window.TOUR_STEPS.length - 1) { _tourIdx++; _tourRender(); }
  else tourSkip();
}

function tourPrev() { if (_tourIdx > 0) { _tourIdx--; _tourRender(); } }

function tourSkip() {
  window._tourActive = false;
  releaseFocus();
  if (_tourReturnTab && typeof showTab==='function') showTab(_tourReturnTab);
  if (_tourOpener?.isConnected) _tourOpener.focus({preventScroll:true});
  document.getElementById('tourOverlay').classList.remove('open');
  document.getElementById('tourCard').style.display = 'none';
  document.getElementById('tourSpotlight').style.display = 'none';
  localStorage.setItem('orebit-tour-seen-' + (window.__tourPhaseId || 'x'), '1');
}

function _focusWorkflowDestination(n, previousFocus) {
  const workflowNavigation = previousFocus?.matches('button') &&
    ((previousFocus.closest('.assay-workflow-card') &&
      previousFocus.closest('.workflow-actions,.workflow-step-links,.workflow-related')) ||
     previousFocus.closest('.workflow-stage-bar'));
  // A continuation may disable its initiating button while its owner computes.
  // Retain that exact origin; do not move focus if the user chose another control.
  if (workflowNavigation) requestAnimationFrame(() => {
    const panel = document.getElementById('tab' + n);
    if (!_visibleFocusTarget(previousFocus) &&
        (document.activeElement === previousFocus || document.activeElement === document.body) &&
        panel?.isConnected && panel.classList.contains('active')) {
      panel.setAttribute('tabindex','-1'); panel.focus({preventScroll:true});
    }
  });
}

function _activateTab(n) {
  const previousFocus = document.activeElement;
  document.querySelectorAll('nav.tabs .tab').forEach((b, i) => {
    b.classList.toggle('active', i === n - 1);
    if (i === n - 1) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  // Main-stage and related-tool actions call showTab directly, without a
  // sidebar click. Keep the header's current location in the same router.
  const crumb = document.getElementById('orebitCrumb');
  if (crumb) {
    const quickHome = n === 1 && document.body.classList.contains('journey-quick');
    const name = (document.querySelector('nav.tabs .tab.active')?.textContent || '').trim();
    if (!quickHome) {
      crumb.textContent = name;
      crumb.style.display = name ? 'inline-flex' : 'none';
    }
  }
  document.querySelectorAll('.panel').forEach((p, i) => {
    p.classList.toggle('active', i === n - 1);
  });
  _syncTabAccessibility();
  // Workflow buttons can disappear or become hidden when their destination is
  // rendered. Announce the existing named stage after the owner finishes, without
  // adding a persistent tab stop or moving focus from an editable control.
  _focusWorkflowDestination(n, previousFocus);
  window.__updateMobileNavigation?.();
  try { _injectTabHelp(n); } catch (e) { /* non-fatal */ }
  try { _collapseTabHelpOnTouch(); } catch (e) { /* non-fatal */ }
}

function _syncTabAccessibility() {
  const rail = document.querySelector('nav.tabs');
  if (!rail) return;
  rail.setAttribute('aria-label', window.__t?.('flow.workflow') || 'Workflow');
  // This is a named navigation landmark, not an ARIA widget with an
  // orientation contract. Keep orientation in CSS/layout only.
  rail.removeAttribute('aria-orientation');
  rail.querySelectorAll('.tab').forEach((tab, i) => {
    if (!tab.id) tab.id = 'orebit-tab-' + (i + 1);
    const panel = document.getElementById('tab' + (i + 1));
    if (panel) {tab.setAttribute('aria-controls', panel.id); panel.setAttribute('aria-labelledby', tab.id);}
    tab.tabIndex = tab.classList.contains('active') ? 0 : -1;
  });
  if (rail.dataset.keyboardBound) return;
  rail.dataset.keyboardBound = 'true';
  // Capture before legacy phase handlers. The guided rail's visual order differs
  // from source order, and undisclosed advanced tools must not receive focus.
  rail.addEventListener('keydown', e => {
    if (!['ArrowRight','ArrowDown','ArrowLeft','ArrowUp','Home','End'].includes(e.key)) return;
    const origin = e.target.closest('.tab');
    if (!origin) return;
    const tabs = Array.from(rail.querySelectorAll('.tab')).filter(_visibleFocusTarget)
      .sort((a,b) => (Number(getComputedStyle(a).order)||0) - (Number(getComputedStyle(b).order)||0));
    const index = tabs.indexOf(origin);
    if (index < 0 || !tabs.length) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const target = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs.at(-1) :
      tabs[(index + (['ArrowLeft','ArrowUp'].includes(e.key) ? -1 : 1) + tabs.length) % tabs.length];
    target.click(); target.focus({preventScroll:true});
  }, true);
}

// Fold the per-tab help box down to its title on touch devices, measured
// 2026-09-05 at 104px / 16.5% of the distance to the first data row on a
// 375px Collar tab (docs/PLAN-uiux-2.2-2.5.md §3.2). `_injectTabHelp(n)`
// rebuilds `.tab-help` as a plain <div><strong>/<span></div> on every tab
// switch AND every language switch (it always removes the old node first),
// so this cannot be a one-time page-load transform -- it has to re-run after
// every call to _injectTabHelp, which is why it lives right next to that
// call here and in i18n/index.js's applyLanguage, not in a DOMContentLoaded
// listener. Desktop is untouched: gated on pointer:coarse, not on width, per
// the same reasoning as v194_shell.css's touch-target block -- a narrow
// desktop window is not a finger.
function _collapseTabHelpOnTouch() {
  if (!window.matchMedia || !window.matchMedia('(pointer:coarse)').matches) return;
  const box = document.querySelector('.panel.active > .tab-help[data-auto="1"]');
  if (!box || box.tagName === 'DETAILS') return;
  const title = box.querySelector('strong');
  const body = box.querySelector('span');
  if (!title || !body) return; // no description to hide -- nothing to collapse
  const details = document.createElement('details');
  details.className = box.className;
  details.setAttribute('data-auto', '1');
  const summary = document.createElement('summary');
  summary.appendChild(title);
  details.appendChild(summary);
  details.appendChild(body);
  box.replaceWith(details);
}

function dismissDemoBanner() {
  localStorage.setItem('orebit-demo-dismissed', '1');
  refreshDemoBanner();
}

function refreshDemoBanner() {
  // One always-present line naming the data on screen, replacing the
  // dismissable SAMPLE DATA warning that preceded it (2026-09-06).
  //
  // Two problems with the old one. It could be dismissed permanently, and the
  // flag had no expiry or version key — so the strip that existed to stop a
  // screenshot or an exported report being mistaken for real work was one
  // click away from never appearing again, on a shared laptop included. And it
  // said nothing at all when you WERE on your own data, so "which dataset is
  // this?" stayed unanswered in the case where the answer matters most.
  //
  // So: not dismissable, one line, and it always states the source. Sample,
  // your own import, or a restored project each get their own reading. The
  // per-table detail on a partial import is deliberate — loading three of four
  // CSVs and leaving Geology on the built-in example is exactly the state that
  // produced the original confusion.
  const bar = document.getElementById('dataSourceBar');
  if (!bar) return;
  const txt = document.getElementById('dataSourceText');
  const isSample = (typeof window.__isSampleData === 'function')
    ? window.__isSampleData() : false;

  // Phases expose different truths; use what each actually records rather than
  // inventing a filename none of them store.
  let project = null;
  try { project = (typeof STATE !== 'undefined' && STATE.currentProjectName) || null; } catch (e) {}
  if (!project) {
    try {
      const n = (typeof DATA !== 'undefined' && DATA.name) || null;
      if (n && !/sample|thalanga|embedded/i.test(String(n))) project = n;
    } catch (e) {}
  }

  // Core tracks sample-vs-yours per table, which is the only place a partial
  // import can be described honestly.
  let mixed = null;
  try {
    if (typeof STATE !== 'undefined' && STATE.isSample) {
      const names = Object.keys(STATE.isSample);
      // A table the upload emptied (no file given for it) is not "still
      // built-in" -- it holds nothing. Babbitt has no geology file; the bar
      // used to read "Partly sample data -- still built-in: geology".
      const still = names.filter(k => STATE.isSample[k] && !(Array.isArray(STATE[k]) && STATE[k].length === 0));
      if (still.length && still.length < names.length) {
        mixed = { still, total: names.length };
      }
    }
  } catch (e) {}

  const T = (k, fallback) => (typeof t === 'function' ? t(k) : null) || fallback;
  let kind, label, asHtml = false;
  if (mixed) {
    kind = 'warn';
    label = T('ds.mixed', 'Partly sample data — still built-in: {tables}')
      .replace('{tables}', mixed.still.join(', '));
  } else if (isSample) {
    kind = 'warn';
    // The only branch with a link, and the only one rendered as HTML: the
    // string is a static translation with no interpolated value, unlike
    // ds.project below whose {name} comes from user-controlled project/file
    // naming and must stay text-only.
    asHtml = true;
    label = T('ds.sample', 'Sample data — a built-in example, not your data. <a href="#" data-goto-tab="2">Import your own →</a>');
  } else if (project && /^(master-estimation|drillhole-clean)[\w.-]*\.csv$/i.test(project)) {
    // A file handed over by the previous module is the user's data from that step, not a project they named.
    kind = 'ok';
    label = T('ds.handoff', 'Your data — from the previous step');
  } else if (project) {
    kind = 'ok';
    label = T('ds.project', 'Your data — project "{name}"').replace('{name}', project);
  } else {
    kind = 'ok';
    label = T('ds.own', 'Your data — imported this session');
  }

  bar.className = 'data-source-bar ' + kind;
  if (txt) { if (asHtml) txt.innerHTML = label; else txt.textContent = label; }
  bar.style.display = '';
}

// ── "How to read this" links into the embedded documentation ────────────────
// Long interpretive help used to sit inline under each plot and panel — up to
// 73 words for a single chart. The same material, in more depth, is already in
// the docs that help_panel.js embeds (they are generated from one source by
// sites/geosuite.orebit.id/docs/docs-tool.py, so the app and the website cannot
// drift). Measured 2026-09-06: ~19 such blocks carried ~600 words between the
// three phases.
//
// So the captions keep one sentence saying what the plot IS, and link the
// "how do I read it / what does good look like" half to the matching docs page.
// The panel is embedded, not fetched, so this still works with no connection —
// which is why these are not plain links to geosuite.orebit.id/docs.
//
// The anchor lives inside the translated string (rendered via innerHTML, same
// as the Lucide icons already embedded in panel titles). One delegated listener
// handles every one of them, so no locale string ever carries inline JS.
document.addEventListener('click', function (e) {
  const a = e.target.closest && e.target.closest('a[data-docs]');
  if (!a) return;
  e.preventDefault();
  const rawRoute = a.getAttribute('data-docs') || '';
  const hashAt = rawRoute.indexOf('#');
  const route = hashAt >= 0 ? rawRoute.slice(0, hashAt) : rawRoute;
  const symptom = hashAt >= 0 ? rawRoute.slice(hashAt + 1) : null;
  // Optional row to land on. ref/plots is one page covering every chart in all
  // three modules, so without this a caption drops the reader at the top of it
  // and leaves them hunting for their own plot.
  const find = a.getAttribute('data-docs-find');
  if (window.OrebitHelp && typeof window.OrebitHelp.open === 'function') {
    window.OrebitHelp.open(route, symptom, find);
  } else if (typeof toast === 'function') {
    // help_panel.js is injected by the build's patcher. If someone opens a raw
    // phase file straight from exe-wrapper/pywebview/phases/ it will be absent;
    // say so rather than dead-clicking.
    toast(typeof t === 'function' ? t('docs.unavailable') : 'Documentation panel unavailable.', 'warn');
  }
});

// "Import your own →" inside the sample-data banner — same-page tab switch,
// not a docs route, so it gets its own attribute rather than overloading
// data-docs. Tab index is 2 in all three phases (Core's Import tab, Assay's
// and Resource's Upload tab), matching the onboarding "Open Import" button
// already hardcoding the same index elsewhere in these phases.
document.addEventListener('click', function (e) {
  const a = e.target.closest && e.target.closest('a[data-goto-tab]');
  if (!a) return;
  e.preventDefault();
  const idx = parseInt(a.getAttribute('data-goto-tab'), 10);
  if (typeof showTab === 'function' && !isNaN(idx)) showTab(idx);
});

// Exposed so applyLanguage() can re-render this line on a language switch.
window.refreshDemoBanner = refreshDemoBanner;
