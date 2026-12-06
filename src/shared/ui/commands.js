/* AI-01: Unified, passive command adapter (`window.OrebitCommands`, no AI).
   Wraps existing UI/state owners across Core, Assay, and Resource without
   duplicating domain logic, exposing forbidden human-click actions (PRD §4.2),
   making external requests, or mutating state without user confirmation. */
(function () {
  'use strict';

  const hc=s=>s+' needs a human click in GeoSuite: approvals, reviews, top-cut, repair, delete and file exports are manual on purpose.';
  const FORBIDDEN_REASONS = Object.freeze({
    'solid.approve': hc('Approving a geological solid'),
    'domain.approve': hc('Approving a geological domain or solid'),
    'domain.accept': hc('Accepting a geological domain'),
    'solid.accept': hc('Accepting a geological solid'),
    'approve': hc('Approvals'),
    'review.record': hc('Recording a named geological review'),
    'review.approve': hc('Approving a named review'),
    'named.review': hc('Recording a named review'),
    'checkpoint.record': hc('Recording a review checkpoint'),
    'estimationSpec.approve': hc('Approving an estimation specification'),
    'topcut.apply': hc('Applying a top-cut'),
    'top-cut.apply': hc('Applying a top-cut'),
    'topcut.set': hc('Setting a top-cut'),
    'data.repair': hc('Repairing data'),
    'validation.repair': hc('Repairing validation findings'),
    'repair.apply': hc('Applying a data repair'),
    'repair': hc('Repairing data'),
    'project.delete': hc('Deleting a project'),
    'project.remove': hc('Removing a project'),
    'export': hc('Exporting a file'),
    'file.export': hc('Exporting a file'),
    'export.csv': hc('Exporting a CSV file'),
    'export.pdf': hc('Exporting a PDF report'),
    'export.png': hc('Exporting a PNG image'),
    'export.orebit': hc('Exporting a .orebit project'),
    'export.bundle': hc('Exporting a project bundle'),
    'export.json': hc('Exporting a JSON file'),
    'export.dxf': hc('Exporting a DXF file'),
    'export.str': hc('Exporting a string file')
  });

  const FORBIDDEN_PATTERNS = [
    /\bapprove\b/i,
    /\breview\b/i,
    /\btop-?cut\b/i,
    /\brepair\b/i,
    /\bdelete\b/i,
    /\bexport\b/i
  ];

  // Human-only actions stay rejected above; the remedy tells the assistant
  // which stage to open so the user only has to click the final button.
  const HUMAN_STAGES = Object.freeze({
    topcut: { Assay: { stage: 9, title: 'Top-Cut', button: 'Apply' } },
    export: {
      Core: { stage: 13, title: 'Export', button: 'the export button' },
      Assay: { stage: 13, title: 'Report', button: 'Download Assay QA/QC & EDA PDF' },
      Resource: { stage: 12, title: 'Handoff Report', button: 'Generate Handoff PDF Report' }
    }
  });
  function humanRemedy(key) {
    const mod = detectModule();
    const family = /top-?cut/i.test(key) ? 'topcut' : (/export/i.test(key) ? 'export' : '');
    const hit = family ? HUMAN_STAGES[family][mod] : null;
    if (hit) {
      return `Open the ${hit.title} stage with stage.open {"stage":${hit.stage}}, then tell the user to click ${hit.button} there.`;
    }
    if (family === 'topcut') {
      return 'Top-cut is set in Assay (Top-Cut, stage 9). Tell the user to open Assay, enter the value there and click Apply.';
    }
    return 'Open the stage where this button lives (call ui.stages to find it) with stage.open, then tell the user which button to click.';
  }

  function tr(key, vars, fallback) {
    let text = null;
    if (typeof window.__t === 'function') {
      const candidate = window.__t('cmd.' + key);
      if (candidate && candidate !== 'cmd.' + key) text = candidate;
    } else if (typeof t === 'function') {
      const candidate = t('cmd.' + key);
      if (candidate && candidate !== 'cmd.' + key) text = candidate;
    }
    if (!text) text = fallback || key;
    if (vars) {
      for (const [k, v] of Object.entries(vars)) {
        text = text.replaceAll('{' + k + '}', String(v));
      }
    }
    return text;
  }

  function detectModule() {
    if (typeof STATE !== 'undefined' && typeof _p1RunValidationChecks === 'function') return 'Core';
    if (typeof availableElements === 'function' && typeof primaryElement === 'function') return 'Assay';
    if (typeof setupState !== 'undefined' && typeof resourceSummarySettings === 'function') return 'Resource';
    const path = (typeof location !== 'undefined' && location.pathname) ? location.pathname : '';
    const m = path.match(/(Core|Assay|Resource)\.html$/i);
    if (!m) return null;
    const low = m[1].toLowerCase();
    return low === 'core' ? 'Core' : low === 'assay' ? 'Assay' : 'Resource';
  }

  function activeTabIndex() {
    const tabs = Array.from(document.querySelectorAll('nav.tabs .tab'));
    const idx = tabs.findIndex(el => el.classList.contains('active'));
    return idx >= 0 ? idx + 1 : 1;
  }

  function ok(data) {
    return { ok: true, data };
  }

  function fail(reason, remedy) {
    return { ok: false, reason: String(reason || 'Command failed.'), remedy: String(remedy || 'Check arguments and module state.') };
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function isIndexableList(value) {
    return !!value && (Array.isArray(value) || ArrayBuffer.isView(value)) && typeof value.length === 'number';
  }

  function cloneParams(params) {
    return JSON.parse(JSON.stringify(params || {}));
  }

  async function confirmInApp(message, opts) {
    if (typeof window.orebitConfirm !== 'function') {
      return { confirmed: false, error: fail('Confirmation dialog is unavailable.', 'Wait for the page UI to finish loading and retry.') };
    }
    const okText = tr('confirmOk', null, 'Confirm');
    const cancelText = tr('confirmCancel', null, 'Cancel');
    const accepted = await window.orebitConfirm(message, Object.assign({ okText, cancelText }, opts || {}));
    return { confirmed: accepted === true };
  }

  function parseRawFlag(args) {
    if (!args) return { valid: true, wantsRaw: false };
    if (args.raw !== undefined && typeof args.raw !== 'boolean') {
      return { valid: false, error: fail('Argument "raw" must be a boolean.', 'Pass { raw: true } or omit it.') };
    }
    if (args.includeRaw !== undefined && typeof args.includeRaw !== 'boolean') {
      return { valid: false, error: fail('Argument "includeRaw" must be a boolean.', 'Pass { includeRaw: true } or omit it.') };
    }
    if (args.raw !== undefined && args.includeRaw !== undefined && args.raw !== args.includeRaw) {
      return { valid: false, error: fail('Conflicting "raw" and "includeRaw" arguments.', 'Pass only one boolean flag.') };
    }
    return { valid: true, wantsRaw: args.raw === true || args.includeRaw === true };
  }

  async function gateRawRows(commandName, moduleName, rowCount) {
    const msg = tr(
      'confirmRaw',
      { name: commandName, count: Number(rowCount || 0).toLocaleString('en-US'), module: moduleName },
      `Allow reading raw data rows for "${commandName}"?\n\nThis exposes ${Number(rowCount || 0).toLocaleString('en-US')} underlying records from ${moduleName}.`
    );
    const res = await confirmInApp(msg, { initialFocus: 'cancel' });
    if (res.error) return { ok: false, error: res.error };
    if (!res.confirmed) {
      return {
        ok: false,
        error: fail('cancelled', 'Confirm raw row access in the dialog or call without raw/includeRaw for summary counts only.')
      };
    }
    return { ok: true };
  }

  function revisionStatus() {
    if (typeof OrebitRevision === 'object' && typeof OrebitRevision.status === 'function') {
      try { return OrebitRevision.status(); } catch (e) { return null; }
    }
    return null;
  }

  function coreProjectSummary(wantsRaw) {
    const sample = typeof window.__isSampleData === 'function' ? !!window.__isSampleData() : (STATE.usingSample !== false);
    const desurveyHoles = STATE.desurvey && STATE.desurvey.holes ? Object.keys(STATE.desurvey.holes).length : 0;
    const counts = {
      collar: Array.isArray(STATE.collar) ? STATE.collar.length : 0,
      survey: Array.isArray(STATE.survey) ? STATE.survey.length : 0,
      assay: Array.isArray(STATE.assay) ? STATE.assay.length : 0,
      geology: Array.isArray(STATE.geology) ? STATE.geology.length : 0,
      desurveyHoles,
      merged: Array.isArray(STATE.merged) ? STATE.merged.length : 0,
      composite: Array.isArray(STATE.composite) ? STATE.composite.length : 0
    };
    const data = {
      module: 'Core',
      projectName: STATE.currentProjectName || null,
      isSample: sample,
      activeTab: activeTabIndex(),
      revision: revisionStatus(),
      counts,
      elements: typeof getActualGradeColumns === 'function' ? getActualGradeColumns().slice() : [],
      ready: typeof _coreAnalysisReady === 'function' ? !!_coreAnalysisReady() : false,
      prepared: counts.merged > 0,
      lengthUnit: STATE.lengthUnitSource || 'm',
      crs: STATE.crs || null
    };
    if (wantsRaw) {
      data.raw = {
        collar: STATE.collar.slice(),
        survey: STATE.survey.slice(),
        assay: STATE.assay.slice(),
        geology: STATE.geology.slice()
      };
    }
    return data;
  }

  function assayProjectSummary(wantsRaw) {
    const cols = typeof DATA !== 'undefined' && DATA ? ((DATA.cols || DATA.columns || []).slice()) : [];
    const rows = typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.rows) ? DATA.rows : [];
    const hi = typeof colIdx === 'function' ? colIdx('hole_id') : cols.indexOf('hole_id');
    const holes = new Set();
    if (hi >= 0) {
      for (let i = 0; i < rows.length; i++) {
        const h = rows[i][hi];
        if (h != null && String(h).trim() !== '') holes.add(String(h));
      }
    }
    const compCount = typeof _compositeCache !== 'undefined' && _compositeCache && Array.isArray(_compositeCache.composites)
      ? _compositeCache.composites.length : 0;
    const data = {
      module: 'Assay',
      projectName: (typeof _p2ProjectName !== 'undefined' ? _p2ProjectName : null) || null,
      isSample: typeof window.__isSampleData === 'function' ? !!window.__isSampleData() : false,
      activeTab: typeof currentTab === 'number' ? currentTab : activeTabIndex(),
      revision: revisionStatus(),
      counts: {
        rows: rows.length,
        columns: cols.length,
        holes: holes.size,
        composites: compCount
      },
      columns: cols,
      elements: typeof availableElements === 'function' ? availableElements().slice() : [],
      activeElement: typeof primaryElement === 'function' ? (primaryElement() || null) : null,
      prepared: compCount > 0
    };
    if (wantsRaw) {
      data.raw = { columns: cols, rows: rows.slice() };
    }
    return data;
  }

  function assaySummary(wantsRaw) {
    const cols = typeof DATA !== 'undefined' && DATA ? ((DATA.cols || DATA.columns || []).slice()) : [];
    const rows = typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.rows) ? DATA.rows : [];
    const hi = typeof colIdx === 'function' ? colIdx('hole_id') : cols.indexOf('hole_id');
    const holes = new Set();
    if (hi >= 0) {
      for (let i = 0; i < rows.length; i++) {
        const h = rows[i][hi];
        if (h != null && String(h).trim() !== '') holes.add(String(h));
      }
    }
    const activeElement = typeof primaryElement === 'function' ? (primaryElement() || null) : null;
    let stats = null;
    if (activeElement && typeof statsSummary === 'function' && typeof colIdx === 'function') {
      const ei = colIdx(activeElement);
      const scoped = typeof _scopedRows === 'function' ? _scopedRows() : rows;
      if (ei >= 0 && Array.isArray(scoped)) {
        const vals = [];
        for (let i = 0; i < scoped.length; i++) {
          const v = scoped[i][ei];
          if (typeof v === 'number' && Number.isFinite(v) && v >= 0) vals.push(v);
        }
        const s = vals.length ? statsSummary(vals) : null;
        if (s) {
          stats = { n: s.n, mean: s.mean, median: s.p50, cv: s.cv, p95: s.p95 };
        }
      }
    }
    const capLog = (typeof window !== 'undefined' && window._capLog) ? window._capLog : {};
    const topCutCount = Object.keys(capLog).filter(k => capLog[k] && capLog[k].cut != null).length;
    let domainCount = 0;
    if (typeof window !== 'undefined' && Array.isArray(window._domainTagged) && window._domainTagged.length) {
      domainCount = new Set(window._domainTagged.map(x => x && x.domain).filter(Boolean)).size;
    } else {
      const di = typeof colIdx === 'function' ? colIdx('domain') : cols.indexOf('domain');
      if (di >= 0) {
        const doms = new Set();
        for (let i = 0; i < rows.length; i++) {
          const v = rows[i][di];
          if (v != null && String(v).trim() !== '') doms.add(String(v));
        }
        domainCount = doms.size;
      }
    }
    const compositeCount = typeof _compositeCache !== 'undefined' && _compositeCache && Array.isArray(_compositeCache.composites)
      ? _compositeCache.composites.length : 0;
    const data = {
      module: 'Assay',
      activeElement,
      counts: {
        rows: rows.length,
        holes: holes.size,
        topCuts: topCutCount,
        domains: domainCount,
        composites: compositeCount
      },
      stats
    };
    if (wantsRaw) {
      data.raw = { columns: cols, rows: rows.slice() };
    }
    return data;
  }

  async function coreDomainSummary(wantsRaw) {
    const owner = typeof window !== 'undefined' ? window.OrebitCoreDomain : null;
    const codebook = owner && typeof owner.codebook === 'function' ? owner.codebook() : [];
    const summaries = owner && typeof owner.summaries === 'function' ? owner.summaries() : [];
    const solids = summaries.map(s => {
      const approved = !!(s.build && !s.build.stale && s.build.validation && s.build.validation.geologistReview === true);
      const status = approved ? 'approved' : (s.build && s.build.stale ? 'stale' : 'draft');
      return {
        code: s.code,
        status,
        approved,
        stale: !!(s.build && s.build.stale),
        volume: s.build && Number.isFinite(s.build.volume) ? s.build.volume : null
      };
    });
    const approvedCount = solids.filter(s => s.approved).length;
    const activeStepEl = document.querySelector('.domain-steps [data-domain-step][aria-current="step"]');
    const activeStep = activeStepEl ? activeStepEl.dataset.domainStep : 'book';
    let readiness = { status: 'none', volume: null };
    if (owner && typeof owner.readiness === 'function') {
      try { readiness = await owner.readiness(); } catch (e) { readiness = { status: 'stale', volume: null }; }
    }
    const data = {
      module: 'Core',
      definitionCount: codebook.length,
      solidCount: solids.length,
      approvedCount,
      draftCount: solids.length - approvedCount,
      solids,
      activeStep,
      readinessStatus: readiness.status || 'none',
      readinessVolume: readiness.volume ?? null,
      handoffReady: readiness.status === 'validated',
      coreReady: typeof _coreAnalysisReady === 'function' ? !!_coreAnalysisReady() : false,
      mergedReady: typeof STATE !== 'undefined' && Array.isArray(STATE.merged) && STATE.merged.length > 0
    };
    if (wantsRaw) {
      data.raw = { state: owner && typeof owner.exportState === 'function' ? owner.exportState() : null };
    }
    return data;
  }

  function resourceProjectSummary(wantsRaw) {
    const cols = typeof DATA !== 'undefined' && DATA ? ((DATA.cols || DATA.columns || []).slice()) : [];
    const rows = typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.rows) ? DATA.rows : [];
    const hi = typeof colIdx === 'function' ? colIdx('hole_id') : cols.indexOf('hole_id');
    const holes = new Set();
    if (hi >= 0) {
      for (let i = 0; i < rows.length; i++) {
        const h = rows[i][hi];
        if (h != null && String(h).trim() !== '') holes.add(String(h));
      }
    }
    const blocks = typeof blockState !== 'undefined' && Array.isArray(blockState.blocks) ? blockState.blocks : [];
    const rawOk = typeof estimState !== 'undefined' && estimState.results ? estimState.results.ok : null;
    const grades = isIndexableList(rawOk) ? rawOk : [];
    let estimatedBlocks = 0;
    for (let i = 0; i < grades.length; i++) {
      if (Number.isFinite(grades[i])) estimatedBlocks++;
    }
    const projectName = (typeof AutoSave !== 'undefined' && AutoSave && AutoSave._projectName) ||
      (typeof STATE !== 'undefined' && STATE.currentProjectName) || null;
    const data = {
      module: 'Resource',
      projectName,
      isSample: typeof window.__isSampleData === 'function' ? !!window.__isSampleData() : false,
      activeTab: typeof currentTab === 'number' ? currentTab : activeTabIndex(),
      revision: revisionStatus(),
      counts: {
        rows: rows.length,
        columns: cols.length,
        holes: holes.size,
        blocks: blocks.length,
        estimatedBlocks
      },
      columns: cols,
      elements: typeof detectActiveElements === 'function' ? detectActiveElements().slice() : [],
      activeElement: typeof setupState !== 'undefined' ? (setupState.element || null) : null,
      domain: typeof setupState !== 'undefined' ? (setupState.domain || 'all') : null,
      estimateDone: !!(typeof estimState !== 'undefined' && estimState.done),
      running: !!(window.OrebitResourceFlow?.active || (typeof estimState !== 'undefined' && estimState._running))
    };
    if (wantsRaw) {
      data.raw = { columns: cols, rows: rows.slice() };
    }
    return data;
  }

  function coreValidationFindings(wantsRaw) {
    const checks = _p1RunValidationChecks();
    const summary = window.OrebitCoreRepair && typeof window.OrebitCoreRepair.summary === 'function'
      ? window.OrebitCoreRepair.summary(checks)
      : {
          state: checks.some(c => c.severity === 'fail') ? 'blocked' : checks.some(c => c.severity === 'warn') ? 'warning' : 'ready',
          title: null,
          failedChecks: checks.filter(c => c.severity === 'fail').length,
          warnings: checks.filter(c => c.severity === 'warn').length,
          blockingCauses: 0,
          affectedHoles: 0
        };
    const data = {
      module: 'Core',
      state: summary.state,
      title: summary.title || null,
      ready: typeof _coreAnalysisReady === 'function' ? !!_coreAnalysisReady() : false,
      failCount: summary.failedChecks,
      warnCount: summary.warnings,
      okCount: checks.filter(c => c.severity === 'ok').length,
      blockingCauses: summary.blockingCauses,
      affectedHoles: summary.affectedHoles,
      checks: checks.map(c => ({
        code: c.code || null,
        table: c.table || null,
        name: c.name,
        value: c.value,
        severity: c.severity,
        holeCount: Array.isArray(c.holes) ? c.holes.length : 0,
        recordCount: Array.isArray(c.records) ? c.records.length : 0
      }))
    };
    if (wantsRaw) {
      data.raw = {
        findings: window.OrebitCoreRepair && typeof window.OrebitCoreRepair.findings === 'function'
          ? window.OrebitCoreRepair.findings(checks)
          : [],
        checks
      };
    }
    return data;
  }

  function assayValidationFindings(wantsRaw) {
    const cols = typeof DATA !== 'undefined' && DATA ? (DATA.cols || DATA.columns || []) : [];
    const rows = typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.rows) ? DATA.rows : [];
    const elems = typeof availableElements === 'function' ? availableElements() : [];
    const missingRequired = ['hole_id', 'from_m', 'to_m'].filter(c => !cols.includes(c));
    let qaqc = null;
    if (rows.length && typeof qaqcSummary === 'function') {
      try {
        const q = qaqcSummary();
        if (q) {
          qaqc = {
            hasAnyQC: !!q.hasAnyQC,
            crmFailCount: q.crmFailCount || 0,
            crmOkCount: q.crmOkCount || 0,
            crmNoCertCount: q.crmNoCertCount || 0,
            hardFailCount: q.hardFailCount || 0,
            hardPassCount: q.hardPassCount || 0,
            hardUnassessedCount: q.hardUnassessedCount || 0,
            missingControlCount: q.missingControlCount || 0
          };
        }
      } catch (e) { qaqc = null; }
    }
    const blocked = !rows.length || missingRequired.length > 0 || elems.length === 0;
    const hasWarn = !!qaqc && (qaqc.crmFailCount > 0 || qaqc.hardFailCount > 0 || !qaqc.hasAnyQC);
    const data = {
      module: 'Assay',
      state: blocked ? 'blocked' : hasWarn ? 'warning' : 'ready',
      hasData: rows.length > 0,
      rowCount: rows.length,
      elementCount: elems.length,
      missingRequiredColumns: missingRequired,
      qaqc,
      revision: revisionStatus()
    };
    if (wantsRaw) {
      data.raw = { columns: cols.slice(), rows: rows.slice() };
    }
    return data;
  }

  function resourceValidationFindings(wantsRaw) {
    const flow = window.OrebitResourceFlow;
    const rows = typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.rows) ? DATA.rows : [];
    const settings = typeof resourceSummarySettings === 'function' ? resourceSummarySettings().filter(Boolean) : [];
    const blockers = [];
    if (flow && Array.isArray(flow.GATES)) {
      for (const gate of flow.GATES) {
        if (gate.id === 'busy') continue;
        let passed = true;
        try { passed = !!gate.test('quick'); } catch (e) { passed = false; }
        if (!passed) {
          blockers.push({
            id: gate.id,
            remedyStage: gate.remedy ?? null,
            message: typeof flow.reason === 'function' ? flow.reason(gate) : gate.id
          });
        }
      }
    }
    const fillRows = settings.filter(r => r.status === 'fill');
    const reviewRows = settings.filter(r => r.status === 'review');
    const data = {
      module: 'Resource',
      state: (blockers.length || fillRows.length) ? 'blocked' : reviewRows.length ? 'warning' : 'ready',
      blockerCount: blockers.length,
      fillCount: fillRows.length,
      reviewCount: reviewRows.length,
      blockers,
      checks: settings.map(r => ({
        key: r.key,
        label: r.label,
        value: r.value,
        status: r.status,
        stage: r.stage ?? null
      })),
      revision: revisionStatus()
    };
    if (wantsRaw) {
      data.raw = { columns: (DATA?.cols || DATA?.columns || []).slice(), rows: rows.slice() };
    }
    return data;
  }

  function resourceEstimateSettings(wantsRaw) {
    const rows = resourceSummarySettings().filter(Boolean);
    const elements = typeof detectActiveElements === 'function' ? detectActiveElements().slice() : [];
    const confirmed = typeof resourceSummaryElementConfirmed === 'function' ? !!resourceSummaryElementConfirmed(elements) : !!setupState.element;
    const unitInfo = typeof resourceGradeUnitInfo === 'function' ? resourceGradeUnitInfo(setupState.element) : null;
    const effSearch = typeof resourceEffectiveSearchDraft === 'function' ? resourceEffectiveSearchDraft() : searchState;
    const data = {
      module: 'Resource',
      element: setupState.element || null,
      elementConfirmed: confirmed,
      availableElements: elements,
      domain: setupState.domain || 'all',
      gradeUnit: unitInfo ? unitInfo.unit : (typeof gradeUnitFor === 'function' ? gradeUnitFor(setupState.element) : setupState.gradeUnit || null),
      gradeUnitValid: typeof resourceGradeUnitValid === 'function' ? !!resourceGradeUnitValid(setupState.element) : true,
      density: typeof blockState !== 'undefined' ? blockState.density : null,
      densityUserSet: typeof blockState !== 'undefined' ? !!blockState.densityUserSet : false,
      blockSize: typeof blockState !== 'undefined' && Array.isArray(blockState.size) ? blockState.size.slice() : null,
      blockCount: typeof blockState !== 'undefined' && Array.isArray(blockState.blocks) ? blockState.blocks.length : 0,
      envelopeMode: typeof blockState !== 'undefined' ? blockState.envelopeMode : null,
      envelopeRadius: typeof blockState !== 'undefined' ? blockState.envelopeRadius : null,
      cutoff: setupState.reportCutoff ?? null,
      method: setupState.method || 'ok',
      variogramModel: typeof variogramState !== 'undefined' && variogramState.model
        ? {
            type: variogramState.model.type,
            nugget: variogramState.model.nugget,
            sill: variogramState.model.sill,
            range: variogramState.model.range
          }
        : null,
      search: effSearch
        ? {
            rMaj: effSearch.rMaj,
            rSemi: effSearch.rSemi,
            rMin: effSearch.rMin,
            minNeighbors: effSearch.minNeighbors,
            maxNeighbors: effSearch.maxNeighbors
          }
        : null,
      rows: rows.map(r => ({
        key: r.key,
        label: r.label,
        value: r.value,
        status: r.status,
        stage: r.stage ?? null
      }))
    };
    if (wantsRaw) {
      data.raw = {
        blocks: typeof blockState !== 'undefined' && Array.isArray(blockState.blocks) ? blockState.blocks.slice() : []
      };
    }
    return data;
  }

  function resourceEstimateResult(wantsRaw) {
    const head = resourceEstimateHeadline();
    const attempt = window.__resourceEstimateAttempt || null;
    const isStale = !!(head && head.stale) || (!head && typeof resourceHasStaleAcceptedResult === 'function' && resourceHasStaleAcceptedResult());
    let status = 'pending';
    let ready = false;
    if (head && !head.stale) {
      ready = true;
      status = head.estimatedBlocks === 0 ? 'empty' : head.estimatedBlocks < head.blocks ? 'partial' : 'ready';
    } else if (isStale) {
      status = 'stale';
    } else if (attempt && (attempt.status === 'failed' || attempt.status === 'cancelled')) {
      status = attempt.status;
    }
    const cutoffs = head && !head.stale && typeof resourceSummaryCutoffRows === 'function'
      ? resourceSummaryCutoffRows(head.unit)
      : [];
    const data = {
      module: 'Resource',
      status,
      ready,
      stale: isStale,
      headline: head ? Object.assign({}, head, {
        cv: head.cv ? {
          tier: head.cv.tier,
          slope: head.cv.slope,
          biasPct: head.cv.biasPct,
          n: head.cv.n,
          value: head.cv.value
        } : null
      }) : null,
      cutoffs
    };
    if (wantsRaw) {
      const rawOk = typeof estimState !== 'undefined' && estimState.results ? estimState.results.ok : null;
      data.raw = {
        estimatedGrades: isIndexableList(rawOk) ? Array.from(rawOk) : [],
        blocks: typeof blockState !== 'undefined' && Array.isArray(blockState.blocks) ? blockState.blocks.slice() : []
      };
    }
    return data;
  }

  function rawRowCountFor(mod, commandName) {
    if (mod === 'Core') {
      return (STATE.collar?.length || 0) + (STATE.survey?.length || 0) + (STATE.assay?.length || 0) + (STATE.geology?.length || 0);
    }
    if (commandName === 'estimate.settings' || commandName === 'estimate.result') {
      return (typeof blockState !== 'undefined' && Array.isArray(blockState.blocks)) ? blockState.blocks.length : 0;
    }
    return (typeof DATA !== 'undefined' && DATA && Array.isArray(DATA.rows)) ? DATA.rows.length : 0;
  }

  function chatRawBypassAllowed(opts) {
    return !!(opts && opts.skipRawConfirm === true && typeof window !== 'undefined' && window.OrebitChat && typeof window.OrebitChat.isActive === 'function' && window.OrebitChat.isActive());
  }

  async function runRead(commandName, args, builders, opts) {
    const mod = detectModule();
    const rawCheck = parseRawFlag(args);
    if (!rawCheck.valid) return rawCheck.error;
    const builder = mod && builders[mod];
    if (!builder) {
      return fail(
        `${commandName} is not available in ${mod || 'this'} module.`,
        'Open Resource.html for estimation settings and results.'
      );
    }
    if (rawCheck.wantsRaw && !chatRawBypassAllowed(opts)) {
      const gate = await gateRawRows(commandName, mod, rawRowCountFor(mod, commandName));
      if (!gate.ok) return gate.error;
    }
    return ok(await builder(rawCheck.wantsRaw));
  }

  async function runEstimateCutoffs(args, opts) {
    const mod = detectModule();
    const rawCheck = parseRawFlag(args);
    if (!rawCheck.valid) return rawCheck.error;
    if (mod !== 'Resource') {
      return fail(`estimate.cutoffs is not available in ${mod || 'this'} module.`, 'Open Resource.html for grade-tonnage cutoff summaries.');
    }
    const head = typeof resourceEstimateHeadline === 'function' ? resourceEstimateHeadline() : null;
    if (!head || head.stale) {
      return fail('No accepted estimation result is available yet.', 'Run estimate.run or complete estimation in stage 6 first.');
    }
    if (rawCheck.wantsRaw && !chatRawBypassAllowed(opts)) {
      const gate = await gateRawRows('estimate.cutoffs', mod, rawRowCountFor(mod, 'estimate.result'));
      if (!gate.ok) return gate.error;
    }
    const cutoffs = typeof resourceSummaryCutoffRows === 'function' ? resourceSummaryCutoffRows(head.unit) : [];
    const data = {
      module: 'Resource',
      element: head.element,
      unit: head.unit,
      quantityUnit: head.quantityUnit,
      reportCutoff: typeof setupState !== 'undefined' ? (setupState.reportCutoff ?? null) : null,
      useClass: !!(typeof window !== 'undefined' && window._gtCurveSnapshot && window._gtCurveSnapshot.useClass),
      cutoffs,
      headline: {
        quantity: head.quantity,
        grade: head.grade,
        metalTonnes: head.metalTonnes
      }
    };
    if (rawCheck.wantsRaw) {
      data.raw = { curve: typeof resourceSummaryCurveSnapshot === 'function' ? resourceSummaryCurveSnapshot() : null };
    }
    return ok(data);
  }

  async function runStageOpen(args) {
    const mod = detectModule();
    const hasStage = args.stage !== undefined;
    const hasTab = args.tab !== undefined;
    if (!hasStage && !hasTab) {
      return fail('Missing "stage" argument.', 'Pass { stage: <1-based stage index> }.');
    }
    if (hasStage && hasTab && args.stage !== args.tab) {
      return fail('Conflicting "stage" and "tab" arguments.', 'Pass only { stage }.');
    }
    const rawVal = hasStage ? args.stage : args.tab;
    if (typeof rawVal !== 'number' || !Number.isInteger(rawVal)) {
      return fail('Stage must be an integer.', 'Pass an integer stage index starting at 1.');
    }
    const tabs = Array.from(document.querySelectorAll('nav.tabs .tab'));
    const maxTabs = tabs.length;
    if (!maxTabs || rawVal < 1 || rawVal > maxTabs) {
      return fail(
        `Stage ${rawVal} is out of range (1..${maxTabs || 1}).`,
        `Choose a stage between 1 and ${maxTabs || 1}.`
      );
    }
    const targetBtn = tabs[rawVal - 1];
    if (targetBtn && (targetBtn.disabled || targetBtn.getAttribute('aria-disabled') === 'true')) {
      return fail(`Stage ${rawVal} is currently disabled.`, 'Load data or complete the prerequisite stage first.');
    }
    if (typeof showTab !== 'function') {
      return fail('Navigation handler showTab is unavailable.', 'Wait for the module to initialize.');
    }
    showTab(rawVal);
    return ok({
      module: mod,
      stage: rawVal,
      title: targetBtn ? targetBtn.textContent.trim() : String(rawVal)
    });
  }

  async function runDataPrepare() {
    const mod = detectModule();
    if (mod === 'Core') {
      if (!Array.isArray(STATE.assay) || !STATE.assay.length) {
        return fail('No assay data is loaded in Core.', 'Open stage 2 (Import) and load drillhole CSV files first.');
      }
      if (typeof _coreAnalysisReady === 'function' && !_coreAnalysisReady()) {
        return fail('Core validation findings block data preparation.', 'Open stage 7 (Validation) to inspect or fix blocking findings.');
      }
      if (typeof computeMerge !== 'function') {
        return fail('Core merge owner is unavailable.', 'Wait for Core to finish loading.');
      }
      const msg = tr(
        'confirmPrepareCore',
        { assays: STATE.assay.length.toLocaleString('en-US'), collars: (STATE.collar?.length || 0).toLocaleString('en-US') },
        `Prepare Core drillhole data for Assay?\n\nThis runs desurvey and merge across ${STATE.assay.length.toLocaleString('en-US')} assay intervals (${(STATE.collar?.length || 0).toLocaleString('en-US')} collars).`
      );
      const conf = await confirmInApp(msg);
      if (conf.error) return conf.error;
      if (!conf.confirmed) return fail('cancelled', 'Confirm the dialog to prepare Core data.');
      if (!Array.isArray(STATE.assay) || !STATE.assay.length || (typeof _coreAnalysisReady === 'function' && !_coreAnalysisReady())) {
        return fail('Core data is no longer ready for preparation.', 'Check stage 7 (Validation) and retry.');
      }
      computeMerge();
      if (typeof renderCoreCheckSummary === 'function') renderCoreCheckSummary();
      if (window.OrebitScreeningWorkflow?.refresh) window.OrebitScreeningWorkflow.refresh();
      if (typeof updateTabBadgesP1 === 'function') updateTabBadgesP1();
      if (typeof renderMerge === 'function' && document.querySelector('#tab11.panel.active')) renderMerge();
      return ok({
        module: 'Core',
        mergedRows: Array.isArray(STATE.merged) ? STATE.merged.length : 0,
        ready: typeof _coreAnalysisReady === 'function' ? !!_coreAnalysisReady() : true
      });
    }

    if (mod === 'Assay') {
      if (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length) {
        return fail('No assay data is loaded in Assay.', 'Open stage 2 (Upload) and load an assay file first.');
      }
      if (typeof computeComposites !== 'function') {
        return fail('Composite owner is unavailable.', 'Wait for Assay to finish loading.');
      }
      const compEl = document.getElementById('compLength');
      const rawLen = compEl ? parseFloat(compEl.value) : NaN;
      const length = Number.isFinite(rawLen) && rawLen > 0
        ? rawLen
        : (typeof _reportCompositeLength === 'function' ? _reportCompositeLength() : 1.0);
      const breakAtLitho = typeof _compBreakAtLitho === 'function' ? !!_compBreakAtLitho() : false;
      const msg = tr(
        'confirmPrepareAssay',
        { length, rows: DATA.rows.length.toLocaleString('en-US'), litho: breakAtLitho ? 'on' : 'off' },
        `Prepare Assay composites?\n\nThis computes ${length} m composites across ${DATA.rows.length.toLocaleString('en-US')} assay rows (break at lithology: ${breakAtLitho ? 'on' : 'off'}).`
      );
      const conf = await confirmInApp(msg);
      if (conf.error) return conf.error;
      if (!conf.confirmed) return fail('cancelled', 'Confirm the dialog to compute Assay composites.');
      if (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length) {
        return fail('Assay dataset changed before preparation started.', 'Reload the dataset and retry.');
      }
      const result = computeComposites(length, 0.5, breakAtLitho);
      if (!result || !Array.isArray(result.composites) || !result.composites.length) {
        return fail('Composite calculation produced no intervals.', 'Check hole_id, from_m, and to_m in stage 3 or 7.');
      }
      if (typeof renderCompositing === 'function' && document.querySelector('#tab7.panel.active')) renderCompositing();
      if (window.OrebitAssayWorkflow?.refresh) {
        window.OrebitAssayWorkflow.refresh(typeof currentTab === 'number' ? currentTab : activeTabIndex());
      }
      return ok({
        module: 'Assay',
        compositeCount: result.composites.length,
        length,
        breakAtLitho
      });
    }

    return fail(
      `data.prepare is not available in ${mod || 'this'} module.`,
      'Run data.prepare in Core or Assay, or run estimate.run in Resource.'
    );
  }

  function resourceRunPreflight(mode) {
    const flow = window.OrebitResourceFlow;
    if (!flow || typeof startComputePipeline !== 'function') {
      return fail('Resource estimation pipeline is unavailable.', 'Wait for Resource to finish loading.');
    }
    if (flow.active || (typeof estimState !== 'undefined' && estimState._running)) {
      return fail('An estimation run is already in progress.', 'Wait for completion or call estimate.cancel.');
    }
    const startGate = flow.blocker(4, mode);
    if (startGate && (mode === 'quick' || startGate.id !== 'element')) {
      return fail(flow.reason(startGate), startGate.remedy ? `Open stage ${startGate.remedy} to resolve it.` : 'Resolve blocking prerequisites first.');
    }
    if (mode === 'quick') {
      const elements = typeof detectActiveElements === 'function' ? detectActiveElements() : [];
      if (typeof resourceSummaryElementConfirmed === 'function' && !resourceSummaryElementConfirmed(elements)) {
        return fail('Target element must be chosen and confirmed before estimating.', 'Call setup.setElement or confirm the element on stage 1 / stage 3.');
      }
      if (typeof resourceSummaryEssentialRows === 'function' && typeof resourceSummaryAdvancedRows === 'function') {
        const missing = [...resourceSummaryEssentialRows(), ...resourceSummaryAdvancedRows()].find(r => r.status === 'fill');
        if (missing) {
          return fail(
            `${missing.label}: ${missing.value}`,
            missing.stage != null ? `Open stage ${missing.stage} to fix ${missing.key}.` : `Fix ${missing.key} before estimating.`
          );
        }
      }
    }
    return null;
  }

  async function runEstimateRun(args) {
    const mod = detectModule();
    if (mod !== 'Resource') {
      return fail(`estimate.run is only available in Resource (current module: ${mod || 'Unknown'}).`, 'Open Resource.html to run an estimation.');
    }
    const mode = args.mode === undefined ? 'quick' : args.mode;
    if (mode !== 'quick' && mode !== 'all') {
      return fail('Invalid estimation mode.', 'Pass { mode: "quick" } or { mode: "all" }.');
    }
    const preflightErr = resourceRunPreflight(mode);
    if (preflightErr) return preflightErr;

    const msg = tr(
      'confirmEstimateRun',
      { mode, element: setupState.element || '—', domain: setupState.domain || 'all' },
      `Run Resource estimation (${mode})?\n\nTarget element: ${setupState.element || '—'} · Domain: ${setupState.domain || 'all'}\nThis computes variography, block grid, kriging estimate, and cross-validation.`
    );
    const conf = await confirmInApp(msg);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Confirm the dialog to run resource estimation.');

    const postConfirmErr = resourceRunPreflight(mode);
    if (postConfirmErr) return postConfirmErr;

    await startComputePipeline({ mode });

    const attempt = window.__resourceEstimateAttempt;
    if (attempt && attempt.status === 'cancelled') {
      return fail('cancelled', 'Estimation was cancelled before completion.');
    }
    if (attempt && attempt.status === 'failed') {
      return fail(attempt.message || 'Estimation failed.', attempt.stage ? `Inspect stage ${attempt.stage}.` : 'Inspect estimation settings and data.');
    }
    if (typeof estimState === 'undefined' || !estimState.done) {
      return fail('Estimation did not complete.', 'Inspect stage 4–6 settings and retry.');
    }
    return ok({
      module: 'Resource',
      mode,
      headline: typeof resourceEstimateHeadline === 'function' ? resourceEstimateHeadline() : null
    });
  }

  async function runEstimateCancel() {
    const mod = detectModule();
    if (mod !== 'Resource') {
      return fail(`estimate.cancel is only available in Resource (current module: ${mod || 'Unknown'}).`, 'Open Resource.html to manage estimation runs.');
    }
    const flow = window.OrebitResourceFlow;
    const isRunning = !!(flow?.active || (typeof estimState !== 'undefined' && estimState._running));
    if (!isRunning) {
      return fail('No estimation run is currently active.', 'Start an estimation before cancelling.');
    }
    const msg = tr(
      'confirmEstimateCancel',
      null,
      'Cancel the running estimation?\n\nPartial blocks will be discarded and any previous accepted result will be kept.'
    );
    const conf = await confirmInApp(msg, { destructive: true });
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'The active estimation run continues.');

    if (!(flow?.active || (typeof estimState !== 'undefined' && estimState._running))) {
      return fail('Estimation already finished before cancellation was confirmed.', 'Inspect the current estimate result.');
    }
    if (typeof cancelComputePipeline === 'function') cancelComputePipeline('cancelled');
    if (flow && typeof flow.cancelOp === 'function') flow.cancelOp('cancelled');
    if (typeof cancelEstimation === 'function' && typeof estimState !== 'undefined' && estimState._running) {
      cancelEstimation();
    }
    return ok({ module: 'Resource', cancelled: true });
  }

  function selectResourceElementValue(elem, available) {
    let sel = document.getElementById('setupElement');
    const needsRender = !sel || (Array.isArray(available) && !available.every(e => Array.from(sel.options).some(o => o.value === e)));
    if (needsRender && typeof renderSetupTab === 'function') {
      renderSetupTab();
      sel = document.getElementById('setupElement');
    }
    if (!sel || !Array.from(sel.options).some(o => o.value === elem)) return false;
    sel.value = elem;
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    if (typeof resourceQuickElementConfirmation !== 'undefined' && typeof DATA !== 'undefined') {
      resourceQuickElementConfirmation = { data: DATA, element: setupState.element };
    }
    if (document.getElementById('tab1')?.classList.contains('active')) {
      if (typeof renderResourceDashboard === 'function') renderResourceDashboard();
      if (typeof renderResultSummary === 'function') renderResultSummary();
    }
    if (typeof refreshTabBadges === 'function') refreshTabBadges();
    if (window.OrebitScreeningWorkflow?.refresh) window.OrebitScreeningWorkflow.refresh();
    return true;
  }

  async function runSetElement(args) {
    const mod = detectModule();
    if (mod !== 'Resource' && mod !== 'Assay') {
      return fail(`setup.setElement is not available in ${mod || 'this'} module.`, 'Set the target element in Assay or Resource.');
    }
    const elem = typeof args.element === 'string' ? args.element.trim() : '';
    if (!elem) {
      return fail('Missing "element" argument.', 'Pass { element: "<column_name>" }.');
    }

    if (mod === 'Resource') {
      if (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length) {
        return fail('No composite data is loaded in Resource.', 'Open stage 2 (Data) and load composite data first.');
      }
      const available = typeof detectActiveElements === 'function'
        ? detectActiveElements().filter(e => DATA.cols.includes(e))
        : [];
      if (!available.includes(elem)) {
        return fail(
          `Element "${elem}" is not available in the active dataset.`,
          available.length ? `Available elements: ${available.join(', ')}.` : 'Load a dataset with numeric grade columns.'
        );
      }
      if (typeof renderSetupTab !== 'function' && !document.getElementById('setupElement')) {
        return fail('Setup element selector is unavailable.', 'Wait for Resource Setup to finish loading.');
      }
      const msg = tr(
        'confirmSetElementResource',
        { element: elem, current: setupState.element || '—' },
        `Change target element to "${elem}" (from "${setupState.element || '—'}")?\n\nDownstream variogram, block grid, and estimation results will be cleared.`
      );
      const conf = await confirmInApp(msg);
      if (conf.error) return conf.error;
      if (!conf.confirmed) return fail('cancelled', 'Target element remains unchanged.');

      if (!selectResourceElementValue(elem, available)) {
        return fail(`Element "${elem}" could not be selected in Setup.`, 'Open stage 3 (Setup) and verify available elements.');
      }
      return ok({
        module: 'Resource',
        element: setupState.element,
        gradeUnit: typeof gradeUnitFor === 'function' ? gradeUnitFor(setupState.element) : (setupState.gradeUnit || null)
      });
    }

    // Assay
    if (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length) {
      return fail('No assay data is loaded in Assay.', 'Open stage 2 (Upload) and load data first.');
    }
    const available = typeof availableElements === 'function' ? availableElements() : [];
    if (!available.includes(elem)) {
      return fail(
        `Element "${elem}" is not available in the active dataset.`,
        available.length ? `Available elements: ${available.join(', ')}.` : 'Load a dataset with numeric grade columns.'
      );
    }
    if (typeof setPrimaryElement !== 'function') {
      return fail('Assay primary element owner is unavailable.', 'Wait for Assay to finish loading.');
    }
    const currentElem = typeof primaryElement === 'function' ? (primaryElement() || '—') : '—';
    const msg = tr(
      'confirmSetElementAssay',
      { element: elem, current: currentElem },
      `Set primary Assay element to "${elem}" (from "${currentElem}")?\n\nElement-scoped Assay views will update to this element.`
    );
    const conf = await confirmInApp(msg);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Primary Assay element remains unchanged.');

    const tab = typeof currentTab === 'number' ? currentTab : activeTabIndex();
    const ELEMENT_IDS = { 8: 'statsElementSelect', 9: 'tcElementSelect', 10: 'lithoElementSelect', 11: 'domainElementSelect' };
    setPrimaryElement(elem);
    Object.values(ELEMENT_IDS).forEach(id => {
      const el = document.getElementById(id);
      if (el && Array.from(el.options).some(o => o.value === elem)) el.value = elem;
    });
    const origin = ELEMENT_IDS[tab] ? document.getElementById(ELEMENT_IDS[tab]) : null;
    if (origin) {
      origin.dispatchEvent(new Event('change', { bubbles: true }));
    } else if (typeof showTab === 'function' && [1, 3, 7, 8, 9, 10, 11, 13].includes(tab)) {
      showTab(tab);
    }
    if (window.OrebitAssayWorkflow?.refresh) {
      window.OrebitAssayWorkflow.refresh(tab);
    }
    return ok({
      module: 'Assay',
      element: typeof primaryElement === 'function' ? primaryElement() : elem
    });
  }

  async function runSetCutoff(args) {
    const mod = detectModule();
    if (mod !== 'Resource') {
      return fail(`setup.setCutoff is only available in Resource (current module: ${mod || 'Unknown'}).`, 'Open Resource.html to configure the reporting cutoff.');
    }
    if (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length) {
      return fail('No composite data is loaded in Resource.', 'Open stage 2 (Data) and load composite data first.');
    }
    if (!Object.prototype.hasOwnProperty.call(args, 'cutoff') || args.cutoff === undefined) {
      return fail('Missing "cutoff" argument.', 'Pass { cutoff: <number >= 0> } or { cutoff: null }.');
    }
    const val = args.cutoff;
    if (val !== null && (typeof val !== 'number' || !Number.isFinite(val) || val < 0)) {
      return fail('Cutoff must be a finite number >= 0 or null.', 'Pass { cutoff: 1.2 } or { cutoff: null }.');
    }
    if (typeof setReportCutoff !== 'function') {
      return fail('Reporting cutoff owner setReportCutoff is unavailable.', 'Wait for Resource to finish loading.');
    }
    const unit = typeof gradeUnitFor === 'function' ? gradeUnitFor(setupState.element) : '';
    const nextLabel = val === null ? tr('cutoffNone', null, 'None') : `${val}${unit ? ' ' + unit : ''}`;
    const curLabel = setupState.reportCutoff == null ? tr('cutoffNone', null, 'None') : `${setupState.reportCutoff}${unit ? ' ' + unit : ''}`;
    const msg = tr(
      'confirmSetCutoff',
      { cutoff: nextLabel, current: curLabel },
      `Set reporting cutoff to "${nextLabel}" (from "${curLabel}")?`
    );
    const conf = await confirmInApp(msg);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Reporting cutoff remains unchanged.');

    const raw = val === null ? '' : String(val);
    if (!setReportCutoff(raw)) {
      return fail('Reporting cutoff was rejected by Resource validation.', 'Pass a finite number >= 0 or null.');
    }
    const rc = document.getElementById('reportCutoff');
    if (rc) rc.value = raw;
    if (document.getElementById('tab1')?.classList.contains('active') && typeof renderResourceDashboard === 'function') {
      renderResourceDashboard();
    }
    return ok({
      module: 'Resource',
      cutoff: setupState.reportCutoff ?? null,
      unit: unit || null
    });
  }

  async function runSetMethod(args) {
    const mod = detectModule();
    if (mod !== 'Resource') {
      return fail(`setup.setMethod is only available in Resource (current module: ${mod || 'Unknown'}).`, 'Open Resource.html to configure the estimation method.');
    }
    if (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length) {
      return fail('No composite data is loaded in Resource.', 'Open stage 2 (Data) and load composite data first.');
    }
    const method = typeof args.method === 'string' ? args.method.trim().toLowerCase() : '';
    if (!['ok', 'idw', 'nn'].includes(method)) {
      return fail('Invalid estimation method.', 'Pass { method: "ok" | "idw" | "nn" }.');
    }
    if (typeof setResourceEstimationMethod !== 'function') {
      return fail('Estimation method owner setResourceEstimationMethod is unavailable.', 'Wait for Resource to finish loading.');
    }
    const current = setupState.method || 'ok';
    const msg = tr(
      'confirmSetMethod',
      { method: method.toUpperCase(), current: current.toUpperCase() },
      `Set primary estimation display method to "${method.toUpperCase()}" (from "${current.toUpperCase()}")?`
    );
    const conf = await confirmInApp(msg);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Estimation method remains unchanged.');

    if (!setResourceEstimationMethod(method)) {
      return fail('Estimation method was rejected by Resource validation.', 'Pass "ok", "idw", or "nn".');
    }
    return ok({
      module: 'Resource',
      method: setupState.method || method
    });
  }

  async function runSetBlockSize(args) {
    const mod = detectModule();
    if (mod !== 'Resource') {
      return fail(`setup.setBlockSize is only available in Resource (current module: ${mod || 'Unknown'}).`, 'Open Resource.html to configure block dimensions.');
    }
    if (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length) {
      return fail('No composite data is loaded in Resource.', 'Open stage 2 (Data) and load composite data first.');
    }
    const dx = args.dx, dy = args.dy, dz = args.dz;
    const validNum = v => typeof v === 'number' && Number.isFinite(v) && v >= 0.5;
    if (!validNum(dx) || !validNum(dy) || !validNum(dz)) {
      return fail('Block dimensions dx, dy, dz must be finite numbers >= 0.5 m.', 'Pass { dx: 25, dy: 25, dz: 5 }.');
    }
    if (typeof _blockGridStats === 'function' && typeof BLOCK_HARD_LIMIT === 'number') {
      const stats = _blockGridStats(dx, dy, dz);
      if (stats && stats.total > BLOCK_HARD_LIMIT) {
        return fail(
          `Block size ${dx}×${dy}×${dz} m produces ${stats.total.toLocaleString('en-US')} cells, exceeding the safety limit.`,
          'Increase dx, dy, or dz.'
        );
      }
    }
    if (typeof setResourceBlockSize !== 'function') {
      return fail('Block size owner setResourceBlockSize is unavailable.', 'Wait for Resource to finish loading.');
    }
    const cur = (typeof blockState !== 'undefined' && Array.isArray(blockState.size)) ? blockState.size.join('×') : 'auto';
    const msg = tr(
      'confirmSetBlockSize',
      { next: `${dx}×${dy}×${dz}`, current: cur },
      `Change block size to ${dx}×${dy}×${dz} m (from ${cur})?\n\nExisting block grid and estimation results will be cleared.`
    );
    const conf = await confirmInApp(msg);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Block size remains unchanged.');

    if (!setResourceBlockSize(dx, dy, dz)) {
      return fail('Block size was rejected by Resource validation.', 'Check dimensions >= 0.5 m and grid limit.');
    }
    return ok({
      module: 'Resource',
      blockSize: Array.isArray(blockState.size) ? blockState.size.slice() : [dx, dy, dz]
    });
  }

  async function performAttachedImport(mod, files) {
    const names = files.map(f => f.name);
    if (mod === 'Core' && typeof handleUpload === 'function') {
      await Promise.resolve(handleUpload({ target: { files, value: '' } }));
      await new Promise(r => setTimeout(r, 80));
      window.__orebitChatFiles = [];
      return ok({ module: 'Core', imported: names, pendingFiles: typeof PENDING_FILES !== 'undefined' && Array.isArray(PENDING_FILES) ? PENDING_FILES.length : 0, summary: coreProjectSummary(false) });
    }
    if (mod === 'Assay' && typeof handleUpload === 'function') {
      const prevRows = typeof DATA !== 'undefined' && DATA ? DATA.rows : null;
      handleUpload({ target: { files, value: '' } });
      for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 50));
        if (typeof DATA !== 'undefined' && DATA && DATA.rows !== prevRows) break;
      }
      window.__orebitChatFiles = [];
      return ok({ module: 'Assay', imported: names, summary: assayProjectSummary(false) });
    }
    if (mod === 'Resource' && typeof handleUploadEvent === 'function') {
      handleUploadEvent({ target: { files: [files[0]], value: '' } });
      await new Promise(r => setTimeout(r, 150));
      window.__orebitChatFiles = [];
      return ok({ module: 'Resource', imported: [files[0].name], pendingMapping: !!(typeof _pendingUpload !== 'undefined' && _pendingUpload), summary: resourceProjectSummary(false) });
    }
    return fail(`CSV import handler is unavailable in ${mod || 'this'} module.`, 'Open stage 2 (Upload) to load CSV files.');
  }

  function saveHandoffChatState(goal) {
    try {
      sessionStorage.setItem('orebit.aiChat.reopenOnce.v1', '1');
      if (window.OrebitChat?.exportHandoff) {
        sessionStorage.setItem('orebit.aiChat.handoffTranscript.v1', JSON.stringify(window.OrebitChat.exportHandoff()));
      }
      if (goal) sessionStorage.setItem('orebit.aiChat.handoffGoal.v1', JSON.stringify(goal));
    } catch (e) {}
  }

  async function runImportAttached() {
    const mod = detectModule(), files = (Array.isArray(window.__orebitChatFiles) ? window.__orebitChatFiles : []).filter(f => f && /\.(csv|txt)$/i.test(f.name || ''));
    if (!files.length) return fail('No attached CSV file is ready.', 'Attach one or more CSV files in AI Chat first.');
    const names = files.map(f => f.name), conf = await confirmInApp(tr('confirmImportAttached', { files: names.join(', '), module: mod }, `Import attached CSV file(s) into ${mod}?\n\nFiles: ${names.join(', ')}`));
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Confirm the dialog to import the attached CSV file(s).');
    return performAttachedImport(mod, files);
  }
  async function runLoadSample() {
    const mod = detectModule();
    if (mod !== 'Core') return fail(`data.loadSample is only available in Core (current module: ${mod || 'Unknown'}).`, 'Open Core.html to load the built-in sample.');
    if (typeof resetToSample !== 'function') return fail('Sample loader resetToSample is unavailable.', 'Wait for Core to finish loading.');
    const conf = await confirmInApp(tr('confirmLoadSample', null, 'Load the built-in Core drillhole sample?\n\nThis replaces the active Core dataset with the sample project.'));
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Active Core dataset remains unchanged.');
    resetToSample({ practice: false }); return ok(coreProjectSummary(false));
  }
  async function runModuleHandoff(args) {
    const mod = detectModule(), target = typeof args.target === 'string' ? args.target.trim() : '', allowed = mod === 'Core' ? ['Assay', 'Resource'] : mod === 'Assay' ? ['Resource'] : [];
    if (!allowed.includes(target)) return fail(`module.handoff cannot move from ${mod || 'this module'} to "${target || '—'}".`, allowed.length ? `Allowed targets from ${mod}: ${allowed.join(', ')}.` : 'Use header links from Resource.');
    if (mod === 'Core') {
      if (!Array.isArray(STATE.assay) || !STATE.assay.length) return fail('No assay data is loaded in Core.', 'Import drillhole CSV files or load the sample first.');
      if (typeof _coreAnalysisReady === 'function' && !_coreAnalysisReady()) return fail('Core validation findings block handoff.', 'Open stage 7 (Validation) to fix blocking findings.');
    } else if (mod === 'Assay' && (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length)) {
      return fail('No assay data is loaded in Assay.', 'Load assay data before handing off to Resource.');
    }
    const conf = await confirmInApp(tr('confirmHandoff', { from: mod, target }, `Send prepared data from ${mod} to ${target}?\n\nAI Chat will reopen automatically in ${target}.`));
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Remaining in ' + mod + '.');
    saveHandoffChatState(null);
    if (mod === 'Core' && target === 'Assay') {
      if (!STATE.merged?.length && typeof computeMerge === 'function') computeMerge();
      return (await OrebitHandoff.sendSameWindow('Assay', exportMasterCSV, 3)) ? ok({ module: mod, target, handoffStarted: true }) : fail('Handoff to Assay did not start.', 'Check stage 7 (Validation) and retry.');
    }
    if (mod === 'Core' && target === 'Resource') {
      if (typeof coreQuickEstimate === 'function') { coreQuickEstimate(); return ok({ module: mod, target, handoffStarted: true }); }
      if (!STATE.merged?.length && typeof computeMerge === 'function') computeMerge();
      if (window.OrebitQuickRun) window.OrebitQuickRun.expect('Assay');
      if (await OrebitHandoff.sendSameWindow('Assay', exportMasterCSV)) return ok({ module: mod, target, handoffStarted: true });
      if (window.OrebitQuickRun) window.OrebitQuickRun.clear(); return fail('Handoff to Resource did not start.', 'Check stage 7 (Validation) and retry.');
    }
    if (mod === 'Assay' && target === 'Resource') {
      if (typeof sendResourceHandoff !== 'function') return fail('Resource handoff owner is unavailable.', 'Wait for Assay to finish loading.');
      return (await sendResourceHandoff(false, true, 1)) ? ok({ module: mod, target, handoffStarted: true }) : fail('Handoff to Resource was blocked or cancelled.', 'Check Assay preparation and retry.');
    }
    return fail('Handoff failed.', 'Retry from the stage toolbar.');
  }

  const PLOT_MAP = Object.freeze({
    Core: { validation: 7, striplog: 8, section: 9, desurvey: 10, domain: 14 },
    Assay: { dashboard: 1, histogram: 3, bivariate: 4, multivariate: 5, spacing: 6, composite: 7, statistics: 8, topcut: 9, lithology: 10, domain: 11, qaqc: 12 },
    Resource: { dashboard: 1, variogram: 4, blocks: 5, estimate: 6, crossval: 7, swath: 8, classification: 9, gradetonnage: 10, '3d': 11 }
  });
  const STAGE_ACTIONS = Object.freeze({
    Core: ['desurvey', 'merge', 'composite'],
    Assay: ['composite'],
    Resource: ['variogram', 'blocks', 'estimate', 'crossval', 'all']
  });
  function storeChatPlot(url) {
    if (!url || typeof url !== 'string') return null;
    if (!window.__orebitChatCapturedPlots) window.__orebitChatCapturedPlots = Object.create(null);
    const store = window.__orebitChatCapturedPlots;
    const keys = Object.keys(store);
    while (keys.length >= 12) delete store[keys.shift()];
    const key = 'plot-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    store[key] = url;
    return key;
  }
  function isVisibleNode(node) {
    if (!node || node.offsetParent === null) return false;
    const r = node.getBoundingClientRect();
    return r.width > 40 && r.height > 40;
  }
  function runUiStages() {
    const mod = detectModule(), tabs = Array.from(document.querySelectorAll('nav.tabs .tab'));
    const stages = tabs.map((btn, idx) => ({
      stage: idx + 1,
      title: btn.textContent.trim(),
      active: btn.classList.contains('active'),
      disabled: !!(btn.disabled || btn.getAttribute('aria-disabled') === 'true')
    }));
    const active = stages.find(s => s.active);
    return ok({
      module: mod,
      mode: window.OrebitJourney?.mode?.() || 'quick',
      activeStage: active ? active.stage : activeTabIndex(),
      stages,
      plotAliases: Object.keys(PLOT_MAP[mod] || {})
    });
  }
  function runUiSetMode(args) {
    const mod = detectModule(), mode = typeof args.mode === 'string' ? args.mode.trim().toLowerCase() : '';
    if (mode !== 'quick' && mode !== 'detailed') return fail('Mode must be "quick" or "detailed".', 'Pass { mode: "quick" } or { mode: "detailed" }.');
    if (!window.OrebitJourney || typeof window.OrebitJourney.setMode !== 'function') return fail('Journey mode controller is unavailable.', 'Wait for the module to initialize.');
    window.OrebitJourney.setMode(mode);
    return ok({ module: mod, mode: window.OrebitJourney.mode() });
  }
  async function runPlotCapture(args) {
    const mod = detectModule(), aliases = PLOT_MAP[mod] || {}, plotKey = typeof args.plot === 'string' ? args.plot.trim().toLowerCase() : '';
    let targetStage = args.stage;
    if (plotKey) {
      if (!Object.prototype.hasOwnProperty.call(aliases, plotKey)) {
        return fail(`Unknown plot "${args.plot}" for ${mod}.`, 'Available plot names: ' + (Object.keys(aliases).join(', ') || 'none') + '.');
      }
      if (targetStage !== undefined && targetStage !== aliases[plotKey]) return fail('Conflicting "plot" and "stage" arguments.', 'Pass either { plot } or { stage }.');
      targetStage = aliases[plotKey];
    }
    if (targetStage !== undefined) {
      const navRes = await runStageOpen({ stage: targetStage });
      if (!navRes.ok) return navRes;
      await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 200))));
    }
    const clamp = (v, lo, hi, fb) => (typeof v === 'number' && Number.isFinite(v)) ? Math.max(lo, Math.min(hi, Math.round(v))) : fb;
    const width = clamp(args.width, 400, 1400, 820), height = clamp(args.height, 280, 900, 460);
    const panel = document.querySelector('.panel.active') || document;
    let dataUrl = null;
    if (typeof Plotly !== 'undefined' && typeof Plotly.toImage === 'function') {
      const plots = Array.from(panel.querySelectorAll('.js-plotly-plot')).filter(g => (g._fullLayout || g.querySelector('.plot-container')) && isVisibleNode(g));
      if (plots.length) dataUrl = await Plotly.toImage(plots[0], { format: 'png', width, height });
    }
    if (!dataUrl) {
      const canvases = Array.from(panel.querySelectorAll('canvas')).filter(c => isVisibleNode(c) && c.width > 40 && c.height > 40)
        .sort((a, b) => (b.width * b.height) - (a.width * a.height));
      if (canvases.length) {
        try { dataUrl = canvases[0].toDataURL('image/png'); } catch (e) {}
      }
    }
    if (!dataUrl || !dataUrl.startsWith('data:image/')) {
      return fail('No rendered plot is currently visible on this stage.', 'Open a plot stage or run the calculation (stage.run / estimate.run) first.');
    }
    const stage = activeTabIndex(), tabs = document.querySelectorAll('nav.tabs .tab');
    const title = tabs[stage - 1] ? tabs[stage - 1].textContent.trim() : `${mod} ${plotKey || 'plot'}`;
    const imageKey = storeChatPlot(dataUrl);
    return ok({ module: mod, stage, plot: plotKey || null, title, width, height, imageKey, renderedInChat: true });
  }
  async function runPlotCustom(args) {
    if (typeof Plotly === 'undefined' || typeof Plotly.newPlot !== 'function' || typeof Plotly.toImage !== 'function') {
      return fail('Plotly renderer is unavailable.', 'Wait for the page to finish loading.');
    }
    const title = typeof args.title === 'string' ? args.title.trim() : '';
    const type = typeof args.type === 'string' ? args.type.trim().toLowerCase() : '';
    if (!title) return fail('Missing chart title.', 'Pass a short descriptive { title }.');
    if (!['line', 'bar', 'scatter'].includes(type)) return fail('Chart type must be "line", "bar", or "scatter".', 'Pass { type: "line" | "bar" | "scatter" }.');
    const x = args.x, y = args.y;
    if (!Array.isArray(x) || !Array.isArray(y) || !x.length || x.length !== y.length || x.length > 500) {
      return fail('x and y must be non-empty arrays of equal length (<= 500 points).', 'Pass matching x and y arrays.');
    }
    const validY = arr => arr.every(v => typeof v === 'number' && Number.isFinite(v));
    if (!validY(y)) return fail('All y values must be finite numbers.', 'Pass numeric y values.');
    const hasY2 = args.y2 !== undefined && args.y2 !== null;
    if (hasY2 && (!Array.isArray(args.y2) || args.y2.length !== x.length || !validY(args.y2))) {
      return fail('y2 must match x length and contain finite numbers.', 'Fix or omit y2.');
    }
    const traces = [{
      x: x.map(v => (typeof v === 'number' || typeof v === 'string') ? v : String(v)),
      y,
      type: type === 'bar' ? 'bar' : 'scatter',
      mode: type === 'scatter' ? 'markers' : (type === 'line' ? 'lines+markers' : undefined),
      name: typeof args.yLabel === 'string' && args.yLabel.trim() ? args.yLabel.trim() : 'Series 1',
      marker: { color: '#0d9488' }
    }];
    const layout = {
      title: { text: title, font: { size: 15 } },
      margin: { l: 64, r: hasY2 ? 64 : 28, t: 48, b: 56 },
      paper_bgcolor: '#ffffff',
      plot_bgcolor: '#f8fafc',
      xaxis: { title: typeof args.xLabel === 'string' ? args.xLabel : '' },
      yaxis: { title: typeof args.yLabel === 'string' ? args.yLabel : '' }
    };
    if (hasY2) {
      traces.push({
        x: traces[0].x,
        y: args.y2,
        type: 'scatter',
        mode: 'lines+markers',
        yaxis: 'y2',
        name: typeof args.y2Label === 'string' && args.y2Label.trim() ? args.y2Label.trim() : 'Series 2',
        marker: { color: '#d97706' }
      });
      layout.yaxis2 = { title: typeof args.y2Label === 'string' ? args.y2Label : '', overlaying: 'y', side: 'right' };
    }
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:820px;height:460px;pointer-events:none;';
    document.body.appendChild(host);
    try {
      await Plotly.newPlot(host, traces, layout, { staticPlot: true });
      const dataUrl = await Plotly.toImage(host, { format: 'png', width: 820, height: 460 });
      const imageKey = storeChatPlot(dataUrl);
      return ok({ module: detectModule(), title, type, points: x.length, width: 820, height: 460, imageKey, renderedInChat: true });
    } finally {
      try { if (typeof Plotly.purge === 'function') Plotly.purge(host); } catch (e) {}
      host.remove();
    }
  }
  async function runStageAction(args) {
    const mod = detectModule(), allowed = STAGE_ACTIONS[mod] || [];
    const action = typeof args.action === 'string' ? args.action.trim().toLowerCase() : '';
    if (!allowed.includes(action)) return fail(`stage.run action "${action || '—'}" is invalid for ${mod}.`, 'Allowed actions: ' + allowed.join(', ') + '.');
    if (mod === 'Assay') return runDataPrepare();
    if (mod === 'Core') {
      if (!Array.isArray(STATE.assay) || !STATE.assay.length) return fail('No assay data is loaded in Core.', 'Import drillhole CSV files or load the sample first.');
      if (action !== 'desurvey' && typeof _coreAnalysisReady === 'function' && !_coreAnalysisReady()) return fail('Core validation findings block this stage.', 'Open stage 7 (Validation) first.');
      const conf = await confirmInApp(`Run Core "${action}" stage?`);
      if (conf.error) return conf.error;
      if (!conf.confirmed) return fail('cancelled', `Core ${action} was cancelled.`);
      if (action === 'desurvey') {
        if (typeof computeDesurvey !== 'function') return fail('Desurvey owner unavailable.', 'Wait for Core to finish loading.');
        computeDesurvey(); updateTabBadgesP1?.();
        return ok({ module: 'Core', action, holes: Object.keys(STATE.desurvey?.holes || {}).length });
      }
      if (action === 'merge') {
        if (typeof computeMerge !== 'function') return fail('Merge owner unavailable.', 'Wait for Core to finish loading.');
        computeMerge(); renderCoreCheckSummary?.(); window.OrebitScreeningWorkflow?.refresh?.(); updateTabBadgesP1?.();
        return ok({ module: 'Core', action, mergedRows: Array.isArray(STATE.merged) ? STATE.merged.length : 0 });
      }
      if (typeof computeComposites !== 'function') return fail('Composite owner unavailable.', 'Wait for Core to finish loading.');
      if (!STATE.merged?.length && typeof computeMerge === 'function') computeMerge();
      const len = STATE._compLen || 2, cols = STATE._compCols || (typeof getActualGradeColumns === 'function' ? getActualGradeColumns() : []);
      if (!cols.length) return fail('No grade columns available to composite.', 'Check imported assay columns.');
      STATE.composite = computeComposites(len, cols); STATE._compLen = len; STATE._compCols = cols;
      if (typeof renderComposite === 'function' && document.querySelector('#tab12.panel.active')) renderComposite();
      updateTabBadgesP1?.();
      return ok({ module: 'Core', action, length: len, compositeRows: STATE.composite.length });
    }
    if (action === 'all') return runEstimateRun({ mode: 'all' });
    const flow = window.OrebitResourceFlow;
    if (!flow) return fail('Resource workflow owner unavailable.', 'Wait for Resource to finish loading.');
    const stageNum = { variogram: 4, blocks: 5, estimate: 6, crossval: 7 }[action];
    const blocker = flow.blocker(stageNum, 'guided');
    if (blocker) return fail(flow.reason(blocker), blocker.remedy ? `Open stage ${blocker.remedy} to resolve.` : 'Resolve prerequisites first.');
    const conf = await confirmInApp(`Run Resource "${action}" calculation (stage ${stageNum})?`);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', `Resource ${action} was cancelled.`);
    if (typeof showTab === 'function' && activeTabIndex() !== stageNum) showTab(stageNum);
    const outcome = await flow.run(stageNum, { mode: 'guided' });
    if (!outcome || !outcome.ok) return fail(outcome?.reason || `Resource ${action} did not succeed.`, `Inspect stage ${stageNum} settings.`);
    return ok({ module: 'Resource', action, stage: stageNum });
  }
  async function runSetDensity(args) {
    const mod = detectModule();
    if (mod !== 'Resource') return fail(`setup.setDensity is only available in Resource (current module: ${mod || 'Unknown'}).`, 'Open Resource.html to configure density.');
    if (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length) return fail('No composite data is loaded in Resource.', 'Open stage 2 (Data) first.');
    if (typeof isVolumetricGrade === 'function' && typeof setupState !== 'undefined' && isVolumetricGrade(setupState.element)) {
      return fail('Density (SG) does not apply to volumetric grade elements.', 'Select a mass-weighted grade element first.');
    }
    const d = args.density;
    if (typeof d !== 'number' || !Number.isFinite(d) || d < 0.1 || d > 20) return fail('Density must be a finite number between 0.1 and 20 t/m³.', 'Pass e.g. { density: 1.65 }.');
    const cur = typeof blockState !== 'undefined' ? blockState.density : null;
    const conf = await confirmInApp(`Set uniform density (SG) to ${d} t/m³ (from ${cur ?? '—'})?`);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Density remains unchanged.');
    blockState.density = d; blockState.densityUserSet = true; blockState.densityTableActive = false; window._resourceDensityDraftSet = true;
    const el = document.getElementById('bmDens');
    if (el) { el.value = String(d); el.dispatchEvent(new Event('change', { bubbles: true })); }
    if (typeof renderResultSummary === 'function' && document.getElementById('tab1')?.classList.contains('active')) renderResultSummary();
    return ok({ module: 'Resource', density: blockState.density });
  }

  async function runAutoEstimate(args) {
    const mod = detectModule();
    if (!['Core', 'Assay', 'Resource'].includes(mod)) {
      return fail(`workflow.autoEstimate is unavailable in ${mod || 'this'} module.`, 'Open Core, Assay, or Resource.');
    }
    const mode = args.mode === undefined ? 'quick' : String(args.mode).trim().toLowerCase();
    if (mode !== 'quick' && mode !== 'all') {
      return fail('Invalid estimation mode.', 'Pass { mode: "quick" } or { mode: "all" }.');
    }
    const elem = typeof args.element === 'string' && args.element.trim() ? args.element.trim() : null;
    const files = (Array.isArray(window.__orebitChatFiles) ? window.__orebitChatFiles : [])
      .filter(f => f && /\.(csv|txt)$/i.test(f.name || ''));

    if (!files.length) {
      if (mod === 'Core' && (!Array.isArray(STATE.assay) || !STATE.assay.length)) {
        return fail('No drillhole data is loaded in Core.', 'Attach drillhole CSV files or call data.loadSample first.');
      }
      if ((mod === 'Assay' || mod === 'Resource') && (typeof DATA === 'undefined' || !DATA || !Array.isArray(DATA.rows) || !DATA.rows.length)) {
        return fail(`No dataset is loaded in ${mod}.`, 'Attach a CSV file or load data first.');
      }
    }

    const msg = tr(
      'confirmAutoEstimate',
      { module: mod, mode, element: elem || 'auto' },
      `Run automated resource estimation from ${mod}${files.length ? ' (importing ' + files.map(f => f.name).join(', ') + ')' : ''}?\n\nThis validates, prepares${mod !== 'Resource' ? ', hands off downstream' : ''}, runs the ${mode} estimation, and captures the grade-tonnage chart.`
    );
    const conf = await confirmInApp(msg);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled', 'Automated estimation cancelled.');

    if (files.length) {
      const imp = await performAttachedImport(mod, files);
      if (!imp.ok) return imp;
      if (imp.data?.pendingMapping) {
        return fail('Uploaded CSV requires column role mapping in stage 2.', 'Confirm column roles in stage 2 (Upload), then re-run workflow.autoEstimate.');
      }
    }

    if (mod === 'Core') {
      if (typeof PENDING_FILES !== 'undefined' && Array.isArray(PENDING_FILES) && PENDING_FILES.length) {
        if (typeof showTab === 'function') showTab(2);
        return fail('Multiple unmerged CSV files need table role confirmation.', 'Confirm table roles in stage 2 (Upload), then re-run.');
      }
      if (typeof _coreAnalysisReady === 'function' && !_coreAnalysisReady()) {
        if (typeof showTab === 'function') showTab(7);
        return fail('Core validation findings block handoff.', 'Review blocking findings in stage 7 (Validation).');
      }
      if (typeof computeMerge === 'function') computeMerge();
      saveHandoffChatState({ goal: 'autoEstimate', element: elem, mode });
      if (typeof coreQuickEstimate === 'function') {
        coreQuickEstimate();
        return ok({ module: 'Core', handoffStarted: true, target: 'Resource', continueRequired: true });
      }
      if (window.OrebitQuickRun) window.OrebitQuickRun.expect('Assay');
      if (await OrebitHandoff.sendSameWindow('Assay', exportMasterCSV)) {
        return ok({ module: 'Core', handoffStarted: true, target: 'Assay', continueRequired: true });
      }
      if (window.OrebitQuickRun) window.OrebitQuickRun.clear();
      return fail('Automated Core handoff did not start.', 'Inspect stage 7 (Validation).');
    }

    if (mod === 'Assay') {
      if (typeof computeComposites === 'function' && (!window._compositeCache || !Array.isArray(_compositeCache?.composites) || !_compositeCache.composites.length)) {
        computeComposites(1, 0.5, false);
      }
      if (typeof sendResourceHandoff !== 'function') {
        return fail('Resource handoff owner is unavailable.', 'Wait for Assay to finish loading.');
      }
      saveHandoffChatState({ goal: 'autoEstimate', element: elem, mode });
      return (await sendResourceHandoff(false, true, 1))
        ? ok({ module: 'Assay', handoffStarted: true, target: 'Resource', continueRequired: true })
        : fail('Assay-to-Resource handoff was cancelled or blocked.', 'Inspect Assay preparation and retry.');
    }

    const available = typeof detectActiveElements === 'function'
      ? detectActiveElements().filter(e => DATA.cols.includes(e))
      : [];
    if (elem) {
      if (!available.includes(elem)) {
        return fail(`Element "${elem}" is not available in this dataset.`, available.length ? `Available elements: ${available.join(', ')}.` : 'Check numeric grade columns.');
      }
      if (!selectResourceElementValue(elem, available)) {
        return fail(`Element "${elem}" could not be selected in Setup.`, 'Open stage 3 (Setup) to verify elements.');
      }
    } else if (available.length === 1 && typeof resourceSummaryElementConfirmed === 'function' && !resourceSummaryElementConfirmed(available)) {
      selectResourceElementValue(available[0], available);
    }

    const preErr = resourceRunPreflight(mode);
    if (preErr) return preErr;

    await startComputePipeline({ mode });
    const attempt = window.__resourceEstimateAttempt;
    if (attempt && attempt.status === 'cancelled') return fail('cancelled', 'Estimation was cancelled before completion.');
    if (attempt && attempt.status === 'failed') return fail(attempt.message || 'Estimation failed.', attempt.stage ? `Inspect stage ${attempt.stage}.` : 'Inspect estimation settings.');
    if (typeof estimState === 'undefined' || !estimState.done) return fail('Estimation did not complete.', 'Inspect stage 4–6 settings and retry.');

    const head = typeof resourceEstimateHeadline === 'function' ? resourceEstimateHeadline() : null;
    const cutoffs = head && !head.stale && typeof resourceSummaryCutoffRows === 'function'
      ? resourceSummaryCutoffRows(head.unit)
      : [];

    let imageKey = null;
    const cap = await runPlotCapture({ plot: 'gradetonnage' });
    if (cap.ok && cap.data?.imageKey) {
      imageKey = cap.data.imageKey;
    } else if (Array.isArray(cutoffs) && cutoffs.length) {
      const x = cutoffs.map(c => c.cutoff).filter(v => typeof v === 'number');
      const y = cutoffs.map(c => c.tons ?? c.tonnesMt ?? c.tonnes).filter(v => typeof v === 'number');
      const y2 = cutoffs.map(c => c.meanG).filter(v => typeof v === 'number');
      if (x.length && x.length === y.length) {
        const cust = await runPlotCustom({
          title: `Grade-Tonnage Curve (${setupState.element || ''})`,
          type: 'line',
          x,
          y,
          y2: y2.length === x.length ? y2 : undefined,
          xLabel: `Cutoff (${head?.unit || ''})`,
          yLabel: `Quantity (${head?.quantityUnit || 'Mt'})`,
          y2Label: `Mean Grade (${head?.unit || ''})`
        });
        if (cust.ok && cust.data?.imageKey) imageKey = cust.data.imageKey;
      }
    }

    return ok({
      module: 'Resource',
      mode,
      element: setupState.element || null,
      headline: head,
      cutoffs: Array.isArray(cutoffs) ? cutoffs.slice(0, 6) : null,
      imageKey,
      title: 'Grade-Tonnage Curve',
      renderedInChat: !!imageKey
    });
  }

  const SPECS = [
    {
      name: 'project.summary',
      kind: 'read',
      title: 'Project and active dataset summary',
      modules: ['Core', 'Assay', 'Resource'],
      params: {
        raw: { type: 'boolean', required: false, description: 'Include raw records (requires user confirmation).' },
        includeRaw: { type: 'boolean', required: false, description: 'Alias for raw.' }
      },
      handler: (args, opts) => runRead('project.summary', args, {
        Core: coreProjectSummary,
        Assay: assayProjectSummary,
        Resource: resourceProjectSummary
      }, opts)
    },
    {
      name: 'validation.findings',
      kind: 'read',
      title: 'Validation and readiness findings',
      modules: ['Core', 'Assay', 'Resource'],
      params: {
        raw: { type: 'boolean', required: false, description: 'Include raw finding rows (requires user confirmation).' },
        includeRaw: { type: 'boolean', required: false, description: 'Alias for raw.' }
      },
      handler: (args, opts) => runRead('validation.findings', args, {
        Core: coreValidationFindings,
        Assay: assayValidationFindings,
        Resource: resourceValidationFindings
      }, opts)
    },
    {
      name: 'estimate.settings',
      kind: 'read',
      title: 'Active estimation settings summary',
      modules: ['Resource'],
      params: {
        raw: { type: 'boolean', required: false, description: 'Include raw block array (requires user confirmation).' },
        includeRaw: { type: 'boolean', required: false, description: 'Alias for raw.' }
      },
      handler: (args, opts) => runRead('estimate.settings', args, { Resource: resourceEstimateSettings }, opts)
    },
    {
      name: 'estimate.result',
      kind: 'read',
      title: 'Accepted estimation headline and cutoff summary',
      modules: ['Resource'],
      params: {
        raw: { type: 'boolean', required: false, description: 'Include raw block grade array (requires user confirmation).' },
        includeRaw: { type: 'boolean', required: false, description: 'Alias for raw.' }
      },
      handler: (args, opts) => runRead('estimate.result', args, { Resource: resourceEstimateResult }, opts)
    },
    {
      name: 'stage.open',
      kind: 'navigate',
      title: 'Open a workflow stage tab',
      modules: ['Core', 'Assay', 'Resource'],
      params: {
        stage: { type: 'integer', required: true, description: '1-based stage/tab index.' }
      },
      handler: runStageOpen
    },
    {
      name: 'data.prepare',
      kind: 'act',
      title: 'Prepare drillhole merge (Core) or composites (Assay)',
      modules: ['Core', 'Assay'],
      params: {},
      handler: () => runDataPrepare()
    },
    {
      name: 'estimate.run',
      kind: 'act',
      title: 'Run Resource estimation pipeline',
      modules: ['Resource'],
      params: {
        mode: { type: 'string', enum: ['quick', 'all'], required: false, description: 'Pipeline mode (default: quick).' }
      },
      handler: runEstimateRun
    },
    {
      name: 'estimate.cancel',
      kind: 'act',
      title: 'Cancel active Resource estimation run',
      modules: ['Resource'],
      params: {},
      handler: () => runEstimateCancel()
    },
    {
      name: 'assay.summary',
      kind: 'read',
      title: 'Assay element statistics, top-cut, domain, and composite summary',
      modules: ['Assay'],
      params: {
        raw: { type: 'boolean', required: false, description: 'Include raw assay rows (requires user confirmation).' },
        includeRaw: { type: 'boolean', required: false, description: 'Alias for raw.' }
      },
      handler: (args, opts) => runRead('assay.summary', args, { Assay: assaySummary }, opts)
    },
    {
      name: 'domain.summary',
      kind: 'read',
      title: 'Core geological domain definitions, solids, and handoff readiness',
      modules: ['Core'],
      params: {
        raw: { type: 'boolean', required: false, description: 'Include raw domain interpretation state (requires user confirmation).' },
        includeRaw: { type: 'boolean', required: false, description: 'Alias for raw.' }
      },
      handler: (args, opts) => runRead('domain.summary', args, { Core: coreDomainSummary }, opts)
    },
    {
      name: 'estimate.cutoffs',
      kind: 'read',
      title: 'Reporting cutoff and accepted grade-tonnage cutoff table',
      modules: ['Resource'],
      params: {
        raw: { type: 'boolean', required: false, description: 'Include full grade-tonnage curve arrays (requires user confirmation).' },
        includeRaw: { type: 'boolean', required: false, description: 'Alias for raw.' }
      },
      handler: runEstimateCutoffs
    },
    {
      name: 'setup.setElement',
      kind: 'act',
      title: 'Set active grade element',
      modules: ['Assay', 'Resource'],
      params: {
        element: { type: 'string', required: true, description: 'Grade column name to activate.' }
      },
      handler: runSetElement
    },
    {
      name: 'setup.setCutoff',
      kind: 'act',
      title: 'Set Resource reporting cutoff grade',
      modules: ['Resource'],
      params: {
        cutoff: { type: 'number', required: true, description: 'Non-negative cutoff grade, or null to clear.' }
      },
      handler: runSetCutoff
    },
    {
      name: 'setup.setMethod',
      kind: 'act',
      title: 'Set Resource primary estimation display method',
      modules: ['Resource'],
      params: {
        method: { type: 'string', enum: ['ok', 'idw', 'nn'], required: true, description: 'Estimation method: ok, idw, or nn.' }
      },
      handler: runSetMethod
    },
    {
      name: 'setup.setBlockSize',
      kind: 'act',
      title: 'Set Resource block model dimensions (dx, dy, dz in metres)',
      modules: ['Resource'],
      params: {
        dx: { type: 'number', required: true, description: 'Block X dimension in metres (>= 0.5).' },
        dy: { type: 'number', required: true, description: 'Block Y dimension in metres (>= 0.5).' },
        dz: { type: 'number', required: true, description: 'Block Z dimension in metres (>= 0.5).' }
      },
      handler: runSetBlockSize
    },
    {
      name: 'data.importAttached',
      kind: 'act',
      title: 'Import CSV file(s) attached in AI Chat into the active module',
      modules: ['Core', 'Assay', 'Resource'],
      params: {},
      handler: () => runImportAttached()
    },
    {
      name: 'data.loadSample',
      kind: 'act',
      title: 'Load the built-in Core drillhole sample dataset',
      modules: ['Core'],
      params: {},
      handler: () => runLoadSample()
    },
    {
      name: 'module.handoff',
      kind: 'act',
      title: 'Send prepared data to the next GeoSuite module (Assay or Resource)',
      modules: ['Core', 'Assay'],
      params: {
        target: { type: 'string', enum: ['Assay', 'Resource'], required: true, description: 'Target module: Assay or Resource.' }
      },
      handler: runModuleHandoff
    },
    {
      name: 'ui.stages',
      kind: 'read',
      title: 'List available tabs/stages, active UI mode, and plot aliases',
      modules: ['Core', 'Assay', 'Resource'],
      params: {},
      handler: () => runUiStages()
    },
    {
      name: 'ui.setMode',
      kind: 'navigate',
      title: 'Switch GeoSuite navigation mode between quick and detailed',
      modules: ['Core', 'Assay', 'Resource'],
      params: {
        mode: { type: 'string', enum: ['quick', 'detailed'], required: true, description: 'Target UI mode: quick or detailed.' }
      },
      handler: runUiSetMode
    },
    {
      name: 'plot.capture',
      kind: 'read',
      title: 'Capture a live GeoSuite chart/plot PNG and display it in AI Chat',
      modules: ['Core', 'Assay', 'Resource'],
      params: {
        plot: { type: 'string', required: false, description: 'Plot alias (e.g. gradetonnage, variogram, 3d, crossval, swath, histogram, striplog, section, desurvey, domain).' },
        stage: { type: 'integer', required: false, description: 'Optional 1-based stage/tab index to open before capturing.' },
        width: { type: 'integer', required: false, description: 'PNG width (400-1400, default 820).' },
        height: { type: 'integer', required: false, description: 'PNG height (280-900, default 460).' }
      },
      handler: runPlotCapture
    },
    {
      name: 'plot.custom',
      kind: 'read',
      title: 'Generate a custom Plotly line/bar/scatter chart PNG inside AI Chat',
      modules: ['Core', 'Assay', 'Resource'],
      params: {
        title: { type: 'string', required: true, description: 'Chart title.' },
        type: { type: 'string', enum: ['line', 'bar', 'scatter'], required: true, description: 'Chart type.' },
        x: { type: 'array', required: true, description: 'X-axis labels or numbers (max 500).' },
        y: { type: 'array', required: true, description: 'Primary Y-axis numeric values.' },
        xLabel: { type: 'string', required: false, description: 'X-axis label.' },
        yLabel: { type: 'string', required: false, description: 'Primary Y-axis label.' },
        y2: { type: 'array', required: false, description: 'Optional secondary Y-axis numeric values.' },
        y2Label: { type: 'string', required: false, description: 'Optional secondary Y-axis label.' }
      },
      handler: runPlotCustom
    },
    {
      name: 'stage.run',
      kind: 'act',
      title: 'Execute a specific calculation stage in Core, Assay, or Resource',
      modules: ['Core', 'Assay', 'Resource'],
      params: {
        action: { type: 'string', required: true, description: 'Core: desurvey|merge|composite; Assay: composite; Resource: variogram|blocks|estimate|crossval|all.' }
      },
      handler: runStageAction
    },
    {
      name: 'setup.setDensity',
      kind: 'act',
      title: 'Set uniform bulk density (SG t/m³) in Resource',
      modules: ['Resource'],
      params: {
        density: { type: 'number', required: true, description: 'Density in t/m³ (0.1 to 20).' }
      },
      handler: runSetDensity
    },
    {
      name: 'workflow.autoEstimate',
      kind: 'act',
      title: 'Run end-to-end automated workflow (import attached CSV -> prepare/handoff -> Resource estimate -> grade-tonnage plot)',
      modules: ['Core', 'Assay', 'Resource'],
      params: {
        element: { type: 'string', required: false, description: 'Optional target grade column name (e.g. "ni_pct" or "au_gpt").' },
        mode: { type: 'string', required: false, description: 'Resource estimation mode: "quick" (default) or "all".' }
      },
      handler: runAutoEstimate
    }
  ];

  const REGISTRY = Object.create(null);
  for (const spec of SPECS) REGISTRY[spec.name] = spec;

  function list() {
    const mod = detectModule();
    return SPECS
      .filter(spec => !mod || spec.modules.includes(mod))
      .map(spec => ({
        name: spec.name,
        kind: spec.kind,
        title: spec.title,
        params: cloneParams(spec.params)
      }));
  }

  async function run(name, args, opts) {
    try {
      if (typeof name !== 'string' || !name.trim()) {
        return fail('Command name must be a non-empty string.', 'Call OrebitCommands.list() to see available commands.');
      }
      const key = name.trim();
      if (Object.prototype.hasOwnProperty.call(FORBIDDEN_REASONS, key)) {
        return fail(FORBIDDEN_REASONS[key], humanRemedy(key));
      }
      if (!Object.prototype.hasOwnProperty.call(REGISTRY, key)) {
        if (FORBIDDEN_PATTERNS.some(rx => rx.test(key))) {
          return fail(`Command "${key}" needs a human click in GeoSuite: approvals, reviews, top-cut, repair, delete and file exports are manual on purpose.`, humanRemedy(key));
        }
        return fail(`Unknown command "${key}".`, 'Call OrebitCommands.list() to see available commands.');
      }
      if (args !== undefined && args !== null && !isPlainObject(args)) {
        return fail('Command arguments must be a plain object.', 'Pass an object like { stage: 2 } or omit args.');
      }
      const safeArgs = args ? Object.assign({}, args) : {};
      return await REGISTRY[key].handler(safeArgs, opts);
    } catch (err) {
      return fail(err && err.message ? err.message : String(err), 'Check command arguments and module state.');
    }
  }

  window.OrebitCommands = Object.freeze({
    list,
    run
  });
})();
