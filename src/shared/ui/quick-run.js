/* UX-QUICK-1 work order 4: carry one quick run across Core -> Assay -> Resource.
   A module that sends the user onward records which module is expected next.
   When that module has activated the handed-over dataset through its normal
   import gate, its registered step runs once. Resource prepares the settings
   review; the user's explicit action calls the existing calculation owner.
   This file computes nothing, approves nothing and changes no parameter. */
(function () {
  'use strict';
  var KEY = 'orebit.quickRun.v1', MAX_AGE_MS = 5 * 60 * 1000;
  var here = (location.pathname.match(/(Core|Assay|Resource)\.html$/) || [])[1] || null;
  var steps = Object.create(null);
  var loadTimer = 0, loadStart = 0, stepTimer = 0, running = false, runGen = 0;
  function read() {
    try {
      var run = JSON.parse(localStorage.getItem(KEY) || 'null');
      return run && typeof run.next === 'string' && Date.now() - run.ts < MAX_AGE_MS ? run : null;
    } catch (e) { return null; }
  }
  function expect(next) {
    try { localStorage.setItem(KEY, JSON.stringify({ next: next, ts: Date.now() })); return true; } catch (e) { return false; }
  }
  function hideLoading() {
    document.documentElement.classList.remove('orebit-quick-passthrough');
    if (loadTimer) { clearInterval(loadTimer); loadTimer = 0; }
    var el = document.getElementById('orebitQuickLoadingOverlay');
    if (el) el.remove();
  }
  function clear() {
    runGen++;
    running = false;
    if (stepTimer) { clearTimeout(stepTimer); stepTimer = 0; }
    hideLoading();
    try { localStorage.removeItem(KEY); } catch (e) { /* nothing stored */ }
  }
  function showLoading(i) {
    var id=document.documentElement.lang==='id',idx=typeof i==='number'?i:(here==='Assay'?1:0),g=s=>document.getElementById(s),el=g('orebitQuickLoadingOverlay');
    var L=id?['Menyiapkan lubang bor','Komposit','Model blok','Estimasi']:['Preparing drillholes','Compositing','Block model','Estimation'];
    if(!el){
      el=document.createElement('div');el.id='orebitQuickLoadingOverlay';el.className='orebit-quick-loading';el.setAttribute('role','status');
      var hd=document.createElement('div'),sp=document.createElement('span'),ttEl=document.createElement('strong'),et=document.createElement('span'),c=document.createElement('button'),stepsUl=document.createElement('ul');
      hd.className='orebit-quick-loading-head';sp.className='orebit-compute-spinner';sp.setAttribute('aria-hidden','true');
      ttEl.id='orebitQuickLoadingTitle';et.id='orebitQuickLoadingElapsed';et.className='orebit-compute-elapsed';et.textContent='0.0s';
      c.type='button';c.id='orebitQuickLoadingCancel';c.className='btn secondary';c.textContent=id?'Batalkan':'Cancel';c.onclick=clear;
      stepsUl.id='orebitQuickLoadingSteps';stepsUl.className='result-summary-steps';
      hd.append(sp,ttEl,et,c);var sub=document.createElement('p');sub.id='orebitQuickLoadingSub';sub.style.cssText='margin:6px 0 4px;font-size:12px;color:var(--fg-mute,#526078)';sub.textContent=id?'Mode Cepat · Core → Assay → Resource — berpindah modul otomatis, mohon jangan tutup tab ini.':'Quick Mode · Core → Assay → Resource — switching modules automatically, please keep this tab open.';el.append(hd,sub,stepsUl);document.body.appendChild(el);loadStart=performance.now();
      loadTimer=setInterval(()=>{var t=g('orebitQuickLoadingElapsed');t&&(t.textContent=((performance.now()-loadStart)/1000).toFixed(1)+'s');},100);
    }
    var tt=g('orebitQuickLoadingTitle'),ul=g('orebitQuickLoadingSteps');tt&&(tt.textContent=L[idx]+'…');
    ul&&(ul.replaceChildren(),L.forEach((s,k)=>{var li=document.createElement('li'),ic=document.createElement('span');li.className=k<idx?'is-done':k===idx?'is-now':'';ic.className='step-ic';ic.textContent=k<idx?'✓':k+1;li.append(ic,s);ul.append(li);}));
  }
  if (here === 'Assay' && /[?&]handoff=1(?:&|$)/.test(location.search) && read()?.next === 'Assay') {
    document.documentElement.classList.add('orebit-quick-passthrough');
    if (document.body) showLoading(1);
    else document.addEventListener('DOMContentLoaded', function () { if (read()?.next === 'Assay') showLoading(1); });
  }
  window.addEventListener('orebit-handoff-activated', function () {
    if (running) return;
    var run = read();
    if (!run || run.next !== here) return;
    var myGen = ++runGen;
    running = true;
    if (stepTimer) { clearTimeout(stepTimer); stepTimer = 0; }
    hideLoading();
    try { localStorage.removeItem(KEY); } catch (e) { /* nothing stored */ }
    var step = steps[here];
    if (step) {
      if (here === 'Assay') showLoading(1);
      stepTimer = setTimeout(function () {
        stepTimer = 0;
        if (myGen !== runGen) return;
        Promise.resolve().then(step).catch(function (error) {
          if (myGen === runGen) clear();
          console.error('Quick run stopped', error);
        }).finally(function () {
          if (myGen === runGen) running = false;
        });
      }, 0);
    } else {
      running = false;
    }
  });
  window.OrebitQuickRun = {
    available: function () { return !(window.__OREBIT_RT__ && !window.__OREBIT_RT__.single) && typeof OrebitHandoff === 'object' && OrebitHandoff.available(); },
    expect: expect, clear: clear, showLoading: showLoading, hideLoading: hideLoading,
    pending: function () { return !!read(); },
    on: function (module, step) { steps[module] = step; }
  };
})();
