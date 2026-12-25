/* Consistent navigation and focus across screening apps. Calculations stay in their owners. */
(function () {
  'use strict';
  const tr = (key, values={}) => Object.entries(values).reduce((s,[k,v])=>s.replaceAll('{'+k+'}',String(v)), window.__t('flow.'+key));
  const node = (tag, content, cls) => {const el=document.createElement(tag);if(content!=null)el.textContent=content;if(cls)el.className=cls;return el;};
  function button(title, role, action) {const el=node('button',title,'btn'+(['inspect','custom','advanced'].includes(role)?' secondary':''));el.type='button';el.dataset.actionRole=role;el.addEventListener('click',action);return el;}
  const label = n => document.querySelectorAll('nav.tabs .tab')[n-1]?.textContent.trim() || String(n);
  const resource = () => document.getElementById('blockModelContent')!==null;
  const assay = () => document.getElementById('assayAdvancedToggle')!==null || typeof OrebitAssayWorkflow!=='undefined';
  let current=1, lastMainStage=1, lastSource=null, initialized=false, validation=null, activeScreenHelp=null;
  const moved=new Map();
  const dirty=new Map();
  let pending=null;
  let failedAttempt=null;
  const failureSignature = n => JSON.stringify({calculation:resourceCalculationSignature(),inputs:Array.from(document.querySelectorAll('#tab'+n+' input,#tab'+n+' select')).map(el=>[el.id,el.value,el.checked])});
  const calculation = n => resource()&&[4,5,6,7].includes(n);
  const result = n => ({4:variogramState.model,5:blockState.blocks,6:estimState.results,7:crossvalState.metrics})[n];
  // Resource gates live in the one orchestrator (resource-flow.js), shared with Compute-all.
  const flow = () => resource()?window.OrebitResourceFlow:null;
  const gateAt = n => flow()&&[2,3,4,5,6,7].includes(n)?(pending&&calculation(n)?{id:'busy'}:flow().blocker(n)):null;
  function canContinue(n) {
    if(flow()&&[2,3].includes(n))return !gateAt(n);
    if(!calculation(n))return ready(n);
    return !gateAt(n);
  }
  async function continueStage(n,target) {
    if(resource())validateResourceCalculationContext();
    if(pending || !canContinue(n))return;
    if(!calculation(n)){navigate(target);return;}
    const rows=DATA.rows,before=result(n);
    const needsRun=!ready(n)||dirty.has(n);
    if(!needsRun){navigate(target);return;}
    const navigationOpener=document.activeElement;
    const controls=Array.from(document.querySelectorAll('#tab'+n+' input,#tab'+n+' select')).map(el=>[el,el.disabled]);
    failedAttempt=null;
    pending={stage:n};controls.forEach(([el])=>el.disabled=true);sync();
    try {
      // The shared orchestrator runs the existing owner, which reads the current
      // visible/custom parameters and keeps its own confirmation and numerics.
      const outcome=await window.OrebitResourceFlow.run(n,{mode:'guided'});
      if(DATA.rows===rows && current===n){
        if(outcome.ok && result(n)!==before && ready(n)){dirty.delete(n);navigate(target);_focusWorkflowDestination(target,navigationOpener);}
        else {
          failedAttempt={stage:n,rows,signature:failureSignature(n)};
          const status=document.querySelector('#tab'+n+' .workflow-gate');
          if(status){status.hidden=false;status.textContent=tr('notAdvanced');}
        }
      }
    } catch(error) {
      console.error('Guided calculation failed',error);
      failedAttempt={stage:n,rows,signature:failureSignature(n)};
      if(current===n){const status=document.querySelector('#tab'+n+' .workflow-gate');if(status){status.hidden=false;status.textContent=tr('notAdvanced');}}
    } finally {controls.forEach(([el,disabled])=>el.disabled=disabled);pending=null;sync();}
  }
  function restoreActions() {
    for(const {element,marker} of moved.values()){
      if(marker.isConnected)marker.replaceWith(element);else element.remove();
    }
    moved.clear();
  }
  const main = () => resource()?[2,3,4,5,6,7,10,12]:(window._coreUseProvidedXYZ?[2,7,11,14,13]:[2,7,10,11,14,13]);
  function navigate(n) {showTab(n);document.getElementById('tab'+n)?.scrollIntoView({block:'start',behavior:'smooth'});}
  // A multi-panel Resource step is one screen with a tab strip (Data, Validation & report).
  function stepTabs(n) {
    const step=flow()?.stepOf(n);if(!step||step.panels.length<2)return null;
    const list=node('div',null,'resource-step-tabs');list.setAttribute('role','tablist');list.setAttribute('aria-label',label(step.panels[0]));
    for(const stage of step.panels){
      const tab=node('button',window.__t(SUBTAB[stage]),'resource-step-tab');tab.type='button';tab.setAttribute('role','tab');
      tab.dataset.stepTab=String(stage);tab.setAttribute('aria-selected',String(stage===n));tab.setAttribute('aria-controls','tab'+stage);tab.tabIndex=stage===n?0:-1;
      tab.addEventListener('click',()=>{if(stage!==current)navigate(stage);requestAnimationFrame(()=>document.querySelector('#tab'+stage+' .resource-step-tab[aria-selected="true"]')?.focus({preventScroll:true}));});
      list.append(tab);
    }
    list.addEventListener('keydown',event=>{
      const tabs=Array.from(list.children),i=tabs.indexOf(document.activeElement);
      const move={ArrowRight:1,ArrowLeft:-1}[event.key];if(i<0||!move)return;
      event.preventDefault();tabs[(i+move+tabs.length)%tabs.length].click();
    });
    return list;
  }
  const SUBTAB={2:'tab.upload',3:'tab.setup',7:'tab.crossval',8:'tab.swath',9:'tab.classification',10:'tab.gradetonnage',12:'tab.kcmireport'};
  function links(stages,n) {
    const row=node('nav',null,'workflow-step-links');row.setAttribute('aria-label',tr('workflow'));
    const F=flow(),entries=F?F.STEPS.map(step=>step.panels[0]):stages,here=F?.stepOf(n)?.panels[0]??n;
    for(let idx=0;idx<entries.length;idx++){const stage=entries[idx];if(idx>0){const sep=node('span','→','workflow-step-sep');sep.setAttribute('aria-hidden','true');row.append(sep);}const b=button(label(stage),'inspect',()=>navigate(stage));if(stage===here)b.setAttribute('aria-current','step');row.append(b);}
    row.addEventListener('focusin',event=>{
      const focused=event.target;
      if(focused.parentElement!==row||focused.tagName!=='BUTTON')return;
      // Native reverse tabbing can leave a button behind the overflow clip.
      // Wait for the browser's focus scroll, then move only this stage strip.
      requestAnimationFrame(()=>{
        if(document.activeElement!==focused||focused.parentElement!==row||!_visibleFocusTarget(focused)||
          !row.closest('.panel.active')||row.scrollWidth<=row.clientWidth)return;
        const bounds=row.getBoundingClientRect(),target=focused.getBoundingClientRect();
        // Bounds use rendered pixels; scrollLeft/clientWidth use layout pixels.
        // Convert both the clip and adjustment at zoom instead of over-scrolling.
        const scale=row.offsetWidth?bounds.width/row.offsetWidth:1;
        const left=bounds.left+row.clientLeft*scale,right=left+row.clientWidth*scale;
        if(target.left<left)row.scrollLeft+=(target.left-left)/scale;
        else if(target.right>right)row.scrollLeft+=(target.right-right)/scale;
      });
    });
    return row;
  }
  // One inventory serves every module. Links reveal existing owners; they never apply a treatment.
  const RELATED = {
    core:{1:[[14,'domain']],2:[[14,'domain'],[3,'collar'],[4,'survey'],[5,'assay'],[6,'geology']],7:[[14,'domain'],[3,'collar'],[4,'survey'],[5,'assay'],[6,'geology']],9:[[14,'domain']],10:[[8,'strips'],[9,'section'],[14,'domain']],11:[[14,'domain'],[12,'composite']],13:[[14,'domain'],[12,'composite'],[7,'validation']]},
    assay:{3:[[12,'qaqc'],[6,'spacing']],8:[[9,'topcut'],[4,'bivariate'],[5,'multivariate']],11:[[10,'lithology'],[5,'multivariate']],7:[[6,'spacing'],[12,'qaqc']],13:[[12,'qaqc'],[9,'topcut']]},
    resource:{2:[[11,'viewer']],3:[[3,'decluster','resourceSetupAdvanced'],[11,'viewer']],4:[[4,'anisotropy','variogramAdvanced'],[11,'viewer']],5:[[5,'density','blockAdvanced'],[11,'viewer']],6:[[11,'viewer']],7:[[11,'viewer']],8:[[11,'viewer']],9:[[11,'viewer']],10:[[11,'viewer']],12:[[11,'viewer']]}
  };
  const origins=new Map();
  function related(module,n,go) {
    const row=node('section',null,'workflow-related');row.setAttribute('aria-label',tr('related'));
    const origin=origins.get(module+':'+n);
    const quickReturn=module==='resource'&&n!==1&&n!==11&&!!window.__resourceQuickReturnIntent?.active;
    // The Resource viewer's primary already returns to the report. Retain one
    // return path rather than a second row of the same destination above its plot.
    const hasReturn=(origin&&origin!==n&&!(module==='resource'&&n===11&&origin===12))||quickReturn;
    if(hasReturn){
      const targetOrigin=origin||1;
      const isSummaryReturn=module==='resource'&&targetOrigin===1;
      const back=button(isSummaryReturn?window.__t('res.summary.backToSummary'):tr('return',{stage:label(targetOrigin)}),'inspect',()=>{
        if(isSummaryReturn&&typeof window.returnFromDetailedToSummary==='function')window.returnFromDetailedToSummary();
        else go(targetOrigin);
      });
      back.dataset.workflowReturn=String(targetOrigin);row.append(back);
    }
    const tools=RELATED[module]?.[n]||[];
    if(tools.length){
      const drawer=node('details',null,'workflow-related-drawer');
      const sum=node('summary',tr('related')+' ('+tools.length+')','workflow-related-title');
      const actions=node('div',null,'workflow-related-actions');
      for(const [stage,key,id] of tools){const m='flow.tool.'+key,u=window.__t(m),b=button(u===m?label(stage):u,'inspect',()=>{
        if(stage!==n){origins.set(module+':'+stage,n);go(stage);}
        if(id){const el=document.getElementById(id);if(el){el.open=true;el.scrollIntoView({block:'start',behavior:'smooth'});el.querySelector('summary')?.focus();}}
      });b.dataset.relatedStage=String(stage);if(id)b.dataset.relatedTarget=id;actions.append(b);}
      drawer.append(sum,actions);
      row.append(drawer);
    }
    row.hidden=!tools.length&&!hasReturn;
    return row;
  }
  // One sticky Back/Continue bar at the foot of a stage. Its onward button only
  // clicks the card's own control, so gating, calculation and handoff stay with their owners.
  let barSource=null;
  function owner(module,n,stages) {
    for(const [stage,tools] of Object.entries(RELATED[module]||{}))
      if(+stage!==n&&stages.includes(+stage)&&tools.some(tool=>tool[0]===n))return +stage;
    return stages.filter(stage=>stage<n).pop()||1;
  }
  const isQuickResourceSubscreen=(m,n)=>m==='resource'&&document.body.classList.contains('journey-quick')&&n!==1&&n!==11&&!!window.__resourceQuickReturnIntent?.active&&!!window.__resourceQuickReturnIntent?.quickBar;
  const isQuickCoreSubscreen=(m,n)=>m==='core'&&document.body.classList.contains('journey-quick')&&(n===2||n===7);
  function returnToQuickSettings(){
    const head=typeof window.resourceEstimateHeadline==='function'?window.resourceEstimateHeadline():null;
    const keepResult=!!(window.__resourceQuickReturnIntent?.fromResult&&head&&!head.stale);
    window.__resourceQuickView=keepResult?'result':'settings';
    window.__resourceQuickReturnIntent=null;
    navigate(1);
    if(typeof window.safeRender==='function'&&typeof window.renderResultSummary==='function')window.safeRender('result summary',window.renderResultSummary);
    else if(typeof window.renderResultSummary==='function')window.renderResultSummary();
    arriveAtTop(document.getElementById('tab1'));
  }
  async function doneQuickResourceSubscreen(n){
    if(n===3&&typeof window.confirmQuickResourceElement==='function')window.confirmQuickResourceElement();
    if(n===4&&typeof window.updateModel==='function'&&document.getElementById('variogramModelCustom')?.open&&typeof variogramState!=='undefined'&&variogramState?.experimental){
      const t=document.getElementById('varModelType')?.value,ng=Number(document.getElementById('varNugget')?.value),sl=Number(document.getElementById('varSill')?.value),rg=Number(document.getElementById('varRange')?.value),m=variogramState.model;
      if(!m||m.type!==t||m.nugget!==ng||m.sill!==sl||m.range!==rg){await window.updateModel();}
    }
    if(n===5&&typeof window.commitQuickResourceBlockInputs==='function')window.commitQuickResourceBlockInputs();
    returnToQuickSettings();
  }
  function resourcePrereqRemedy(n){
    if(!resource()||![6,7,10,12].includes(n))return null;
    const f=gateAt(n);
    if(f?.remedy&&f.remedy!==n)return f.remedy;
    if(typeof DATA==='undefined'||!DATA?.rows?.length)return 2;
    if(!setupState.element||(typeof resourceGradeUnitValid==='function'&&!resourceGradeUnitValid()))return 3;
    if(!variogramState.model)return 4;
    if(!blockState.blocks?.length)return 5;
    if([7,10,12].includes(n)&&!estimState.done)return 6;
    return null;
  }
  function prevStage(m,stages,n){
    if(isQuickResourceSubscreen(m,n)||isQuickCoreSubscreen(m,n))return 1;
    const i=stages.indexOf(n);
    if(m==='core'&&n===9&&!origins.get(m+':'+n))return 8;
    return n===1?null:(i>0?stages[i-1]:i===0?1:(m==='resource'&&n===11?viewerOrigin():origins.get(m+':'+n)||owner(m,n,stages)));
  }
  function findNextEl(c){return c?.querySelector('[data-workflow-repair]:not([hidden])')||c?.querySelector('[data-workflow-next]:not([hidden])')||c?.querySelector('.workflow-actions [data-action-role="next"]:not([hidden])');}
  function mirror() {
    if(isQuickResourceSubscreen(resource()?'resource':assay()?'assay':'core',current))return;
    const onward=document.querySelector('.workflow-stage-bar-next'),why=document.querySelector('.workflow-stage-bar-why');
    const src=barSource||document.querySelector('.panel.active .assay-workflow-card .workflow-actions [data-action-role="next"]:not([hidden])');
    if(src){
      const card=src.closest('.assay-workflow-card');
      const activeSrc=src.id==='domainWorkflowNext'?src:findNextEl(card)||src;
      if(barSource)barSource=activeSrc;
      if(onward){
        onward.textContent=activeSrc.textContent;
        onward.disabled=activeSrc.disabled;
        onward.hidden=activeSrc.id==='domainWorkflowNext'&&activeSrc.hidden;
      }
      if(why){const g=card?.querySelector('.workflow-gate'),gt=g&&!g.hidden?g.textContent.trim():'',r=gt&&gt!==tr('calculating')&&gt!==tr('notAdvanced');why.textContent=r?gt:(activeSrc.disabled?tr('blocked'):'');}
    }
  }
  function domainLoop(activeStep) {
    const nav = node('div', null, 'workflow-domain-bridge');
    nav.setAttribute('role', 'note');
    nav.setAttribute('aria-label', tr('domainLoop.label'));
    const steps = [['stats', 'domainLoop.stats'], ['geom', 'domainLoop.geom'], ['use', 'domainLoop.use']];
    steps.forEach(([key, i18nKey], idx) => {
      if (idx > 0) { const sep = node('span', '→', 'workflow-domain-sep'); sep.setAttribute('aria-hidden', 'true'); nav.append(sep); }
      const pill = node('span', tr(i18nKey), 'workflow-domain-step');
      if (key === activeStep) pill.setAttribute('aria-current', 'step');
      nav.append(pill);
    });
    return nav;
  }
  function stageBar(m,S,n,panel,card){
    document.querySelectorAll('.workflow-stage-bar').forEach(e=>e.remove());barSource=null;document.body.classList.remove('workflow-stage-bar-on');if(!card||n===1)return;
    if(isQuickResourceSubscreen(m,n)){
      const bar=node('nav',null,'workflow-stage-bar');bar.setAttribute('aria-label',tr('stageBar'));
      const bk=button(tr('backToQuickEstimate'),'inspect',returnToQuickSettings);bk.dataset.workflowQuickBack='1';
      const done=button(tr('doneBackToQuickEstimate'),'next',()=>doneQuickResourceSubscreen(n));done.classList.add('workflow-stage-bar-next');
      bar.append(bk,node('span',null,'workflow-stage-bar-why'),done);
      panel.append(bar);document.body.classList.add('workflow-stage-bar-on');revealFocusedControl(document.activeElement);
      return;
    }
    const bk=prevStage(m,S,n),bar=node('nav',null,'workflow-stage-bar');bar.setAttribute('aria-label',tr('stageBar'));
    const backLabel=isQuickCoreSubscreen(m,n)?tr('backToStart'):tr('return',{stage:label(bk)});
    const backBtn=button(backLabel,'inspect',()=>navigate(bk));
    backBtn.classList.add('workflow-stage-bar-back');
    bar.append(backBtn);
    if(m==='core'&&n===11&&!document.body.classList.contains('journey-quick')){
      const domBtn=button(tr('bar.domain3d'),'mode',()=>navigate(14));
      domBtn.classList.add('secondary','workflow-stage-bar-mid');
      bar.append(domBtn);
    }
    bar.append(node('span',null,'workflow-stage-bar-why'));
    // Domain can switch back from Handoff after its own export action takes over.
    barSource=card.querySelector('#domainWorkflowNext')||findNextEl(card);
    if(barSource){const o=button('','next',()=>barSource&&!barSource.hidden&&!barSource.disabled&&barSource.click());o.classList.add('workflow-stage-bar-next');bar.append(o);}
    panel.append(bar);document.body.classList.add('workflow-stage-bar-on');mirror();revealFocusedControl(document.activeElement);
  }
  function dashboard(panel,insight,purpose,first,resume=false){
    panel.querySelector('.assay-workflow-card')?.remove();
    let quick=1;try{quick=localStorage.getItem('orebit.journeyMode.v1')!=='detailed';}catch(e){}
    if(window.__OREBIT_RT__&&!window.__OREBIT_RT__.single)quick=0;
    const isC=!assay()&&!resource();if(isC&&document.getElementById){const ms=document.getElementById('coreQuickMoreStats'),mb=document.getElementById('coreQuickMoreBtn');ms&&(ms.hidden=!!quick);mb&&mb.setAttribute('aria-expanded',String(!quick));}
    const card=node('section',null,'assay-workflow-card workflow-dashboard');card.setAttribute('aria-label',tr('guide'));
    // UXR-05: the Core start screen keeps one title in Quick and Detailed.
    // UXR-03: in Quick the badge is the current step of the SAME four-step model the
    // rail shows, never a second Detailed "Stage N"; Detailed keeps its stage badge.
    const quickStep=(function(){try{const st=Number(document.querySelector('#journeyBar [data-journey-stage][aria-current="step"]')?.dataset.journeyStage);return st>=1&&st<=4?st:1;}catch(e){return 1;}})();
    const badgeText=isC?tr(quick?'badge.coreQuick':'badge.coreDetailed'):assay()?tr('badge.assay'):(quick?tr('badge.resourceQuick',{n:quickStep}):tr('badge.resource'));
    const hr=node('div',null,'workflow-dashboard-head');hr.append(node(quick?'h1':'h2',isC?tr('coreQuickTitle'):label(1)),node('span',badgeText,'workflow-step-badge'));
    const orientation=node('p',tr(isC?(quick?'coreQuickOrientation':'coreDetailedOrientation'):assay()?'assayOrientation':'resourceOrientation'),'workflow-orientation');
    const p=node('p',purpose,'workflow-purpose'),sh=typeof screenHelp==='function'?screenHelp(assay()?'assay':resource()?'resource':'core',1):null;if(sh)p.append(' ',sh);
    if(quick){hr.append(orientation,p);card.append(hr);}
    else card.append(hr,orientation,p);
    const facts=node('div',null,'workflow-insight');facts.append(node('strong',tr('quickInsight')),node('p',insight));card.append(facts);
    const actions=node('div',null,'workflow-actions'),isSample=isC&&typeof window.__isSampleData==='function'&&window.__isSampleData();
    const sampleRepair=isSample&&!!window.OrebitCoreRepair?.candidate?.();
    const sampleReady=isSample&&!sampleRepair&&typeof _coreAnalysisReady==='function'&&_coreAnalysisReady()&&window.OrebitQuickRun?.available();
    const da=(b,k,d)=>{b.dataset.dashboardAction=k;isC&&quick&&d&&(b.dataset.choiceDesc=tr(d));actions.append(b);};
    if(quick&&first!==2&&(sampleReady||sampleRepair)){
      if(sampleReady){const g=button(window.__t('core.check.estimateSample'),'next',()=>coreQuickEstimate());g.dataset.checkAction='estimate';da(g,'estimate-sample','choice.sampleDesc');}
      if(sampleRepair){const r=button(window.__t('core.check.repairSample'),'next',async()=>{window.OrebitCoreRepair.armQuickReturn();if(!await window.OrebitCoreRepair.applySource())window.OrebitCoreRepair.disarmQuickReturn();});r.dataset.checkAction='repair-sample';da(r,'repair-sample','choice.repairDesc');}
      da(button(tr('import'),'inspect',()=>navigate(2)),'import','choice.importDesc');}
    else{// UXR-04 (U-6): Resource Quick keeps ONE primary (the estimate CTA); the dashboard's Resume entry is a secondary link there, never a second primary. Detailed keeps the primary entry.
      const resourceQuick=resource()&&quick;const entryRole=(resume&&resourceQuick)?'inspect':'next';
      da(button(resume?tr('resume',{stage:label(first)}):tr(first===2?'import':'start'),entryRole,()=>navigate(first)),resume?'resume':first===2?'import':'start',first===2?'choice.importDesc':'choice.resumeDesc');if(first!==2)da(button(tr('import'),'inspect',()=>navigate(2)),'import','choice.importDesc');if(isC&&first===2&&!resume&&typeof window.resetToSample==='function')da(button(window.__t('journey.entry.sample'),'inspect',()=>window.resetToSample({practice:false})),'sample','choice.sampleDesc');}
    if(isC&&typeof window.openProjectManager==='function')da(button(window.__t('journey.entry.project'),'inspect',()=>window.openProjectManager()),'project','choice.projectDesc');
    card.append(actions,related('core',1,navigate));panel.prepend(card);
    document.body.classList.add('screening-guided','workflow-on-dashboard');return card;
  }
  function facts(n) {
    if(resource()){
      if(typeof DATA==='undefined'||!DATA?.rows?.length)return tr('empty');
      if(n===4){const m=variogramState.model,number=v=>Number.isFinite(v)?String(Number(v.toPrecision(4))):'—';return m?tr('varReady',{type:m.type,nugget:number(m.nugget),sill:number(m.sill),range:number(m.range)}):tr('varPending');}
      if(n===5)return blockState.blocks?tr('gridReady',{blocks:blockState.blocks.length.toLocaleString()}):tr('gridPending');
      // Once an estimate exists the insight states it, from the report's own owners.
      const head=[6,7,8,9,10,12].includes(n)&&typeof resourceEstimateHeadline==='function'?resourceEstimateHeadline():null;
      if(head?.stale)return tr('resultStale');
      if(head){
        const q=(v,d)=>OrebitScreeningReport.quantity(v,d)??'—';
        return tr('result',{quantity:q(head.quantity,3),qunit:head.quantityUnit,grade:q(head.grade,3),unit:OrebitScreeningReport.unitLabel(head.unit),element:head.elementLabel,
          metal:(head.metalTonnes!=null&&Math.abs(head.metalTonnes)<1?(OrebitScreeningReport.summaryNumber(head.metalTonnes)??'—'):q(head.metalTonnes,0)),estimated:head.estimatedBlocks.toLocaleString(),blocks:head.blocks.toLocaleString(),pct:q(head.estimatedBlocks/head.blocks*100,0)})
          +' '+tr(head.solid?'resultSolid':'resultEnvelope')+(head.densitySource==='assumed-uniform'?' '+tr('resultDensityAssumed'):'');
      }
      if(n===6)return tr('estimated',{status:tr(estimState.done?'complete':'notComplete')});
      return tr('loaded',{rows:DATA.rows.length.toLocaleString()});
    }
    if(n===14&&!assay())return window.__t('dom.insight.checking');
    if(!STATE.collar.length&&!STATE.assay.length)return tr('empty');
    if(n===10){
      const checks=_p1RunValidationChecks(),fail=checks.filter(c=>c.severity==='fail').length;
      const traces=Object.values(STATE.desurvey?.holes||{}).filter(h=>h.trace?.length).length;
      return tr('desurveyStatus',{holes:traces,fail});
    }
    if(n===11)return tr('mergeStatus',{rows:STATE.merged?.length||0});
    if(n===7&&!assay()&&validation){
      const fail=validation.filter(c=>c.severity==='fail').length,warn=validation.filter(c=>c.severity==='warn').length;
      const source=window.OrebitCoreRepair?.findings(validation).find(issue=>issue.code==='missing-table'&&issue.severity==='fail');
      if(source)return tr('coreMissingSource',{table:window.__t('core.table.'+source.table),n:source.holes.length,fail,warn});
      return tr('coreQuality',{fail,warn});
    }
    return tr('coreLoaded',{holes:STATE.collar.length.toLocaleString(),assays:STATE.assay.length.toLocaleString(),logs:STATE.geology.length.toLocaleString()});
  }
  function next(n) {
    if(resource())return n===1?3:n===2?3:n===7?10:n===10?12:n<10?n+1:n===11?12:null;
    if(n===7&&window._coreUseProvidedXYZ)return 11;
    return ({1:7,2:7,3:4,4:5,5:6,6:7,7:10,8:9,9:10,10:11,11:13,12:13})[n]||null;
  }
  function ready(n) {
    if(resource())return n===2?!!DATA?.rows?.length:n===3?!!DATA?.rows?.length&&!!setupState.element:n===5?!!blockState.blocks?.length:isTabDone(n);
    if(n===7)return _coreAnalysisReady();
    return p1IsTabReady(n);
  }
  function measuredSurveyIssue(){
    if(resource()||window._coreUseProvidedXYZ)return null;
    const issues=window.OrebitCoreRepair?.findings?.()||[];
    if(issues.some(issue=>issue.code==='geometry'&&issue.table==='collar'&&issue.severity==='fail'))return null;
    return issues.find(issue=>issue.id==='missing-table:survey'&&issue.severity==='fail')||null;
  }
  function suppliedXYZIssue(){
    if(resource()||!window._coreUseProvidedXYZ)return null;
    return (window.OrebitCoreRepair?.findings?.()||[]).find(issue=>issue.code==='geometry'&&issue.severity==='fail'&&issue.records?.length)||null;
  }
  // Disclosure state is view-only and scoped to the actual source population.
  // Rendering/locale/revisit must not move native controls or apply parameters.
  let optionsSource=null;
  const optionsOpen=new Map();
  function decorateOptions(panel) {
    const source=typeof DATA!=='undefined'?DATA?.rows:typeof STATE!=='undefined'?STATE.collar:null;
    if(source!==optionsSource){optionsSource=source;optionsOpen.clear();}
    panel.querySelectorAll('details[data-workflow-options]').forEach(details=>{
      if(optionsOpen.has(details.id))details.open=optionsOpen.get(details.id);
      if(details.dataset.workflowOptionsBound)return;
      details.dataset.workflowOptionsBound='true';
      details.addEventListener('toggle',()=>{
        if(details.isConnected&&source===optionsSource)optionsOpen.set(details.id,details.open);
      });
    });
  }
  function customize(panel) {
    const options=panel.querySelector('details[data-workflow-options]');
    if(!options)return;options.open=true;
    let parent=options.parentElement;while(parent&&parent!==panel){if(parent.tagName==='DETAILS')parent.open=true;parent=parent.parentElement;}
    const summary=options.querySelector(':scope > summary');
    summary?.scrollIntoView({block:'center',behavior:'smooth'});summary?.focus({preventScroll:true});
  }
  function navigation(n) {
    const nav=document.querySelector('nav.tabs');if(!nav)return;
    document.body.classList.toggle('core-guided',!resource()&&!assay());
    document.body.classList.add('screening-guided');document.body.classList.toggle('workflow-on-dashboard',n===1);
    const stages=main();
    const foot=nav.querySelector('.orebit-rail-foot');if(foot)foot.style.order='999';
    const F=flow();
    nav.querySelectorAll('.tab').forEach((el,i)=>{const stage=i+1;
      if(F){el.dataset.workflowAdvanced=String(stage===F.VIEWER);el.dataset.workflowSubstep=String(stage!==1&&stage!==F.VIEWER&&!F.isEntry(stage));el.style.order=String(stage===1?0:stage===F.VIEWER?100+stage:F.order(stage));}
      else {el.dataset.workflowAdvanced=String(stage!==1&&!stages.includes(stage));el.style.order=String(stage===1?0:stages.includes(stage)?stages.indexOf(stage)+1:100+stage);}
      el.dataset.workflowAuxiliary='false';});
    let toggle=nav.querySelector('.screening-advanced-toggle');
    if(!toggle){toggle=button('', 'advanced',()=>{document.body.classList.toggle('screening-advanced-open');navigation(current);});toggle.classList.add('screening-advanced-toggle');toggle.style.order='90';nav.append(toggle);}
    if(F?n===F.VIEWER:n!==1&&!stages.includes(n))document.body.classList.add('screening-advanced-open');
    const open=document.body.classList.contains('screening-advanced-open');toggle.textContent=tr(open?'hideAdvanced':'advanced');toggle.setAttribute('aria-expanded',String(open));
    sidebar(stages,n,toggle,open);
  }
  // One rail hierarchy for all three apps. Numbers denote sequence, not approval.
  function sidebar(stages,n,toggle,open) {
    const nav=document.querySelector('nav.tabs');if(!nav)return;
    // Reuse the shell's single collapse control and preference. Opening Advanced
    // expands that same rail so optional tool names remain readable.
    if(!toggle.dataset.railExpansionBound){
      toggle.dataset.railExpansionBound='true';
      toggle.addEventListener('click',()=>{
        if(document.documentElement.classList.contains('orebit-rail-collapsed'))
          nav.querySelector('.orebit-rail-toggle')?.click();
      },true);
    }
    let heading=nav.querySelector('.workflow-nav-heading');
    if(!heading){heading=node('div',null,'workflow-nav-heading');heading.style.order='0';nav.append(heading);}
    heading.textContent=tr('workflow');
    const F=flow();
    const count=node('span',String(F?F.STEPS.length:stages.length),'workflow-nav-count');count.setAttribute('aria-hidden','true');heading.append(count);
    const controls=[];
    nav.querySelectorAll('.tab').forEach((el,i)=>{
      const stage=i+1,index=F?F.STEPS.findIndex(step=>step.panels[0]===stage):stages.indexOf(stage);
      if(index>=0)el.dataset.workflowStep=String(index+1);else delete el.dataset.workflowStep;
      const lbl=el.textContent.trim();
      el.setAttribute('aria-label',lbl);
      el.setAttribute('title',lbl);
      const sp=el.querySelector('span');if(sp)sp.setAttribute('title',lbl);
      if(stage===n)el.setAttribute('aria-current','page');
      else if(F&&stage!==1&&F.stepOf(n)?.panels[0]===stage)el.setAttribute('aria-current','step');
      else el.removeAttribute('aria-current');
      if(el.dataset.workflowAdvanced==='true'){el.id=el.id||'workflow-nav-tab-'+stage;controls.push(el.id);}
    });
    toggle.setAttribute('aria-controls',controls.join(' '));
    toggle.classList.add('workflow-nav-disclosure');toggle.dataset.open=String(open);
  }
  function updateCoreValidationInsight(insight) {
    validation=_p1RunValidationChecks();
    const report=window.OrebitCoreRepair.summary(validation);
    const text=(selector,value)=>{const el=insight.querySelector(selector);if(el&&el.textContent!==String(value))el.textContent=String(value);};
    insight.dataset.validationState=report.state;
    insight.dataset.sourceRevision=report.sourceRevision;
    text('h3',report.title);text('p',facts(7));
    text('[data-validation-metric="causes"]',report.blockingCauses);
    text('[data-validation-metric="holes"]',report.affectedHoles);
    text('[data-validation-metric="auto"]',report.automaticChanges);
  }
  function sync() {
    if(resource())validateResourceCalculationContext();
    const panel=document.getElementById('tab'+current),card=panel?.querySelector('.assay-workflow-card');if(!card)return;
    const insight=card.querySelector('.workflow-insight');
    if(insight?.classList.contains('workflow-validation-summary'))updateCoreValidationInsight(insight);
    else if(!resource()&&!assay()&&current===14&&insight?.querySelector('p')){
      window.OrebitCoreDomainViewer?.updateInsight(insight.querySelector('p'));
      window.OrebitCoreDomainViewer?.updateContinuation(card.querySelector('#domainWorkflowNext'));
    }
    else if(insight?.querySelector('p'))insight.querySelector('p').textContent=facts(current);
    if(calculation(current)&&dirty.has(current)&&result(current)!==dirty.get(current))dirty.delete(current);
    const gate=card.querySelector('.workflow-gate');if(gate){
      if(pending?.stage===current){delete gate.dataset.gate;gate.hidden=false;gate.textContent=tr('calculating');}
      else if(resource()&&failedAttempt?.stage===current&&failedAttempt.rows===DATA.rows&&failedAttempt.signature===failureSignature(current)){delete gate.dataset.gate;gate.hidden=false;gate.textContent=tr('notAdvanced');}
      else {
        gate.hidden=canContinue(current);
        // Resource names the actual failing gate and links its remedy stage.
        const failing=gateAt(current),key=failing?failing.id+':'+failing.remedy:'';
        if(!failing){delete gate.dataset.gate;gate.textContent=tr(!resource()&&[7,10].includes(current)?'blockedGeometry':'blocked');}
        else if(gate.dataset.gate!==key||!gate.textContent){
          gate.dataset.gate=key;gate.textContent=flow().reason(failing);
          const footerHandlesRemedy=resource()&&[6,7,10,12].includes(current)&&failing.remedy===resourcePrereqRemedy(current);
          if(failing.remedy&&failing.remedy!==current&&!footerHandlesRemedy){const fix=button(tr('gate.fix',{stage:label(failing.remedy)}),'inspect',()=>navigate(failing.remedy));fix.dataset.workflowRemedy=String(failing.remedy);gate.append(' ',fix);}
        }
      }
    }
    const onward=card.querySelector('[data-workflow-next]');
    const repair=card.querySelector('[data-workflow-repair]');
    const rStage=resource()?resourcePrereqRemedy(current):null;
    if(onward){onward.disabled=!canContinue(current);if(calculation(current))onward.textContent=tr(!ready(current)||dirty.has(current)?'computeNext':'next',{stage:label(next(current))});}
    if(repair&&resource()&&[6,7,10,12].includes(current)){
      if(rStage){repair.textContent=tr('gate.fix',{stage:label(rStage)});repair.onclick=()=>navigate(rStage);}
      repair.hidden=!rStage;
      if(onward)onward.hidden=!!rStage;
    }else if(repair&&onward){
      repair.hidden=canContinue(current);onward.hidden=!canContinue(current);
    }
    const inspect=card.querySelector('[data-workflow-inspect]');if(inspect&&resource()&&[4,6,7].includes(current))inspect.disabled=!ready(current);
    // Move the owner's primary entry/calculation button into the focused action area where appropriate; retain its handler and ID.
    if(resource()){
      const id=({3:'resourceSetupNext',7:'resourceRunCrossval'})[current];
      const old=id&&moved.get(id);
      if(old)old.element.dataset.actionRole=current===3?'next':'custom';
      if(old&&!old.marker.isConnected){old.element.remove();moved.delete(id);}
      const action=id&&document.getElementById(id);if(action&&!card.contains(action)){
        const marker=document.createComment('workflow action location');action.before(marker);moved.set(id,{element:action,marker});
        if(current===3)action.dataset.workflowNext='true';
        action.dataset.actionRole=current===3?'next':'custom';const actions=card.querySelector('.workflow-actions');if(current===3)actions.prepend(action);else actions.append(action);
      }
    }
    mirror();
  }
  // The Resource 3D viewer is a panel over the current step, not a rail step.
  // Closing returns to the step that opened it; nothing is calculated or applied.
  const viewerOrigin=()=>origins.get('resource:11')||lastMainStage||1;
  function closeViewer(){if(current===11)navigate(viewerOrigin());}
  function viewerPanel(n) {
    const open=n===flow().VIEWER;document.body.classList.toggle('resource-viewer-open',open);
    if(open&&!document.getElementById('resourceViewerBackdrop')){
      const shade=node('div',null,'resource-viewer-backdrop');shade.id='resourceViewerBackdrop';shade.setAttribute('aria-hidden','true');
      shade.addEventListener('click',closeViewer);document.body.append(shade);
    }
  }
  function hasOverlayAboveViewer(){
    return Array.from(document.querySelectorAll('dialog[open],[aria-modal="true"],#orebitChatPanel,.obh-panel.obh-on,#orebitHelpMenu.open,#orebitProfileMenu.open')).some(d=>{
      if(d.hidden||d.inert||d.closest('[inert]'))return false;
      if(d.id==='mobileNavDrawer'&&!d.classList.contains('show'))return false;
      if(d.classList.contains('obh-panel')&&!d.classList.contains('obh-on'))return false;
      const st=getComputedStyle(d);
      if(st.display==='none'||st.visibility==='hidden')return false;
      const r=d.getBoundingClientRect();return r.width>0&&r.height>0;
    });
  }
  document.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&resource()&&current===11&&!ev.defaultPrevented&&!hasOverlayAboveViewer())closeViewer();});
  const S='start/',R='ref/',W='workflows/',C='concepts/',T=R+'tabs';
  const SCREEN_HELP={
    core:{1:m=>[S+(m==='quick'?'quick-5-minutes':'overview')],2:m=>[S+(m==='quick'?'quick-5-minutes':'data')],3:[T,'Collar'],4:[T,'Survey'],5:[T,'Assay'],6:[T,'Geology'],7:[R+'validation'],8:[T,'Strip Log'],9:[T,'Section'],10:[C+'desurvey'],11:[T,'Merge'],12:[T,'Composite'],13:[T,'Export'],14:[R+'domain-workflow']},
    assay:{1:m=>[S+(m==='quick'?'quick-5-minutes':'overview')],2:[W+'prepare'],3:[R+'params-assay'],4:[C+'correlation'],5:[C+'pca'],6:[W+'blocksize'],7:[R+'params-assay','Compositing (tab 7)'],8:[R+'params-assay','EDA Stats (tab 8)'],9:[W+'topcut'],10:[T,'Litho'],11:[R+'domains'],12:[W+'qaqc'],13:[W+'reporting']},
    resource:{1:m=>[S+(m==='quick'?'quick-5-minutes':'overview')],2:[W+'prepare'],3:[R+'params-resource','Setup (tab 3)'],4:[R+'variography'],5:[W+'blocksize'],6:[R+'estimation'],7:[W+'estimate'],8:[C+'swath'],9:[R+'confidence'],10:[T,'Grade-Tonnage'],11:[T,'3D View'],12:[W+'reporting']}
  };
  function screenHelp(module,n){
    const raw=SCREEN_HELP[module]?.[n];if(!raw)return null;
    const mode=typeof window.OrebitJourney?.mode==='function'?window.OrebitJourney.mode():((window.__OREBIT_RT__&&!window.__OREBIT_RT__.single)||(()=>{try{return localStorage.getItem('orebit.journeyMode.v1')==='detailed';}catch(e){return false;}})()?'detailed':'quick');
    const [route,find]=typeof raw==='function'?raw(mode):raw;
    const t=tr('screenHelp'),a=node('a',t!=='flow.screenHelp'?t:'Help for this screen →','workflow-screen-help');
    a.href='#';a.dataset.docs=route;if(find)a.dataset.docsFind=find;
    a.textContent=tr('headerScreenHelp');a.setAttribute('role','menuitem');
    activeScreenHelp=a;
    const menu=document.getElementById('orebitHelpMenu');
    if(menu){menu.querySelector('.workflow-screen-help')?.remove();menu.prepend(a);}
    return null;
  }
  // Keep the shell's original nodes and listeners when its Project menu rerenders.
  const headerControls=new Map();
  let headerObserver;
  function syncHeader() {
    const header=document.querySelector('header.orebit-header'),help=document.getElementById('orebitHelpMenu'),project=document.getElementById('orebitProfileMenu');
    if(!header||!help||!project)return;
    headerObserver?.disconnect();
    header.classList.add('workflow-header');
    const title=header.querySelector('h1');
    if(title&&!title.querySelector('.workflow-brand-owner'))title.replaceChildren(node('span','Orebit ','workflow-brand-owner'),document.createTextNode(document.querySelector('meta[name="product-stage"]').content));
    const toolbar=header.querySelector('.toolbar'),mode=document.getElementById('journeyMode');
    if(mode&&mode.nextElementSibling!==toolbar)header.insertBefore(mode,toolbar);
    const helpBtn=document.getElementById('orebitHelpBtn'),projectBtn=document.getElementById('orebitProfileBtn'),ai=document.getElementById('orebitAiHeaderBtn');
    for(const [el,key] of [[helpBtn,'headerHelp'],[projectBtn,'headerProject']]){
      if(!el)continue;
      el.setAttribute('aria-label',tr(key));el.title=tr(key);
      el.removeAttribute('data-orebit-i18n-aria');
      let label=el.querySelector('.workflow-header-label');
      if(!label){label=node('span',null,'workflow-header-label');el.querySelector('[data-orebit-i18n]')?.remove();el.append(label);}
      label.textContent=tr(key);
    }
    if(ai){
      ai.querySelector('.orebit-ai-lbl').textContent=tr('headerAi');
      if(!ai.querySelector('svg')){
        const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),path=document.createElementNS(svg.namespaceURI,'path');
        svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');path.setAttribute('d','M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z');svg.append(path);ai.prepend(svg);
      }
      if(ai.nextElementSibling!==helpBtn||helpBtn.nextElementSibling!==projectBtn)toolbar.append(ai,helpBtn,projectBtn);
    }
    header.querySelectorAll('#lang-switch,[data-phase-switch],[data-desktop-cta],#orebitRevision,[data-install-app]').forEach(el=>{headerControls.set(el.id||el.getAttribute('href'),el);el.remove();});
    const install=project.querySelector('[data-install-app]');if(install)headerControls.set('install',install);
    const display=project.querySelector('[data-profile-group="display"]'),group=project.querySelector('[data-profile-group="project"]');
    if(!project.children.length)project.append(node('div',null,'workflow-header-controls'));
    const holding=project.querySelector('.workflow-header-controls');
    if(holding)for(const el of headerControls.values())if(!holding.contains(el))holding.append(el);
    if(display&&group){
      for(const el of headerControls.values()){
        el.removeAttribute('data-orebit-collapse-mobile');
        if(el.id==='orebitRevision'){if(el.parentElement!==group)group.prepend(el);continue;}
        if(el.matches('[data-phase-switch],[data-desktop-cta]'))el.hidden=false;
        el.classList.add('orebit-profile-act');el.setAttribute('role','menuitem');
        if(el.parentElement!==display)display.append(el);
      }
      if(!group.querySelector('[data-workflow-save]')){
        const save=button(tr('headerSave'),'inspect',()=>{projectBtn.click();window.OrebitProject?.save();});
        save.dataset.workflowSave='';save.className='orebit-profile-act';save.setAttribute('role','menuitem');
        group.querySelector('[data-act="open"]').after(save);
      }
      const projAbout=project.querySelector('[data-profile-group="about"]');
      if(projAbout)projAbout.remove();
    }
    if(activeScreenHelp&&!help.contains(activeScreenHelp)){help.querySelector('.workflow-screen-help')?.remove();help.prepend(activeScreenHelp);}
    let tutorial=help.querySelector('[data-workflow-tutorial]');
    if(!tutorial){
      tutorial=node('a',tr('headerTutorial'),'workflow-help-link');
      tutorial.href='https://geosuite.orebit.id/tutorials/';tutorial.target='_blank';tutorial.rel='noopener noreferrer';
      tutorial.setAttribute('role','menuitem');tutorial.dataset.workflowTutorial='';
      const afterScreen=help.querySelector('.workflow-screen-help');
      if(afterScreen)afterScreen.after(tutorial);else help.prepend(tutorial);
    }else tutorial.textContent=tr('headerTutorial');
    const tour=help.querySelector('[data-action="tour"] .label');if(tour)tour.textContent=tr('headerTour');
    let reference=help.querySelector('[data-action="help"],[data-workflow-reference]');
    if(reference?.tagName==='BUTTON'){
      const link=node('a');link.append(...reference.childNodes);reference.replaceWith(link);reference=link;
    }
    if(reference){reference.href='#';reference.setAttribute('role','menuitem');reference.querySelector('.label').textContent=tr('headerReference');reference.dataset.docs='ref/tabs';reference.dataset.workflowReference='';reference.removeAttribute('data-action');}
    let feedback=help.querySelector('[data-workflow-feedback]');
    if(!feedback){
      feedback=node('a',tr('headerFeedback'),'workflow-help-link');
      feedback.href='https://orebit.id/?feedback=1&from=geosuite-help&v='+encodeURIComponent(window.OREBIT_VERSION||'3.3.0')+'#feedback';
      feedback.target='_blank';feedback.rel='noopener noreferrer';
      feedback.setAttribute('role','menuitem');feedback.dataset.workflowFeedback='';
      const tourItem=help.querySelector('[data-action="tour"]');
      if(tourItem)tourItem.after(feedback);else help.append(feedback);
    }else feedback.textContent=tr('headerFeedback');
    const contactEl=help.querySelector('[data-action="contact-us"]');
    const glossaryEl=help.querySelector('[data-action="glossary"]');
    const problem=contactEl?.querySelector('.label');if(problem)problem.textContent=tr('headerProblem');
    help.querySelectorAll('[data-workflow-social],[data-workflow-privacy],[data-action="obh-docs"]').forEach(el=>el.remove());
    let about=help.querySelector('[data-profile-group="about"]');
    if(!about||!about.dataset.workflowCompact){
      about?.remove();
      about=node('section',null,'workflow-help-footer');about.dataset.profileGroup='about';about.dataset.workflowCompact='1';
      about.append(node('span','GeoSuite '+(window.OREBIT_VERSION||''),'workflow-help-ver'));
      for(const [title,href,cls] of [['orebit.id','https://orebit.id',''],['GitHub','https://github.com/ghoziankarami/geosuite',''],[tr('headerSupport'),'https://saweria.co/orebitindonesia','workflow-help-support'],[tr('headerPrivacyShort'),'https://orebit.id/privacy-policy.html','workflow-help-privacy']]){
        const link=node('a',title,cls||null);link.href=href;link.target='_blank';link.rel='noopener noreferrer';link.setAttribute('role','menuitem');about.append(link);
      }
      help.append(about);
    }else{
      const sup=about.querySelector('.workflow-help-support');if(sup)sup.textContent=tr('headerSupport');
      const prv=about.querySelector('.workflow-help-privacy');if(prv)prv.textContent=tr('headerPrivacyShort');
    }
    if(glossaryEl&&glossaryEl.parentElement!==about){glossaryEl.classList.add('workflow-help-contact');about.append(glossaryEl);}
    if(contactEl&&contactEl.parentElement!==about){contactEl.classList.add('workflow-help-contact');about.append(contactEl);}
    document.getElementById('mobileTourBtn')?.remove();
    document.documentElement.style.setProperty('--workflow-header-height',header.getBoundingClientRect().height+'px');
    headerObserver?.observe(header,{childList:true,subtree:true});
    headerObserver?.observe(project,{childList:true,subtree:true});
    headerObserver?.observe(document.body,{childList:true});
  }
  function headerBoot(){
    headerObserver=new MutationObserver(syncHeader);
    headerObserver.observe(document.body,{childList:true,subtree:true});
    window.__i18nPostApplyHooks=window.__i18nPostApplyHooks||[];window.__i18nPostApplyHooks.push(syncHeader);
    window.addEventListener('resize',syncHeader);syncHeader();
    document.addEventListener('click',event=>{
      const target=event.target.closest('#lang-switch,[data-phase-switch],[data-desktop-cta],[data-install-app]');
      if(target?.closest('#orebitProfileMenu.open'))document.getElementById('orebitProfileBtn').click();
      if(event.target.closest('#orebitHelpMenu [data-docs]'))document.getElementById('orebitHelpMenu').__closeMenu();
    },true);
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',headerBoot);else setTimeout(headerBoot,0);
  function markSampleHandoff(){
    const h=window.OrebitHandoff;
    const bound=h&&typeof h.boundFromSample==='function'?h.boundFromSample():null;
    const stored=(function(){try{return sessionStorage.getItem('orebit.sample.handoff')==='1';}catch(e){return false;}})();
    const fromSample=(window.__orebitSampleHandoff!==undefined)?(window.__orebitSampleHandoff||stored):(stored||/sample=1/.test(location.search));
    if(!resource())return;
    document.body.classList.toggle('resource-handoff-sample',!!fromSample);
    const existing=[...document.querySelectorAll('.resource-handoff-notice')];
    const summary=document.getElementById('resultSummary');
    const inResultView=!!(summary&&!summary.hidden&&summary.dataset.view==='result'&&!summary.classList.contains('is-pending'));
    if(!fromSample||inResultView){existing.forEach(n=>n.remove());return;}
    // The built-in sample reaches Resource already checked (0 blocking). The rail
    // renderer marks Add data and Check done; place one notice at the top of the Q3
    // settings summary (or active non-tab1 panel).
    window.__orebitSampleHandoff=true;
    if(window.OrebitJourney&&typeof window.OrebitJourney.render==='function')window.OrebitJourney.render();
    if(summary&&!summary.hidden&&summary.classList.contains('is-pending')){
      existing.filter(n=>!summary.contains(n)).forEach(n=>n.remove());
      if(!summary.querySelector('.resource-handoff-notice')){
        const notice=node('div',window.__t('res.quick.handoff'),'workflow-insight resource-handoff-notice');
        notice.setAttribute('role','status');
        const ess=summary.querySelector('.result-summary-essentials-wrap');
        if(ess)summary.insertBefore(notice,ess);else summary.append(notice);
      }
      return;
    }
    const targets=[document.getElementById('tab1'),document.querySelector('.panel.active')].filter(Boolean);
    targets.forEach(panel=>{
      if(panel.querySelector('.resource-handoff-notice'))return;
      const notice=node('div',window.__t('res.quick.handoff'),'workflow-insight resource-handoff-notice');
      notice.setAttribute('role','status');
      panel.prepend(notice);
    });
  }
  window.__orebitSyncSampleHandoffNotice=markSampleHandoff;
  function queueSampleHandoffMark(){requestAnimationFrame(markSampleHandoff);}
  if(typeof window!=='undefined')window.addEventListener('orebit-handoff-activated',function(){markSampleHandoff();});
  // Set by the showTab wrapper when navigation changes the active step; consumed
  // exactly once at the top of refresh so every return path (including early ones)
  // clears it and an ordinary re-render never scrolls or moves focus.
  let arrivalPending=false;
  function refresh(n=current) {
    const arrival=arrivalPending;arrivalPending=false;
    if(!initialized)return;queueSampleHandoffMark();const focusedBeforeRefresh=document.activeElement;
    restoreActions();stageBar();current=n;navigation(n);if(resource())viewerPanel(n);const panel=document.getElementById('tab'+n);if(!panel)return;
    const source=resource()?DATA:[STATE.collar,STATE.survey,STATE.assay,STATE.geology];
    const changed=resource()?source!==lastSource:!lastSource||source.some((rows,index)=>rows!==lastSource[index]);
    if(changed){lastSource=source;lastMainStage=1;origins.clear();}
    const mainStages=main();if(n!==1&&mainStages.includes(n))lastMainStage=n;
    decorateOptions(panel);
    if(!resource()&&n===7)validation=_p1RunValidationChecks();
    panel.querySelector('.assay-workflow-card')?.remove();
    panel.querySelector('.resource-viewer-bar')?.remove();
    if(!resource()&&({3:'collar',4:'survey',5:'assay',6:'geology'})[n]===window.OrebitCoreRepair?.activeTable()){
      const card=node('section',null,'assay-workflow-card core-correction-guide');const sh=screenHelp('core',n);card.append(node('p',window.__t('core.repair.focused')+' · '+label(n),'workflow-eyebrow'),links(main(),n));if(sh)card.append(sh);panel.prepend(card);return;
    }
    if(n===1){if(window.__resourceQuickReturnIntent?.active&&window.__resourceQuickReturnIntent?.from==='setting')window.__resourceQuickReturnIntent.active=false;const loaded=resource()?!!DATA?.rows?.length:!!STATE.collar.length&&!!STATE.assay.length;const first=!loaded?2:lastMainStage>1?lastMainStage:resource()?3:7;dashboard(panel,facts(n),tr('purpose1'),first,loaded&&lastMainStage>1);markSampleHandoff();if(arrival)arriveAtTop(panel);return;}
    const card=node('section',null,'assay-workflow-card');card.setAttribute('aria-label',tr('guide'));
    let viewerBar=null;
    if(resource()&&n===11){
      viewerBar=node('div',null,'resource-viewer-bar');
      const vTitle=node('span',label(11),'resource-viewer-bar-title');
      const close=button('× '+tr('viewerClose'),'inspect',closeViewer);close.classList.add('resource-viewer-close');
      viewerBar.append(vTitle,close);
    }
    const stages=main(),F=flow(),step=F?.stepOf(n),i=F?F.STEPS.indexOf(step):stages.indexOf(n);
    card.classList.toggle('workflow-optional',i<0);card.append(node('p',i<0?tr('optional'):(resource()?'RESOURCE':assay()?'ASSAY':'CORE')+' · '+tr('step',{n:i+1,total:F?F.STEPS.length:stages.length}),'workflow-eyebrow'),node('h2',label(step?step.panels[0]:n)));
    const purpose=window.__t('flow.purpose'+n),sh=screenHelp(resource()?'resource':'core',n);
    if(purpose!=='flow.purpose'+n)card.append(node('p',purpose,'workflow-purpose'));
    if(!resource()&&!assay()&&n===14)card.append(domainLoop('geom'));
    card.append(links(stages,n));
    if(sh)card.append(sh);
    const subTabs=stepTabs(n);if(subTabs){card.append(subTabs);
      // Narrow screens scroll the strip, not the page, to show the selected tab.
      requestAnimationFrame(()=>{const tab=subTabs.querySelector('[aria-selected="true"]');if(tab&&subTabs.isConnected&&subTabs.scrollWidth>subTabs.clientWidth)subTabs.scrollLeft=Math.max(0,tab.offsetLeft-subTabs.offsetLeft-16);});}
    const summary=node('section',null,'workflow-insight');
    if(!resource()&&n===7){
      summary.classList.add('workflow-validation-summary');
      const heading=node('h3');heading.id='coreValidationSummaryTitle';summary.setAttribute('aria-labelledby',heading.id);
      summary.append(heading,node('p',facts(n)));
      const metrics=node('dl',null,'validation-summary-metrics');
      for(const [key,title] of [['causes','validationBlockingCauses'],['holes','validationAffectedHoles'],['auto','validationAuto']]){
        const group=node('div'),value=node('dd');value.dataset.validationMetric=key;
        group.append(node('dt',tr(title)),value);metrics.append(group);
      }
      summary.append(metrics);updateCoreValidationInsight(summary);
    }else {
      summary.append(node('strong',tr('quickInsight')),node('p',facts(n)));
      if(!resource()&&!assay()&&n===14){summary.setAttribute('role','status');summary.setAttribute('aria-live','polite');}
      // The same Core totals on every stage are noise: show the insight only where it says something new.
      else if(!resource()&&!assay()&&n!==2&&facts(n)===facts(1))summary.hidden=true;
    }
    card.append(summary);
    const actions=node('div',null,'workflow-actions');
    if(n===2){const importFiles=button(tr('import'),'apply',()=>document.getElementById('fileInput').click());importFiles.dataset.stageImport='';actions.append(importFiles);}
    if(!resource()&&!assay()&&n===14){const nextTask=button(window.__t('dom.workflow.nextContacts'),'next',()=>{});nextTask.id='domainWorkflowNext';actions.append(nextTask);}
    const target=next(n);if(target&&!(resource()&&n===3)){const returning=resource()&&n===11&&origins.get('resource:'+n)===target;const onward=button(tr(returning?'return':'next',{stage:label(target)}),'next',()=>continueStage(n,target));onward.dataset.workflowNext='true';onward.disabled=!canContinue(n);actions.append(onward);}
    if(resource()&&[6,7,10,12].includes(n)){
      const rStage=resourcePrereqRemedy(n);
      const repair=button(rStage?tr('gate.fix',{stage:label(rStage)}):'','next',()=>{const s=resourcePrereqRemedy(n);if(s)navigate(s);});
      repair.dataset.workflowRepair='true';repair.hidden=!rStage;actions.prepend(repair);
    }
    if(!resource()&&[10,11].includes(n)&&!_coreAnalysisReady()){
      const surveyIssue=measuredSurveyIssue(),xyzIssue=suppliedXYZIssue();
      const repairLabel=surveyIssue?window.__t('core.repair.importMissing').replace('{table}',window.__t('core.table.survey')):xyzIssue?window.__t('core.repair.fixSuppliedXYZ'):window.__t('core.repair.openFindings');
      const repair=button(repairLabel,'next',()=>{
        const currentSurvey=measuredSurveyIssue(),currentXYZ=suppliedXYZIssue();
        if(currentSurvey){navigate(2);requestAnimationFrame(()=>document.getElementById('fileInput')?.click());return;}
        navigate(7);const results=document.getElementById('coreValidationResults');
        results?.scrollIntoView({block:'start',behavior:'smooth'});
        if(currentXYZ){const issue=results?.querySelector(`[data-repair-issue="${currentXYZ.id}"] [data-repair-row]`);if(issue){issue.click();return;}}
        results?.querySelector('button')?.focus({preventScroll:true});
      });repair.dataset.workflowRepair='true';actions.prepend(repair);
    }
    let validationNextAction=null;
    if(!resource() && n===7 && !ready(n)){
      const results=document.getElementById('coreValidationResults');
      // The bundled sample is incomplete on purpose: its fix is "Repair from bundled original source",
      // not a file import (that sent people back to Import data in a loop).
      const firstRepair=document.getElementById('coreRepairSource')||results?.querySelector('[data-repair-import], [data-repair-row]');
      const repair=button(firstRepair?.textContent?.trim()||window.__t('core.repair.openFindings'),'next',()=>{
        if(firstRepair?.isConnected){firstRepair.click();return;}
        results?.scrollIntoView({block:'start',behavior:'smooth'});
        results?.querySelector('button')?.focus({preventScroll:true});
      });repair.dataset.workflowRepair='true';
      validationNextAction=node('section',null,'workflow-next-action');
      validationNextAction.setAttribute('aria-label',window.__t('core.repair.title'));
      validationNextAction.append(node('h3',window.__t('core.repair.title')),repair);
      const skip=button(window.__t('core.scope.skip'),'inspect',()=>window.OrebitCoreScope.preview(card,target));skip.dataset.coreSkip='';actions.append(skip);
    }
    // Core Domain (14) has no result panel to inspect; the control returns when a stage has a target.
    if(n!==2&&(resource()||assay()||n!==14)){
      const inspect=button(tr('inspect'),'inspect',()=>{
        const id=resource()?({3:'resourceSetupQuickInsight',4:'varPlot',5:blockState.blocks?.length?'blockGridSummary':'blockPreview',6:'estimResults',7:'cvResults',11:'d3Plot'})[n]:({7:'coreValidationResults',10:'desurveyPanel',11:'mergePanel'})[n];
        const result=(id&&document.getElementById(id))||panel.querySelector('.plot-container,.card');
        if(result){let parent=result.parentElement;while(parent&&parent!==panel){if(parent.tagName==='DETAILS')parent.open=true;parent=parent.parentElement;}result.scrollIntoView({block:'start',behavior:'smooth'});result.setAttribute('tabindex','-1');result.focus({preventScroll:true});}
      });
      inspect.dataset.workflowInspect='true';
      if(resource()&&[4,6,7].includes(n))inspect.disabled=!ready(n);
      actions.append(inspect);
    }
    if(!resource()&&n===13&&typeof OrebitHandoff!=='undefined'&&OrebitHandoff.available()){
      const handoff=button(window.__t('handoff.toAssay'),'next',()=>OrebitHandoff.send('Assay',exportMasterCSV));
      handoff.disabled=!STATE.merged?.length||!_coreAnalysisReady();actions.append(handoff);
    }
    if(!resource()&&[2,7].includes(n)&&STATE.usingSample)actions.append(button(window.__t('core.source.download'),'inspect',downloadSampleSources));
    // Practice data for learning Validation: the sample copy with known defects, loaded only on request.
    if(!resource()&&!assay()&&n===7&&STATE.usingSample&&!STATE.samplePractice){const practice=button(window.__t('core.source.practice'),'inspect',()=>{resetToSample({practice:true});toast(window.__t('core.source.practiceLoaded'),'info');navigate(7);});practice.dataset.samplePractice='load';actions.append(practice);}
    if(!resource()&&!assay()&&n===7&&STATE.usingSample&&STATE.samplePractice){const clean=button(window.__t('core.source.clean'),'inspect',()=>{resetToSample({practice:false});navigate(7);});clean.dataset.samplePractice='clear';actions.append(clean);}
    if(panel.querySelector('details[data-workflow-options]'))actions.append(button(tr('options'),'custom',()=>customize(panel)));card.append(actions);
    if(target){const gate=node('p',null,'workflow-gate');gate.setAttribute('role','status');card.append(gate);}
    card.append(related(resource()?'resource':'core',n,navigate));
    if(!resource()&&n===7){
      // Match the guided order: summary, next action, cause groups, location
      // overview. Keep legacy per-hole and QA tables below the map, and retain
      // placeholders so owner rerenders can replace each native result safely.
      if(validationNextAction)card.insertBefore(validationNextAction,actions);
      let validationAnchor=validationNextAction||card.querySelector('.workflow-insight');
      for(const id of ['coreValidationResults','coreValidationRemedies']){
        const element=document.getElementById(id);
        if(element){
          const marker=document.createComment('validation result location');
          element.before(marker);moved.set(id,{element,marker});
          card.insertBefore(element,validationAnchor.nextSibling);validationAnchor=element;
        }
      }
      const map=document.getElementById('linkageMapCard');
      if(map){
        const marker=document.createComment('validation map location');
        map.before(marker);moved.set('linkageMapCard',{element:map,marker});
        card.insertBefore(map,validationAnchor.nextSibling);
      }
    }
    if(!resource()&&window.OrebitCoreScope.record()){const scope=node('section',null,'workflow-insight');scope.dataset.coreAnalysisScope='';scope.append(node('p',window.OrebitCoreScope.describe()),button(window.__t('core.scope.clear'),'inspect',()=>{window.OrebitCoreScope.clear();navigate(7);}));card.append(scope);}
    compact(card);
    const report=panel.querySelector('.report-layout');
    if(report && (!document.documentElement.classList.contains('orebit-embed') || innerWidth < 820)) report.after(card);
    else panel.prepend(card);
    if(viewerBar)panel.prepend(viewerBar);sync();stageBar(resource()?'resource':'core',stages,n,panel,card);
    // Moving an owner's real action also blurs it; retain native focus only
    // when that same control is still visible in the active panel.
    const focusRetained=document.activeElement===document.body&&focusedBeforeRefresh?.isConnected&&
      focusedBeforeRefresh.closest('.panel')===panel&&panel.classList.contains('active')&&
      focusedBeforeRefresh.getClientRects().length;
    if(focusRetained)focusedBeforeRefresh.focus({preventScroll:true});
    // UXR-03 (U-8): only on a real step/result arrival (a showTab/refresh from
    // navigation), never on an ordinary re-render or when focus was just retained.
    if(arrival&&!focusRetained)arriveAtTop(panel);
  }
  // UXR-03 (U-8): a step/result screen opens at the top with focus on its heading.
  // Focus moves only when the user is not already on a real control in this panel
  // (body or a replaced node), so it never steals focus from a pressed button.
  function arriveAtTop(panel){
    if(!panel)return;
    requestAnimationFrame(()=>{
      if(!panel.isConnected||!panel.classList.contains('active'))return;
      const ae=document.activeElement;
      if(window._tourActive||ae?.closest?.('[role="dialog"],[aria-modal="true"],#tourCard,nav.tabs'))return;
      const userOnControl=!!ae&&ae!==document.body&&panel.contains(ae)&&ae.matches('button,input,textarea,select,a[href],summary,[role="button"],[contenteditable=""],[contenteditable="true"]');
      if(userOnControl)return;
      const scroller=panel.closest('.panel-scroll,main,.app-main')||panel;
      if(scroller&&'scrollTop'in scroller)scroller.scrollTop=0;
      window.scrollTo({top:0,left:0});
      // If stage navigation already placed focus on the destination panel itself,
      // keep it there so Tab enters #journeyBar before the stage heading.
      if(ae===panel)return;
      // The screen heading: prefer the panel's own h1; Resource panels use the
      // workflow/dashboard h2 as the visible screen title, so fall back to it.
      const head=[...panel.querySelectorAll('h1')].find(e=>e.getClientRects().length)
        ||[...panel.querySelectorAll('.workflow-dashboard-head h2, #resultSummary h1, #resultSummary h3, .assay-workflow-card h2')].find(e=>e.getClientRects().length);
      if(head){if(!head.hasAttribute('tabindex'))head.setAttribute('tabindex','-1');head.focus({preventScroll:true});}
    });
  }
  // View hierarchy only; scientific state, actions and parameter controls keep their owners.
  function compact(card) {
    if(card.classList.contains('workflow-dashboard'))return;
    card.classList.add('workflow-compact');
  }
  // Shared view-only focus recovery also serves Assay's separate review boot.
  function revealFocusedControl(target) {
    const panel=target?.closest?.('.panel');
    if(!panel||!target.matches('button,input,select,textarea,a[href],[role="button"]')||target.closest('.workflow-stage-bar'))return;
    requestAnimationFrame(()=>{
      if(!target.isConnected||document.activeElement!==target||panel.offsetParent===null)return;
      const rect=target.getBoundingClientRect();
      const covered=[panel.querySelector('.workflow-stage-bar'),document.getElementById('mobileBottomNav')].some(bar=>{
        if(!bar||!bar.offsetHeight)return false;
        const overlay=bar.getBoundingClientRect();
        return rect.right>overlay.left&&rect.left<overlay.right&&rect.bottom>overlay.top&&rect.top<overlay.bottom;
      });
      if(covered)target.scrollIntoView({block:'center',inline:'nearest'});
    });
  }
  document.addEventListener('focusin',ev=>revealFocusedControl(ev.target));
  // Hidden inspection canvases keep their calculated data. Opening a view
  // resizes only its connected plots; it never runs a calculation owner.
  document.addEventListener('toggle',ev=>{
    const details=ev.target;
    if(!details.matches?.('details.workflow-inspection')||!details.open)return;
    requestAnimationFrame(()=>{
      if(!details.isConnected||!details.open||typeof Plotly==='undefined')return;
      details.querySelectorAll('.js-plotly-plot').forEach(plot=>{
        if(!plot.isConnected||!plot.getClientRects().length)return;
        const job=Plotly.Plots.resize(plot);
        if(job?.catch)job.catch(error=>console.warn('Inspection plot resize',error));
      });
    });
  },true);
  function boot() {
    if(assay()||typeof showTab!=='function'||initialized)return;initialized=true;
    const original=window.showTab;window.showTab=function(n){restoreActions();arrivalPending=n!==current;const result=original.apply(this,arguments);refresh(n);return result;};
    window.__i18nBeforeRenderHooks=window.__i18nBeforeRenderHooks||[];
    window.__i18nBeforeRenderHooks.push(()=>{
      if(!resource()||![3,4,5,6,7,10,12].includes(current))return;
      const stage=current,rows=DATA.rows;
      const drafts=Array.from(document.querySelectorAll('#tab'+stage+' input[id],#tab'+stage+' select[id],#tab'+stage+' textarea[id]')).filter(el=>!['file','hidden','button','submit'].includes(el.type)).map(el=>({id:el.id,type:el.type,tag:el.tagName,value:el.value,checked:el.checked}));
      return ()=>{
        if(current!==stage||DATA.rows!==rows)return;
        drafts.forEach(draft=>{const el=document.getElementById(draft.id);if(!el||el.tagName!==draft.tag||(el.tagName==='INPUT'&&el.type!==draft.type))return;if(el.tagName==='SELECT'&&!Array.from(el.options).some(option=>option.value===draft.value))return;el.value=draft.value;el.checked=draft.checked;});
        if(stage===4&&typeof renderVariogramSamplingIssue==='function')renderVariogramSamplingIssue();
        if(stage===5&&typeof updateBlockPreview==='function')updateBlockPreview();
        sync();
      };
    });
    window.__i18nPostApplyHooks=window.__i18nPostApplyHooks||[];window.__i18nPostApplyHooks.push(()=>refresh(current));
    document.addEventListener('click',ev=>{
      if((pending||flow()?.active)&&ev.target.closest('#varComputeBtn,#bmGenBtn,#resourceRunEstimate,#resourceRunCrossval')){ev.preventDefault();ev.stopImmediatePropagation();}
    },true);
    document.addEventListener('input',ev=>{
      if(!resource()||!calculation(current))return;
      failedAttempt=null;
      const id=ev.target.id;
      const inputs={4:/^var(Dir|Lag|N|Tol|MaxH)$/,5:/^bm/,6:/^(sr|s)(Maj|Semi|Min|Az|Dip|MinN|MaxN|Octant|MaxHole|SecondPass|PassFactor|PassMin|DomainBound)$/,7:/^cvLimit$/};
      if(current===4&&inputs[4].test(id)&&typeof clearVariogramSamplingIssue==='function')clearVariogramSamplingIssue();
      // A completed calculation may have replaced the result since the last
      // edit, before sync retires its old marker. Rebase this new edit first.
      if(inputs[current].test(id))dirty.set(current,result(current));
      const status=document.querySelector('#tab'+current+' .workflow-gate');if(status){status.textContent='';delete status.dataset.gate;}
      sync();
    });
    document.addEventListener('change',ev=>{
      if(!ev.target.closest('.panel')||ev.target.closest('.assay-workflow-card'))return;
      // Sampling edits already update the guide through input/sync; rebuilding
      // its native actions on blur would interrupt sequential keyboard focus.
      if(resource()&&current===4&&/^var(Dir|Lag|N|Tol|MaxH)$/.test(ev.target.id)){sync();return;}
      // A press on the guide card blurs the edited field and fires this change
      // between mousedown and mouseup; rebuilding the card now would replace the
      // pressed node and swallow the click. Rebuild once the press ends.
      if(cardPress){refreshAfterPress=true;return;}
      setTimeout(()=>refresh(current),0);
    });
    let cardPress=false,refreshAfterPress=false;
    const endPress=()=>{
      if(!cardPress)return;cardPress=false;
      // Defer past the click that follows pointerup so it lands on the same node.
      if(refreshAfterPress){refreshAfterPress=false;setTimeout(()=>refresh(current),0);}
    };
    // A press whose pointerup never arrived (context menu, focus loss) is closed
    // by the next press: a deferred rebuild carries over to a new card press, or
    // runs now when the new press is elsewhere, so it is never dropped.
    document.addEventListener('pointerdown',ev=>{
      const onCard=ev.button===0&&!!ev.target.closest?.('.assay-workflow-card');
      if(!onCard)endPress();
      cardPress=onCard;
    },true);
    document.addEventListener('pointerup',endPress,true);
    document.addEventListener('pointercancel',endPress,true);
    // Only update view state: no calculations, parameter changes or approval marks.
    setInterval(sync,1000);
    if(new URLSearchParams(window.location.search).get('workflow')==='domain')window.showTab(14);
    else refresh(typeof currentTab==='number'?currentTab:1);
  }
  function inspect(module,stage,origin) {origins.set(module+':'+stage,origin);showTab(stage);}
  window.OrebitScreeningWorkflow={customize,decorateOptions,dashboard,domainLoop,links,related,sidebar,stageBar,mirror,compact,refresh,inspect,screenHelp,arriveAtTop:(id)=>{const p=document.getElementById(id||('tab'+current));if(p)arriveAtTop(p);},reset:()=>{failedAttempt=null;origins.clear();}};
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else setTimeout(boot,0);
})();

/* Concise screens: a long explanation (card description or stage recommendation) moves behind a "?" mark
   beside it, so each screen shows its controls, values and results first. Warnings, blockers, status and
   paragraphs carrying live values stay visible. The mark is a span role=button, like the Domain help marks,
   so it does not join the owner control inventory. */
(function () {
  'use strict';
  var MIN_WORDS = 12;
  function label() { const v = window.__t ? window.__t('help.inlineNote') : ''; return v && v !== 'help.inlineNote' ? v : 'Show explanation'; }
  function candidate(p, hint) {
    // A paragraph another control points to (aria-describedby, label) is that control's own guidance: keep it visible.
    if (p.id && document.querySelector('[aria-describedby~="' + p.id + '"],[aria-labelledby~="' + p.id + '"]')) return false;
    if (p.dataset.copyFold || p.hidden || p.closest('#resultSummary,.result-summary,.core-check-summary,[role=alert],[role=status],.toast,dialog,.modal') || (!hint && p.closest('.hint'))) return false;
    if ((!hint && p.matches('.hint')) || p.matches('.warn,.bad,.good,.result-summary-notice,.workflow-gate,.workflow-insight p,[role]')) return false;
    if (p.querySelector('[id],button,input,select,a,textarea')) return false;
    // Only an introduction directly under its card title (or a card's first paragraph) is an explanation that can wait;
    // a sentence placed among results states their basis and stays visible.
    var prev = p.previousElementSibling;
    if (!p.matches('.workflow-recommendation') && !(prev ? prev.matches('h2,h3,h4,.card-title,.copy-qhelp-mark') : true)) return false;
    var text = (p.textContent || '').trim();
    return text.split(/\s+/).length >= MIN_WORDS;
  }
  function fold(p) {
    p.dataset.copyFold = 'folded';
    var mark = document.createElement('span');
    mark.className = 'copy-qhelp-mark'; mark.textContent = '?'; mark.tabIndex = 0;
    mark.setAttribute('role', 'button'); mark.setAttribute('aria-expanded', 'false'); mark.setAttribute('aria-label', label());
    p.hidden = true; p.classList.add('copy-folded');
    var toggle = function () { p.hidden = !p.hidden; mark.setAttribute('aria-expanded', String(!p.hidden)); };
    mark.addEventListener('click', toggle);
    mark.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); toggle(); } });
    // Beside the folded text, never inside a heading: headings keep their exact names for readers and tests.
    p.before(mark);
  }
  function scan() {
    document.querySelectorAll('.panel .card>p,.panel .workflow-recommendation,.panel .card>.card-sub,.panel .card>.muted').forEach(function (p) { if (candidate(p)) fold(p); });
    // Neutral static hints (no live values, not a warning) of 20 words or more are explanations too.
    document.querySelectorAll('.panel p.hint:not(.warn):not(.bad):not(.good),.panel .card span.hint').forEach(function (p) { if (candidate(p, true) && (p.textContent || '').trim().split(/\s+/).length >= 20) fold(p); });
  }
  var frame = 0;
  function schedule() { if (!frame) frame = requestAnimationFrame(function () { frame = 0; scan(); }); }
  function start() { scan(); new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true }); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
