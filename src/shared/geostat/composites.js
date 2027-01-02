// Shared compositing engine for Core (regular fixed-length preview from merged
// object rows) and Assay (domain/lithology-breaking, tail-filtered, provenance-
// tracked composites from columnar rows). Inlined into Core.html and Assay.html
// via `@orebit-inline: shared/geostat/composites.js`.
var _compositeCache = null;

function _compCellNumber(v) {
  if (typeof cellNumber === 'function') return cellNumber(v);
  if (v === null || v === undefined) return NaN;
  if (typeof v === 'number') return v;
  const s = String(v).trim();
  return s === '' ? NaN : Number(s);
}

// Pure length-weighted composite for a single [start,end) depth bin from
// Core's merged object rows.
function lengthWeightedComposite(rows, start, end, gradeCols, opts) {
  let totalWeight = 0;
  const gradeSums = {};
  const gradeWeights = {};
  gradeCols.forEach(c => { gradeSums[c] = 0; gradeWeights[c] = 0; });
  let bestLith = null, bestOverlap = 0;
  let midxSum = 0, midySum = 0, midzSum = 0, xyzWeight = 0;
  const mid = (start + end) / 2;
  const hasPosProvider = typeof opts?.positionAt === 'function';
  const suppliedMidOnly = !!opts?.suppliedMidpointOnly;

  rows.forEach(r => {
    const rf = _compCellNumber(r.from_m), rt = _compCellNumber(r.to_m);
    const overlapStart = Math.max(start, rf);
    const overlapEnd = Math.min(end, rt);
    const overlap = overlapEnd - overlapStart;
    if (!(overlap > 0)) return;

    totalWeight += overlap;
    gradeCols.forEach(c => {
      const v = _compCellNumber(r[c]);
      if (isFinite(v)) { gradeSums[c] += v * overlap; gradeWeights[c] += overlap; }
    });

    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      bestLith = r.lithology || null;
    }

    if (!hasPosProvider) {
      const rowMid = (rf + rt) / 2;
      if (suppliedMidOnly && Math.abs(rowMid - mid) >= 1e-9) return;
      const mx = _compCellNumber(r.midx), my = _compCellNumber(r.midy), mz = _compCellNumber(r.midz);
      if (isFinite(mx) && isFinite(my) && isFinite(mz)) {
        midxSum += mx * overlap;
        midySum += my * overlap;
        midzSum += mz * overlap;
        xyzWeight += overlap;
      }
    }
  });

  if (totalWeight <= 0) return null;

  const surveyPos = hasPosProvider ? opts.positionAt(opts.holeId, mid) : null;
  const hasSurveyPos = surveyPos && isFinite(surveyPos.x) && isFinite(surveyPos.y) && isFinite(surveyPos.z);
  const compRow = {
    from_m: start,
    to_m: end,
    midx: hasPosProvider ? (hasSurveyPos ? surveyPos.x : null) : (xyzWeight > 0 ? midxSum / xyzWeight : null),
    midy: hasPosProvider ? (hasSurveyPos ? surveyPos.y : null) : (xyzWeight > 0 ? midySum / xyzWeight : null),
    midz: hasPosProvider ? (hasSurveyPos ? surveyPos.z : null) : (xyzWeight > 0 ? midzSum / xyzWeight : null),
    lithology: bestLith,
  };
  let minRecovery = 1;
  gradeCols.forEach(c => {
    const w = gradeWeights[c];
    compRow[c] = w > 0 ? gradeSums[c] / w : null;
    const rec = totalWeight > 0 ? w / totalWeight : 0;
    if (compRow[c] != null && rec < minRecovery) minRecovery = rec;
  });
  compRow.recovery_pct = Math.round(minRecovery * 1000) / 10;
  return compRow;
}

function computeCoreComposites(rows, compLen, gradeCols, opts) {
  if (!rows || !rows.length) return [];
  const results = [];
  const byHole = Object.create(null);
  rows.forEach(r => {
    if (!r.hole_id) return;
    (byHole[r.hole_id] = byHole[r.hole_id] || []).push(r);
  });

  Object.entries(byHole).forEach(([holeId, holeRows]) => {
    // Pre-parse once per hole without mutating caller rows; keep stable sort order.
    let maxDepth = 0;
    const items = [];
    for (let i = 0; i < holeRows.length; i++) {
      const r = holeRows[i];
      const from = _compCellNumber(r.from_m);
      const to = _compCellNumber(r.to_m);
      if (isFinite(to) && to > maxDepth) maxDepth = to;
      if (isFinite(from) && isFinite(to) && to > from) {
        items.push({ row: r, from, to, origIdx: i });
      }
    }
    if (!(maxDepth > 0) || !items.length) return;
    items.sort((a, b) => (a.from - b.from) || (a.origIdx - b.origIdx));
    const binOpts = opts ? Object.assign({}, opts, { holeId }) : null;

    // Two-pointer sweep: advance incoming cursor by bin end, retire only intervals
    // ending at or before bin start (never drops a long parent when a nested short one ends).
    let cursor = 0;
    const active = [];
    const activeRows = [];
    for (let start = 0; start < maxDepth; start += compLen) {
      const end = Math.min(start + compLen, maxDepth);
      if (end - start < 0.001) continue;
      let w = 0;
      for (let i = 0; i < active.length; i++) {
        if (active[i].to > start) active[w++] = active[i];
      }
      active.length = w;
      while (cursor < items.length && items[cursor].from < end) {
        if (items[cursor].to > start) active.push(items[cursor]);
        cursor++;
      }
      if (!active.length) continue;
      activeRows.length = active.length;
      for (let i = 0; i < active.length; i++) activeRows[i] = active[i].row;
      const compRow = lengthWeightedComposite(activeRows, start, end, gradeCols, binOpts);
      if (!compRow) continue;
      results.push({ hole_id: holeId, ...compRow });
    }
  });

  return results;
}

function computeAssayComposites(cfg) {
  const allRows = cfg.rows || [];
  const hi = cfg.holeIdx, fi = cfg.fromIdx, ti = cfg.toIdx;
  const li = cfg.lithoIdx, di = cfg.domainIdx;
  const densIdx = cfg.densityIdx, sgIdx = cfg.sgIdx;
  const elemCols = cfg.elemCols || [];
  const elemIndices = cfg.elemIndices || [];
  const length = cfg.length === undefined ? 1.0 : cfg.length;
  const minLength = cfg.minLength === undefined ? 0.5 : cfg.minLength;
  const breakAtLitho = !!cfg.breakAtLitho;

  const composites = [];
  const sourceIndexByRow = new WeakMap();
  for (let index = 0; index < allRows.length; index++) sourceIndexByRow.set(allRows[index], index);
  const grouped = cfg.holeGroups || (typeof _assayHoleRows === 'function' ? _assayHoleRows(allRows, hi) : (() => {
    const holes = [], byHole = new Map();
    for (let i = 0; i < allRows.length; i++) {
      const r = allRows[i], k = hi >= 0 ? r[hi] : undefined;
      if (k === k) {
        let bucket = byHole.get(k);
        if (!bucket) { bucket = []; byHole.set(k, bucket); holes.push(k); }
        bucket.push(r);
      } else {
        holes.push(k);
      }
    }
    return { holes, byHole };
  })());
  const holes = grouped.holes;
  let droppedTailLength = 0, gapLength = 0, overlapCount = 0;
  const holesWithComposites = new Set();
  const nElems = elemCols.length;
  const elemSums = new Float64Array(nElems);
  const elemWeights = new Float64Array(nElems);

  for (let hIdx = 0; hIdx < holes.length; hIdx++) {
    const h = holes[hIdx];
    const rawHole = grouped.byHole.get(h) || [];
    const intervals = [];
    for (let k = 0; k < rawHole.length; k++) {
      const r = rawHole[k];
      if (typeof r[fi] === 'number' && typeof r[ti] === 'number') intervals.push(r);
    }
    if (!intervals.length) continue;
    intervals.sort((a, b) => a[fi] - b[fi]);

    let segments;
    const breakAtDomain = di >= 0;
    if ((breakAtLitho && li >= 0) || breakAtDomain) {
      segments = [];
      let segFrom = intervals[0][fi], segTo = intervals[0][ti];
      let segLith = intervals[0][li], segDom = breakAtDomain ? intervals[0][di] : null;
      for (let idx = 1; idx < intervals.length; idx++) {
        const f = intervals[idx][fi], t = intervals[idx][ti];
        const lith = intervals[idx][li];
        const dom = breakAtDomain ? intervals[idx][di] : null;
        const lithChanged = breakAtLitho && li >= 0 && lith !== segLith;
        const domChanged = breakAtDomain && dom !== segDom;
        if (!lithChanged && !domChanged) {
          if (t > segTo) segTo = t;
        } else {
          segments.push({ from: segFrom, to: segTo });
          segFrom = f; segTo = t; segLith = lith; segDom = dom;
        }
      }
      segments.push({ from: segFrom, to: segTo });
    } else {
      segments = [{ from: intervals[0][fi], to: intervals[intervals.length - 1][ti] }];
    }

    let minActive = 0, prevMaxDepth = -Infinity;
    for (let sIdx = 0; sIdx < segments.length; sIdx++) {
      const seg = segments[sIdx];
      if (seg.from < prevMaxDepth) minActive = 0;
      const maxDepth = seg.to;
      prevMaxDepth = maxDepth;
      let cFrom = seg.from;
      while (cFrom < maxDepth) {
        const cTo = Math.min(cFrom + length, maxDepth);
        const cLen = cTo - cFrom;
        while (minActive < intervals.length && intervals[minActive][ti] <= cFrom) minActive++;
        elemSums.fill(0);
        elemWeights.fill(0);
        let densSum = 0, densWeight = 0, sgSum = 0, sgWeight = 0;
        let lithoTally = null, lithoFirstKey = null, lithoFirstVal = 0;
        let domainTally = null, domainFirstKey = null, domainFirstVal = 0;
        let firstParent = null, parentContributions = null;
        let totalWeight = 0, informedWeight = 0;
        for (let j = minActive; j < intervals.length; j++) {
          const r = intervals[j];
          const f = r[fi], t = r[ti];
          if (f >= cTo) break;
          if (t <= cFrom) continue;
          const overlap = Math.min(t, cTo) - Math.max(f, cFrom);
          if (overlap <= 0) continue;
          totalWeight += overlap;
          const sourceIndex = sourceIndexByRow.get(r);
          const parentObservationId = r.parentObservationId || `assay:${sourceIndex}:${r[hi]}:${f}:${t}`;
          let contribution;
          if (firstParent === null) {
            firstParent = { parentObservationId, supportLength: 0, elements: {} };
            contribution = firstParent;
          } else if (!parentContributions && firstParent.parentObservationId === parentObservationId) {
            contribution = firstParent;
          } else {
            if (!parentContributions) {
              parentContributions = new Map();
              parentContributions.set(firstParent.parentObservationId, firstParent);
            }
            contribution = parentContributions.get(parentObservationId);
            if (!contribution) {
              contribution = { parentObservationId, supportLength: 0, elements: {} };
              parentContributions.set(parentObservationId, contribution);
            }
          }
          contribution.supportLength += overlap;
          let assayed = false;
          for (let ei = 0; ei < nElems; ei++) {
            const v = r[elemIndices[ei]];
            if (typeof v === 'number') {
              elemSums[ei] += v * overlap;
              elemWeights[ei] += overlap;
              const e = elemCols[ei];
              let ce = contribution.elements[e];
              if (!ce) { ce = { supportLength: 0, weightedValue: 0 }; contribution.elements[e] = ce; }
              ce.supportLength += overlap;
              ce.weightedValue += v * overlap;
              assayed = true;
            }
          }
          if (assayed) informedWeight += overlap;
          if (densIdx >= 0) {
            const dv = r[densIdx];
            if (typeof dv === 'number') { densSum += dv * overlap; densWeight += overlap; }
          }
          if (sgIdx >= 0 && typeof r[sgIdx] === 'number') { sgSum += r[sgIdx] * overlap; sgWeight += overlap; }
          if (li >= 0 && r[li]) {
            const lk = String(r[li]);
            if (lithoFirstKey === null) { lithoFirstKey = lk; lithoFirstVal = overlap; }
            else if (!lithoTally && lithoFirstKey === lk) { lithoFirstVal += overlap; }
            else {
              if (!lithoTally) { lithoTally = Object.create(null); lithoTally[lithoFirstKey] = lithoFirstVal; }
              lithoTally[lk] = (lithoTally[lk] || 0) + overlap;
            }
          }
          if (di >= 0 && r[di] != null && r[di] !== '') {
            const dk = String(r[di]);
            if (domainFirstKey === null) { domainFirstKey = dk; domainFirstVal = overlap; }
            else if (!domainTally && domainFirstKey === dk) { domainFirstVal += overlap; }
            else {
              if (!domainTally) { domainTally = Object.create(null); domainTally[domainFirstKey] = domainFirstVal; }
              domainTally[dk] = (domainTally[dk] || 0) + overlap;
            }
          }
        }
        if (cLen < minLength) {
          droppedTailLength += informedWeight;
          cFrom = cTo;
          continue;
        }
        if (totalWeight > 0) {
          const dominantLitho = (lithoTally
            ? Object.keys(lithoTally).sort((a, b) => lithoTally[b] - lithoTally[a])[0]
            : lithoFirstKey) || null;
          const dominantDomain = (domainTally
            ? Object.keys(domainTally).sort((a, b) => domainTally[b] - domainTally[a])[0]
            : domainFirstKey) || null;
          const overlap = totalWeight > cLen + 1e-6;
          if (overlap) overlapCount++;
          const elemSupport = {};
          for (let ei = 0; ei < nElems; ei++) {
            if (elemWeights[ei]) elemSupport[elemCols[ei]] = elemWeights[ei];
          }
          const comp = {
            hole_id: h, comp_from: +cFrom.toFixed(3), comp_to: +cTo.toFixed(3), comp_length: +cLen.toFixed(3),
            litho_dominant: dominantLitho, domain_dominant: dominantDomain,
            informed_length: +informedWeight.toFixed(3), coverage: +(informedWeight / cLen).toFixed(3), overlap,
          };
          comp._elementSupport = elemSupport;
          const formatParent = parent => {
            const supportLength = +parent.supportLength.toFixed(6);
            const elemsOut = {};
            const elemKeys = Object.keys(parent.elements);
            for (let ek = 0; ek < elemKeys.length; ek++) {
              const name = elemKeys[ek], val = parent.elements[name];
              elemsOut[name] = {
                supportLength: +val.supportLength.toFixed(6),
                weightedValue: +val.weightedValue.toFixed(10),
                mean: val.supportLength ? +(val.weightedValue / val.supportLength).toFixed(10) : null,
              };
            }
            return { parentObservationId: parent.parentObservationId, supportLength, elements: elemsOut };
          };
          const contributions = [];
          const contribIds = [];
          let parentSupportSum = 0;
          if (parentContributions) {
            for (const parent of parentContributions.values()) {
              const fp = formatParent(parent);
              parentSupportSum += fp.supportLength;
              contribIds.push(fp.parentObservationId);
              contributions.push(fp);
            }
          } else if (firstParent) {
            const fp = formatParent(firstParent);
            parentSupportSum = fp.supportLength;
            contribIds.push(fp.parentObservationId);
            contributions.push(fp);
          }
          comp.parent_support_m = +parentSupportSum.toFixed(6);
          comp.parent_observation_ids = JSON.stringify(contribIds);
          comp.parent_contributions = JSON.stringify(contributions);
          for (let ei = 0; ei < nElems; ei++) {
            const w = elemWeights[ei];
            comp[elemCols[ei] + '_comp'] = w ? +(elemSums[ei] / w).toFixed(4) : null;
          }
          if (densIdx >= 0) comp.density_comp = densWeight ? +(densSum / densWeight).toFixed(4) : null;
          if (sgIdx >= 0) comp.specific_gravity_comp = sgWeight ? +(sgSum / sgWeight).toFixed(4) : null;
          composites.push(comp);
          holesWithComposites.add(h);
        } else {
          gapLength += cLen;
        }
        cFrom = cTo;
      }
    }
  }
  const droppedHoles = holes.filter(h => !holesWithComposites.has(h));
  return {
    length, minLength, breakAtLitho: !!(breakAtLitho && li >= 0), composites,
    droppedTailLength: +droppedTailLength.toFixed(3),
    gapLength: +gapLength.toFixed(3),
    overlapCount,
    droppedHoles,
  };
}

// Cut each interval at the measured solid boundary. Every part keeps its parent assay's grade and ID.
// Only support inside exactly one accepted solid gets a domain; the rest stays Unassigned, not waste.
function splitRowsAtDomainBoundary(rows, spans, hi, fi, ti, di) {
  return rows.flatMap((row, index) => spans[index].map(span => {
    const part = row.slice();
    part[fi] = span.entryMD; part[ti] = span.exitMD;
    part[di] = span.state === 'inside' && span.geologicalDomainId ? span.geologicalDomainId : 'Unassigned';
    part.parentObservationId = `assay:${index}:${String(row[hi] ?? '')}:${String(row[fi] ?? '')}:${String(row[ti] ?? '')}`;
    return part;
  }));
}

// Single shared computeComposites() owner for Core and Assay.
// Accepts either an explicit config object ({ mode: 'core'|'assay', ... }) or
// each phase's existing positional signature:
//   Core:  computeComposites(compLen, selectedGradeCols)
//   Assay: computeComposites(length = 1.0, minLength = 0.5, breakAtLitho = false, cacheResult = true)
// domainSpans (Assay only): measured solid membership per DATA row. It replaces the domain column.
function computeComposites(lengthOrConfig, minLengthOrCols, breakAtLitho, cacheResult, domainSpans) {
  if (lengthOrConfig && typeof lengthOrConfig === 'object') {
    if (lengthOrConfig.mode === 'core') {
      return computeCoreComposites(lengthOrConfig.rows, lengthOrConfig.length, lengthOrConfig.gradeCols, lengthOrConfig.positionAt ? { positionAt: lengthOrConfig.positionAt } : null);
    }
    const result = computeAssayComposites(lengthOrConfig);
    if (lengthOrConfig.cacheResult) _compositeCache = result;
    return result;
  }
  const isCore = typeof STATE !== 'undefined' && STATE && (
    typeof DATA === 'undefined' ||
    (typeof window !== 'undefined' && /^core-/.test(window.OREBIT_BUILD_ID || ''))
  );
  if (isCore) {
    if (!STATE.merged) computeMerge();
    if (!STATE.merged || !STATE.merged.length) return [];
    const gradeCols = minLengthOrCols || getActualGradeColumns();
    const useSupplied = typeof window !== 'undefined' && !!window._coreUseProvidedXYZ;
    if (!useSupplied && !STATE.desurvey && typeof computeDesurvey === 'function') computeDesurvey();
    return computeCoreComposites(STATE.merged, lengthOrConfig, gradeCols, {
      positionAt: useSupplied ? null : (typeof getXYZAtDepth === 'function' ? (hid, md) => getXYZAtDepth(hid, md) : null),
      suppliedMidpointOnly: useSupplied,
    });
  }
  if (typeof DATA === 'undefined' || !DATA) return null;
  const length = lengthOrConfig === undefined ? 1.0 : lengthOrConfig;
  const minLength = minLengthOrCols === undefined ? 0.5 : minLengthOrCols;
  const doBreakLitho = breakAtLitho === undefined ? false : breakAtLitho;
  const doCache = cacheResult === undefined ? true : cacheResult;
  const elemCols = availableElements();
  const result = computeAssayComposites({
    rows: domainSpans ? splitRowsAtDomainBoundary(DATA.rows, domainSpans, colIdx('hole_id'), colIdx('from_m'), colIdx('to_m'), (DATA.cols || DATA.columns).length) : DATA.rows,
    holeIdx: colIdx('hole_id'),
    fromIdx: colIdx('from_m'),
    toIdx: colIdx('to_m'),
    lithoIdx: colIdx('lithology'),
    domainIdx: domainSpans ? (DATA.cols || DATA.columns).length : colIdx('domain'),
    densityIdx: colIdx('density'),
    sgIdx: colIdx('specific_gravity'),
    elemCols,
    elemIndices: elemCols.map(e => colIdx(e)),
    length,
    minLength,
    breakAtLitho: doBreakLitho,
  });
  if (doCache) _compositeCache = result;
  return result;
}
