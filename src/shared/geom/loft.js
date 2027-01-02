/* Domain S5/S6: section loft. One closed ring per section, all sections on parallel planes
   (one plane definition, each section at its own station along the plane normal). Rings are
   matched by their merged arc-length parameters, so every digitised vertex is kept exactly and no
   corner is cut. The end rule (zero, half or pinch) is applied beyond the first and last sections
   and recorded. No implicit modelling: branching and non-parallel sections are refused. */
(function(root) {
  'use strict';
  const RULES = ['zero', 'half', 'pinch'];

  function loft(input) {
    const g = root.OrebitGeometryPrimitives, topology = root.OrebitDomainGeometry;
    if (!g || !topology) throw Error('DOMAIN_GEOMETRY_DEPENDENCY');
    const {plane, sections, endRule} = input || {};
    const correspondence=input?.correspondence??'rightmost';
    if(!['rightmost','upper-right'].includes(correspondence))throw Error('DOMAIN_LOFT_CORRESPONDENCE');
    if (!RULES.includes(endRule)) throw Error('DOMAIN_LOFT_END_RULE');
    if (!Array.isArray(sections) || sections.length < 2) throw Error('DOMAIN_LOFT_SECTIONS');
    g.unproject(plane, [0, 0, 0]); // validates the plane
    const list = sections.map(s => {
      if (!s || !Number.isFinite(s.station)) throw Error('DOMAIN_LOFT_STATION');
      if (s.normal !== undefined) {
        const n = g.unit(s.normal), c = g.cross(n, plane.normal);
        if (Math.hypot(...c) > 1e-9) throw Error('DOMAIN_LOFT_NOT_PARALLEL');
      }
      if (s.rings !== undefined && (!Array.isArray(s.rings) || s.rings.length !== 1)) throw Error('DOMAIN_LOFT_BRANCHING');
      return {station:s.station, ring:align(g.inspectPolygon(s.ring || s.rings[0]).points,correspondence)};
    }).sort((a, b) => a.station - b.station);
    for (let i = 1; i < list.length; i++) if (!(list[i].station - list[i - 1].station > 1e-9)) throw Error('DOMAIN_LOFT_STATION_DUPLICATE');

    // Merged parameters: every ring is evaluated at the vertices of all rings.
    const params = merge(list.map(s => s.ring.t));
    // Bound interpolation before allocating the station × parameter grid.
    if ((list.length + (endRule === 'half' ? 2 : 0)) * params.length + 2 > 10000) throw Error('DOMAIN_LOFT_BUDGET');
    const rings = list.map(s => ({station:s.station, p:params.map(t => at(s.ring, t))}));
    const M = params.length, first = rings[0], last = rings[rings.length - 1];
    const before = endRule === 'zero' ? 0 : (rings[1].station - first.station) / 2;
    const after = endRule === 'zero' ? 0 : (last.station - rings[rings.length - 2].station) / 2;
    if (endRule === 'half') {
      rings.unshift({station:first.station - before, p:first.p});
      rings.push({station:last.station + after, p:last.p});
    }

    const v = [], f = [];
    for (const r of rings) for (const q of r.p) v.push(g.unproject(plane, [q[0], q[1], r.station]));
    for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < M; j++) {
      const a = i * M + j, b = i * M + (j + 1) % M, c = b + M, d = a + M;
      f.push([a, b, c], [a, c, d]);
    }
    const lastBase = (rings.length - 1) * M;
    if (endRule === 'pinch') {
      const s = v.length, e = s + 1;
      v.push(g.unproject(plane, [...centroid(first.p), first.station - before]), g.unproject(plane, [...centroid(last.p), last.station + after]));
      for (let j = 0; j < M; j++) {
        f.push([j, s, (j + 1) % M]);
        f.push([lastBase + j, lastBase + (j + 1) % M, e]);
      }
    } else {
      for (const [a, b, c] of earClip(first.p)) f.push([a, c, b]);
      for (const [a, b, c] of earClip(last.p)) f.push([lastBase + a, lastBase + b, lastBase + c]);
    }

    const mesh = {v, f}, report = topology.inspectMesh(mesh, {maxFaces:20000, maxVertices:10000});
    let shell = null, shellError = null, shellFaces = null;
    try { shell = root.OrebitDomainSolid ? root.OrebitDomainSolid.prepareSolid(mesh, {maxFaces:10000}) : null; } catch (e) { shellError = e.message; shellFaces=Array.isArray(e.faces)?e.faces:null; }
    const result={status:report.closed && report.volume > 0 && shell ? 'solid' : 'invalid', mesh, volume:report.volume, endRule,correspondence,
      sections:list.length, stations:list.map(s => s.station), extension:{before, after}, pointsPerRing:M, shellError, shellFaces,
      validation:{topology:report.closed, selfIntersection:!!shell, geologistReview:false}};
    if(correspondence==='rightmost'&&shellError==='DOMAIN_SOLID_SELF_INTERSECTION'){
      try{
        const proposal=loft({...input,correspondence:'upper-right'});
        // This changes interpolation between sections, never the rings. Only
        // explicit Apply/review may use it; the original remains rejected.
        if(proposal.status==='solid')result.repairProposal=proposal;
      }catch(error){if(!String(error.message).startsWith('DOMAIN_'))throw error;result.repairFailure=error.message;}
    }
    return result;
  }

  // A concave centroid can cross a notch as the ring changes; anchor at the section's +h, low-RL corner instead. t = arc-length share.
  function align(input,correspondence) {
    let start = 0;
    if(correspondence==='upper-right'){
      const low=[0,1].map(k=>Math.min(...input.map(p=>p[k]))),span=[0,1].map(k=>Math.max(...input.map(p=>p[k]))-low[k]);
      // Section v points downward; normalize the axes so a thin horizon's
      // width cannot dominate the choice of its upper-right corner.
      const score=p=>(p[0]-low[0])/span[0]-(p[1]-low[1])/span[1];
      for(let i=1;i<input.length;i++)if(score(input[i])>score(input[start])||(score(input[i])===score(input[start])&&input[i][0]>input[start][0]))start=i;
    }else for(let i=1;i<input.length;i++) if(input[i][0]>input[start][0] || (input[i][0]===input[start][0]&&input[i][1]>input[start][1])) start=i;
    const p = input.slice(start).concat(input.slice(0, start)), t = [0];
    let total = 0;
    for (let i = 0; i < p.length; i++) {
      const q = p[(i + 1) % p.length];
      total += Math.hypot(q[0] - p[i][0], q[1] - p[i][1]);
      if (i + 1 < p.length) t.push(total);
    }
    return {p, t:t.map(x => x / total)};
  }
  function merge(lists) {
    const all = lists.flat().sort((a, b) => a - b), out = [];
    for (const t of all) if (!out.length || t - out[out.length - 1] > 1e-12) out.push(t);
    return out;
  }
  function at(ring, t) {
    const {p, t:ts} = ring;
    let k = 0;
    while (k + 1 < ts.length && ts[k + 1] <= t + 1e-12) k++;
    if (Math.abs(t - ts[k]) <= 1e-12) return p[k].slice();
    const t1 = k + 1 < ts.length ? ts[k + 1] : 1, a = p[k], b = p[(k + 1) % p.length], w = (t - ts[k]) / (t1 - ts[k]);
    return [a[0] + w * (b[0] - a[0]), a[1] + w * (b[1] - a[1])];
  }
  function centroid(p) {
    let a = 0, x = 0, y = 0;
    for (let i = 0; i < p.length; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length], c = x0 * y1 - x1 * y0;
      a += c; x += (x0 + x1) * c; y += (y0 + y1) * c;
    }
    return [x / (3 * a), y / (3 * a)];
  }
  // Ear clipping of a counter-clockwise ring; collinear vertices are kept as triangle corners, never as zero-area ears.
  function earClip(p) {
    const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
    const span = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)), eps = 1e-12 * span * span;
    const o = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const inside = (q, a, b, c) => o(a, b, q) >= -eps && o(b, c, q) >= -eps && o(c, a, q) >= -eps;
    const idx = p.map((_, i) => i), out = [];
    while (idx.length > 3) {
      let cut = false;
      for (let k = 0; k < idx.length && !cut; k++) {
        const i0 = idx[(k + idx.length - 1) % idx.length], i1 = idx[k], i2 = idx[(k + 1) % idx.length];
        if (o(p[i0], p[i1], p[i2]) <= eps) continue;
        if (idx.some(j => j !== i0 && j !== i1 && j !== i2 && inside(p[j], p[i0], p[i1], p[i2]))) continue;
        out.push([i0, i1, i2]); idx.splice(k, 1); cut = true;
      }
      if (!cut) throw Error('DOMAIN_LOFT_CAP');
    }
    if (o(p[idx[0]], p[idx[1]], p[idx[2]]) <= eps) throw Error('DOMAIN_LOFT_CAP');
    out.push(idx.slice());
    return out;
  }

  // Preview and Build share station placement and vertex correspondence.
  function sectionLoft(sections,endRule,correspondence) {
    const P=root.OrebitGeometryPrimitives, first=sections[0];
    const plane=P.sectionPlane([...first.origin,0],first.azimuth);
    const placed=sections.map(s=>{
      const d=[s.origin[0]-first.origin[0],s.origin[1]-first.origin[1],0];
      const local=P.sectionPlane([...s.origin,0],s.azimuth);
      // An opposite view reverses local h, never the world coordinates.
      if(s.normal&&Math.hypot(...P.cross(P.unit(s.normal),local.normal))>1e-9)throw Error('DOMAIN_LOFT_NOT_PARALLEL');
      const sign=P.dot(local.u,plane.u)<0?-1:1,du=P.dot(d,plane.u);
      const ring=s.points.map(([h,rl])=>[sign*h+du,-rl]);
      return {s,ring,normal:local.normal,station:P.dot(d,plane.normal)};
    });
    // The section plane's v axis points down from z = 0, so local v is −RL.
    const r=loft({plane,endRule,correspondence,
      sections:placed.map(x=>({station:x.station,normal:x.normal,ring:x.ring}))});
    return {first,plane,placed,r};
  }

  root.OrebitDomainLoft = Object.freeze({RULES, loft, sectionLoft});
})(typeof window === 'undefined' ? globalThis : window);
