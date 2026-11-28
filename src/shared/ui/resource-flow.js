/* UX-RES-5: the one Resource orchestrator.
   Guided "Calculate & continue", Quick "Estimate", and "Compute all" all read
   this step map, gate list, and single operation context through run().
   Owners keep their own validation, confirmation, cancellation and numerics;
   nothing here computes, approves or changes a parameter. */
(function () {
  'use strict';
  // Rail: five steps. The first panel is the rail entry; the rest are on-screen tabs.
  const STEPS = [
    {key: 'data', panels: [2, 3]},
    {key: 'continuity', panels: [4]},
    {key: 'support', panels: [5]},
    {key: 'estimate', panels: [6]},
    {key: 'validate', panels: [7, 8, 9, 10, 12]},
  ];
  const VIEWER = 11; // 3D panel: opened from any step, never a rail step.
  const ORDER = STEPS.flatMap(s => s.panels);
  const stepOf = n => STEPS.find(s => s.panels.includes(n)) || null;
  const rows = () => (typeof DATA !== 'undefined' && DATA?.rows) || [];
  const datasetRef = () => (typeof DATA !== 'undefined' ? DATA : null);
  let active = null; // 'guided' | 'quick' | 'all' while a run owns the owners
  let opSeq = 0;
  let paramEpoch = 0;
  let currentOp = null;

  const busy = () => !!(estimState._running || estimState._confirming || crossvalState._running);
  // The single gate list. `at`: the stage being continued from / calculated.
  // `remedy`: the panel that resolves it. Checked in order; first failure wins.
  const GATES = [
    {id: 'busy', at: [4, 5, 6, 7], test: mode => !busy() && (!active || active === mode), remedy: null},
    {id: 'data', at: [2, 3, 4, 5, 6, 7], test: () => rows().length > 0, remedy: 2},
    {id: 'minRows', at: [4], test: () => rows().length >= 30, remedy: 2},
    {id: 'element', at: [3, 4, 5, 6, 7], test: () => !!setupState.element, remedy: 3},
    {id: 'unit', at: [4, 5, 6, 7], test: () => typeof resourceGradeUnitValid === 'function' ? resourceGradeUnitValid() : true, remedy: 3},
    {id: 'invalidModel', at: [4, 6, 7], test: () => !variogramState.model || (typeof resourceModelContractValid === 'function' ? resourceModelContractValid() : true), remedy: 4},
    {id: 'density', at: [4, 5, 6, 7], test: mode => mode !== 'quick' || (typeof resourceDensityValid === 'function' ? resourceDensityValid() : true), remedy: 5},
    {id: 'invalidBlock', at: [4, 5, 6, 7], test: mode => mode !== 'quick' || (typeof resourceBlockInputsValid === 'function' ? resourceBlockInputsValid() : true), remedy: 5},
    {id: 'invalidSearch', at: [4, 5, 6, 7], test: mode => mode !== 'quick' || (typeof resourceSearchContractValid === 'function' ? resourceSearchContractValid() : true), remedy: 6},
    {id: 'model', at: [6, 7], test: () => !!variogramState.model, remedy: 4},
    {id: 'blocks', at: [6], test: () => !!blockState.blocks?.length, remedy: 5},
  ];
  function blocker(stage, mode = 'guided') {
    return GATES.find(g => g.at.includes(stage) && !g.test(mode)) || null;
  }
  function beginOp(mode, extra = {}) {
    if (busy() || (currentOp && !currentOp.settled) || active) return null;
    let resolveAbort = null;
    const abortPromise = new Promise(resolve => { resolveAbort = resolve; });
    const op = {
      id: ++opSeq,
      mode,
      dataset: datasetRef(),
      epoch: paramEpoch,
      cancelled: false,
      invalidated: false,
      settled: false,
      reason: null,
      steps: extra.steps || null,
      abortPromise,
      _resolveAbort: resolveAbort,
    };
    currentOp = op;
    active = mode;
    return op;
  }
  function isOpCurrent(op) {
    return !!op && currentOp === op && !op.cancelled && !op.invalidated && !op.settled &&
      datasetRef() === op.dataset && paramEpoch === op.epoch;
  }
  function abortOp(op, kind, reason) {
    if (!op || op.settled) return;
    if (kind === 'cancel') op.cancelled = true;
    else op.invalidated = true;
    op.reason = reason;
    if (typeof cancelEstimation === 'function' && estimState._running) cancelEstimation();
    op._resolveAbort?.(reason);
  }
  function cancelOp(reason = 'cancelled') {
    abortOp(currentOp, 'cancel', reason);
  }
  function invalidate(reason = 'changed') {
    paramEpoch++;
    abortOp(currentOp, 'invalidate', reason);
  }
  function endOp(op) {
    if (!op || currentOp === op) {
      if (currentOp) {
        currentOp.settled = true;
        currentOp._resolveAbort?.('settled');
      }
      currentOp = null;
      active = null;
    }
  }
  function captureOpToken() {
    return {
      op: currentOp,
      opId: currentOp ? currentOp.id : null,
      epoch: paramEpoch,
      dataset: datasetRef(),
      element: typeof setupState !== 'undefined' ? setupState.element : null,
      domain: typeof setupState !== 'undefined' ? setupState.domain : null,
      gradeUnit: typeof setupState !== 'undefined' ? setupState.gradeUnit : null,
      signature: typeof resourceCalculationSignature === 'function' ? resourceCalculationSignature() : null,
    };
  }
  function isTokenCurrent(token) {
    if (!token) return false;
    if (datasetRef() !== token.dataset || paramEpoch !== token.epoch) return false;
    if (typeof setupState !== 'undefined' &&
        (setupState.element !== token.element || setupState.domain !== token.domain || setupState.gradeUnit !== token.gradeUnit)) return false;
    if (token.op && !isOpCurrent(token.op)) return false;
    if (token.op == null && currentOp != null) return false;
    return true;
  }

  // Result identity per calculation stage; a run advances only on a new result.
  const RESULT = {4: () => variogramState.model, 5: () => blockState.blocks, 6: () => estimState.results, 7: () => crossvalState.metrics};
  const DONE = {4: () => !!variogramState.model, 5: () => !!blockState.blocks?.length, 6: () => !!estimState.done, 7: () => !!crossvalState.metrics};
  const pause = ms => new Promise(r => setTimeout(r, ms));
  const call = name => async () => { if (typeof window[name] === 'function') await window[name](); };
  // Owners per mode. Guided runs the stage owner; Compute-all also renders the
  // diagnostics it has always produced (down-hole nugget, auto-fit, map, scan).
  const OWNERS = {
    guided: {4: [call('computeVariogram')], 5: [call('generateBlocks')], 6: [call('runEstimation')], 7: [call('runCrossVal')]},
    quick: {4: [call('computeVariogram')], 5: [call('generateBlocks')], 6: [call('runEstimation')], 7: [call('runCrossVal')]},
    all: {
      4: [call('computeDownholeVariogram'), call('computeVariogram'), call('autoFitVariogram'),
        async () => { if (typeof computeVariogramMap === 'function') { computeVariogramMap(); await pause(800); } },
        async () => { if (typeof computeDirectionalScan === 'function') { computeDirectionalScan(); await pause(800); } }],
      5: [call('generateBlocks'), () => pause(500)],
      6: [call('runEstimation')],
      7: [call('renderCrossVal'), () => pause(300), call('runCrossVal')],
    },
  };
  async function settle(aborted, onWait, stillValid) {
    let cancelled = false;
    while (busy()) {
      const dead = aborted?.() || (stillValid && !stillValid());
      if (!cancelled && dead && estimState._running && typeof cancelEstimation === 'function') { cancelled = true; cancelEstimation(); }
      if (dead && !estimState._running) break;
      onWait?.();
      await pause(100);
    }
  }
  // Runs one calculation stage. Returns {ok, gate}; gate explains a refusal.
  async function run(stage, {mode = 'guided', op = null, aborted, onWait} = {}) {
    const gate = blocker(stage, mode);
    if (gate) return {ok: false, gate};
    const epochAtStart = paramEpoch, source = rows(), before = RESULT[stage]();
    const stillValid = () => (!op || isOpCurrent(op)) && paramEpoch === epochAtStart && rows() === source && !aborted?.();
    // Quick uses the current applied model. Entry/element/domain owners retire
    // incompatible models; a visit or an unapplied control draft does not.
    if (mode === 'quick' && stage === 4 && DONE[4]() && stillValid()) return {ok: true, reused: true};
    const outer = active; active = mode;
    try {
      for (const owner of OWNERS[mode][stage]) {
        if (!stillValid()) break;
        const p = Promise.resolve().then(owner);
        if (op?.abortPromise) {
          await Promise.race([p, op.abortPromise]);
        } else {
          await p;
        }
        if (!stillValid()) break;
      }
      if (stillValid()) await settle(aborted, onWait, stillValid);
      // Compute-all has always widened an empty cross-validation search once.
      if (mode === 'all' && stage === 7 && stillValid() && crossvalState.results && crossvalState.results.actual.length === 0 && typeof autoFixCrossValRadius === 'function') {
        autoFixCrossValRadius();
        await settle(aborted, onWait, stillValid);
      }
    } finally { if (!op) active = outer; }
    const ok = stillValid() && RESULT[stage]() !== before && DONE[stage]();
    return {ok, gate: ok ? null : {id: 'result', remedy: stage}};
  }
  const reason = gate => window.__t(gate.id === 'minRows' ? 'res.cancelComputePipeline.needLeast30CompositeRows' : 'flow.gate.' + gate.id);
  window.OrebitResourceFlow = {
    STEPS, VIEWER, GATES, blocker, run, reason, stepOf,
    beginOp, endOp, cancelOp, invalidate, isOpCurrent, captureOpToken, isTokenCurrent,
    begin: mode => { active = mode; }, end: () => { endOp(currentOp); active = null; },
    get active() { return active; },
    get epoch() { return paramEpoch; },
    get current() { return currentOp; },
    isEntry: n => STEPS.some(s => s.panels[0] === n),
    order: n => ORDER.indexOf(n) + 1,
  };
})();
