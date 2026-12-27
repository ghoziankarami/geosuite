/* AI-01: Unified, passive command adapter (`window.OrebitCommands`, no AI).
   Wraps existing UI/state owners across Core, Assay, and Resource without
   duplicating domain logic, exposing forbidden human-click actions (PRD §4.2),
   making external requests, or mutating state without user confirmation. */
(function () {
  'use strict';

  const hc=s=>s+' needs a human click in GeoSuite: approvals, reviews, top-cut, repair, delete and file exports are manual on purpose.';
  const _FR=Object.freeze(Object.fromEntries([
    ['solid.approve','Approving a geological solid'],['domain.approve','Approving a geological domain or solid'],
    ['domain.accept','Accepting a geological domain'],['solid.accept','Accepting a geological solid'],['approve','Approvals'],
    ['review.record','Recording a named geological review'],['review.approve','Approving a named review'],
    ['named.review','Recording a named review'],['checkpoint.record','Recording a review checkpoint'],
    ['estimationSpec.approve','Approving an estimation specification'],['topcut.apply','Applying a top-cut'],
    ['top-cut.apply','Applying a top-cut'],['topcut.set','Setting a top-cut'],['data.repair','Repairing data'],
    ['validation.repair','Repairing validation findings'],['repair.apply','Applying a data repair'],['repair','Repairing data'],
    ['project.delete','Deleting a project'],['project.remove','Removing a project'],['export','Exporting a file'],
    ['file.export','Exporting a file'],['export.csv','Exporting a CSV file'],['export.pdf','Exporting a PDF report'],
    ['export.png','Exporting a PNG image'],['export.orebit','Exporting a .orebit project'],['export.bundle','Exporting a project bundle'],
    ['export.json','Exporting a JSON file'],['export.dxf','Exporting a DXF file'],['export.str','Exporting a string file']
  ].map(([k,v])=>[k,hc(v)])));

  const _FP=[
    /(?:^|[\s._-])(approve|review|top[-_]?cut|repair|delete|export)(?:$|[\s._-])/i
  ];
  const W=window,D=document,_arr=Array.isArray,_fin=Number.isFinite,_fn=v=>typeof v=="function",_oa=Object.assign,_af=Array.from,_byId=id=>D.getElementById(id),_us=v=>v.toLocaleString("en-US");
  const _has=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
  const _T={s:'string',n:'number',b:'boolean',i:'integer',a:'array',o:'object'},_p=(t,r,d,e)=>_oa({type:_T[t]||t,required:!!r,description:d},e?{enum:e}:{});
  const _rawP=d=>({ raw: _p('b',0,'Include raw ' + d + ' (requires user confirmation).'),includeRaw: _p('b',0,'Alias for raw.') }),_wR='Wait for Resource to finish loading.',_noC='No composite data is loaded in Resource.',_noD='Open stage 2 (Data) and load composite data first.';
  const _ALL=['Core','Assay','Resource'],_R=['Resource'],_C=['Core'],_A=['Assay'],_CA=['Core','Assay'],_AR=['Assay','Resource'],_hasData=()=>typeof DATA<'u'&&!!DATA&&_arr(DATA.rows)&&DATA.rows.length>0,_dataCols=()=>typeof DATA<'u'&&DATA?((DATA.cols||DATA.columns||[]).slice()):[],_dataRows=()=>typeof DATA<'u'&&DATA&&_arr(DATA.rows)?DATA.rows:[];
  const _mcpAuto=opts=>!!(opts&&opts.mcpSessionApproved===true&&W.__OREBIT_DESKTOP__===true);
  function _wM(cmd,need,mod) {
    const req=_arr(need)?need.join(' or '):need;
    const rem=(mod==='Core'&&req.includes('Resource'))
     ?'Missing steps: import/prepare drillholes in Core (data_importPath, data_prepare), then hand off with module_handoff {"target":"Resource"} (or via Assay).'
     :(mod==='Assay'&&req.includes('Resource'))
     ?'Missing steps: prepare composites in Assay (data_prepare), then hand off with module_handoff {"target":"Resource"}.'
     :(mod==='Core'&&req.includes('Assay'))
     ?'Missing steps: prepare drillholes in Core (data_prepare), then hand off with module_handoff {"target":"Assay"}.'
     :`Switch to ${req} first (active module: ${mod || 'Unknown'}).`;
    return fail(`${cmd} requires ${req} (active module: ${mod || 'Unknown'}).`,rem);
  }
  const _uH=(rows,cols)=>{
    const hi=_fn(typeof colIdx<'u'&&colIdx)?colIdx('hole_id'):cols.indexOf('hole_id'),hs=new Set();
    if (hi >= 0) for (let i=0;i < rows.length;i++) { const h=rows[i][hi];if (h != null&&String(h).trim()!=='') hs.add(String(h));}
    return hs.size;
  };

  // Human-only actions stay rejected above; the remedy tells the assistant
  // which stage to open so the user only has to click the final button.
  const _HS=Object.freeze({
    topcut: { Assay: { stage: 9,title: 'Top-Cut',button: 'Apply' } },
    export: {
      Core: { stage: 13,title: 'Export',button: 'the export button' },
      Assay: { stage: 13,title: 'Report',button: 'Download Assay QA/QC & EDA PDF' },
      Resource: { stage: 12,title: 'Resource estimate report',button: 'Save PDF' }
    }
  });
  function _hr(key) {
    const mod=_dm();
    const family = /top[-._]?cut/i.test(key) ? 'topcut' : (/export/i.test(key) ? 'export' : '');
    const hit=family?_HS[family][mod]:null;
    if (hit) {
      return `Open the ${hit.title} stage with stage.open {"stage":${hit.stage}}, then tell the user to click ${hit.button} there.`;
    }
    if (family==='topcut') {
      return 'Top-cut is set in Assay (Top-Cut, stage 9). Tell the user to open Assay, enter the value there and click Apply.';
    }
    return 'Open the stage where this button lives (call ui.stages to find it) with stage.open, then tell the user which button to click.';
  }

  function tr(key,vars,fb) {
    let text=null;
    const fn=_fn(W.__t)?W.__t:(typeof t=='function'?t:null);
    if (fn) { const c=fn('cmd.' + key);if (c&&c!=='cmd.' + key) text=c;}
    if (!text) text=fb||key;
    if (vars) for (const [k,v] of Object.entries(vars)) text=text.replaceAll('{' + k + '}',String(v));
    return text;
  }

  function _dm() {
    if (typeof STATE<'u'&&_fn(W._p1RunValidationChecks)) return 'Core';
    if (_fn(W.availableElements)&&_fn(W.primaryElement)) return 'Assay';
    if (typeof setupState<'u'&&_fn(W.resourceSummarySettings)) return 'Resource';
    const m = ((typeof location !== 'undefined' && location.pathname) || '').match(/(Core|Assay|Resource)\.html$/i);
    if (!m) return null;
    const low=m[1].toLowerCase();
    return low==='core'?'Core':low==='assay'?'Assay':'Resource';
  }
  const _ati=()=>{ const i=_af(D.querySelectorAll('nav.tabs .tab')).findIndex(e=>e.classList.contains('active'));return i >= 0?i + 1:1;};
  const ok=data=>({ ok: true,data });
  const fail=(r,m)=>({ ok: false,reason: String(r||'Command failed.'),remedy: String(m||'Check arguments and module state.') });
  const _ipo=v=>v!==null&&typeof v==='object'&&!_arr(v);
  const _iil=v=>!!v&&(_arr(v)||ArrayBuffer.isView(v))&&typeof v.length=='number';
  const _cp=p=>JSON.parse(JSON.stringify(p||{}));

  async function _ask(m,o,r){const c=await _cia(m,o);return c.error||(!c.confirmed?fail('cancelled',r):null);}
  async function _cia(message,opts) {
    if (_mcpAuto(opts)) return { confirmed: true };
    if (!_fn(W.orebitConfirm)) return { confirmed: false,error: fail('Confirmation dialog is unavailable.','Wait for the page UI to finish loading and retry.') };
    const accepted=await W.orebitConfirm(message,_oa({ okText: tr('confirmOk',null,'Confirm'),cancelText: tr('confirmCancel',null,'Cancel') },opts||{}));
    return { confirmed: accepted===true };
  }

  function _prf(args) {
    if (!args) return { valid: true,wantsRaw: false };
    if (args.raw!==undefined&&typeof args.raw!=='boolean') return { valid: false,error: fail('Argument "raw" must be a boolean.','Pass { raw: true } or omit it.') };
    if (args.includeRaw!==undefined&&typeof args.includeRaw!=='boolean') return { valid: false,error: fail('Argument "includeRaw" must be a boolean.','Pass { includeRaw: true } or omit it.') };
    if (args.raw!==undefined&&args.includeRaw!==undefined&&args.raw!==args.includeRaw) return { valid: false,error: fail('Conflicting "raw" and "includeRaw" arguments.','Pass only one boolean flag.') };
    return { valid: true,wantsRaw: args.raw===true||args.includeRaw===true };
  }

  async function _grr(commandName,moduleName,rowCount) {
    const res=await _cia(tr('confirmRaw',{ name: commandName,count: _us(Number(rowCount||0)),module: moduleName },`Allow reading raw data rows for "${commandName}"?\n\nThis exposes ${_us(Number(rowCount||0))} underlying records from ${moduleName}.`),{ initialFocus: 'cancel' });
    if (res.error) return { ok: false,error: res.error };
    return res.confirmed?{ ok: true }:{ ok: false,error: fail('cancelled','Confirm raw row access in the dialog or call without raw/includeRaw for summary counts only.') };
  }

  function _rs() {
    if (typeof OrebitRevision==='object'&&_fn(OrebitRevision?.status)) { try { return OrebitRevision.status();} catch (e) {} }
    return null;
  }

  function _cPS(wr) {
    const counts={
      collar: _arr(STATE.collar)?STATE.collar.length:0,survey: _arr(STATE.survey)?STATE.survey.length:0,
      assay: _arr(STATE.assay)?STATE.assay.length:0,geology: _arr(STATE.geology)?STATE.geology.length:0,
      desurveyHoles: STATE.desurvey?.holes?Object.keys(STATE.desurvey.holes).length:0,
      merged: _arr(STATE.merged)?STATE.merged.length:0,composite: _arr(STATE.composite)?STATE.composite.length:0
    };
    const data={
      module: 'Core',projectName: STATE.currentProjectName||null,
      isSample: _fn(W.__isSampleData)?!!W.__isSampleData():(STATE.usingSample!==false),
      activeTab: _ati(),revision: _rs(),counts,
      elements: _fn(W.getActualGradeColumns)?getActualGradeColumns().slice():[],
      ready: _fn(W._coreAnalysisReady)?!!_coreAnalysisReady():false,
      prepared: counts.merged > 0,lengthUnit: STATE.lengthUnitSource||'m',crs: STATE.crs||null
    };
    if (wr) data.raw={ collar: STATE.collar.slice(),survey: STATE.survey.slice(),assay: STATE.assay.slice(),geology: STATE.geology.slice() };
    return data;
  }

  function _aPS(wr) {
    const cols=_dataCols(),rows=_dataRows(),cc=typeof _compositeCache<'u'&&_arr(_compositeCache?.composites)?_compositeCache.composites.length:0;
    const data={
      module: 'Assay',projectName: (typeof _p2ProjectName<'u'&&_p2ProjectName)||null,
      isSample: _fn(W.__isSampleData)?!!W.__isSampleData():false,
      activeTab: typeof currentTab=='number'?currentTab:_ati(),revision: _rs(),
      counts: { rows: rows.length,columns: cols.length,holes: _uH(rows,cols),composites: cc },
      columns: cols,elements: _fn(W.availableElements)?availableElements().slice():[],
      activeElement: _fn(W.primaryElement)?(primaryElement()||null):null,prepared: cc > 0
    };
    if (wr) data.raw={ columns: cols,rows: rows.slice() };
    return data;
  }

  function _aS(wr) {
    const cols=_dataCols(),rows=_dataRows(),activeElement=_fn(W.primaryElement)?(primaryElement()||null):null;
    let stats=null;
    if (activeElement&&_fn(W.statsSummary)&&_fn(W.colIdx)) {
      const ei=colIdx(activeElement),scoped=_fn(W._scopedRows)?_scopedRows():rows;
      if (ei >= 0&&_arr(scoped)) {
        const vals=[];
        for (let i=0;i < scoped.length;i++) { const v=scoped[i][ei];if (typeof v=='number'&&_fin(v)&&v >= 0) vals.push(v);}
        const s=vals.length?statsSummary(vals):null;
        if (s) stats={ n: s.n,mean: s.mean,median: s.p50,cv: s.cv,p95: s.p95 };
      }
    }
    const capLog=W._capLog||{},topCuts=Object.keys(capLog).filter(k=>capLog[k]&&capLog[k].cut != null).length;
    let domains=0;
    if (_arr(W._domainTagged)&&W._domainTagged.length) {
      domains=new Set(W._domainTagged.map(x=>x&&x.domain).filter(Boolean)).size;
    } else {
      const di=_fn(W.colIdx)?colIdx('domain'):cols.indexOf('domain');
      if (di >= 0) { const ds=new Set();for (let i=0;i < rows.length;i++) { const v=rows[i][di];if (v != null&&String(v).trim()!=='') ds.add(String(v));} domains=ds.size;}
    }
    const composites=typeof _compositeCache<'u'&&_arr(_compositeCache?.composites)?_compositeCache.composites.length:0;
    const data={ module: 'Assay',activeElement,counts: { rows: rows.length,holes: _uH(rows,cols),topCuts,domains,composites },stats };
    if (wr) data.raw={ columns: cols,rows: rows.slice() };
    return data;
  }

  async function _cDS(wr) {
    const owner=W.OrebitCoreDomain||null;
    const codebook=_fn(owner?.codebook)?owner.codebook():[],summaries=_fn(owner?.summaries)?owner.summaries():[];
    const solids=summaries.map(s=>{
      const approved=!!(s.build&&!s.build.stale&&s.build.validation&&s.build.validation.geologistReview===true);
      return { code: s.code,status: approved?'approved':(s.build?.stale?'stale':'draft'),approved,stale: !!s.build?.stale,volume: _fin(s.build?.volume)?s.build.volume:null };
    });
    const approvedCount=solids.filter(s=>s.approved).length;
    let readiness={ status: 'none',volume: null };
    if (_fn(owner?.readiness)) { try { readiness=await owner.readiness();} catch (e) { readiness={ status: 'stale',volume: null };} }
    const data={
      module: 'Core',definitionCount: codebook.length,solidCount: solids.length,approvedCount,draftCount: solids.length - approvedCount,solids,
      activeStep: D.querySelector('.domain-steps [data-domain-step][aria-current="step"]')?.dataset.domainStep||'book',
      readinessStatus: readiness.status||'none',readinessVolume: readiness.volume ?? null,handoffReady: readiness.status==='validated',
      coreReady: _fn(W._coreAnalysisReady)?!!_coreAnalysisReady():false,
      mergedReady: typeof STATE<'u'&&_arr(STATE.merged)&&STATE.merged.length > 0,
      ...(W.OrebitCoreDomainViewer?.draftSummary?.()||{})
    };
    if (wr) data.raw={ state: _fn(owner?.exportState)?owner.exportState():null };
    return data;
  }

  function _rPS(wr) {
    const cols=_dataCols(),rows=_dataRows(),blocks=typeof blockState<'u'&&_arr(blockState.blocks)?blockState.blocks:[];
    const rawOk=typeof estimState<'u'?estimState.results?.ok:null,grades=_iil(rawOk)?rawOk:[];
    let estimatedBlocks=0;for (let i=0;i < grades.length;i++) if (_fin(grades[i])) estimatedBlocks++;
    const data={
      module: 'Resource',projectName: (typeof AutoSave<'u'&&AutoSave?._projectName)||(typeof STATE<'u'&&STATE.currentProjectName)||null,
      isSample: _fn(W.__isSampleData)?!!W.__isSampleData():false,
      activeTab: typeof currentTab=='number'?currentTab:_ati(),revision: _rs(),
      counts: { rows: rows.length,columns: cols.length,holes: _uH(rows,cols),blocks: blocks.length,estimatedBlocks },
      columns: cols,elements: _fn(W.detectActiveElements)?detectActiveElements().slice():[],
      activeElement: typeof setupState<'u'?(setupState.element||null):null,
      domain: typeof setupState<'u'?(setupState.domain||'all'):null,
      estimateDone: !!(typeof estimState<'u'&&estimState.done),
      running: !!(W.OrebitResourceFlow?.active||(typeof estimState<'u'&&estimState._running))
    };
    if (wr) data.raw={ columns: cols,rows: rows.slice() };
    return data;
  }

  function _cVF(wr) {
    const checks=_p1RunValidationChecks(),rep=W.OrebitCoreRepair;
    const summary=_fn(rep?.summary)?rep.summary(checks):{
      state: checks.some(c=>c.severity==='fail')?'blocked':checks.some(c=>c.severity==='warn')?'warning':'ready',
      title: null,failedChecks: checks.filter(c=>c.severity==='fail').length,warnings: checks.filter(c=>c.severity==='warn').length,blockingCauses: 0,affectedHoles: 0
    };
    const data={
      module: 'Core',state: summary.state,title: summary.title||null,ready: _fn(W._coreAnalysisReady)?!!_coreAnalysisReady():false,
      failCount: summary.failedChecks,warnCount: summary.warnings,okCount: checks.filter(c=>c.severity==='ok').length,
      blockingCauses: summary.blockingCauses,affectedHoles: summary.affectedHoles,
      checks: checks.map(c=>({ code: c.code||null,table: c.table||null,name: c.name,value: c.value,severity: c.severity,holeCount: _arr(c.holes)?c.holes.length:0,recordCount: _arr(c.records)?c.records.length:0 }))
    };
    if (wr) data.raw={ findings: _fn(rep?.findings)?rep.findings(checks):[],checks };
    return data;
  }

  function _aVF(wr) {
    const cols=_dataCols(),rows=_dataRows(),elems=_fn(W.availableElements)?availableElements():[];
    const mr=['hole_id','from_m','to_m'].filter(c=>!cols.includes(c));
    let qaqc=null;
    if (rows.length&&_fn(W.qaqcSummary)) {
      try {
        const q=qaqcSummary();
        if (q) qaqc={ hasAnyQC: !!q.hasAnyQC,crmFailCount: q.crmFailCount||0,crmOkCount: q.crmOkCount||0,crmNoCertCount: q.crmNoCertCount||0,hardFailCount: q.hardFailCount||0,hardPassCount: q.hardPassCount||0,hardUnassessedCount: q.hardUnassessedCount||0,missingControlCount: q.missingControlCount||0 };
      } catch (e) {}
    }
    const blocked=!rows.length||mr.length > 0||elems.length===0;
    const hasWarn=!!qaqc&&(qaqc.crmFailCount > 0||qaqc.hardFailCount > 0||!qaqc.hasAnyQC);
    const data={ module: 'Assay',state: blocked?'blocked':hasWarn?'warning':'ready',hasData: rows.length > 0,rowCount: rows.length,elementCount: elems.length,missingRequiredColumns: mr,qaqc,revision: _rs() };
    if (wr) data.raw={ columns: cols,rows: rows.slice() };
    return data;
  }

  function _rVF(wr) {
    const flow=W.OrebitResourceFlow,rows=_dataRows(),settings=_fn(W.resourceSummarySettings)?resourceSummarySettings().filter(Boolean):[],blockers=[];
    if (_arr(flow?.GATES)) {
      for (const g of flow.GATES) {
        if (g.id==='busy') continue;
        let passed=true;try { passed=!!g.test('quick');} catch (e) { passed=false;}
        if (!passed) blockers.push({ id: g.id,remedyStage: g.remedy ?? null,message: _fn(flow.reason)?flow.reason(g):g.id });
      }
    }
    const fillCount=settings.filter(r=>r.status==='fill').length,reviewCount=settings.filter(r=>r.status==='review').length;
    const data={
      module: 'Resource',state: (blockers.length||fillCount)?'blocked':reviewCount?'warning':'ready',
      blockerCount: blockers.length,fillCount,reviewCount,blockers,
      checks: settings.map(r=>({ key: r.key,label: r.label,value: r.value,status: r.status,stage: r.stage ?? null })),revision: _rs()
    };
    if (wr) data.raw={ columns: _dataCols(),rows: rows.slice() };
    return data;
  }

  function _rES(wr) {
    const rows=resourceSummarySettings().filter(Boolean),elements=_fn(W.detectActiveElements)?detectActiveElements().slice():[];
    const ui=_fn(W.resourceGradeUnitInfo)?resourceGradeUnitInfo(setupState.element):null;
    const es=_fn(W.resourceEffectiveSearchDraft)?resourceEffectiveSearchDraft():searchState;
    const vm=typeof variogramState<'u'?variogramState.model:null,bs=typeof blockState<'u'?blockState:null;
    const data={
      module: 'Resource',element: setupState.element||null,
      elementConfirmed: _fn(W.resourceSummaryElementConfirmed)?!!resourceSummaryElementConfirmed(elements):!!setupState.element,
      availableElements: elements,domain: setupState.domain||'all',availableDomains: _fn(W.uniqueDomains)?uniqueDomains():[],
      gradeUnit: ui?ui.unit:(_fn(W.gradeUnitFor)?gradeUnitFor(setupState.element):setupState.gradeUnit||null),
      gradeUnitValid: _fn(W.resourceGradeUnitValid)?!!resourceGradeUnitValid(setupState.element):true,
      density: bs?bs.density:null,densityUserSet: bs?!!bs.densityUserSet:false,
      blockSize: _arr(bs?.size)?bs.size.slice():null,blockCount: _arr(bs?.blocks)?bs.blocks.length:0,
      envelopeMode: bs?bs.envelopeMode:null,envelopeRadius: bs?bs.envelopeRadius:null,
      cutoff: setupState.reportCutoff ?? null,method: setupState.method||'ok',
      variogramModel: vm?{ type: vm.type,nugget: vm.nugget,sill: vm.sill,range: vm.range }:null,
      search: es?{ rMaj: es.rMaj,rSemi: es.rSemi,rMin: es.rMin,minNeighbors: es.minNeighbors,maxNeighbors: es.maxNeighbors }:null,
      rows: rows.map(r=>({ key: r.key,label: r.label,value: r.value,status: r.status,stage: r.stage ?? null }))
    };
    if (wr) data.raw={ blocks: _arr(bs?.blocks)?bs.blocks.slice():[] };
    return data;
  }

  function _rER(wr) {
    const head=resourceEstimateHeadline(),attempt=W.__resourceEstimateAttempt||null;
    const isStale=!!(head&&head.stale)||(!head&&_fn(W.resourceHasStaleAcceptedResult)&&resourceHasStaleAcceptedResult());
    let status='pending',ready=false;
    if (head&&!head.stale) { ready=true;status=head.estimatedBlocks===0?'empty':head.estimatedBlocks < head.blocks?'partial':'ready';}
    else if (isStale) status='stale';
    else if (attempt&&(attempt.status==='failed'||attempt.status==='cancelled')) status=attempt.status;
    const data={
      module: 'Resource',status,ready,stale: isStale,
      headline: head?_oa({},head,{ cv: head.cv?{ tier: head.cv.tier,slope: head.cv.slope,biasPct: head.cv.biasPct,n: head.cv.n,value: head.cv.value }:null }):null,
      cutoffs: head&&!head.stale&&_fn(W.resourceSummaryCutoffRows)?resourceSummaryCutoffRows(head.unit):[]
    };
    if (wr) {
      const rawOk=typeof estimState<'u'?estimState.results?.ok:null;
      data.raw={ estimatedGrades: _iil(rawOk)?_af(rawOk):[],blocks: typeof blockState<'u'&&_arr(blockState.blocks)?blockState.blocks.slice():[] };
    }
    return data;
  }

  function _rRC(mod,cmd) {
    if (mod==='Core') return (STATE.collar?.length||0) + (STATE.survey?.length||0) + (STATE.assay?.length||0) + (STATE.geology?.length||0);
    if (cmd==='estimate.settings'||cmd==='estimate.result') return (typeof blockState<'u'&&_arr(blockState.blocks))?blockState.blocks.length:0;
    return _dataRows().length;
  }

  const _cRB=opts=>!!(opts?.skipRawConfirm===true&&_fn(W.OrebitChat?.isActive)&&W.OrebitChat.isActive());

  async function _rR(cmd,args,builders,opts) {
    const mod=_dm(),rc=_prf(args);
    if (!rc.valid) return rc.error;
    const builder=mod&&builders[mod];
    if (!builder) return _wM(cmd,Object.keys(builders),mod);
    if (rc.wantsRaw&&!_cRB(opts)) { const g=await _grr(cmd,mod,_rRC(mod,cmd));if (!g.ok) return g.error;}
    return ok(await builder(rc.wantsRaw));
  }

  async function _rEC(args,opts) {
    const mod=_dm(),rc=_prf(args);
    if (!rc.valid) return rc.error;
    if (mod!=='Resource') return _wM('estimate.cutoffs','Resource',mod);
    const head=_fn(W.resourceEstimateHeadline)?resourceEstimateHeadline():null;
    if (!head||head.stale) return fail('No accepted estimation result is available yet.','Run estimate.run or complete estimation in stage 6 first.');
    if (rc.wantsRaw&&!_cRB(opts)) { const g=await _grr('estimate.cutoffs',mod,_rRC(mod,'estimate.result'));if (!g.ok) return g.error;}
    const data={
      module: 'Resource',element: head.element,unit: head.unit,quantityUnit: head.quantityUnit,
      reportCutoff: typeof setupState<'u'?(setupState.reportCutoff ?? null):null,
      useClass: !!W._gtCurveSnapshot?.useClass,
      cutoffs: _fn(W.resourceSummaryCutoffRows)?resourceSummaryCutoffRows(head.unit):[],
      headline: { quantity: head.quantity,grade: head.grade,metalTonnes: head.metalTonnes }
    };
    if (rc.wantsRaw) data.raw={ curve: _fn(W.resourceSummaryCurveSnapshot)?resourceSummaryCurveSnapshot():null };
    return ok(data);
  }

  async function _rSO(args) {
    const mod=_dm(),hs=args.stage!==undefined,ht=args.tab!==undefined;
    if (!hs&&!ht) return fail('Missing "stage" argument.','Pass { stage: <1-based stage index> }.');
    if (hs&&ht&&args.stage!==args.tab) return fail('Conflicting "stage" and "tab" arguments.','Pass only { stage }.');
    const rawVal=hs?args.stage:args.tab;
    if (typeof rawVal!=='number'||!Number.isInteger(rawVal)) return fail('Stage must be an integer.','Pass an integer stage index starting at 1.');
    const tabs=_af(D.querySelectorAll('nav.tabs .tab')),maxTabs=tabs.length;
    if (!maxTabs||rawVal < 1||rawVal > maxTabs) return fail(`Stage ${rawVal} is out of range (1..${maxTabs || 1}).`,`Choose a stage between 1 and ${maxTabs || 1}.`);
    const btn=tabs[rawVal - 1];
    if (btn&&(btn.disabled||btn.getAttribute('aria-disabled')==='true')) return fail(`Stage ${rawVal} is currently disabled.`,'Load data or complete the prerequisite stage first.');
    if (!_fn(W.showTab)) return fail('Navigation handler showTab is unavailable.','Wait for the module to initialize.');
    showTab(rawVal);
    return ok({ module: mod,stage: rawVal,title: btn?btn.textContent.trim():String(rawVal) });
  }

  async function _rDP(opts) {
    const mod=_dm();
    if (mod==='Core') {
      if (!_arr(STATE.assay)||!STATE.assay.length) return fail('No assay data is loaded in Core.','Open stage 2 (Import) and load drillhole CSV files first.');
      if (_fn(W._coreAnalysisReady)&&!_coreAnalysisReady()) return fail('Core validation findings block data preparation.','Open stage 7 (Validation) to inspect or fix blocking findings.');
      if (!_fn(W.computeMerge)) return fail('Core merge owner is unavailable.','Wait for Core to finish loading.');
      const _ce=await _ask(tr('confirmPrepareCore',{ assays: _us(STATE.assay.length),collars: _us(STATE.collar?.length||0) },`Prepare Core drillhole data for Assay?\n\nThis runs desurvey and merge across ${_us(STATE.assay.length)} assay intervals (${_us(STATE.collar?.length||0)} collars).`),opts,'Confirm the dialog to prepare Core data.');if (_ce) return _ce;
      if (!_arr(STATE.assay)||!STATE.assay.length||(_fn(W._coreAnalysisReady)&&!_coreAnalysisReady())) return fail('Core data is no longer ready for preparation.','Check stage 7 (Validation) and retry.');
      computeMerge();
      if (_fn(W.renderCoreCheckSummary)) renderCoreCheckSummary();
      W.OrebitScreeningWorkflow?.refresh?.();
      if (_fn(W.updateTabBadgesP1)) updateTabBadgesP1();
      if (_fn(W.renderMerge)&&D.querySelector('#tab11.panel.active')) renderMerge();
      return ok({ module: 'Core',mergedRows: _arr(STATE.merged)?STATE.merged.length:0,ready: _fn(W._coreAnalysisReady)?!!_coreAnalysisReady():true });
    }
    if (mod==='Assay') {
      if (!_hasData()) return fail('No assay data is loaded in Assay.','Open stage 2 (Upload) and load an assay file first.');
      if (typeof computeComposites!='function') return fail('Composite owner is unavailable.','Wait for Assay to finish loading.');
      const rawLen=parseFloat(_byId('compLength')?.value),length=_fin(rawLen)&&rawLen > 0?rawLen:(_fn(W._reportCompositeLength)?_reportCompositeLength():1.0);
      const breakAtLitho=_fn(W._compBreakAtLitho)?!!_compBreakAtLitho():false;
      const _ce=await _ask(tr('confirmPrepareAssay',{ length,rows: _us(DATA.rows.length),litho: breakAtLitho?'on':'off' },`Prepare Assay composites?\n\nThis computes ${length} m composites across ${_us(DATA.rows.length)} assay rows (break at lithology: ${breakAtLitho ? 'on' : 'off'}).`),opts,'Confirm the dialog to compute Assay composites.');if (_ce) return _ce;
      if (!_hasData()) return fail('Assay dataset changed before preparation started.','Reload the dataset and retry.');
      const result=computeComposites(length,0.5,breakAtLitho);
      if (!result||!_arr(result.composites)||!result.composites.length) return fail('Composite calculation produced no intervals.','Check hole_id, from_m, and to_m in stage 3 or 7.');
      if (_fn(W.renderCompositing)&&D.querySelector('#tab7.panel.active')) renderCompositing();
      W.OrebitAssayWorkflow?.refresh?.(typeof currentTab=='number'?currentTab:_ati());
      return ok({ module: 'Assay',compositeCount: result.composites.length,length,breakAtLitho });
    }
    return _wM('data.prepare',['Core','Assay'],mod);
  }

  function _rRP(mode) {
    const flow=W.OrebitResourceFlow;
    if (!flow||!_fn(W.startComputePipeline)) return fail('Resource estimation pipeline is unavailable.',_wR);
    if (flow.active||(typeof estimState<'u'&&estimState._running)) return fail('An estimation run is already in progress.','Wait for completion or call estimate.cancel.');
    const g=flow.blocker(4,mode);
    if (g&&(mode==='quick'||g.id!=='element')) return fail(flow.reason(g),g.remedy?`Open stage ${g.remedy} to resolve it.`:'Resolve blocking prerequisites first.');
    if (mode==='quick') {
      const elems=_fn(W.detectActiveElements)?detectActiveElements():[];
      if (_fn(W.resourceSummaryElementConfirmed)&&!resourceSummaryElementConfirmed(elems)) return fail('Target element must be chosen and confirmed before estimating.','Call setup.setElement or confirm the element on stage 1 / stage 3.');
      if (_fn(W.resourceSummaryEssentialRows)&&_fn(W.resourceSummaryAdvancedRows)) {
        const m=[...resourceSummaryEssentialRows(),...resourceSummaryAdvancedRows()].find(r=>r.status==='fill');
        if (m) return fail(`${m.label}: ${m.value}`,m.stage != null?`Open stage ${m.stage} to fix ${m.key}.`:`Fix ${m.key} before estimating.`);
      }
    }
    return null;
  }

  async function _rERu(args,opts) {
    const mod=_dm();
    if (mod!=='Resource') return _wM('estimate.run','Resource',mod);
    const mode=args.mode===undefined?'quick':args.mode;
    if (mode!=='quick'&&mode!=='all') return fail('Invalid estimation mode.','Pass { mode: "quick" } or { mode: "all" }.');
    const pe=_rRP(mode);if (pe) return pe;
    const _ce=await _ask(tr('confirmEstimateRun',{ mode,element: setupState.element||'—',domain: setupState.domain||'all' },`Run Resource estimation (${mode})?\n\nTarget element: ${setupState.element || '—'} · Domain: ${setupState.domain || 'all'}\nThis computes variography, block grid, kriging estimate, and cross-validation.`),opts,'Confirm the dialog to run resource estimation.');if (_ce) return _ce;
    const pe2=_rRP(mode);if (pe2) return pe2;
    await startComputePipeline({ mode });
    const a=W.__resourceEstimateAttempt;
    if (a?.status==='cancelled') return fail('cancelled','Estimation was cancelled before completion.');
    if (a?.status==='failed') return fail(a.message||'Estimation failed.',a.stage?`Inspect stage ${a.stage}.`:'Inspect estimation settings and data.');
    if (typeof estimState>'t'||!estimState.done) return fail('Estimation did not complete.','Inspect stage 4–6 settings and retry.');
    return ok({ module: 'Resource',mode,headline: _fn(W.resourceEstimateHeadline)?resourceEstimateHeadline():null });
  }

  async function _rECa(opts) {
    const mod=_dm();
    if (mod!=='Resource') return _wM('estimate.cancel','Resource',mod);
    const flow=W.OrebitResourceFlow,ir=()=>!!(flow?.active||(typeof estimState<'u'&&estimState._running));
    if (!ir()) return fail('No estimation run is currently active.','Start an estimation before cancelling.');
    const _ce=await _ask(tr('confirmEstimateCancel',null,'Cancel the running estimation?\n\nPartial blocks will be discarded and any previous accepted result will be kept.'),_oa({ destructive: true },opts||{}),'The active estimation run continues.');if (_ce) return _ce;
    if (!ir()) return fail('Estimation already finished before cancellation was confirmed.','Inspect the current estimate result.');
    if (_fn(W.cancelComputePipeline)) cancelComputePipeline('cancelled');
    if (_fn(flow?.cancelOp)) flow.cancelOp('cancelled');
    if (_fn(W.cancelEstimation)&&typeof estimState<'u'&&estimState._running) cancelEstimation();
    return ok({ module: 'Resource',cancelled: true });
  }

  function _sRE(elem,available) {
    let sel=_byId('setupElement');
    if ((!sel||(_arr(available)&&!available.every(e=>_af(sel.options).some(o=>o.value===e))))&&_fn(W.renderSetupTab)) { renderSetupTab();sel=_byId('setupElement');}
    if (!sel||!_af(sel.options).some(o=>o.value===elem)) return false;
    sel.value=elem;sel.dispatchEvent(new Event('change',{ bubbles: true }));
    if (typeof resourceQuickElementConfirmation<'u'&&typeof DATA<'u') resourceQuickElementConfirmation={ data: DATA,element: setupState.element };
    if (_byId('tab1')?.classList.contains('active')) { if (_fn(W.renderResourceDashboard)) renderResourceDashboard();if (_fn(W.renderResultSummary)) renderResultSummary();}
    if (_fn(W.refreshTabBadges)) refreshTabBadges();
    W.OrebitScreeningWorkflow?.refresh?.();
    return true;
  }

  async function _rSE(args,opts) {
    const mod=_dm();
    if (mod!=='Resource'&&mod!=='Assay') return _wM('setup.setElement',['Assay','Resource'],mod);
    const elem=typeof args.element=='string'?args.element.trim():'';
    if (!elem) return fail('Missing "element" argument.','Pass { element: "<column_name>" }.');
    if (mod==='Resource') {
      if (!_hasData()) return fail(_noC,_noD);
      const avail=_fn(W.detectActiveElements)?detectActiveElements().filter(e=>DATA.cols.includes(e)):[];
      if (!avail.includes(elem)) return fail(`Element "${elem}" is not available in the active dataset.`,avail.length?`Available elements: ${avail.join(', ')}.`:'Load a dataset with numeric grade columns.');
      if (!_fn(W.renderSetupTab)&&!_byId('setupElement')) return fail('Setup element selector is unavailable.','Wait for Resource Setup to finish loading.');
      const _ce=await _ask(tr('confirmSetElementResource',{ element: elem,current: setupState.element||'—' },`Change target element to "${elem}" (from "${setupState.element || '—'}")?\n\nDownstream variogram, block grid, and estimation results will be cleared.`),opts,'Target element remains unchanged.');if (_ce) return _ce;
      if (!_sRE(elem,avail)) return fail(`Element "${elem}" could not be selected in Setup.`,'Open stage 3 (Setup) and verify available elements.');
      return ok({ module: 'Resource',element: setupState.element,gradeUnit: _fn(W.gradeUnitFor)?gradeUnitFor(setupState.element):(setupState.gradeUnit||null) });
    }
    if (!_hasData()) return fail('No assay data is loaded in Assay.','Open stage 2 (Upload) and load data first.');
    const avail=_fn(W.availableElements)?availableElements():[];
    if (!avail.includes(elem)) return fail(`Element "${elem}" is not available in the active dataset.`,avail.length?`Available elements: ${avail.join(', ')}.`:'Load a dataset with numeric grade columns.');
    if (!_fn(W.setPrimaryElement)) return fail('Assay primary element owner is unavailable.','Wait for Assay to finish loading.');
    const cur=_fn(W.primaryElement)?(primaryElement()||'—'):'—';
    const _ce=await _ask(tr('confirmSetElementAssay',{ element: elem,current: cur },`Set primary Assay element to "${elem}" (from "${cur}")?\n\nElement-scoped Assay views will update to this element.`),opts,'Primary Assay element remains unchanged.');if (_ce) return _ce;
    const tab=typeof currentTab=='number'?currentTab:_ati(),IDS={ 8: 'statsElementSelect',9: 'tcElementSelect',10: 'lithoElementSelect',11: 'domainElementSelect' };
    setPrimaryElement(elem);
    Object.values(IDS).forEach(id=>{ const el=_byId(id);if (el&&_af(el.options).some(o=>o.value===elem)) el.value=elem;});
    const orig=IDS[tab]?_byId(IDS[tab]):null;
    if (orig) orig.dispatchEvent(new Event('change',{ bubbles: true }));
    else if (_fn(W.showTab)&&[1,3,7,8,9,10,11,13].includes(tab)) showTab(tab);
    W.OrebitAssayWorkflow?.refresh?.(tab);
    return ok({ module: 'Assay',element: _fn(W.primaryElement)?primaryElement():elem });
  }

  async function _rSC(args,opts) {
    const mod=_dm();
    if (mod!=='Resource') return _wM('setup.setCutoff','Resource',mod);
    if (!_hasData()) return fail(_noC,_noD);
    if (!_has(args,'cutoff')||args.cutoff===undefined) return fail('Missing "cutoff" argument.','Pass { cutoff: <number >= 0> } or { cutoff: null }.');
    const val=args.cutoff;
    if (val!==null&&(typeof val!=='number'||!_fin(val)||val < 0)) return fail('Cutoff must be a finite number >= 0 or null.','Pass { cutoff: 1.2 } or { cutoff: null }.');
    if (!_fn(W.setReportCutoff)) return fail('Reporting cutoff owner setReportCutoff is unavailable.',_wR);
    const unit=_fn(W.gradeUnitFor)?gradeUnitFor(setupState.element):'',none=tr('cutoffNone',null,'None');
    const fmt=v=>v == null?none:`${v}${unit ? ' ' + unit : ''}`;
    const _ce=await _ask(tr('confirmSetCutoff',{ cutoff: fmt(val),current: fmt(setupState.reportCutoff) },`Set reporting cutoff to "${fmt(val)}" (from "${fmt(setupState.reportCutoff)}")?`),opts,'Reporting cutoff remains unchanged.');if (_ce) return _ce;
    const raw=val===null?'':String(val);
    if (!setReportCutoff(raw)) return fail('Reporting cutoff was rejected by Resource validation.','Pass a finite number >= 0 or null.');
    const rc=_byId('reportCutoff');if (rc) rc.value=raw;
    if (_byId('tab1')?.classList.contains('active')&&_fn(W.renderResourceDashboard)) renderResourceDashboard();
    return ok({ module: 'Resource',cutoff: setupState.reportCutoff ?? null,unit: unit||null });
  }

  async function _rSM(args,opts) {
    const mod=_dm();
    if (mod!=='Resource') return _wM('setup.setMethod','Resource',mod);
    if (!_hasData()) return fail(_noC,_noD);
    const method=typeof args.method=='string'?args.method.trim().toLowerCase():'';
    if (!['ok','idw','nn'].includes(method)) return fail('Invalid estimation method.','Pass { method: "ok" | "idw" | "nn" }.');
    if (!_fn(W.setResourceEstimationMethod)) return fail('Estimation method owner setResourceEstimationMethod is unavailable.',_wR);
    const cur=setupState.method||'ok';
    const _ce=await _ask(tr('confirmSetMethod',{ method: method.toUpperCase(),current: cur.toUpperCase() },`Set primary estimation display method to "${method.toUpperCase()}" (from "${cur.toUpperCase()}")?`),opts,'Estimation method remains unchanged.');if (_ce) return _ce;
    if (!setResourceEstimationMethod(method)) return fail('Estimation method was rejected by Resource validation.','Pass "ok", "idw", or "nn".');
    return ok({ module: 'Resource',method: setupState.method||method });
  }

  async function _rSB(args,opts) {
    const mod=_dm();
    if (mod!=='Resource') return _wM('setup.setBlockSize','Resource',mod);
    if (!_hasData()) return fail(_noC,_noD);
    const { dx,dy,dz }=args,okN=v=>typeof v=='number'&&_fin(v)&&v >= 0.5;
    if (!okN(dx)||!okN(dy)||!okN(dz)) return fail('Block dimensions dx, dy, dz must be finite numbers >= 0.5 m.','Pass { dx: 25, dy: 25, dz: 5 }.');
    if (_fn(W._blockGridStats)&&typeof BLOCK_HARD_LIMIT=='number') {
      const s=_blockGridStats(dx,dy,dz);
      if (s&&s.total > BLOCK_HARD_LIMIT) return fail(`Block size ${dx}×${dy}×${dz} m produces ${_us(s.total)} cells, exceeding the safety limit.`,'Increase dx, dy, or dz.');
    }
    if (!_fn(W.setResourceBlockSize)) return fail('Block size owner setResourceBlockSize is unavailable.',_wR);
    const cur=(typeof blockState<'u'&&_arr(blockState.size))?blockState.size.join('×'):'auto';
    const _ce=await _ask(tr('confirmSetBlockSize',{ next: `${dx}×${dy}×${dz}`,current: cur },`Change block size to ${dx}×${dy}×${dz} m (from ${cur})?\n\nExisting block grid and estimation results will be cleared.`),opts,'Block size remains unchanged.');if (_ce) return _ce;
    if (!setResourceBlockSize(dx,dy,dz)) return fail('Block size was rejected by Resource validation.','Check dimensions >= 0.5 m and grid limit.');
    return ok({ module: 'Resource',blockSize: _arr(blockState.size)?blockState.size.slice():[dx,dy,dz] });
  }
  async function _domAct(cmd,mth,act,args,opts) {
    const mod=_dm();if (mod!=='Core') return _wM(cmd,'Core',mod);
    const v=W.OrebitCoreDomainViewer;if (!_fn(v?.[mth])) return fail('Core Domain viewer is unavailable.','Wait for Core to finish loading.');
    const _ce=await _ask(`${act} "${args.code||''}"? (Draft only; human geologist approval still required in Core stage 14.)`,opts,act+' cancelled.');if (_ce) return _ce;
    return v[mth](args);
  }
  const _rDCD=(a,o)=>_domAct('domain.createDraft','createDraft','Create draft geological domain',a,o);
  const _rDBS=(a,o)=>_domAct('domain.buildSolid','buildDraftSolid','Build draft 3D solid for domain',a,o);
  async function _rSD(args,opts) {
    const mod=_dm();if (mod!=='Resource') return _wM('setup.setDomain','Resource',mod);
    if (!_hasData()) return fail(_noC,_noD);
    const dom=typeof args.domain=='string'?args.domain.trim():'';
    if (!dom) return fail('Missing "domain" argument.','Pass { domain: "<domain_code>" } or { domain: "all" }.');
    const avail=_fn(W.uniqueDomains)?uniqueDomains().map(String):[];
    if (dom!=='all'&&!avail.includes(dom)) return fail(`Domain "${dom}" is not available in the active dataset.`,avail.length?`Available domains: ${avail.join(', ')}, all.`:'No domain column values are loaded.');
    const cur=String(setupState.domain||'all');
    const _ce=await _ask(`Set Resource estimation domain to "${dom}" (from "${cur}")?`,opts,'Active domain remains unchanged.');if (_ce) return _ce;
    let sel=_byId('setupDomain');
    if ((!sel||!_af(sel.options).some(o=>o.value===dom))&&_fn(W.renderSetupTab)) { renderSetupTab();sel=_byId('setupDomain');}
    if (!sel||!_af(sel.options).some(o=>o.value===dom)) return fail(`Domain "${dom}" could not be selected in Setup.`,'Open stage 3 (Setup) and verify domain options.');
    sel.value=dom;sel.dispatchEvent(new Event('change',{ bubbles: true }));
    if (_byId('tab1')?.classList.contains('active')) { if (_fn(W.renderResourceDashboard)) renderResourceDashboard();if (_fn(W.renderResultSummary)) renderResultSummary();}
    if (_fn(W.refreshTabBadges)) refreshTabBadges();
    W.OrebitScreeningWorkflow?.refresh?.();
    return ok({ module: 'Resource',domain: setupState.domain,availableDomains: avail,domainRows: _fn(W.rowsFiltered)?rowsFiltered().length:0,domainSamples: _fn(W.getSamples)?getSamples({ countOnly: true }):0,totalRows: DATA.rows.length });
  }

  const _wIR=fn=>new Promise(r=>{const t0=Date.now();(function p(){if(fn()||Date.now()-t0>20000)r();else setTimeout(p,25);})();});
  const _mC=c=>_arr(c)?c.map(x=>({header:x.header,role:x.role,unit:x.unit||null})):[];
  const _gC=(h,s)=>{if(!_fn(W.classifyColumns)||!_arr(h)||!h.length)return [];try{return _mC(classifyColumns(h,_arr(s)?s:[])?.columns);}catch(e){return [];}};
  const _CORE_TBLS=['collar','survey','assay','geology'];
  async function _pAI(mod,files,io){
    const names=files.map(f=>f.name),crs=typeof io?.crs==='string'&&io.crs.trim()?io.crs.trim():null;
    if(mod==='Core'&&_fn(W.handleUpload)){
      await Promise.resolve(handleUpload({target:{files,value:''}}));
      if(_ipo(io?.tables)&&typeof PENDING_FILES<'u'&&_arr(PENDING_FILES)&&_fn(W.assignManual)){
        PENDING_FILES.forEach((pf,i)=>{const w=io.tables[pf.name],sel=_CORE_TBLS.includes(w)&&pf.assignedTo!==w?_byId('manual-assign-'+i):null;if(sel){sel.value=w;assignManual(i);}});
      }
      if(crs&&_fn(W.setCRS)){setCRS(crs);const inp=_byId('crsInput');if(inp)inp.value=crs;}
      if(!io?.fromDisk)W.__orebitChatFiles=[];
      const tables={},ambiguous=[];
      for(const tb of _CORE_TBLS){
        const rows=_arr(STATE[tb])?STATE[tb]:[],hdrs=_arr(STATE.rawHeaders?.[tb])?STATE.rawHeaders[tb]:[];
        if(rows.length)tables[tb]={rows:rows.length,headers:hdrs,columns:_gC(hdrs,_arr(STATE.rawRows?.[tb])?STATE.rawRows[tb].slice(0,20).map(r=>hdrs.map(h=>r[h])):[])};
      }
      if(typeof PENDING_FILES<'u'&&_arr(PENDING_FILES))for(const pf of PENDING_FILES)if(!pf.assignedTo){
        const h=_arr(pf.headers)?pf.headers.slice():[];
        ambiguous.push({file:pf.name,detectedTable:pf.gateFor||null,headers:h,missingRoles:_arr(pf.gateReport?.missingRequired)?pf.gateReport.missingRequired.slice():[],tableOptions:_CORE_TBLS.slice(),columnOptions:h});
      }
      const sum=_cPS(false);
      return ok({module:'Core',imported:names,counts:sum.counts,crs:sum.crs,tables,pendingFiles:ambiguous.length,needsMapping:ambiguous.length>0,ambiguous,summary:sum});
    }
    if(mod==='Assay'&&_fn(W.handleUpload)){
      W._lastImportReport=null;W._pendingImport=null;
      const st=_byId('uploadStatus');if(st)st.textContent='';
      handleUpload({target:{files,value:''}});
      await _wIR(()=>W._lastImportReport!==null||W._pendingImport!==null||!!D.querySelector('#uploadStatus .hint.bad'));
      if(!io?.fromDisk)W.__orebitChatFiles=[];
      const rep=W._lastImportReport,pend=W._pendingImport,target=pend?pend.merged:rep&&DATA;
      if(crs&&target)target.schemaMeta={...target.schemaMeta,crs};
      const sum=_aPS(false);
      const ambiguous=pend?[{file:names.join(', '),missingRoles:_arr(rep?.missingRequired)?rep.missingRequired.slice():[],columnOptions:_arr(pend.merged?.columns)?pend.merged.columns.slice():[]}]:[];
      return ok({module:'Assay',imported:names,counts:sum.counts,crs:DATA?.schemaMeta?.crs||crs||null,columnGuesses:_mC(rep?.columnMap?.columns),needsMapping:!!pend,ambiguous,summary:sum});
    }
    if(mod==='Resource'&&_fn(W.handleUploadEvent)){
      W._lastImportReport=null;if(typeof _pendingUpload<'u')_pendingUpload=null;
      const st=_byId('uploadStatus');if(st)st.textContent='';
      handleUploadEvent({target:{files:[files[0]],value:''}});
      await _wIR(()=>W._lastImportReport!==null||(typeof _pendingUpload<'u'&&!!_pendingUpload)||!!D.querySelector('#uploadStatus .hint.bad'));
      // While columns wait for mapping, DATA is still the previous dataset: keep the CRS with the new file.
      if(crs&&typeof _pendingUpload<'u'&&_pendingUpload)_pendingUpload.declaredCrs=crs;
      else if(crs&&W._lastImportReport&&typeof setGeoCRS=='function')setGeoCRS(crs);
      if(!io?.fromDisk)W.__orebitChatFiles=[];
      const rep=W._lastImportReport,pend=(typeof _pendingUpload<'u'&&_pendingUpload)?_pendingUpload:null,sum=_rPS(false);
      const ambiguous=pend?[{file:files[0].name,missingRoles:_arr(rep?.missingRequired)?rep.missingRequired.slice():(_arr(pend.missing)?pend.missing.slice():[]),columnOptions:_arr(pend.parsed?.cols)?pend.parsed.cols.slice():[]}]:[];
      return ok({module:'Resource',imported:[files[0].name],counts:sum.counts,crs:W.GEO_CRS||crs||null,columnGuesses:_mC(rep?.columnMap?.columns),pendingMapping:!!pend,needsMapping:!!pend,ambiguous,summary:sum});
    }
    return fail(`CSV import handler is unavailable in ${mod||'this'} module.`,'Open stage 2 (Upload) to load CSV files.');
  }
  async function _rIP(args,opts){
    if(!opts||!_arr(opts.diskFiles)||!opts.diskFiles.length)return fail('Importing from a local disk path requires GeoSuite Desktop Local MCP Server.','Enable Local MCP Server in GeoSuite Desktop, or attach CSV files in AI Chat and call data.importAttached.');
    const res=await _pAI(_dm(),opts.diskFiles,{fromDisk:true,tables:_ipo(args.tables)?args.tables:null,columns:_ipo(args.columns)?args.columns:null,crs:typeof args.crs=='string'?args.crs:null});
    if(res.ok&&res.data){res.data.folder=opts.diskFolder||null;if(typeof opts.diskBytes=='number')res.data.totalBytes=opts.diskBytes;}
    return res;
  }

  function _sHC(goal) {
    try {
      sessionStorage.setItem('orebit.aiChat.reopenOnce.v1','1');
      if (W.OrebitChat?.exportHandoff) {
        sessionStorage.setItem('orebit.aiChat.handoffTranscript.v1',JSON.stringify(W.OrebitChat.exportHandoff()));
      }
      if (goal) sessionStorage.setItem('orebit.aiChat.handoffGoal.v1',JSON.stringify(goal));
    } catch (e) {}
  }

  async function _rIA(opts) {
    const mod = _dm(), files = (_arr(window.__orebitChatFiles) ? window.__orebitChatFiles : []).filter(f => f && /\.(csv|txt)$/i.test(f.name || ''));
    if (!files.length) return fail('No attached CSV file is ready.','Attach one or more CSV files in AI Chat first.');
    const names=files.map(f=>f.name),conf=await _cia(tr('confirmImportAttached',{ files: names.join(', '),module: mod },`Import attached CSV file(s) into ${mod}?\n\nFiles: ${names.join(', ')}`),opts);
    if (conf.error) return conf.error;
    if (!conf.confirmed) return fail('cancelled','Confirm the dialog to import the attached CSV file(s).');
    return _pAI(mod,files);
  }
  async function _rLS(opts) {
    const mod=_dm();
    if (mod!=='Core') return _wM('data.loadSample','Core',mod);
    if (!_fn(W.resetToSample)) return fail('Sample loader resetToSample is unavailable.','Wait for Core to finish loading.');
    const _ce=await _ask(tr('confirmLoadSample',null,'Load the built-in Core drillhole sample?\n\nThis replaces the active Core dataset with the sample project.'),opts,'Active Core dataset remains unchanged.');if (_ce) return _ce;
    resetToSample({ practice: false });return ok(_cPS(false));
  }
  async function _rMH(args,opts) {
    const mod=_dm(),target=typeof args.target=='string'?args.target.trim():'',allowed=mod==='Core'?['Assay','Resource']:mod==='Assay'?['Resource']:[];
    if (!allowed.includes(target)) return fail(`module.handoff cannot move from ${mod || 'this module'} to "${target || '—'}".`,allowed.length?`Allowed targets from ${mod}: ${allowed.join(', ')}.`:'Use header links from Resource.');
    if (mod==='Core') {
      if (!_arr(STATE.assay)||!STATE.assay.length) return fail('No assay data is loaded in Core.','Import drillhole CSV files or load the sample first.');
      if (_fn(W._coreAnalysisReady)&&!_coreAnalysisReady()) return fail('Core validation findings block handoff.','Open stage 7 (Validation) to fix blocking findings.');
    } else if (mod==='Assay'&&(!_hasData())) {
      return fail('No assay data is loaded in Assay.','Load assay data before handing off to Resource.');
    }
    const _ce=await _ask(tr('confirmHandoff',{ from: mod,target },`Send prepared data from ${mod} to ${target}?\n\nAI Chat will reopen automatically in ${target}.`),opts,'Remaining in ' + mod + '.');if (_ce) return _ce;
    _sHC(null);
    if (mod==='Core'&&target==='Assay') {
      if (!STATE.merged?.length&&_fn(W.computeMerge)) computeMerge();
      return (await OrebitHandoff.sendSameWindow('Assay',exportMasterCSV,3))?ok({ module: mod,target,handoffStarted: true }):fail('Handoff to Assay did not start.','Check stage 7 (Validation) and retry.');
    }
    if (mod==='Core'&&target==='Resource') {
      if (_fn(W.coreQuickEstimate)) { coreQuickEstimate();return ok({ module: mod,target,handoffStarted: true });}
      if (!STATE.merged?.length&&_fn(W.computeMerge)) computeMerge();
      if (W.OrebitQuickRun) W.OrebitQuickRun.expect('Assay');
      if (await OrebitHandoff.sendSameWindow('Assay',exportMasterCSV)) return ok({ module: mod,target,handoffStarted: true });
      if (W.OrebitQuickRun) W.OrebitQuickRun.clear();return fail('Handoff to Resource did not start.','Check stage 7 (Validation) and retry.');
    }
    if (mod==='Assay'&&target==='Resource') {
      if (!_fn(W.sendResourceHandoff)) return fail('Resource handoff owner is unavailable.','Wait for Assay to finish loading.');
      return (await sendResourceHandoff(false,true,1))?ok({ module: mod,target,handoffStarted: true }):fail('Handoff to Resource was blocked or cancelled.','Check Assay preparation and retry.');
    }
    return fail('Handoff failed.','Retry from the stage toolbar.');
  }

  const _PM=Object.freeze({
    Core: { validation: 7,striplog: 8,section: 9,desurvey: 10,domain: 14 },
    Assay: { dashboard: 1,histogram: 3,bivariate: 4,multivariate: 5,spacing: 6,composite: 7,statistics: 8,topcut: 9,lithology: 10,domain: 11,qaqc: 12 },
    Resource: { dashboard: 1,variogram: 4,blocks: 5,estimate: 6,crossval: 7,swath: 8,classification: 9,gradetonnage: 10,'3d': 11 }
  });
  const _SA=Object.freeze({
    Core: ['desurvey','merge','composite'],
    Assay: ['composite'],
    Resource: ['variogram','blocks','estimate','crossval','all']
  });
  function _sCP(url) {
    if (!url||typeof url!=='string') return null;
    if (!W.__orebitChatCapturedPlots) W.__orebitChatCapturedPlots=Object.create(null);
    const store=W.__orebitChatCapturedPlots;
    const keys=Object.keys(store);
    while (keys.length >= 12) delete store[keys.shift()];
    const key='plot-' + Date.now() + '-' + Math.random().toString(36).slice(2,7);
    store[key]=url;
    return key;
  }
  function _iVN(node) {
    if (!node||node.offsetParent===null) return false;
    const r=node.getBoundingClientRect();
    return r.width > 40&&r.height > 40;
  }
  function _rUS() {
    const mod=_dm(),tabs=_af(D.querySelectorAll('nav.tabs .tab'));
    const stages=tabs.map((btn,idx)=>({
      stage: idx + 1,
      title: btn.textContent.trim(),
      active: btn.classList.contains('active'),
      disabled: !!(btn.disabled||btn.getAttribute('aria-disabled')==='true')
    }));
    const active=stages.find(s=>s.active);
    return ok({
      module: mod,
      mode: W.OrebitJourney?.mode?.()||'quick',
      activeStage: active?active.stage:_ati(),
      stages,
      plotAliases: Object.keys(_PM[mod]||{})
    });
  }
  function _rUM(args) {
    const mod=_dm(),mode=typeof args.mode=='string'?args.mode.trim().toLowerCase():'';
    if (mode!=='quick'&&mode!=='detailed') return fail('Mode must be "quick" or "detailed".','Pass { mode: "quick" } or { mode: "detailed" }.');
    if (!W.OrebitJourney||typeof W.OrebitJourney.setMode!='function') return fail('Journey mode controller is unavailable.','Wait for the module to initialize.');
    W.OrebitJourney.setMode(mode);
    return ok({ module: mod,mode: W.OrebitJourney.mode() });
  }
  function _wP(url,w,h) {
    return new Promise(res=>{
      if (!url||!url.startsWith('data:image/')) { res(url);return;}
      const img=new Image();
      img.onload=()=>{
        try {
          const cv=D.createElement('canvas');cv.width=img.naturalWidth||w||820;cv.height=img.naturalHeight||h||460;
          const ctx=cv.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,cv.width,cv.height);ctx.drawImage(img,0,0,cv.width,cv.height);
          res(cv.toDataURL('image/png'));
        } catch (e) { res(url);}
      };
      img.onerror=()=>res(url);
      img.src=url;
    });
  }
  async function _pwP(gd,w,h) {
    const is3d = _arr(gd.data) && gd.data.some(tr => tr && /3d|surface|mesh/i.test(tr.type || ''));
    let raw=null;
    if (_arr(gd.data)) {
      try {
        const l0=gd.layout||{},lay=_oa({},l0,{ paper_bgcolor: '#ffffff',plot_bgcolor: '#ffffff',font: _oa({},l0.font||{},{ color: '#0f172a' }) });
        if (!is3d) {
          for (const k of Object.keys(lay)) {
            if (/^[xy]axis\d*$/.test(k) && _ipo(lay[k])) lay[k] = _oa({}, lay[k], { color: '#0f172a', gridcolor: '#e2e8f0' });
          }
          raw=await Plotly.toImage({ data: gd.data,layout: lay },{ format: 'png',width: w,height: h });
        } else {
          const isDk=D.documentElement.dataset.theme==='dark'||D.body.classList.contains('dark')||(l0.paper_bgcolor&&l0.paper_bgcolor!=='#ffffff'&&l0.paper_bgcolor!=='rgba(0,0,0,0)'&&l0.paper_bgcolor!=='transparent');
          if (isDk&&_fn(Plotly.relayout)) {
            const sc=l0.scene||{},prev={ paper_bgcolor: l0.paper_bgcolor,'font.color': l0.font?.color,'scene.bgcolor': sc.bgcolor,'scene.xaxis.color': sc.xaxis?.color,'scene.yaxis.color': sc.yaxis?.color,'scene.zaxis.color': sc.zaxis?.color };
            try { await Plotly.relayout(gd,{ paper_bgcolor: '#ffffff','font.color': '#0f172a','scene.bgcolor': '#f8fafc','scene.xaxis.color': '#0f172a','scene.yaxis.color': '#0f172a','scene.zaxis.color': '#0f172a' });raw=await Plotly.toImage(gd,{ format: 'png',width: w,height: h });}
            finally { try { await Plotly.relayout(gd,prev);} catch (e) {} }
          }
        }
      } catch (e) { raw=null;}
    }
    if (!raw) raw=await Plotly.toImage(gd,{ format: 'png',width: w,height: h });
    return _wP(raw,w,h);
  }
  async function _rbP(w,h) {
    if (typeof Plotly>'t'||!_fn(Plotly.newPlot)||typeof blockState>'t'||!_arr(blockState.blocks)||!blockState.blocks.length) return null;
    const blks=blockState.blocks,okG=typeof estimState<'u'&&estimState.done?estimState.results?.ok:null;
    const step=Math.max(1,Math.ceil(blks.length / 3000)),bx=[],by=[],bv=[];
    for (let i=0;i < blks.length;i += step) {
      const b=blks[i];if (!b) continue;
      if (okG) { if (!_fin(okG[i])) continue;bx.push(b.cx);by.push(b.cy);bv.push(okG[i]);}
      else { bx.push(b.cx);by.push(b.cy);bv.push(b.cz);}
    }
    const traces=[{ x: bx,y: by,type: 'scatter',mode: 'markers',name: okG?'Estimated blocks':'Block centroids',marker: { size: 5,color: bv,colorscale: 'Viridis',showscale: true,colorbar: { title: okG?(setupState?.element||'Grade'):'Z (m)' } } }];
    if (_fn(W.getSamples)) {
      const smps=getSamples();
      if (_arr(smps)&&smps.length) {
        const sStep=Math.max(1,Math.ceil(smps.length / 1500)),sx=[],sy=[];
        for (let i=0;i < smps.length;i += sStep) { sx.push(smps[i].x);sy.push(smps[i].y);}
        traces.push({ x: sx,y: sy,type: 'scatter',mode: 'markers',name: 'Samples',marker: { size: 4,color: '#dc2626',opacity: 0.7 } });
      }
    }
    const host=D.createElement('div');
    host.style.cssText=`position:fixed;left:-9999px;top:-9999px;width:${w}px;height:${h}px;pointer-events:none;`;
    D.body.appendChild(host);
    try {
      const sz=_arr(blockState.size)?blockState.size.join('×') + ' m':'';
      await Plotly.newPlot(host,traces,{ title: { text: `Block Model Plan View (${_us(blks.length)} blocks${sz ? ' @ ' + sz : ''})`,font: { size: 14,color: '#0f172a' } },paper_bgcolor: '#ffffff',plot_bgcolor: '#ffffff',font: { color: '#0f172a' },margin: { l: 64,r: 72,t: 48,b: 52 },xaxis: { title: 'X (m)',scaleanchor: 'y' },yaxis: { title: 'Y (m)' } },{ staticPlot: true });
      return _wP(await Plotly.toImage(host,{ format: 'png',width: w,height: h }),w,h);
    } finally { try { if (_fn(Plotly.purge)) Plotly.purge(host);} catch (e) {} host.remove();}
  }
  async function _rPC(args) {
    const mod=_dm(),aliases=_PM[mod]||{},plotKey=typeof args.plot=='string'?args.plot.trim().toLowerCase():'';
    let ts=args.stage;
    if (plotKey) {
      if (!_has(aliases,plotKey)) return fail(`Unknown plot "${args.plot}" for ${mod}.`,'Available plot names: ' + (Object.keys(aliases).join(', ')||'none') + '.');
      if (ts!==undefined&&ts!==aliases[plotKey]) return fail('Conflicting "plot" and "stage" arguments.','Pass either { plot } or { stage }.');
      ts=aliases[plotKey];
    }
    if (ts!==undefined) {
      const navRes=await _rSO({ stage: ts });
      if (!navRes.ok) return navRes;
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>setTimeout(r,220))));
    }
    const clamp=(v,lo,hi,fb)=>(typeof v=='number'&&_fin(v))?Math.max(lo,Math.min(hi,Math.round(v))):fb;
    const width=clamp(args.width,400,1400,820),height=clamp(args.height,280,900,460),stage=_ati();
    if (mod==='Core'&&(plotKey==='desurvey'||stage===10)) {
      const d3=_byId('d3Plot');
      if ((!d3||d3.style.display==='none')&&_fn(W.toggle3DView)) { toggle3DView();await new Promise(r=>setTimeout(r,320));}
    }
    if (mod==='Resource'&&(plotKey==='variogram'||stage===4)) {
      if (typeof variogramState<'u'&&variogramState.experimental&&_fn(W.plotVariogram)) {
        const vp=_byId('varPlot');
        if (vp&&!vp._fullLayout) { await Promise.resolve(plotVariogram());await new Promise(r=>setTimeout(r,150));}
      }
      const t0=Date.now();
      while (W.__vmapInFlightKey&&Date.now() - t0 < 2500) await new Promise(r=>setTimeout(r,50));
    }
    if (mod==='Resource'&&(plotKey==='classification'||stage===9)&&typeof estimState<'u'&&estimState.done&&!_byId('classChart')?._fullLayout&&_fn(W.runClassification)) { runClassification();await new Promise(r=>setTimeout(r,150));}
    const panel=D.querySelector('.panel.active')||document;
    const ms=(mod==='Core'&&(plotKey==='section'||stage===9))||(mod==='Resource'&&(plotKey==='variogram'||stage===4));
    const cap=[];
    if (typeof Plotly<'u'&&_fn(Plotly.toImage)) {
      const plots=_af(panel.querySelectorAll('.js-plotly-plot')).filter(g=>(g._fullLayout||g.querySelector('.plot-container'))&&_iVN(g));
      for (const g of (ms?plots:plots.slice(0,1))) {
        try { const url=await _pwP(g,width,height);if (url&&url.startsWith('data:image/')) cap.push({ id: g.id||null,url });} catch (e) {}
      }
    }
    if (!cap.length&&mod==='Resource'&&(plotKey==='blocks'||stage===5)) {
      const bUrl=await _rbP(width,height);
      if (bUrl&&bUrl.startsWith('data:image/')) cap.push({ id: 'blockModelPlan',url: bUrl });
    }
    if (!cap.length) {
      const canvases=_af(panel.querySelectorAll('canvas')).filter(c=>_iVN(c)&&c.width > 40&&c.height > 40).sort((a,b)=>(b.width * b.height) - (a.width * a.height));
      if (canvases.length) {
        try { const url = await _wP(canvases[0].toDataURL('image/png'), width, height); if (url && url.startsWith('data:image/')) cap.push({ id: canvases[0].id || null, url }); } catch (e) {}
      }
    }
    if (!cap.length) return fail('No rendered plot is currently visible on this stage.','Open a plot stage or run the calculation (stage.run / estimate.run) first.');
    const tabs=D.querySelectorAll('nav.tabs .tab'),title=tabs[stage - 1]?tabs[stage - 1].textContent.trim():`${mod} ${plotKey || 'plot'}`;
    const pm=cap.map(item=>({ id: item.id,imageKey: _sCP(item.url) })),iks=pm.map(p=>p.imageKey);
    const out={ module: mod,stage,plot: plotKey||null,title,width,height,imageKey: iks[0],renderedInChat: true };
    if (ms||iks.length > 1) { out.imageKeys=iks;out.plotCount=iks.length;out.plots=pm;}
    return ok(out);
  }
  async function _rPCu(args) {
    if (typeof Plotly>'t'||!_fn(Plotly.newPlot)||!_fn(Plotly.toImage)) return fail('Plotly renderer is unavailable.','Wait for the page to finish loading.');
    const title=typeof args.title=='string'?args.title.trim():'',type=typeof args.type=='string'?args.type.trim().toLowerCase():'';
    if (!title) return fail('Missing chart title.','Pass a short descriptive { title }.');
    if (!['line','bar','scatter'].includes(type)) return fail('Chart type must be "line", "bar", or "scatter".','Pass { type: "line" | "bar" | "scatter" }.');
    const { x,y }=args,validY=a=>a.every(v=>typeof v=='number'&&_fin(v));
    if (!_arr(x)||!_arr(y)||!x.length||x.length!==y.length||x.length > 500) return fail('x and y must be non-empty arrays of equal length (<= 500 points).','Pass matching x and y arrays.');
    if (!validY(y)) return fail('All y values must be finite numbers.','Pass numeric y values.');
    const hasY2=args.y2!==undefined&&args.y2!==null;
    if (hasY2&&(!_arr(args.y2)||args.y2.length!==x.length||!validY(args.y2))) return fail('y2 must match x length and contain finite numbers.','Fix or omit y2.');
    const traces=[{ x: x.map(v=>(typeof v=='number'||typeof v=='string')?v:String(v)),y,type: type==='bar'?'bar':'scatter',mode: type==='scatter'?'markers':(type==='line'?'lines+markers':undefined),name: typeof args.yLabel=='string'&&args.yLabel.trim()?args.yLabel.trim():'Series 1',marker: { color: '#08665a' } }];
    const layout={ title: { text: title,font: { size: 15 } },margin: { l: 64,r: hasY2?64:28,t: 48,b: 56 },paper_bgcolor: '#ffffff',plot_bgcolor: '#f8fafc',xaxis: { title: typeof args.xLabel=='string'?args.xLabel:'' },yaxis: { title: typeof args.yLabel=='string'?args.yLabel:'' } };
    if (hasY2) {
      traces.push({ x: traces[0].x,y: args.y2,type: 'scatter',mode: 'lines+markers',yaxis: 'y2',name: typeof args.y2Label=='string'&&args.y2Label.trim()?args.y2Label.trim():'Series 2',marker: { color: '#985322' } });
      layout.yaxis2={ title: typeof args.y2Label=='string'?args.y2Label:'',overlaying: 'y',side: 'right' };
    }
    const host=D.createElement('div');host.style.cssText='position:fixed;left:-9999px;top:-9999px;width:820px;height:460px;pointer-events:none;';D.body.appendChild(host);
    try {
      await Plotly.newPlot(host,traces,layout,{ staticPlot: true });
      return ok({ module: _dm(),title,type,points: x.length,width: 820,height: 460,imageKey: _sCP(await Plotly.toImage(host,{ format: 'png',width: 820,height: 460 })),renderedInChat: true });
    } finally { try { if (_fn(Plotly.purge)) Plotly.purge(host);} catch (e) {} host.remove();}
  }
  async function _rSA(args,opts) {
    const mod=_dm(),allowed=_SA[mod]||[];
    const action=typeof args.action=='string'?args.action.trim().toLowerCase():'';
    if (!allowed.includes(action)) return fail(`stage.run action "${action || '—'}" is invalid for ${mod}.`,'Allowed actions: ' + allowed.join(', ') + '.');
    if (mod==='Assay') return _rDP(opts);
    if (mod==='Core') {
      if (!_arr(STATE.assay)||!STATE.assay.length) return fail('No assay data is loaded in Core.','Import drillhole CSV files or load the sample first.');
      if (action!=='desurvey'&&_fn(W._coreAnalysisReady)&&!_coreAnalysisReady()) return fail('Core validation findings block this stage.','Open stage 7 (Validation) first.');
      const _ce=await _ask(`Run Core "${action}" stage?`,opts,`Core ${action} was cancelled.`);if (_ce) return _ce;
      if (action==='desurvey') {
        if (!_fn(W.computeDesurvey)) return fail('Desurvey owner unavailable.','Wait for Core to finish loading.');
        computeDesurvey();updateTabBadgesP1?.();
        return ok({ module: 'Core',action,holes: Object.keys(STATE.desurvey?.holes||{}).length });
      }
      if (action==='merge') {
        if (!_fn(W.computeMerge)) return fail('Merge owner unavailable.','Wait for Core to finish loading.');
        computeMerge();renderCoreCheckSummary?.();W.OrebitScreeningWorkflow?.refresh?.();updateTabBadgesP1?.();
        return ok({ module: 'Core',action,mergedRows: _arr(STATE.merged)?STATE.merged.length:0 });
      }
      if (typeof computeComposites!='function') return fail('Composite owner unavailable.','Wait for Core to finish loading.');
      if (!STATE.merged?.length&&_fn(W.computeMerge)) computeMerge();
      const len=STATE._compLen||2,cols=STATE._compCols||(_fn(W.getActualGradeColumns)?getActualGradeColumns():[]);
      if (!cols.length) return fail('No grade columns available to composite.','Check imported assay columns.');
      STATE.composite=computeComposites(len,cols);STATE._compLen=len;STATE._compCols=cols;
      if (_fn(W.renderComposite)&&D.querySelector('#tab12.panel.active')) renderComposite();
      updateTabBadgesP1?.();
      return ok({ module: 'Core',action,length: len,compositeRows: STATE.composite.length });
    }
    if (action==='all') return _rERu({ mode: 'all' },opts);
    const flow=W.OrebitResourceFlow;
    if (!flow) return fail('Resource workflow owner unavailable.',_wR);
    const stageNum={ variogram: 4,blocks: 5,estimate: 6,crossval: 7 }[action];
    const blocker=flow.blocker(stageNum,'guided');
    if (blocker) return fail(flow.reason(blocker),blocker.remedy?`Open stage ${blocker.remedy} to resolve.`:'Resolve prerequisites first.');
    const _ce=await _ask(`Run Resource "${action}" calculation (stage ${stageNum})?`,opts,`Resource ${action} was cancelled.`);if (_ce) return _ce;
    if (_fn(W.showTab)&&_ati()!==stageNum) showTab(stageNum);
    const outcome=await flow.run(stageNum,{ mode: 'guided' });
    if (!outcome||!outcome.ok) return fail(outcome?.reason||`Resource ${action} did not succeed.`,`Inspect stage ${stageNum} settings.`);
    return ok({ module: 'Resource',action,stage: stageNum });
  }
  async function _rSDn(args,opts) {
    const mod=_dm();
    if (mod!=='Resource') return _wM('setup.setDensity','Resource',mod);
    if (!_hasData()) return fail(_noC,'Open stage 2 (Data) first.');
    if (_fn(W.isVolumetricGrade)&&typeof setupState<'u'&&isVolumetricGrade(setupState.element)) {
      return fail('Density (SG) does not apply to volumetric grade elements.','Select a mass-weighted grade element first.');
    }
    const d=args.density;
    if (typeof d!=='number'||!_fin(d)||d < 0.1||d > 20) return fail('Density must be a finite number between 0.1 and 20 t/m³.','Pass e.g. { density: 1.65 }.');
    const cur=typeof blockState<'u'?blockState.density:null;
    const _ce=await _ask(`Set uniform density (SG) to ${d} t/m³ (from ${cur ?? '—'})?`,opts,'Density remains unchanged.');if (_ce) return _ce;
    blockState.density=d;blockState.densityUserSet=true;blockState.densityTableActive=false;W._resourceDensityDraftSet=true;
    const el=_byId('bmDens');
    if (el) { el.value=String(d);el.dispatchEvent(new Event('change',{ bubbles: true }));}
    if (_fn(W.renderResultSummary)&&_byId('tab1')?.classList.contains('active')) renderResultSummary();
    return ok({ module: 'Resource',density: blockState.density });
  }

  async function _rAE(args,opts) {
    const mod=_dm();
    if (!_ALL.includes(mod)) return fail(`workflow.autoEstimate is unavailable in ${mod || 'this'} module.`,'Open Core, Assay, or Resource.');
    const mode=args.mode===undefined?'quick':String(args.mode).trim().toLowerCase();
    if (mode!=='quick'&&mode!=='all') return fail('Invalid estimation mode.','Pass { mode: "quick" } or { mode: "all" }.');
    const elem=typeof args.element=='string'&&args.element.trim()?args.element.trim():null;
    const files = (_arr(window.__orebitChatFiles) ? window.__orebitChatFiles : []).filter(f => f && /\.(csv|txt)$/i.test(f.name || ''));
    if (!files.length) {
      if (mod==='Core'&&(!_arr(STATE.assay)||!STATE.assay.length)) return fail('No drillhole data is loaded in Core.','Attach drillhole CSV files or call data.loadSample first.');
      if ((mod==='Assay'||mod==='Resource')&&!_hasData()) return fail(`No dataset is loaded in ${mod}.`,'Attach a CSV file or load data first.');
    }
    const _ce=await _ask(tr('confirmAutoEstimate',{ module: mod,mode,element: elem||'auto' },`Run automated resource estimation from ${mod}${files.length ? ' (importing ' + files.map(f => f.name).join(', ') + ')' : ''}?\n\nThis validates, prepares${mod !== 'Resource' ? ', hands off downstream' : ''}, runs the ${mode} estimation, and captures the grade-tonnage chart.`),opts,'Automated estimation cancelled.');if (_ce) return _ce;
    if (files.length) {
      const imp=await _pAI(mod,files);if (!imp.ok) return imp;
      if (imp.data?.pendingMapping) return fail('Uploaded CSV requires column role mapping in stage 2.','Confirm column roles in stage 2 (Upload), then re-run workflow.autoEstimate.');
    }
    if (mod==='Core') {
      if (typeof PENDING_FILES<'u'&&_arr(PENDING_FILES)&&PENDING_FILES.length) { if (_fn(W.showTab)) showTab(2);return fail('Multiple unmerged CSV files need table role confirmation.','Confirm table roles in stage 2 (Upload), then re-run.');}
      if (_fn(W._coreAnalysisReady)&&!_coreAnalysisReady()) { if (_fn(W.showTab)) showTab(7);return fail('Core validation findings block handoff.','Review blocking findings in stage 7 (Validation).');}
      if (_fn(W.computeMerge)) computeMerge();
      _sHC({ goal: 'autoEstimate',element: elem,mode });
      if (_fn(W.coreQuickEstimate)) { coreQuickEstimate();return ok({ module: 'Core',handoffStarted: true,target: 'Resource',continueRequired: true });}
      W.OrebitQuickRun?.expect?.('Assay');
      if (await OrebitHandoff.sendSameWindow('Assay',exportMasterCSV)) return ok({ module: 'Core',handoffStarted: true,target: 'Assay',continueRequired: true });
      W.OrebitQuickRun?.clear?.();
      return fail('Automated Core handoff did not start.','Inspect stage 7 (Validation).');
    }
    if (mod==='Assay') {
      if (typeof computeComposites=='function'&&(!_arr(W._compositeCache?.composites)||!_compositeCache.composites.length)) computeComposites(1,0.5,false);
      if (!_fn(W.sendResourceHandoff)) return fail('Resource handoff owner is unavailable.','Wait for Assay to finish loading.');
      _sHC({ goal: 'autoEstimate',element: elem,mode });
      return (await sendResourceHandoff(false,true,1))?ok({ module: 'Assay',handoffStarted: true,target: 'Resource',continueRequired: true }):fail('Assay-to-Resource handoff was cancelled or blocked.','Inspect Assay preparation and retry.');
    }
    const avail=_fn(W.detectActiveElements)?detectActiveElements().filter(e=>DATA.cols.includes(e)):[];
    if (elem) {
      if (!avail.includes(elem)) return fail(`Element "${elem}" is not available in this dataset.`,avail.length?`Available elements: ${avail.join(', ')}.`:'Check numeric grade columns.');
      if (!_sRE(elem,avail)) return fail(`Element "${elem}" could not be selected in Setup.`,'Open stage 3 (Setup) to verify elements.');
    } else if (avail.length===1&&_fn(W.resourceSummaryElementConfirmed)&&!resourceSummaryElementConfirmed(avail)) _sRE(avail[0],avail);
    const pe=_rRP(mode);if (pe) return pe;
    await startComputePipeline({ mode });
    const a=W.__resourceEstimateAttempt;
    if (a?.status==='cancelled') return fail('cancelled','Estimation was cancelled before completion.');
    if (a?.status==='failed') return fail(a.message||'Estimation failed.',a.stage?`Inspect stage ${a.stage}.`:'Inspect estimation settings.');
    if (typeof estimState>'t'||!estimState.done) return fail('Estimation did not complete.','Inspect stage 4–6 settings and retry.');
    const head=_fn(W.resourceEstimateHeadline)?resourceEstimateHeadline():null;
    const cutoffs=head&&!head.stale&&_fn(W.resourceSummaryCutoffRows)?resourceSummaryCutoffRows(head.unit):[];
    let imageKey=(await _rPC({ plot: 'gradetonnage' })).data?.imageKey||null;
    if (!imageKey&&_arr(cutoffs)&&cutoffs.length) {
      const x=cutoffs.map(c=>c.cutoff).filter(v=>typeof v=='number'),y=cutoffs.map(c=>c.tons ?? c.tonnesMt ?? c.tonnes).filter(v=>typeof v=='number'),y2=cutoffs.map(c=>c.meanG).filter(v=>typeof v=='number');
      if (x.length&&x.length===y.length) imageKey=(await _rPCu({ title: `Grade-Tonnage Curve (${setupState.element || ''})`,type: 'line',x,y,y2: y2.length===x.length?y2:undefined,xLabel: `Cutoff (${head?.unit || ''})`,yLabel: `Quantity (${head?.quantityUnit || 'Mt'})`,y2Label: `Mean Grade (${head?.unit || ''})` })).data?.imageKey||null;
    }
    return ok({ module: 'Resource',mode,element: setupState.element||null,headline: head,cutoffs: _arr(cutoffs)?cutoffs.slice(0,6):null,imageKey,title: 'Grade-Tonnage Curve',renderedInChat: !!imageKey });
  }

  const SPECS = [
    {
      name: 'project.summary',
      kind: 'read', title: 'Project and active dataset summary', modules: _ALL,
      params: _rawP('records'),
      handler: (args, opts) => _rR('project.summary', args, { Core: _cPS, Assay: _aPS, Resource: _rPS }, opts)
    },
    {
      name: 'validation.findings',
      kind: 'read', title: 'Validation and readiness findings', modules: _ALL,
      params: _rawP('finding rows'),
      handler: (args, opts) => _rR('validation.findings', args, { Core: _cVF, Assay: _aVF, Resource: _rVF }, opts)
    },
    {
      name: 'estimate.settings',
      kind: 'read', title: 'Active estimation settings summary', modules: _R,
      params: _rawP('block array'),
      handler: (args, opts) => _rR('estimate.settings', args, { Resource: _rES }, opts)
    },
    {
      name: 'estimate.result',
      kind: 'read', title: 'Accepted estimation headline and cutoff summary', modules: _R,
      params: _rawP('block grade array'),
      handler: (args, opts) => _rR('estimate.result', args, { Resource: _rER }, opts)
    },
    {
      name: 'stage.open',
      kind: 'navigate', title: 'Open a workflow stage tab', modules: _ALL,
      params: { stage: _p('i', 1, '1-based stage/tab index.') },
      handler: _rSO
    },
    {
      name: 'data.prepare',
      kind: 'act', title: 'Prepare drillhole merge (Core) or composites (Assay)', modules: _CA,
      params: {}, handler: (_a, opts) => _rDP(opts)
    },
    {
      name: 'estimate.run',
      kind: 'act', title: 'Run Resource estimation pipeline', modules: _R,
      params: { mode: _p('s', 0, 'Pipeline mode (default: quick).', ['quick', 'all']) },
      handler: _rERu
    },
    {
      name: 'estimate.cancel',
      kind: 'act', title: 'Cancel active Resource estimation run', modules: _R,
      params: {}, handler: (_a, opts) => _rECa(opts)
    },
    {
      name: 'assay.summary',
      kind: 'read', title: 'Assay element statistics, top-cut, domain, and composite summary', modules: _A,
      params: _rawP('assay rows'),
      handler: (args, opts) => _rR('assay.summary', args, { Assay: _aS }, opts)
    },
    {
      name: 'domain.summary',
      kind: 'read', title: 'Core geological domain definitions, solids, and handoff readiness', modules: _C,
      params: _rawP('domain interpretation state'),
      handler: (args, opts) => _rR('domain.summary', args, { Core: _cDS }, opts)
    },
    {
      name: 'domain.createDraft',
      kind: 'act', title: 'Create draft Core domain definition from lithology code(s) (never auto-approves)', modules: _C,
      params: {
        code: _p('s', 1, 'Domain code (e.g. "KAK").'),
        lithologies: _p('a', 1, 'Lithology codes from geology table (e.g. ["KAK"]).'),
        label: _p('s', 0, 'Optional display label.'),
        density: _p('n', 0, 'Optional density in t/m3.'),
        colour: _p('s', 0, 'Optional #rrggbb color.')
      },
      handler: _rDCD
    },
    {
      name: 'domain.buildSolid',
      kind: 'act', title: 'Build draft Core 3D domain solid for human review (never auto-approves)', modules: _C,
      params: {
        code: _p('s', 1, 'Codebook domain code to build.'),
        maxEdge: _p('n', 0, 'Optional max triangulation edge length in metres.'),
        topography: _p('s', 0, 'Topography clip: collars (default) or unavailable.', ['collars', 'unavailable'])
      },
      handler: _rDBS
    },
    {
      name: 'setup.setDomain',
      kind: 'act', title: 'Set active Resource estimation domain (isolates estimation samples to that domain)', modules: _R,
      params: { domain: _p('s', 1, 'Domain code to estimate, or "all".') },
      handler: _rSD
    },
    {
      name: 'estimate.cutoffs',
      kind: 'read', title: 'Reporting cutoff and accepted grade-tonnage cutoff table', modules: _R,
      params: _rawP('full grade-tonnage curve arrays'),
      handler: _rEC
    },
    {
      name: 'setup.setElement',
      kind: 'act', title: 'Set active grade element', modules: _AR,
      params: { element: _p('s', 1, 'Grade column name to activate.') },
      handler: _rSE
    },
    {
      name: 'setup.setCutoff',
      kind: 'act', title: 'Set Resource reporting cutoff grade', modules: _R,
      params: { cutoff: _p('n', 1, 'Non-negative cutoff grade, or null to clear.') },
      handler: _rSC
    },
    {
      name: 'setup.setMethod',
      kind: 'act', title: 'Set Resource primary estimation display method', modules: _R,
      params: { method: _p('s', 1, 'Estimation method: ok, idw, or nn.', ['ok', 'idw', 'nn']) },
      handler: _rSM
    },
    {
      name: 'setup.setBlockSize',
      kind: 'act', title: 'Set Resource block model dimensions (dx, dy, dz in metres)', modules: _R,
      params: { dx: _p('n', 1, 'Block X dimension in metres (>= 0.5).'), dy: _p('n', 1, 'Block Y dimension in metres (>= 0.5).'), dz: _p('n', 1, 'Block Z dimension in metres (>= 0.5).') },
      handler: _rSB
    },
    {
      name: 'data.importAttached',
      kind: 'act', title: 'Import CSV file(s) attached in AI Chat into the active module', modules: _ALL,
      params: {}, handler: (_a, opts) => _rIA(opts)
    },
    {
      name: 'data.importPath',
      kind: 'act', title: 'Import CSV file(s) from an approved local folder or file path (Desktop MCP)', modules: _ALL,
      params: {
        path: _p('s', 0, 'Local folder or CSV file path.'),
        files: _p('a', 0, 'Explicit list of CSV file paths in one folder.'),
        tables: _p('o', 0, 'Optional map of filename to table role (collar|survey|assay|geology).'),
        columns: _p('o', 0, 'Optional map of source header to canonical column name.'),
        crs: _p('s', 0, 'Optional CRS / EPSG code to record on import.')
      },
      handler: _rIP
    },
    {
      name: 'data.loadSample',
      kind: 'act', title: 'Load the built-in Core drillhole sample dataset', modules: _C,
      params: {}, handler: (_a, opts) => _rLS(opts)
    },
    {
      name: 'module.handoff',
      kind: 'act', title: 'Send prepared data to the next GeoSuite module (Assay or Resource)', modules: _CA,
      params: { target: _p('s', 1, 'Target module: Assay or Resource.', ['Assay', 'Resource']) },
      handler: _rMH
    },
    {
      name: 'ui.stages',
      kind: 'read', title: 'List available tabs/stages, active UI mode, and plot aliases', modules: _ALL,
      params: {}, handler: () => _rUS()
    },
    {
      name: 'ui.setMode',
      kind: 'navigate', title: 'Switch GeoSuite navigation mode between quick and detailed', modules: _ALL,
      params: { mode: _p('s', 1, 'Target UI mode: quick or detailed.', ['quick', 'detailed']) },
      handler: _rUM
    },
    {
      name: 'plot.capture',
      kind: 'read', title: 'Capture a live GeoSuite chart/plot PNG and display it in AI Chat', modules: _ALL,
      params: {
        plot: _p('s', 0, 'Plot alias (e.g. gradetonnage, variogram, 3d, crossval, swath, histogram, striplog, section, desurvey, domain).'),
        stage: _p('i', 0, 'Optional 1-based stage/tab index to open before capturing.'),
        width: _p('i', 0, 'PNG width (400-1400, default 820).'),
        height: _p('i', 0, 'PNG height (280-900, default 460).')
      },
      handler: _rPC
    },
    {
      name: 'plot.custom',
      kind: 'read', title: 'Generate a custom Plotly line/bar/scatter chart PNG inside AI Chat', modules: _ALL,
      params: {
        title: _p('s', 1, 'Chart title.'),
        type: _p('s', 1, 'Chart type.', ['line', 'bar', 'scatter']),
        x: _p('a', 1, 'X-axis labels or numbers (max 500).'),
        y: _p('a', 1, 'Primary Y-axis numeric values.'),
        xLabel: _p('s', 0, 'X-axis label.'),
        yLabel: _p('s', 0, 'Primary Y-axis label.'),
        y2: _p('a', 0, 'Optional secondary Y-axis numeric values.'),
        y2Label: _p('s', 0, 'Optional secondary Y-axis label.')
      },
      handler: _rPCu
    },
    {
      name: 'stage.run',
      kind: 'act', title: 'Execute a specific calculation stage in Core, Assay, or Resource', modules: _ALL,
      params: { action: _p('s', 1, 'Core: desurvey|merge|composite; Assay: composite; Resource: variogram|blocks|estimate|crossval|all.') },
      handler: _rSA
    },
    {
      name: 'setup.setDensity',
      kind: 'act', title: 'Set uniform bulk density (SG t/m³) in Resource', modules: _R,
      params: { density: _p('n', 1, 'Density in t/m³ (0.1 to 20).') },
      handler: _rSDn
    },
    {
      name: 'workflow.autoEstimate',
      kind: 'act', title: 'Run end-to-end automated workflow (import attached CSV -> prepare/handoff -> Resource estimate -> grade-tonnage plot)', modules: _ALL,
      params: {
        element: _p('s', 0, 'Optional target grade column name (e.g. "ni_pct" or "au_gpt").'),
        mode: _p('s', 0, 'Resource estimation mode: "quick" (default) or "all".')
      },
      handler: _rAE
    }
  ];

  const _RG=Object.create(null),_US_MAP=Object.create(null);
  for (const spec of SPECS) {
    _RG[spec.name]=spec;
    _US_MAP[spec.name.replace(/[^A-Za-z0-9_-]/g, '_')] = spec.name;
  }

  function list(opts) {
    const all=!!(opts&&opts.allModules===true),mod=all?null:_dm();
    return SPECS
      .filter(spec=>!mod||spec.modules.includes(mod))
      .map(spec=>({ name: spec.name,kind: spec.kind,title: spec.title,params: _cp(spec.params) }));
  }

  async function run(name,args,opts) {
    try {
      if (typeof name!=='string'||!name.trim()) {
        return fail('Command name must be a non-empty string.','Call OrebitCommands.list() to see available commands.');
      }
      const rawKey=name.trim();
      const dotKey = rawKey.includes('.') ? rawKey : rawKey.replace(/_/g, '.');
      const forbKey=_has(_FR,rawKey)?rawKey:(_has(_FR,dotKey)?dotKey:null);
      if (forbKey) return fail(_FR[forbKey],_hr(forbKey));
      const key=_has(_RG,rawKey)?rawKey:(_has(_US_MAP,rawKey)?_US_MAP[rawKey]:null);
      if (!key) {
        if (_FP.some(rx=>rx.test(rawKey))) {
          return fail(`Command "${dotKey}" needs a human click in GeoSuite: approvals, reviews, top-cut, repair, delete and file exports are manual on purpose.`,_hr(dotKey));
        }
        return fail(`Unknown command "${rawKey}".`,'Call OrebitCommands.list() to see available commands.');
      }
      if (args!==undefined&&args!==null&&!_ipo(args)) {
        return fail('Command arguments must be a plain object.','Pass an object like { stage: 2 } or omit args.');
      }
      const safeArgs=args?_oa({},args):{};
      return await _RG[key].handler(safeArgs,opts);
    } catch (err) {
      return fail(err&&err.message?err.message:String(err),'Check command arguments and module state.');
    }
  }

  window.OrebitCommands = Object.freeze({
    list,
    run
  });
})();
