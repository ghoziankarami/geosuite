/* NAV-02: unified workspace shell bridge. Standalone modules never install a
   listener or emit a message, so behaviour without ?embed=1 is unchanged. */
(function () {
  'use strict';

  var embed = false;
  try { embed = new URLSearchParams(location.search).get('embed') === '1'; } catch (e) { embed = false; }
  if (embed) document.documentElement.classList.add('orebit-embed');

  function engineName() {
    var match = location.pathname.match(/(Core|Assay|Resource)\.html$/);
    return match ? match[1].toLowerCase() : '';
  }

  function activeTab() {
    var panel = document.querySelector('.panel.active');
    var match = panel && /^tab(\d+)$/.exec(panel.id);
    return match ? Number(match[1]) : 1;
  }

  function resizeVisiblePlots() {
    if (typeof Plotly === 'undefined' || !Plotly.Plots || !Plotly.Plots.resize) return;
    requestAnimationFrame(function () {
      document.querySelectorAll('.js-plotly-plot').forEach(function (el) {
        if (el.offsetParent !== null && el.clientWidth > 0) {
          try { Plotly.Plots.resize(el); } catch (_) { /* plot not ready */ }
        }
      });
    });
  }

  function navigateTab(tab) {
    var n = Number(tab);
    if (!Number.isFinite(n)) return;
    if (typeof window.showTab === 'function') {
      try { window.showTab(n); } catch (e) { console.warn('[orebit shell navigate]', e); }
    }
    resizeVisiblePlots();
  }

  function applyTheme(theme) {
    var next = theme === 'dark' ? 'dark' : 'light';
    var previousTokens = typeof plotTokenSnapshot === 'function' ? plotTokenSnapshot() : null;
    document.documentElement.setAttribute('data-theme', next);
    if (document.body) document.body.classList.toggle('dark', next === 'dark');
    try { localStorage.setItem('orebit-theme', next); } catch (e) { /* storage blocked */ }
    if (typeof restylePlots === 'function') {
      try { restylePlots(previousTokens); } catch (e) { console.warn('[orebit shell restyle]', e); }
    }
    if (typeof window.__onThemeChange === 'function') {
      try { window.__onThemeChange(next); } catch (e) { console.warn('[orebit shell theme]', e); }
    }
  }

  function applyLang(lang) {
    if (typeof window.applyLanguage === 'function') {
      try { window.applyLanguage(lang === 'id' ? 'id' : 'en'); } catch (e) { console.warn('[orebit shell lang]', e); }
    }
  }

  var localDatasetRev = 0;
  function bumpDatasetRevision() {
    // The shell numbers datasets for all phases, so an upload in one phase never
    // looks older than, or equal to, a dataset loaded in another.
    try { localDatasetRev = ++window.parent.OrebitShell.datasetRevision; } catch (e) { localDatasetRev += 1; }
    try { window.__orebitDatasetRev = localDatasetRev; } catch (e) { /* ignore */ }
    return localDatasetRev;
  }

  function currentIsSample() {
    if (typeof window.__isSampleData === 'function') return !!window.__isSampleData();
    if (typeof STATE !== 'undefined' && STATE && typeof STATE.usingSample === 'boolean') return STATE.usingSample;
    return false;
  }

  function stateSummary() {
    var summary = {};
    try {
      var eng = engineName();
      summary.engine = eng;
      if (typeof STATE !== 'undefined' && STATE && Array.isArray(STATE.collar)) {
        summary.holes = STATE.collar.length;
        summary.rawIntervals = Array.isArray(STATE.assay) ? STATE.assay.length : 0;
        summary.rows = summary.rawIntervals;
        summary.composites = Array.isArray(STATE.composite) ? STATE.composite.length : null;
        summary.origin = STATE.usingSample
          ? 'sample'
          : ((summary.holes > 0 || summary.rawIntervals > 0) ? 'uploaded' : 'empty');
        summary.element = '';
        if (window.OrebitCoreDomain && typeof window.OrebitCoreDomain.capture === 'function') {
          var domain = window.OrebitCoreDomain.capture();
          summary.hasDomainSolid = !!(domain && Array.isArray(domain.domains) && domain.domains.length);
        }
      }
      if (typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.rows)) {
        summary.rows = DATA.rows.length;
        if (eng === 'assay') {
          summary.rawIntervals = DATA.rows.length;
          summary.composites = null;
        } else {
          summary.composites = DATA.rows.length;
        }
        var isSample = currentIsSample();
        summary.origin = isSample ? 'sample' : (DATA.rows.length > 0 ? 'uploaded' : 'empty');
        if (typeof setupState !== 'undefined' && setupState && setupState.element) summary.element = setupState.element;
        else if (typeof primaryElement === 'function') summary.element = primaryElement();
        else summary.element = '';
      }
      if (typeof estimState !== 'undefined' && estimState) summary.estimDone = !!estimState.done;
      summary.revision = typeof window.__orebitDatasetRev === 'number' ? window.__orebitDatasetRev : localDatasetRev;
    } catch (e) { /* state not ready */ }
    return summary;
  }

  var seq = 0;
  function newId() { return engineName() + '-' + (++seq) + '-' + Date.now(); }

  function post(type, payload, id) {
    if (!embed) return;
    try {
      window.parent.postMessage({ proto: 'orebit-shell-v1', id: id || newId(), type: type, payload: payload || {} }, location.origin);
    } catch (e) { console.warn('[orebit shell post]', e); }
  }

  function emitState() {
    post('engine:state', { engine: engineName(), activeTab: activeTab(), summary: stateSummary(), nodeStatuses: {} });
  }

  // Assay and Resource call this on every dataset switch. A handoff keeps the revision
  // of the dataset it came from. Deferred: the import finishes its own state first.
  function datasetActivated(isHandoff) {
    if (!embed) return;
    setTimeout(function () {
      if (!isHandoff && !currentIsSample()) bumpDatasetRevision();
      emitState();
    }, 0);
  }

  function captureExport(run) {
    var previous = window.__orebitCaptureDownload;
    var got = null;
    window.__orebitCaptureDownload = function (name, content) {
      if (!got) got = { name: String(name), text: String(content) };
    };
    var restore = function () { window.__orebitCaptureDownload = previous; };
    var out;
    try { out = run(); } catch (e) { restore(); console.warn('[orebit shell export]', e); return Promise.resolve(null); }
    if (out && typeof out.then === 'function') {
      return out.then(function () { return got; }, function (e) { console.warn('[orebit shell export]', e); return got; })
        .then(function (value) { restore(); return value; });
    }
    restore();
    return Promise.resolve(got);
  }

  function exportMaster() {
    return captureExport(function () { return exportMasterCSV(); });
  }

  function exportComposites() {
    return captureExport(function () { return exportMasterForEstimation({ _allowStale: true }); });
  }

  function exportDomain() {
    var owner = window.OrebitCoreDomain;
    if (!owner) return Promise.resolve(null);
    var pending = typeof window.__orebitDomainHandoff === 'function'
      ? window.__orebitDomainHandoff(null)
      : Promise.resolve(owner.exportState ? owner.exportState() : null);
    return Promise.resolve(pending).then(function (domain) {
      if (!domain) return null;
      return { name: 'core-domain.json', text: JSON.stringify(domain) };
    }).catch(function (e) { console.warn('[orebit shell domain export]', e); return null; });
  }

  function verifyImport() {
    var loaded = false;
    try { loaded = typeof STATE !== 'undefined' && STATE && Array.isArray(STATE.collar) && STATE.collar.length > 0; } catch (e) { loaded = false; }
    if (!loaded && typeof resetToSample === 'function') { try { resetToSample(); } catch (e) { /* sample unavailable */ } }
    return loaded;
  }

  var STEP_MAP = {
    'core.import': [verifyImport],
    'core.validation': ['_p1RunValidationChecks'],
    'core.desurvey': ['computeDesurvey', 'computeMerge', 'export:core_master'],
    'core.domain': [],
    'assay.qaqc': ['runValidationChecks'],
    'assay.stats': [function () { navigateTab(8); }],
    'assay.domain_stats': [function () { navigateTab(11); }],
    'assay.composite': ['computeComposites', 'export:assay_composites'],
    'res.setup': ['validateResourceCalculationContext'],
    'res.variogram': ['computeVariogram', 'autoFitVariogram'],
    'res.block': ['generateBlocks'],
    'res.estimate': ['runEstimation'],
    'res.report': ['runCrossVal', 'computeGT'],
    'res.view3d': [function () { navigateTab(11); }]
  };

  function countBlocking(result) {
    if (!Array.isArray(result)) return 0;
    var count = 0;
    result.forEach(function (check) { if (check && check.severity === 'fail') count++; });
    return count;
  }

  function runStep(payload) {
    var nodeId = String(payload.nodeId || '');
    var requestId = payload.requestId;
    var steps = STEP_MAP[nodeId];
    if (!steps) {
      post('engine:stepBlocked', { requestId: requestId, nodeId: nodeId, reason: 'unknown_node', message: 'Unknown nodeId' });
      return;
    }
    Promise.resolve().then(async function () {
      var blocking = 0;
      for (var i = 0; i < steps.length; i++) {
        var step = steps[i];
        if (typeof step === 'function') { await step(); continue; }
        if (typeof step === 'string' && step.indexOf('export:') === 0) {
          var captured = step === 'export:core_master' ? await exportMaster() : await exportComposites();
          if (!captured) throw new Error('EXPORT_UNAVAILABLE');
          continue;
        }
        var fn = window[step];
        if (typeof fn !== 'function') throw new Error('Missing engine function: ' + step);
        var result = await fn();
        if (nodeId === 'core.validation') blocking += countBlocking(result);
      }
      if (nodeId === 'res.setup') {
        if (typeof setupState === 'undefined' || !setupState || !setupState.element) {
          post('engine:stepBlocked', { requestId: requestId, nodeId: nodeId, reason: 'choose_element', message: 'Select target grade element' });
          emitState();
          return;
        }
        if (typeof resourceGradeUnitValid === 'function' && !resourceGradeUnitValid(setupState.element)) {
          post('engine:stepBlocked', { requestId: requestId, nodeId: nodeId, reason: 'missing_unit', message: 'Confirm grade unit' });
          emitState();
          return;
        }
      }
      if (blocking > 0) {
        post('engine:stepBlocked', { requestId: requestId, nodeId: nodeId, reason: 'blocking_findings', message: '', count: blocking });
      } else {
        post('engine:stepDone', { requestId: requestId, nodeId: nodeId, summary: stateSummary() });
      }
      emitState();
    }).catch(function (error) {
      post('engine:stepBlocked', { requestId: requestId, nodeId: nodeId, reason: 'compute_failed', message: String((error && error.message) || error) });
    });
  }

  function ingestData(payload) {
    var text = typeof payload.csvText === 'string' ? payload.csvText : '';
    if (!text) return;
    if (typeof payload.rev === 'number') {
      localDatasetRev = payload.rev;
      try { window.__orebitDatasetRev = localDatasetRev; } catch (e) { /* ignore */ }
    }
    var record = {
      name: String(payload.name || 'handoff.csv'),
      text: text,
      domain: payload.domain,
      sample: payload.sample === true
    };
    var owner = window.OrebitHandoff;
    var staged = owner && typeof owner.ingestRecord === 'function'
      ? owner.ingestRecord(record)
      : Promise.resolve(false);
    Promise.resolve(staged).then(function (ok) {
      if (!ok) {
        var input = document.getElementById('fileInput');
        if (!input || typeof DataTransfer === 'undefined' || typeof File === 'undefined') {
          post('engine:stepBlocked', { requestId: payload.requestId, nodeId: engineName() + '.import', reason: 'ingest_unavailable', message: 'fileInput/DataTransfer unavailable' });
          return;
        }
        var file = new File([text], record.name, { type: 'text/csv' });
        var dt = new DataTransfer();
        dt.items.add(file);
        input.files = dt.files;
        window.__orebitHandoffRefresh = true;
        try { window.__orebitSampleHandoff = record.sample; } catch (e) { /* ignore */ }
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      post('engine:dirty', { engine: engineName(), nodeId: engineName() + '.import', reason: 'source-changed' });
    }).catch(function (error) {
      post('engine:stepBlocked', { requestId: payload.requestId, nodeId: engineName() + '.import', reason: 'ingest_unavailable', message: String((error && error.message) || error) });
    });
  }

  function exportPayload(payload) {
    var kind = payload.kind;
    var requestId = payload.requestId;
    var run;
    if (kind === 'core_master') run = exportMaster;
    else if (kind === 'assay_composites') run = exportComposites;
    else if (kind === 'core_domain') run = exportDomain;
    else {
      post('engine:stepBlocked', { requestId: requestId, nodeId: 'export:' + kind, reason: 'unknown_kind', message: 'Unknown export kind' });
      return;
    }
    Promise.resolve().then(run).then(function (captured) {
      if (!captured) throw new Error('EXPORT_UNAVAILABLE');
      post('engine:stepDone', { requestId: requestId, nodeId: 'export:' + kind, summary: { kind: kind, name: captured.name, csvText: captured.text } });
    }).catch(function (error) {
      post('engine:stepBlocked', { requestId: requestId, nodeId: 'export:' + kind, reason: 'export_failed', message: String((error && error.message) || error) });
    });
  }

  function cancelRun() {
    try { if (typeof window.cancelComputePipeline === 'function') window.cancelComputePipeline('shell-cancel'); } catch (e) { /* ignore */ }
    try { if (typeof window.cancelEstimation === 'function') window.cancelEstimation(); } catch (e) { /* ignore */ }
  }

  function onMessage(event) {
    if (event.origin !== window.location.origin) return;
    if (event.source !== window.parent) return;
    var data = event.data;
    if (!data || data.proto !== 'orebit-shell-v1') return;
    var payload = data.payload || {};
    switch (data.type) {
      case 'shell:init':
        if (payload.lang) applyLang(payload.lang);
        if (payload.theme) applyTheme(payload.theme);
        if (payload.initialTab != null) navigateTab(payload.initialTab);
        post('engine:ready', { engine: engineName(), activeTab: activeTab() }, data.id);
        emitState();
        break;
      case 'shell:navigate':
        navigateTab(payload.tab);
        emitState();
        break;
      case 'shell:theme':
        applyTheme(payload.theme);
        break;
      case 'shell:lang':
        applyLang(payload.lang);
        break;
      case 'shell:resize':
        resizeVisiblePlots();
        break;
      case 'shell:ingestData':
        ingestData(payload);
        break;
      case 'shell:runStep':
        runStep(payload);
        break;
      case 'shell:exportPayload':
        exportPayload(payload);
        break;
      case 'shell:cancelRun':
        cancelRun();
        break;
      case 'shell:toggleAi':
        if ((window.__OREBIT_RT__ || window.__OREBIT_DESKTOP__) && typeof window.__orebitToggleDesktopAi === 'function') {
          try { window.__orebitToggleDesktopAi(); } catch (e) { console.warn('[orebit shell mcp]', e); }
        } else if (window.OrebitChat && typeof window.OrebitChat.toggle === 'function') {
          try { window.OrebitChat.toggle(); } catch (e) { console.warn('[orebit shell ai]', e); }
        }
        break;
      case 'shell:frameActive':
        if (payload && payload.active) {
          if (typeof window.__orebitSyncMcp === 'function') window.__orebitSyncMcp();
        } else if (typeof window.__orebitStopMcp === 'function') {
          window.__orebitStopMcp();
        }
        break;
      default:
        break;
    }
  }

  var NAV_BY_MODULE = { Core: 'core.import', Assay: 'assay.qaqc', Resource: 'res.setup' };

  function moduleNodeId(target) {
    return NAV_BY_MODULE[target] || null;
  }

  function requestNav(targetNodeId, handoff) {
    if (!targetNodeId) return;
    var body = { targetNodeId: targetNodeId };
    if (handoff) body.handoff = handoff;
    post('engine:requestNav', body);
  }

  function interceptModuleLinks() {
    document.addEventListener('click', function (event) {
      var anchor = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!anchor) return;
      var href = anchor.getAttribute('href') || '';
      var match = href.match(/^(Core|Assay|Resource)\.html(?:[?#].*)?$/);
      if (!match) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      requestNav(/workflow=domain/.test(href) ? 'core.domain' : moduleNodeId(match[1]));
    }, true);
  }

  function wrapHandoff() {
    var handoff = window.OrebitHandoff;
    if (!handoff) return;
    ['send', 'sendSameWindow'].forEach(function (name) {
      var original = handoff[name];
      if (typeof original !== 'function') return;
      handoff[name] = function (target, exportFn) {
        var nodeId = moduleNodeId(target);
        if (!nodeId) return original.apply(this, arguments);
        if (typeof exportFn === 'function') {
          return captureExport(exportFn).then(function (captured) {
            requestNav(nodeId, captured ? { name: captured.name, csvText: captured.text, source: engineName(), sample: currentIsSample(), rev: typeof window.__orebitDatasetRev === 'number' ? window.__orebitDatasetRev : localDatasetRev } : null);
            return true;
          });
        }
        requestNav(nodeId);
        return Promise.resolve(true);
      };
    });
    if (typeof handoff.sendFile === 'function') {
      var originalFile = handoff.sendFile;
      handoff.sendFile = function (target, file) {
        var nodeId = moduleNodeId(target);
        if (!nodeId) return originalFile.apply(this, arguments);
        if (file && typeof file.text === 'function') {
          return file.text().then(function (text) {
            requestNav(nodeId, { name: String(file.name || 'handoff.csv'), csvText: String(text || ''), source: engineName(), sample: currentIsSample(), rev: typeof window.__orebitDatasetRev === 'number' ? window.__orebitDatasetRev : localDatasetRev });
            return true;
          });
        }
        requestNav(nodeId);
        return Promise.resolve(true);
      };
    }
    if (typeof handoff.sendProjectSameWindow === 'function') {
      var originalProj = handoff.sendProjectSameWindow;
      handoff.sendProjectSameWindow = function (target) {
        var nodeId = moduleNodeId(target);
        if (nodeId) { requestNav(nodeId); return Promise.resolve(true); }
        return originalProj.apply(this, arguments);
      };
    }
    var originalCore = handoff.sendCoreProject;
    if (typeof originalCore === 'function') {
      handoff.sendCoreProject = function () {
        requestNav('core.domain');
        return Promise.resolve(true);
      };
    }
  }

  var installed = false;
  function setup() {
    if (installed || !embed) return;
    installed = true;
    window.addEventListener('message', onMessage);
    interceptModuleLinks();
    wrapHandoff();
    var input = document.getElementById('fileInput');
    if (input) {
      input.addEventListener('change', function () {
        post('engine:dirty', { engine: engineName(), nodeId: engineName() + '.import', reason: 'source-changed' });
      });
    }
  }

  if (!embed) return;

  // Same-origin split only. Core owns editing, history and the active plane.
  if (engineName() === 'core') window.orebitSectionStudio = function () {
    try {
      const shell = parent.document.getElementById('shell');
      const studio = parent.OrebitStudio3D;
      if (!shell?.classList.contains('split') || !window.frameElement?.classList.contains('active') || activeTab() !== 14 ||
          !studio?.sectionPoint || studio.state().mode !== 'ready') return;
      const canvas = shell.querySelector('#studio3dPanel canvas.s3d-canvas');
      if (!canvas) return;
      return function (at, width, place, stop) {
        const center = studio.sectionPoint();
        const az = at.azimuth * Math.PI / 180;
        const offset = (at.origin[0]-center[0])*Math.cos(az) - (at.origin[1]-center[1])*Math.sin(az);
        studio.setSection({active:true, ortho:true, plan:false, azDeg:at.azimuth, halfWidth:width, offset, length:0, fit:true, compact:true});
        canvas.dataset.ring='';
        const events = new AbortController();
        const options = {capture:true, signal:events.signal};
        let down;
        canvas.addEventListener('pointerdown', e => {
          down = e.isPrimary && !e.button && !e.shiftKey && !e.ctrlKey ? e : null;
        }, options);
        canvas.addEventListener('pointermove', e => {
          if (down && Math.hypot(e.clientX-down.clientX,e.clientY-down.clientY)>3) down=null;
        }, options);
        canvas.addEventListener('pointercancel', () => { down=null; }, options);
        canvas.addEventListener('click', e => {
          e.stopImmediatePropagation();
          const s = studio.state().section;
          if (!window.orebitSectionStudio() || !s.active || !s.ortho || s.plan ||
              s.azDeg!==at.azimuth || s.halfWidth!==width || s.offset!==offset) return stop();
          if (down && !e.button) place(studio.sectionPoint(e.clientX,e.clientY));
          down=null;
        }, options);
        const observer = new MutationObserver(() => {
          if (!canvas.isConnected || !window.orebitSectionStudio()) stop();
        });
        observer.observe(shell, {attributes:true, attributeFilter:['class']});
        observer.observe(canvas.parentNode, {childList:true});
        return () => { events.abort(); observer.disconnect(); delete canvas.dataset.ring; };
      };
    } catch (_) { return; } // A cross-origin embed has no shared Studio.
  };

  window.OrebitShellBridge = {
    emitState: emitState,
    stateSummary: stateSummary,
    bumpDatasetRevision: bumpDatasetRevision,
    datasetActivated: datasetActivated
  };

  function boot() {
    setup();
    window.offerPractice?.(emitState);
    post('engine:ready', { engine: engineName(), activeTab: activeTab() });
    emitState();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
