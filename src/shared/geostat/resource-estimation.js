// Isolated pure geostatistics engine: typed arrays / plain objects in,
// plain objects out. No UI, no rendering, no global state.
// Shared owner for estimation, diagnostics and cross-validation. Independent
// known-answer tests exercise this shipped engine rather than legacy copies.
function __orebitGeostatFactory(root) {
function variogramModelEval(h, model) {
 // Backward-compatible: works for legacy single-structure model AND nested {struct1, struct2}.
 // For nested, h is treated as distance along the MAJOR axis (rangeMaj).
 const { nugget } = model;
 if (h <= 0) return 0;
 if (model.struct1) {
 let g = nugget;
 const s1 = model.struct1;
 g += s1.psill * gammaUnitOfStruct(h / Math.max(0.001, s1.rangeMaj), s1.type);
 if (model.struct2) {
 const s2 = model.struct2;
 g += s2.psill * gammaUnitOfStruct(h / Math.max(0.001, s2.rangeMaj), s2.type);
 }
 return g;
 }
 // legacy single-structure
 const { type, sill, range } = model;
 const partialSill = sill - nugget;
 switch (type) {
 case 'spherical':
 if (h >= range) return sill;
 return nugget + partialSill * (1.5 * (h / range) - 0.5 * Math.pow(h / range, 3));
 case 'exponential':
 return nugget + partialSill * (1 - Math.exp(-3 * h / range));
 case 'gaussian':
 return nugget + partialSill * (1 - Math.exp(-3 * Math.pow(h / range, 2)));
 default:
 return nugget;
 }
}

function gammaAniso(dx, dy, dz, model, anis) {
 // Nested model with explicit per-structure anisotropic ranges (Rossi & Deutsch 2014).
 // Uses model.azDeg if present, else falls back to anis.azDeg (search ellipsoid heading).
  if (model.struct1) {
 const azDeg = (model.azDeg!== undefined? model.azDeg : anis.azDeg) || 0;
 const rakeDeg = (model.rakeDeg!== undefined? model.rakeDeg : anis.rakeDeg) || 0;
 const r = rotateAniso(dx, dy, dz, azDeg, anis.dipDeg || 0, rakeDeg);
 const s1 = model.struct1;
 const h1 = Math.sqrt(
 (r.maj / Math.max(0.001, s1.rangeMaj)) ** 2 +
 (r.semi / Math.max(0.001, s1.rangeMin)) ** 2 +
 (r.min / Math.max(0.001, s1.rangeVert)) ** 2
);
 let g = model.nugget + s1.psill * gammaUnit(h1, s1.type);
 if (model.struct2) {
 const s2 = model.struct2;
 const h2 = Math.sqrt(
 (r.maj / Math.max(0.001, s2.rangeMaj)) ** 2 +
 (r.semi / Math.max(0.001, s2.rangeMin)) ** 2 +
 (r.min / Math.max(0.001, s2.rangeVert)) ** 2
);
 g += s2.psill * gammaUnit(h2, s2.type);
 }
 return g;
 }
 // Newly fitted/manual scalar models have one physical, isotropic range.
 // Search changes neighbor selection, never the fitted covariance function.
 // Historical sessions remain explicitly reproducible until the user refits.
 if (model.covarianceMode === 'model-range') {
   return variogramModelEval(Math.hypot(dx,dy,dz),model);
 }
 // Legacy single-structure compatibility: anisotropy borrowed from search.
 const r = rotateAniso(dx, dy, dz, anis.azDeg, anis.dipDeg, anis.rakeDeg || 0);
 const h = Math.sqrt((r.maj / anis.rMaj) ** 2 + (r.semi / anis.rSemi) ** 2 + (r.min / anis.rMin) ** 2);
 return model.nugget + (model.sill - model.nugget) * gammaUnit(h, model.type);
}

function ellipsoidDist(dx, dy, dz, anis) {
 const r = rotateAniso(dx, dy, dz, anis.azDeg, anis.dipDeg, anis.rakeDeg || 0);
 return Math.sqrt((r.maj / anis.rMaj) ** 2 + (r.semi / anis.rSemi) ** 2 + (r.min / anis.rMin) ** 2);
}

function neighborsAround(idx, x, y, z, samples, search) {
  // bbox = max search radii in each axis (worst case = rMaj along any direction)
  const maxR = Math.max(search.rMaj, search.rSemi, search.rMin);
  const cs = idx.cellSize;
  const ncx = Math.floor(x / cs), ncy = Math.floor(y / cs), ncz = Math.floor(z / cs);
  const span = Math.ceil(maxR / cs);
  const maxN = search.maxNeighbors;
  // Apply a drillhole cap BEFORE the global top-k cut. Filtering an already
  // truncated list loses valid candidates from more distant drillholes.
  const holeCap = Math.max(0, Math.floor(search.maxPerHole || 0));
  const cappedCandidates = holeCap ? [] : null;

  // Sprint C: Octant search — divide search ellipsoid into 8 octants
  // (4 horizontal quadrants × 2 vertical halves) and limit per-octant
  // contributions to ensure spatially balanced neighbor selection.
  // This prevents grade bias from clustered sampling in one direction.
  const useOctant = search.useOctant === true;
  const perOctantMax = useOctant ? Math.max(2, Math.ceil(maxN / 2)) : maxN;

  // Insertion-sorted top-k buffer of length maxN+1 (drop tail when full).
  const topIdx = new Int32Array(maxN + 1);
  const topNd = new Float64Array(maxN + 1);
  const topEu = new Float64Array(maxN + 1);
  let cnt = 0;

  // Octant buffers: 8 octants, each holding up to perOctantMax candidates
  // Octant index = (dx>=0 ? 1:0) | (dy>=0 ? 2:0) | (dz>=0 ? 4:0)
  let octIdx, octNd, octEu, octCnt;
  if (useOctant) {
    octIdx = Array.from({length: 8}, () => new Int32Array(perOctantMax));
    octNd  = Array.from({length: 8}, () => new Float64Array(perOctantMax));
    octEu  = Array.from({length: 8}, () => new Float64Array(perOctantMax));
    octCnt = new Int32Array(8);
  }

  const grid = idx.grid;
  // Hash collisions put several cells in one candidate bucket. Read each
  // bucket once; the exact distance check below still filters its samples.
  const visitedBuckets = new Set();
  for (let dx = -span; dx <= span; dx++) {
    for (let dy = -span; dy <= span; dy++) {
      for (let dz = -span; dz <= span; dz++) {
        const k = _cellHash(ncx + dx, ncy + dy, ncz + dz);
        const list = grid.get(k);
        if (!list) continue;
        if (visitedBuckets.has(k)) continue;
        visitedBuckets.add(k);
        for (let li = 0; li < list.length; li++) {
          const si = list[li];
          // LOO / shared-parent holdout targets do not consume a drillhole quota or a top-k slot.
          if (si === search.excludeIndex || (search.excludeIndices && search.excludeIndices.has(si))) continue;
          const s = samples[si];
          const ddx = s.x - x, ddy = s.y - y, ddz = s.z - z;
          const ndist = ellipsoidDist(ddx, ddy, ddz, search);
          if (ndist > 1.0) continue;
          const eu = Math.sqrt(ddx * ddx + ddy * ddy + ddz * ddz);

          if (cappedCandidates) {
            cappedCandidates.push({idx: si, ndist, eu, oct: (ddx >= 0 ? 1 : 0) | (ddy >= 0 ? 2 : 0) | (ddz >= 0 ? 4 : 0)});
            continue;
          }

          if (useOctant) {
            // Determine octant from the un-rotated spatial relationship
            const oct = (ddx >= 0 ? 1 : 0) | (ddy >= 0 ? 2 : 0) | (ddz >= 0 ? 4 : 0);
            const oc = octCnt[oct];
            if (oc < perOctantMax) {
              // Insert into octant buffer (insertion sort by ndist)
              let pos = oc;
              while (pos > 0 && octNd[oct][pos - 1] > ndist) {
                octNd[oct][pos] = octNd[oct][pos - 1];
                octIdx[oct][pos] = octIdx[oct][pos - 1];
                octEu[oct][pos] = octEu[oct][pos - 1];
                pos--;
              }
              octNd[oct][pos] = ndist;
              octIdx[oct][pos] = si;
              octEu[oct][pos] = eu;
              octCnt[oct]++;
            } else if (ndist < octNd[oct][perOctantMax - 1]) {
              // Better than worst in this octant — insert and drop tail
              let pos = perOctantMax - 1;
              while (pos > 0 && octNd[oct][pos - 1] > ndist) {
                octNd[oct][pos] = octNd[oct][pos - 1];
                octIdx[oct][pos] = octIdx[oct][pos - 1];
                octEu[oct][pos] = octEu[oct][pos - 1];
                pos--;
              }
              octNd[oct][pos] = ndist;
              octIdx[oct][pos] = si;
              octEu[oct][pos] = eu;
            }
          } else {
            // Standard non-octant: global top-k
            if (cnt === maxN && ndist >= topNd[maxN - 1]) continue;
            let pos = cnt < maxN ? cnt : maxN - 1;
            while (pos > 0 && topNd[pos - 1] > ndist) {
              topNd[pos] = topNd[pos - 1];
              topIdx[pos] = topIdx[pos - 1];
              topEu[pos] = topEu[pos - 1];
              pos--;
            }
            topNd[pos] = ndist;
            topIdx[pos] = si;
            topEu[pos] = eu;
            if (cnt < maxN) cnt++;
          }
        }
      }
    }
  }

  if (cappedCandidates) {
    cappedCandidates.sort((a,b) => a.ndist - b.ndist || a.idx - b.idx);
    const holes = new Map(), octants = new Int32Array(8), selected = [];
    for (const candidate of cappedCandidates) {
      const id = samples[candidate.idx].rid;
      // Unknown drillhole IDs must not all collapse into one fictional hole.
      const key = id == null || id === '' ? Symbol() : String(id);
      if ((holes.get(key) || 0) >= holeCap || (useOctant && octants[candidate.oct] >= perOctantMax)) continue;
      holes.set(key, (holes.get(key) || 0) + 1);
      octants[candidate.oct]++;
      selected.push({idx: candidate.idx, ndist: candidate.ndist, eu: candidate.eu});
      if (selected.length === maxN) break;
    }
    return selected;
  }

  if (useOctant) {
    // Merge octant buffers into global top-k by ndist
    for (let o = 0; o < 8; o++) {
      for (let j = 0; j < octCnt[o]; j++) {
        const nd = octNd[o][j];
        if (cnt === maxN && nd >= topNd[maxN - 1]) continue;
        let pos = cnt < maxN ? cnt : maxN - 1;
        while (pos > 0 && topNd[pos - 1] > nd) {
          topNd[pos] = topNd[pos - 1];
          topIdx[pos] = topIdx[pos - 1];
          topEu[pos] = topEu[pos - 1];
          pos--;
        }
        topNd[pos] = nd;
        topIdx[pos] = octIdx[o][j];
        topEu[pos] = octEu[o][j];
        if (cnt < maxN) cnt++;
      }
    }
  }

  const out = new Array(cnt);
  for (let i = 0; i < cnt; i++) out[i] = { idx: topIdx[i], ndist: topNd[i], eu: topEu[i] };
  return out;
}

function ordinaryKriging(neighbors, x, y, z, samples, model, anis, buffers) {
 const n = neighbors.length;
 if (n === 0) return null;
 const dim = n + 1;
 // Either reuse caller-provided buffers or allocate ad-hoc.
 let Abuf, xBuf, bRhs;
 if (buffers) {
 Abuf = buffers.A; xBuf = buffers.x; bRhs = buffers.b;
 } else {
 Abuf = new Float64Array(dim * (dim + 1));
 xBuf = new Float64Array(dim);
 bRhs = new Float64Array(dim);
 }
 const stride = dim + 1;
 for (let i = 0; i < n; i++) {
 const si = samples[neighbors[i].idx];
 for (let j = i + 1; j < n; j++) {
 const sj = samples[neighbors[j].idx];
 if (si.x === sj.x && si.y === sj.y && si.z === sj.z) return null;
 }
 }
 // Fill A row-major: A[i][j], plus augmented column [i][dim]=b[i].
 for (let i = 0; i < n; i++) {
 const si = samples[neighbors[i].idx];
 Abuf[i * stride + i] = 1e-9; // ε on diagonal for numeric stability (pivot guard)
 Abuf[i * stride + n] = 1; // last column (Lagrange)
 for (let j = i + 1; j < n; j++) {
 const sj = samples[neighbors[j].idx];
 const g = gammaAniso(si.x - sj.x, si.y - sj.y, si.z - sj.z, model, anis);
 Abuf[i * stride + j] = g;
 Abuf[j * stride + i] = g;
 }
 const bg = gammaAniso(si.x - x, si.y - y, si.z - z, model, anis);
 bRhs[i] = bg;
 Abuf[i * stride + dim] = bg; // augmented RHS
 }
 // last row: ones, last cell = 0, rhs = 1
 for (let j = 0; j < n; j++) Abuf[n * stride + j] = 1;
 Abuf[n * stride + n] = 0;
 bRhs[n] = 1;
 Abuf[n * stride + dim] = 1;
 if (!solveLinearFlat(Abuf, dim, xBuf)) return null;
 // Estimate + variance
 let est = 0;
 for (let i = 0; i < n; i++) est += xBuf[i] * samples[neighbors[i].idx].v;
 let variance = xBuf[n]; // Lagrange multiplier
 for (let i = 0; i < n; i++) variance += xBuf[i] * bRhs[i];
 // Caller can read weights from xBuf[0..n-1] if reused; we copy small slice to avoid surprises.
 const weights = new Array(n);
 for (let i = 0; i < n; i++) weights[i] = xBuf[i];
 // Kriging weights can be negative (Sinclair & Blackwell 2002 §8.4), which on
 // grade data occasionally produces a negative estimate even though every
 // input sample is non-negative -- typically an under-fit variogram model or
 // a search radius reaching well past the variogram range. Grades cannot be
 // negative -- negative grade codes are resolved on import for the same
 // reason (shared/io/grades.js) -- so clamp here, at the single choke point all three callers
 // (main estimation, sensitivity analysis, cross-validation) already share.
 const clamped = est < 0;
 return { value: clamped ? 0 : est, variance: Math.max(0, variance), weights, clamped };
}

function nearestNeighbor(neighbors, samples) {
 if (neighbors.length === 0) return null;
 // Equal-spacing composites can differ by floating-point roundoff after
 // desurvey. Resolve indistinguishable normalized distances by source index;
 // do not let coordinate roundoff pick a different grade. Search selection and
 // IDW/kriging weights are unchanged. Legacy callers without ndist keep order.
 const first = neighbors[0];
 let selected = first;
 if (Number.isFinite(first.ndist)) {
  for (const candidate of neighbors) {
   if (Number.isFinite(candidate.ndist) && Math.abs(candidate.ndist-first.ndist)<=1e-10 && candidate.idx<selected.idx) selected=candidate;
  }
 }
 return samples[selected.idx].v;
}

// Enumerate only cells within a 3D distance of samples. Walking a deposit's
// entire bounding box can exceed memory limits even when its actual informed
// volume is small. Keep the original lattice/origin and deduplicate overlaps.
function sparseEnvelopeBlocks(samples, origin, size, dims, radius, limit, opts) {
 if (![origin,size,dims].every(v=>Array.isArray(v)&&v.length===3) ||
     !Number.isSafeInteger(limit) || limit<1 || !Number.isFinite(radius) || radius <= 0 || !size.every(v => Number.isFinite(v) && v > 0) ||
     !origin.every(Number.isFinite) || !dims.every(v => Number.isSafeInteger(v) && v > 0)) throw new Error('Invalid 3D envelope geometry');
 const total = dims[0] * dims[1] * dims[2];
 if (!Number.isSafeInteger(total)) throw new Error('Grid lattice exceeds safe indexing limits');
 const cells = new Set();
 let visits = 0;
 const maxVisits = 50_000_000, r2 = radius * radius;
 if (opts && opts.clampZ) {
  const bestD2 = new Map(), bestRid = new Map(), zBounds = new Map();
  const hKey = (s, i) => (s.rid != null && s.rid !== '') ? String(s.rid) : ('#' + i);
  for (let i = 0; i < samples.length; i++) {
   const s = samples[i];
   if (![s.x,s.y,s.z].every(Number.isFinite)) throw new Error('Sample XYZ must be finite');
   const lx = Math.max(0, Math.ceil((s.x - radius - origin[0]) / size[0] - 0.5));
   const hx = Math.min(dims[0]-1, Math.floor((s.x + radius - origin[0]) / size[0] - 0.5));
   const ly = Math.max(0, Math.ceil((s.y - radius - origin[1]) / size[1] - 0.5));
   const hy = Math.min(dims[1]-1, Math.floor((s.y + radius - origin[1]) / size[1] - 0.5));
   visits += Math.max(0, hx - lx + 1) * Math.max(0, hy - ly + 1);
   if (visits > maxVisits) throw new Error('3D envelope is too costly; reduce radius or increase block size');
   const hk = hKey(s, i);
   for (let iy = ly; iy <= hy; iy++) {
    const dy = origin[1] + (iy + 0.5) * size[1] - s.y, dy2 = dy * dy;
    for (let ix = lx; ix <= hx; ix++) {
     const dx = origin[0] + (ix + 0.5) * size[0] - s.x, d2 = dx * dx + dy2;
     if (d2 > r2) continue;
     const ck = ix + iy * dims[0], cur = bestD2.get(ck);
     if (cur === undefined || d2 < cur - 1e-12 || (Math.abs(d2 - cur) <= 1e-12 && hk < bestRid.get(ck))) {
      bestD2.set(ck, d2); bestRid.set(ck, hk);
     }
    }
   }
  }
  for (let i = 0; i < samples.length; i++) {
   const s = samples[i], hk = hKey(s, i);
   const zb = Number.isFinite(s.zBot) ? s.zBot : s.z, zt = Number.isFinite(s.zTop) ? s.zTop : s.z;
   const lx = Math.max(0, Math.ceil((s.x - radius - origin[0]) / size[0] - 0.5));
   const hx = Math.min(dims[0]-1, Math.floor((s.x + radius - origin[0]) / size[0] - 0.5));
   const ly = Math.max(0, Math.ceil((s.y - radius - origin[1]) / size[1] - 0.5));
   const hy = Math.min(dims[1]-1, Math.floor((s.y + radius - origin[1]) / size[1] - 0.5));
   for (let iy = ly; iy <= hy; iy++) {
    const dy = origin[1] + (iy + 0.5) * size[1] - s.y, dy2 = dy * dy;
    for (let ix = lx; ix <= hx; ix++) {
     const dx = origin[0] + (ix + 0.5) * size[0] - s.x;
     if (dx * dx + dy2 > r2) continue;
     const ck = ix + iy * dims[0];
     if (bestRid.get(ck) !== hk) continue;
     const b = zBounds.get(ck);
     if (!b) zBounds.set(ck, [zb, zt]);
     else { if (zb < b[0]) b[0] = zb; if (zt > b[1]) b[1] = zt; }
    }
   }
  }
  const nxy = dims[0] * dims[1], bz = size[2], hz = bz * 0.5;
  for (const [ck, b] of zBounds.entries()) {
   const zb = b[0], zt = b[1], thin = (zt - zb) < bz - 1e-9, zm = (zb + zt) * 0.5;
   const iz0 = Math.max(0, Math.floor((zb - origin[2]) / bz));
   const iz1 = Math.min(dims[2] - 1, Math.ceil((zt - origin[2]) / bz));
   if (thin) {
    const izRaw = Math.floor((zm - origin[2] + 1e-9) / bz);
    const iz = Math.max(0, Math.min(dims[2] - 1, izRaw));
    const cz = origin[2] + (iz + 0.5) * bz;
    if (zm >= cz - hz - 1e-9 && zm <= cz + hz + 1e-9) {
     cells.add(ck + iz * nxy);
     if (cells.size > limit) throw new Error('3D envelope exceeds the block memory limit');
    }
    continue;
   }
   for (let iz = iz0; iz <= iz1; iz++) {
    const cz = origin[2] + (iz + 0.5) * bz;
    if (cz - hz >= zt - 1e-9 || cz + hz <= zb + 1e-9) continue;
    if (cz < zb - 1e-9 || cz > zt + 1e-9) continue;
    cells.add(ck + iz * nxy);
    if (cells.size > limit) throw new Error('3D envelope exceeds the block memory limit');
   }
  }
 } else {
  for (const s of samples) {
   if (![s.x,s.y,s.z].every(Number.isFinite)) throw new Error('Sample XYZ must be finite');
   const p = [s.x,s.y,s.z];
   const lo = p.map((v,j) => Math.max(0, Math.ceil((v - radius - origin[j]) / size[j] - 0.5)));
   const hi = p.map((v,j) => Math.min(dims[j]-1, Math.floor((v + radius - origin[j]) / size[j] - 0.5)));
   visits += Math.max(0,hi[0]-lo[0]+1) * Math.max(0,hi[1]-lo[1]+1) * Math.max(0,hi[2]-lo[2]+1);
   if (visits > maxVisits) throw new Error('3D envelope is too costly; reduce radius or increase block size');
   for (let iz=lo[2];iz<=hi[2];iz++) for (let iy=lo[1];iy<=hi[1];iy++) for (let ix=lo[0];ix<=hi[0];ix++) {
    const cx=origin[0]+(ix+.5)*size[0],cy=origin[1]+(iy+.5)*size[1],cz=origin[2]+(iz+.5)*size[2];
    if ((cx-s.x)**2+(cy-s.y)**2+(cz-s.z)**2 > radius*radius) continue;
    cells.add(ix+iy*dims[0]+iz*dims[0]*dims[1]);
    if (cells.size > limit) throw new Error('3D envelope exceeds the block memory limit');
   }
  }
 }
 return Array.from(cells).sort((a,b)=>a-b).map((flat,idx) => {
  const iz=Math.floor(flat/(dims[0]*dims[1])), rem=flat-iz*dims[0]*dims[1];
  const iy=Math.floor(rem/dims[0]), ix=rem-iy*dims[0];
  return {cx:origin[0]+(ix+.5)*size[0],cy:origin[1]+(iy+.5)*size[1],cz:origin[2]+(iz+.5)*size[2],idx};
 });
}

function drilledReferenceVolume(samples) {
 if (!Array.isArray(samples) || !samples.length) return null;
 const holes = new Map();
 for (let i = 0; i < samples.length; i++) {
  const s = samples[i];
  if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || !Number.isFinite(s.z)) continue;
  const k = (s.rid != null && s.rid !== '') ? String(s.rid) : ('#' + i);
  const zb = Number.isFinite(s.zBot) ? s.zBot : s.z, zt = Number.isFinite(s.zTop) ? s.zTop : s.z;
  let h = holes.get(k);
  if (!h) { h = { x: s.x, y: s.y, topZ: zt, minZ: zb, maxZ: zt, md: Number.isFinite(s.mdLen) ? s.mdLen : 0 }; holes.set(k, h); }
  else {
   if (zt > h.topZ) { h.topZ = zt; h.x = s.x; h.y = s.y; }
   if (zb < h.minZ) h.minZ = zb;
   if (zt > h.maxZ) h.maxZ = zt;
   if (Number.isFinite(s.mdLen) && s.mdLen > h.md) h.md = s.mdLen;
  }
 }
 if (holes.size < 3) return null;
 const pts = [], lengths = [];
 for (const h of holes.values()) {
  pts.push([h.x, h.y]);
  const d = h.md > 0 ? h.md : (h.maxZ - h.minZ);
  if (d > 0) lengths.push(d);
 }
 if (!lengths.length) return null;
 pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
 const uniq = [];
 for (const p of pts) if (!uniq.length || uniq[uniq.length - 1][0] !== p[0] || uniq[uniq.length - 1][1] !== p[1]) uniq.push(p);
 if (uniq.length < 3) return null;
 const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
 const lo = [], hi = [];
 for (const p of uniq) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
 for (let i = uniq.length - 1; i >= 0; i--) { const p = uniq[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
 const hull = lo.slice(0, -1).concat(hi.slice(0, -1));
 let area2 = 0;
 for (let i = 0; i < hull.length; i++) { const a = hull[i], b = hull[(i + 1) % hull.length]; area2 += a[0] * b[1] - b[0] * a[1]; }
 const areaM2 = Math.abs(area2) * 0.5;
 if (!(areaM2 > 0)) return null;
 const meanDepthM = lengths.reduce((a, b) => a + b, 0) / lengths.length;
 return { areaM2, meanDepthM, volumeM3: areaM2 * meanDepthM, holes: holes.size };
}


function summarizeBlocks(indices, grades, volumePerBlock, densityAt, volumetric = false, supportVolumeAt = null) {
 if (!(Number.isFinite(volumePerBlock) && volumePerBlock > 0)) throw new Error('Invalid block volume');
 let n=0,tonnes=0,volume=0,sum=0,weights=0,sumSq=0;
 for (const i of indices) {
   const grade=grades[i]; if (!Number.isFinite(grade)) continue;
   const density=typeof densityAt === 'function' ? densityAt(i) : densityAt[i];
   if (!(Number.isFinite(density) && density > 0)) throw new Error('Invalid block density');
   const supportedVolume=typeof supportVolumeAt==='function'?supportVolumeAt(i):volumePerBlock;
   if(!(Number.isFinite(supportedVolume)&&supportedVolume>=0&&supportedVolume<=volumePerBlock*(1+1e-8)))throw new Error('Invalid block support volume');
   if(supportedVolume===0)continue;
   const mass=supportedVolume*density, weight=volumetric ? supportedVolume : mass;
   n++; tonnes+=mass; volume+=supportedVolume; sum+=weight*grade; sumSq+=weight*grade*grade; weights+=weight;
 }
 const meanGrade=weights>0 ? sum/weights : null;
 return {blocks:n,tonnes,volume,meanGrade,sd:weights>0?Math.sqrt(Math.max(0,sumSq/weights-meanGrade*meanGrade)):null};
}

function buildSampleIndex(samples, cellSize) {
 const grid = new Map();
 for (let i = 0; i < samples.length; i++) {
  const s = samples[i];
  const k = _cellHash(Math.floor(s.x / cellSize), Math.floor(s.y / cellSize), Math.floor(s.z / cellSize));
  let bucket = grid.get(k);
  if (!bucket) { bucket = []; grid.set(k, bucket); }
  bucket.push(i);
 }
 return { grid, cellSize };
}
function inverseDistance(neighbors, samples, p = 2) {
 if (neighbors.length === 0) return null;
 let num = 0, den = 0;
 for (const nb of neighbors) {
  const w = nb.eu === 0 ? 1e9 : 1 / Math.pow(nb.eu, p);
  num += w * samples[nb.idx].v;
  den += w;
 }
 return den > 0 ? num / den : null;
}
function initKrigingState(cfg) {
 const { samples, blocks, model, search, fallbackSearch, bound, supportIndexes } = cfg;
 const cellSize = Math.max(search.rMaj, search.rSemi, search.rMin) / 2;
 const idx = buildSampleIndex(samples, cellSize);
 const boundIdx = bound ? buildSampleIndex(bound.samples, cellSize) : null;
 const boundSearch = bound ? Object.assign({}, fallbackSearch || search, { maxNeighbors: 1, maxPerHole: 0, useOctant: false }) : null;
 let sxMin = Infinity, sxMax = -Infinity, syMin = Infinity, syMax = -Infinity, szMin = Infinity, szMax = -Infinity;
 for (let i = 0; i < samples.length; i++) {
  const s = samples[i];
  if (s.x < sxMin) sxMin = s.x; if (s.x > sxMax) sxMax = s.x;
  if (s.y < syMin) syMin = s.y; if (s.y > syMax) syMax = s.y;
  if (s.z < szMin) szMin = s.z; if (s.z > szMax) szMax = s.z;
 }
 const bboxSearch = fallbackSearch || search;
 const buf = Math.max(bboxSearch.rMaj, bboxSearch.rSemi, bboxSearch.rMin) * 1.05;
 const N = blocks.length, maxDim = search.maxNeighbors + 1;
 return {
  samples, blocks, model, search, fallbackSearch, idx, bound, boundIdx, boundSearch,
  supportSet: supportIndexes ? (supportIndexes instanceof Set ? supportIndexes : new Set(supportIndexes)) : null,
  xMin: sxMin - buf, xMax: sxMax + buf, yMin: syMin - buf, yMax: syMax + buf, zMin: szMin - buf, zMax: szMax + buf,
  N, idw: new Float32Array(N).fill(NaN), ok: new Float32Array(N).fill(NaN), nn: new Float32Array(N).fill(NaN),
  variance: new Float32Array(N).fill(NaN), nNb: new Int16Array(N), nearestDist: new Float32Array(N).fill(NaN),
  passNumber: new Uint8Array(N), nHoles: new Int16Array(N),
  krigBuffers: { A: new Float64Array(maxDim * (maxDim + 1)), x: new Float64Array(maxDim), b: new Float64Array(maxDim) },
  estimated: 0, skippedBbox: 0, skippedUnsupportedSupport: 0, okUnavailable: 0, negClamped: 0, outsideDomain: 0
 };
}
function krigeChunk(st, start, end) {
 const { samples, blocks, model, search, fallbackSearch, idx, bound, boundIdx, boundSearch, supportSet,
  xMin, xMax, yMin, yMax, zMin, zMax, idw, ok, nn, variance, nNb, nearestDist, passNumber, nHoles, krigBuffers } = st;
 for (let k = start; k < end; k++) {
  const b = blocks[k];
  if (supportSet && !supportSet.has(b.idx)) { st.skippedUnsupportedSupport++; continue; }
  if (b.cx < xMin || b.cx > xMax || b.cy < yMin || b.cy > yMax || b.cz < zMin || b.cz > zMax) { st.skippedBbox++; continue; }
  if (bound) {
   const nb = neighborsAround(boundIdx, b.cx, b.cy, b.cz, bound.samples, boundSearch);
   if (!nb.length || !bound.inDomain[nb[0].idx]) { st.outsideDomain++; continue; }
  }
  let activeSearch = search, neigh = neighborsAround(idx, b.cx, b.cy, b.cz, samples, activeSearch), chosenPass = 1;
  if (neigh.length < activeSearch.minNeighbors && fallbackSearch) {
   activeSearch = fallbackSearch; chosenPass = 2;
   neigh = neighborsAround(idx, b.cx, b.cy, b.cz, samples, activeSearch);
  }
  nNb[k] = neigh.length;
  if (neigh.length === 0) continue;
  nearestDist[k] = neigh[0].eu;
  if (neigh.length < activeSearch.minNeighbors) continue;
  passNumber[k] = chosenPass;
  nHoles[k] = new Set(neigh.map(n => samples[n.idx].rid).filter(v => v != null && v !== '')).size;
  idw[k] = inverseDistance(neigh, samples);
  nn[k] = nearestNeighbor(neigh, samples);
  const need = neigh.length + 1;
  let bufs = krigBuffers;
  if (krigBuffers.A.length < need * (need + 1)) {
   bufs = { A: new Float64Array(need * (need + 1)), x: new Float64Array(need), b: new Float64Array(need) };
  }
  const okRes = ordinaryKriging(neigh, b.cx, b.cy, b.cz, samples, model, search, bufs);
  if (okRes) {
   ok[k] = okRes.value;
   variance[k] = okRes.variance;
   if (okRes.clamped) st.negClamped++;
  } else {
   st.okUnavailable++;
  }
  st.estimated++;
 }
}
function __orebitKrigingWorkerMain(scope) {
 scope.onmessage = function (ev) {
  try {
   const cfg = ev.data;
   const G = scope.OrebitGeostat;
   const st = G.initKrigingState(cfg);
   const N = st.N;
   let k = 0, chunk = 800, lastPost = performance.now();
   while (k < N) {
    const t0 = performance.now();
    const end = Math.min(k + chunk, N);
    G.krigeChunk(st, k, end);
    k = end;
    const dt = Math.max(0.1, performance.now() - t0);
    chunk = Math.max(200, Math.min(50000, Math.round(chunk * (60 / dt))));
    const now = performance.now();
    if (k < N && now - lastPost >= 80) {
     lastPost = now;
     scope.postMessage({ type: 'progress', k, estimated: st.estimated, skippedBbox: st.skippedBbox });
    }
   }
   scope.postMessage({
    type: 'done', idw: st.idw, ok: st.ok, nn: st.nn, variance: st.variance,
    nNb: st.nNb, nearestDist: st.nearestDist, passNumber: st.passNumber, nHoles: st.nHoles,
    estimated: st.estimated, skippedBbox: st.skippedBbox, skippedUnsupportedSupport: st.skippedUnsupportedSupport, okUnavailable: st.okUnavailable,
    negClamped: st.negClamped, outsideDomain: st.outsideDomain
   }, [st.idw.buffer, st.ok.buffer, st.nn.buffer, st.variance.buffer, st.nNb.buffer, st.nearestDist.buffer, st.passNumber.buffer, st.nHoles.buffer]);
  } catch (err) {
   scope.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) });
  }
 };
}
function spawnKrigingWorker() {
 if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
 try {
  const code = __orebitGeostatFactory.toString() + '\n__orebitGeostatFactory(self);\n(' + __orebitKrigingWorkerMain.toString() + ')(self);';
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
  return { worker: new Worker(url), url };
 } catch (e) { return null; }
}
function gammaUnitOfStruct(h, type) {
 if (h <= 0) return 0;
 if (type === 'spherical') return h >= 1? 1 : (1.5 * h - 0.5 * h * h * h);
 if (type === 'exponential') return 1 - Math.exp(-3 * h);
 if (type === 'gaussian') return 1 - Math.exp(-3 * h * h);
 return 1;
}

function gammaUnit(h, type) {
 // h normalized to range=1
 if (h <= 0) return 0;
 if (type === 'spherical') return h >= 1? 1 : (1.5 * h - 0.5 * h * h * h);
 if (type === 'exponential') return 1 - Math.exp(-3 * h);
 if (type === 'gaussian') return 1 - Math.exp(-3 * h * h);
 return 1;
}
function rotateAniso(dx, dy, dz, azDeg, dipDeg, rakeDeg) {
 // Mining convention: azimuth measured clockwise from N (Y-axis).
 const az = azDeg * Math.PI / 180;
 const dip = dipDeg * Math.PI / 180;
 // Rotate around Z so that "major" axis aligns with given azimuth
 const cosA = Math.cos(az), sinA = Math.sin(az);
 const xMaj = sinA * dx + cosA * dy; // along azimuth
 const ySemi = cosA * dx - sinA * dy; // perpendicular horizontal
 // Apply dip around semi-axis
 const cosD = Math.cos(dip), sinD = Math.sin(dip);
 const xMaj2 = cosD * xMaj + sinD * dz;
 const zMin = -sinD * xMaj + cosD * dz;
 if (!rakeDeg) return { maj: xMaj2, semi: ySemi, min: zMin };
 // Full principal-axis 3D: rake turns the intermediate/minor plane about
 // the major axis without moving the major axis itself.
 const rake = rakeDeg * Math.PI / 180, cosR = Math.cos(rake), sinR = Math.sin(rake);
 return { maj: xMaj2, semi: cosR * ySemi + sinR * zMin, min: -sinR * ySemi + cosR * zMin };
}

// Unit vectors of the three principal axes in world coordinates, in the same
// convention as the estimation engine's rotateAniso(). major is the az/dip
// line; rake rotates intermediate/minor about it. The returned frame is
// orthonormal and right-handed, so callers can both bin pairs along an axis
// and evaluate a nested anisotropic model with the same numbers.
function principalAxes(azDeg, dipDeg, rakeDeg) {
 const az = azDeg * Math.PI / 180, dip = dipDeg * Math.PI / 180, rake = (rakeDeg || 0) * Math.PI / 180;
 const major = [Math.cos(dip) * Math.sin(az), Math.cos(dip) * Math.cos(az), Math.sin(dip)];
 let intermediate = [Math.cos(az), -Math.sin(az), 0];
 let minor = [intermediate[1] * major[2] - intermediate[2] * major[1],
              intermediate[2] * major[0] - intermediate[0] * major[2],
              intermediate[0] * major[1] - intermediate[1] * major[0]];
 if (rake) {
   const c = Math.cos(rake), s = Math.sin(rake);
   const i2 = [c * intermediate[0] + s * minor[0], c * intermediate[1] + s * minor[1], c * intermediate[2] + s * minor[2]];
   const m2 = [-s * intermediate[0] + c * minor[0], -s * intermediate[1] + c * minor[1], -s * intermediate[2] + c * minor[2]];
   intermediate = i2; minor = m2;
 }
 return { major, intermediate, minor, azDeg, dipDeg, rakeDeg: rakeDeg || 0 };
}

// Experimental semivariogram of one axis: enumerate every sample pair, keep
// pairs whose undirected line lies within the angular tolerance of the axis,
// and bin by lag width. This is the pure, testable twin of the phase's
// computeVariogram() loop; independent oracles compare against it directly.
function experimentalAlongAxis(samples, axis, params = {}) {
 const lagWidth = Number(params.lagWidth), lagCount = Number(params.lagCount);
 const tolerance = Number(params.angularToleranceDeg), maxDistance = Number(params.maxDistance);
 if (!(lagWidth > 0) || !Number.isInteger(lagCount) || lagCount < 1 || lagCount > 40) throw new Error('Invalid variogram lag parameters');
 if (!(tolerance >= 0 && tolerance <= 90) || !(maxDistance > 0)) throw new Error('Invalid variogram directional parameters');
 const norm = Math.hypot(axis[0], axis[1], axis[2]);
 if (!(norm > 0)) throw new Error('Invalid variogram axis');
 const u = [axis[0] / norm, axis[1] / norm, axis[2] / norm], cosTol = Math.cos(tolerance * Math.PI / 180);
 const bins = Array.from({ length: lagCount }, () => ({ n: 0, sum: 0 }));
 let totalPairs = 0;
 for (let i = 0; i < samples.length; i++) {
   const a = samples[i];
   for (let j = i + 1; j < samples.length; j++) {
     const b = samples[j];
     const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, h = Math.hypot(dx, dy, dz);
     if (h === 0 || h > maxDistance) continue;
     const cosine = Math.abs(dx * u[0] + dy * u[1] + dz * u[2]) / h;
     if (cosine + 1e-12 < cosTol) continue;
     const k = Math.floor(h / lagWidth);
     if (k >= lagCount) continue;
     bins[k].n++; bins[k].sum += (b.v - a.v) ** 2; totalPairs++;
   }
 }
 const lags = [], gammas = [], pairs = [];
 bins.forEach((bin, k) => {
   if (bin.n < (params.minPairs ?? 5)) return;
   lags.push((k + 0.5) * lagWidth); pairs.push(bin.n); gammas.push(bin.sum / (2 * bin.n));
 });
 return { lags, gammas, pairs, totalPairs };
}

// Three principal-axis curves from one sample set. Returns the orientation
// descriptor and each axis' experimental curve so the UI/report can name the
// major/intermediate/minor ranges explicitly.
function experimental3Axis(samples, orientation, params = {}) {
 const axes = principalAxes(orientation.azDeg, orientation.dipDeg, orientation.rakeDeg || 0);
 const curves = {};
 for (const name of ['major', 'intermediate', 'minor']) {
   curves[name] = experimentalAlongAxis(samples, axes[name], params);
 }
 return { descriptor: { mode: 'principal3d', azDeg: orientation.azDeg, dipDeg: orientation.dipDeg,
   rakeDeg: orientation.rakeDeg || 0, dipConvention: 'positive-down', metric: 'euclidean-3d',
   lagWidthM: Number(params.lagWidth), lagCount: Number(params.lagCount),
   angularToleranceDeg: Number(params.angularToleranceDeg), maxDistanceM: Number(params.maxDistance) },
   axes, curves };
}
function _cellHash(cx, cy, cz) {
 // 32-bit integer hash; collisions OK because we always verify with ellipsoid distance.
 return (((cx | 0) * 73856093) ^ ((cy | 0) * 19349663) ^ ((cz | 0) * 83492791)) | 0;
}
function solveLinearFlat(Abuf, dim, xOut) {
 const stride = dim + 1;
 for (let i = 0; i < dim; i++) {
 // Partial pivot
 let mx = Math.abs(Abuf[i * stride + i]); let pivot = i;
 for (let k = i + 1; k < dim; k++) {
 const v = Math.abs(Abuf[k * stride + i]);
 if (v > mx) { mx = v; pivot = k; }
 }
 if (pivot!== i) {
 // swap rows
 for (let j = 0; j < stride; j++) {
 const tmp = Abuf[i * stride + j];
 Abuf[i * stride + j] = Abuf[pivot * stride + j];
 Abuf[pivot * stride + j] = tmp;
 }
 }
 const piv = Abuf[i * stride + i];
 if (Math.abs(piv) < 1e-12) return false;
 for (let k = i + 1; k < dim; k++) {
 const f = Abuf[k * stride + i] / piv;
 if (f === 0) continue;
 for (let j = i; j < stride; j++) Abuf[k * stride + j] -= f * Abuf[i * stride + j];
 }
 }
 // Back substitution
 for (let i = dim - 1; i >= 0; i--) {
 let s = Abuf[i * stride + dim];
 for (let j = i + 1; j < dim; j++) s -= Abuf[i * stride + j] * xOut[j];
 xOut[i] = s / Abuf[i * stride + i];
 }
 return true;
}

function solveLinear(A, b) {
 const n = A.length;
 const Abuf = new Float64Array(n * (n + 1));
 for (let i = 0; i < n; i++) {
 for (let j = 0; j < n; j++) Abuf[i * (n + 1) + j] = A[i][j];
 Abuf[i * (n + 1) + n] = b[i];
 }
 const x = new Float64Array(n);
 if (!solveLinearFlat(Abuf, n, x)) return null;
 return Array.from(x);
}
root.OrebitGeostat = { variogramModelEval, gammaAniso, ellipsoidDist, neighborsAround, ordinaryKriging, nearestNeighbor, sparseEnvelopeBlocks, drilledReferenceVolume, summarizeBlocks, rotateAniso, principalAxes, experimentalAlongAxis, experimental3Axis, buildSampleIndex, inverseDistance, initKrigingState, krigeChunk, spawnKrigingWorker, _cellHash, gammaUnitOfStruct, gammaUnit, solveLinearFlat, solveLinear };
}
const _ogr = typeof window !== 'undefined' ? window : self;
__orebitGeostatFactory(_ogr);
const _og = _ogr.OrebitGeostat;
// Top-level aliases keep every existing call site working unchanged.
var variogramModelEval = _og.variogramModelEval;
var gammaAniso = _og.gammaAniso;
var ellipsoidDist = _og.ellipsoidDist;
var neighborsAround = _og.neighborsAround;
var ordinaryKriging = _og.ordinaryKriging;
var nearestNeighbor = _og.nearestNeighbor;
var sparseEnvelopeBlocks = _og.sparseEnvelopeBlocks;
var drilledReferenceVolume = _og.drilledReferenceVolume;
var summarizeBlocks = _og.summarizeBlocks;
var rotateAniso = _og.rotateAniso;
var principalAxes = _og.principalAxes;
var experimentalAlongAxis = _og.experimentalAlongAxis;
var experimental3Axis = _og.experimental3Axis;
var buildSampleIndex = _og.buildSampleIndex;
var inverseDistance = _og.inverseDistance;
var initKrigingState = _og.initKrigingState;
var krigeChunk = _og.krigeChunk;
var spawnKrigingWorker = _og.spawnKrigingWorker;
var _cellHash = _og._cellHash;
var gammaUnitOfStruct = _og.gammaUnitOfStruct;
var gammaUnit = _og.gammaUnit;
var solveLinearFlat = _og.solveLinearFlat;
var solveLinear = _og.solveLinear;
