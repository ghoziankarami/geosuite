#!/usr/bin/env python3
"""What reaches the estimator: composite positions, coverage, and cross-validation.

Three defects found building the Babbitt vignette (2026-09-25), each checked here
against numbers computed in this file, not by the app:

  1. Assay gave every composite the mid-point of the raw interval that contained
     it, so all composites cut from one long raw interval shared one coordinate
     (zero-distance pairs inflate the nugget; duplicates make kriging singular).
     Now interpolated along the hole at the composite's own mid-depth.
  2. Coverage counted any raw interval, so a composite inside an UNASSAYED
     interval reported coverage 1.0 with every grade blank. Now only assayed
     length counts.
  3. Resource's leave-one-out searched neighbours only inside its 200-sample
     subsample (13,464 Babbitt composites -> 10 valid pairs), and the subsample
     used Math.random(), so the same data gave different numbers on every run --
     as did the variogram above 5,000 samples (Babbitt nugget 0.063 vs 0.069).

Two more from the same work (2026-09-25):

  4. The down-hole variogram paired "any two samples under 5 m apart horizontally"
     on a random 2,000-sample subset, so inclined holes lost their along-hole pairs.
     It now pairs samples of the same hole at their 3D distance; checked here pair
     for pair against a count and a gamma computed in this file. Auto-fit then holds
     the nugget at that value.
  5. Auto-fit searched the nugget only up to 60 % of the sill, and Thalanga, Babbitt
     and an epithermal-gold set all "had" a 60 % nugget: the edge of the search.
     A fit on an edge of the search is now flagged, checked on pure noise.

Requires HTTP servers on 8768 (Assay) and 8769 (Resource) serving dist/ + vendor/,
as run-tier.sh pr starts them.
"""

import csv
import math
import os
import sys
import tempfile
import time
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ.get("GEOSUITE_TEST_BASE", "http://localhost")
ASSAY, RESOURCE = f"{BASE}:{os.environ.get('ASSAY_TEST_PORT', '8768')}/Assay.html", f"{BASE}:{os.environ.get('RESOURCE_TEST_PORT', '8769')}/Resource.html"
PASSED = FAILED = 0


def check(name, ok, detail=""):
    global PASSED, FAILED
    ok = bool(ok)
    PASSED += ok
    FAILED += not ok
    print(f"  {'✅' if ok else '❌'} {name}{(': ' + detail) if detail else ''}")


def ready(pg):
    pg.wait_for_function("() => typeof showTab === 'function'", timeout=30000)
    pg.evaluate("""() => { document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e => e.remove());
      window.orebitConfirm = async () => true; window.confirm = () => true; window.alert = () => {}; }""")


def read_csv(path):
    lines = [ln for ln in Path(path).read_text(encoding="utf-8").splitlines() if ln and not ln.startswith("#")]
    return list(csv.DictReader(lines))


def write_master(path):
    """One hole inclined 60 deg towards 090 from (1000, 2000, 500): two assayed 10 m
    intervals, then a 20 m interval that was never assayed. Coordinates are the
    desurveyed interval mid-points, as Core exports them."""
    def pos(d):
        return 1000 + d * math.cos(math.radians(60)), 2000.0, 500 - d * math.sin(math.radians(60))
    rows = [(0, 10, 1.2), (10, 20, 0.8), (20, 40, None)]
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "cu_pct"])
        for a, b, g in rows:
            x, y, z = pos((a + b) / 2)
            w.writerow(["DH1", a, b, round(x, 6), round(y, 6), round(z, 6), "" if g is None else g])
    return pos


def write_dense_composites(path):
    """30 vertical holes on a 100 m grid, 200 x 2 m composites each: 6,000 samples, above both
    the 200-sample cross-validation limit and the 5,000-sample variogram cap. Smooth trend +
    seeded noise."""
    seed = [12345]

    def rnd():
        seed[0] = (seed[0] * 1103515245 + 12345) & 0x7FFFFFFF
        return seed[0] / 0x7FFFFFFF
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "domain", "cu_pct"])
        for h in range(30):
            x, y = 500000 + (h % 6) * 100, 9000000 + (h // 6) * 100
            for k in range(200):
                d = k * 2 + 1
                g = 1.0 + 0.4 * math.sin(x / 150.0) + 0.3 * math.cos(y / 120.0) + 0.2 * (rnd() - 0.5)
                w.writerow([f"H{h:02d}", k * 2, k * 2 + 2, x, y, 300 - d, "M1", round(g, 4)])
    return 6000


def write_two_domains(path):
    """10 x 10 vertical holes at 50 m, 20 x 2 m composites. M1 = the central 3 x 3 holes, 10-30 m
    deep in a checkerboard of them and only 10-18 m in the others, so the M1 bounding box (which
    the block model covers) holds ground whose nearest composite is M0. Grade ~5 in M1, ~0.2 in M0."""
    rows = []
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "domain", "cu_pct"])
        for i in range(10):
            for j in range(10):
                x, y = 1000 + i * 50, 5000 + j * 50
                for k in range(20):
                    d = k * 2 + 1
                    m1 = 3 <= i <= 5 and 3 <= j <= 5 and 10 <= d <= (30 if (i + j) % 2 == 0 else 18)
                    g = (5.0 + 0.3 * ((i + j + k) % 5)) if m1 else (0.2 + 0.02 * ((i * j + k) % 5))
                    dom = "M1" if m1 else "M0"
                    w.writerow([f"H{i}{j}", k * 2, k * 2 + 2, x, y, 400 - d, dom, g])
                    rows.append((x, y, 400 - d, dom))
    return rows


def rnd_stream(seed):
    s = [seed]

    def rnd():
        s[0] = (s[0] * 1103515245 + 12345) & 0x7FFFFFFF
        return s[0] / 0x7FFFFFFF
    return rnd


def write_inclined(path):
    """12 holes dipping 60 deg towards azimuth 90, 80 x 1 m composites. Each hole has its own
    grade level (so between-hole variance is large) plus small noise (within-hole variance is
    small). Returns {hole: [(x, y, z, grade), ...]}."""
    rnd, holes = rnd_stream(777), {}
    ch, sh = math.cos(math.radians(60)), math.sin(math.radians(60))
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "domain", "cu_pct"])
        for h in range(12):
            x0, y0, level = 2000 + (h % 4) * 80, 7000 + (h // 4) * 80, 1 + 8 * rnd()
            for k in range(80):
                d = k + 0.5
                x, y, z, g = round(x0 + d * ch, 4), float(y0), round(500 - d * sh, 4), round(level + 0.3 * (rnd() - 0.5), 4)
                w.writerow([f"I{h:02d}", k, k + 1, x, y, z, "M1", g])
                holes.setdefault(f"I{h:02d}", []).append((x, y, z, g))
    return holes


def write_noise(path):
    """36 vertical holes at 50 m, 20 x 2 m composites, independent uniform grades: no spatial
    structure at any lag, so an honest fit has nothing to find."""
    rnd = rnd_stream(4242)
    with open(path, "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "domain", "cu_pct"])
        for h in range(36):
            x, y = 3000 + (h % 6) * 50, 8000 + (h // 6) * 50
            for k in range(20):
                w.writerow([f"N{h:02d}", k * 2, k * 2 + 2, x, y, 300 - (k * 2 + 1), "M1", round(0.5 + 2 * rnd(), 4)])
    return 720


def downhole_expected(holes, lag, max_h):
    """The down-hole variogram computed here: pairs within a hole, 3D distance, the app's binning."""
    n_lag = max(8, min(60, int(max_h // lag)))
    sums, ns = [0.0] * n_lag, [0] * n_lag
    for pts in holes.values():
        for i in range(len(pts)):
            for j in range(i + 1, len(pts)):
                h = math.dist(pts[i][:3], pts[j][:3])
                if not (0 < h <= max_h):
                    continue
                b = int(h // lag)
                if b < n_lag:
                    sums[b] += (pts[j][3] - pts[i][3]) ** 2
                    ns[b] += 1
    gammas = [sums[b] / (2 * ns[b]) for b in range(n_lag) if ns[b] >= 5]
    return sum(ns), gammas, min(gammas[:3])


def load_resource(br, path, n):
    pg = br.new_page()
    pg.goto(RESOURCE, wait_until="domcontentloaded", timeout=60000)
    ready(pg)
    pg.evaluate("showTab(2)")
    time.sleep(1.0)
    pg.locator("#fileInput").set_input_files(str(path))
    pg.wait_for_function(f"() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length === {n}", timeout=60000)
    time.sleep(1.0)
    pg.evaluate("showTab(3)")
    time.sleep(1.0)
    pg.evaluate("() => { const s = document.getElementById('setupElement'); if (s) { s.value = 'cu_pct'; s.dispatchEvent(new Event('change')); } }")
    time.sleep(1.0)
    pg.evaluate("showTab(4)")
    time.sleep(1.0)
    return pg


def case_single_interval_trace(br, tmp):
    print("\n── WP-154: single-interval trace support (Core preview, 4-file Assay, Quick, reviewed) ──")
    core_url = ASSAY.replace("Assay.html", "Core.html")
    # Vertical hole G0 (collar Z=100, survey 0 & 4 m dip=-90), inclined -60 deg east hole INC1,
    # and 90-deg circular arc hole ARC1 (0m dip=-90 -> 10m dip=0 az=90, radius R = 20/pi).
    collar = tmp / "t154-collar.csv"
    collar.write_text(
        "hole_id,x,y,z,depth\n"
        "G0,1000,1000,100,4\n"
        "INC1,1000,1000,100,4\n"
        "ARC1,1000,1000,100,4\n"
    )
    survey = tmp / "t154-survey.csv"
    survey.write_text(
        "hole_id,depth,dip,azimuth\n"
        "G0,0,-90,0\n"
        "G0,4,-90,0\n"
        "INC1,0,-60,90\n"
        "INC1,4,-60,90\n"
        "ARC1,0,-90,90\n"
        "ARC1,10,0,90\n"
    )
    assay = tmp / "t154-assay.csv"
    assay.write_text(
        "hole_id,from_m,to_m,au_gpt\n"
        "G0,0,4,2.0\n"
        "INC1,0,4,3.0\n"
        "ARC1,0,4,4.0\n"
    )
    geol = tmp / "t154-geology.csv"
    geol.write_text(
        "hole_id,from_m,to_m,lithology\n"
        "G0,0,1.5,A\n"
        "G0,1.5,4,B\n"
        "INC1,0,4,A\n"
        "ARC1,0,4,A\n"
    )
    # Separate 4-file fixture adding NOSURV (0 survey rows) for direct Assay verification
    collar_ns = tmp / "t154-ns-collar.csv"
    collar_ns.write_text(collar.read_text() + "NOSURV,1050,1000,100,4\n")
    assay_ns = tmp / "t154-ns-assay.csv"
    assay_ns.write_text(assay.read_text() + "NOSURV,0,4,5.0\n")
    geol_ns = tmp / "t154-ns-geology.csv"
    geol_ns.write_text(geol.read_text() + "NOSURV,0,4,A\n")
    # 1) Core 1 m preview on single 4 m intervals
    c = br.new_page(accept_downloads=True)
    c_errs = []
    c.on("pageerror", lambda e: c_errs.append(str(e)))
    c.goto(core_url, wait_until="domcontentloaded", timeout=60000)
    ready(c)
    c.evaluate("""() => {
      document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e=>e.remove());
      window.__t154RenderFailures = [];
      const old = window.safeRender;
      window.safeRender = function(l, fn) { return old(l, () => { try { return fn(); } catch (e) { window.__t154RenderFailures.push(String(l)+':'+e.message); throw e; } }); };
      safeRender('t154-canary', () => { throw Error('canary'); });
      showTab(2);
    }""")
    check("Core swallowed-render canary active", c.evaluate("window.__t154RenderFailures.some(v => v.includes('canary'))"))
    c.evaluate("window.__t154RenderFailures = []")
    c.locator("#fileInput").set_input_files([str(collar), str(survey), str(assay), str(geol)])
    c.wait_for_function("() => STATE.assay.length === 3 && !STATE.isSample.assay", timeout=60000)
    core_comps = c.evaluate("() => { computeDesurvey(); computeMerge(); return computeComposites(1, ['au_gpt']); }")
    vertical = [r for r in core_comps if r["hole_id"] == "G0"]
    inclined = [dict(r, md=(r["from_m"] + r["to_m"]) / 2) for r in core_comps if r["hole_id"] == "INC1"]
    arc = [dict(r, md=(r["from_m"] + r["to_m"]) / 2) for r in core_comps if r["hole_id"] == "ARC1"]
    check("Core 1m preview places vertical single-interval bins at Z=[99.5, 98.5, 97.5, 96.5]",
          [round(r["midz"], 6) for r in vertical] == [99.5, 98.5, 97.5, 96.5],
          f"got {[r['midz'] for r in vertical]}")
    max_inc_err = max(abs(r["midx"] - (1000 + 0.5 * r["md"])) for r in inclined) if inclined else 999
    check("Core 1m preview places inclined -60 deg east bins accurately (<1e-3 m)",
          max_inc_err < 1e-3, f"max_err={max_inc_err:.6f}")
    rad = 20.0 / math.pi
    max_arc_err = 0.0
    for r in arc:
        theta = r["md"] / rad
        ex = 1000.0 + rad * (1.0 - math.cos(theta))
        ez = 100.0 - rad * math.sin(theta)
        max_arc_err = max(max_arc_err, abs(r["midx"] - ex), abs(r["midz"] - ez))
    check("Core 1m preview places 90-deg circular arc bins accurately (<1e-3 m)",
          len(arc) == 4 and max_arc_err < 1e-3, f"max_arc_err={max_arc_err:.6f}")
    parent_lengths = [r["to_m"] - r["from_m"] for r in vertical]
    check("Core vertical bin lengths sum to 4 m", abs(sum(parent_lengths) - 4.0) < 1e-9, str(parent_lengths))
    check("Core trace preview has no page or swallowed-render errors",
          not c_errs and c.evaluate("window.__t154RenderFailures.length === 0"), str(c_errs))
    # Save master CSV and sealed Core bundle for Quick/parent-context and midpoint-only checks
    with c.expect_download(timeout=60000) as mdl:
        c.evaluate("exportMasterCSV()")
    master_csv = tmp / "t154-master.csv"
    mdl.value.save_as(str(master_csv))
    core_bundle_json = c.evaluate("async () => JSON.stringify(await sealProjectCapsule(buildBundle('t154-core')))")
    c.close()

    # 2) Direct 4-file Assay upload -> 1 m composites export
    a = br.new_page(accept_downloads=True)
    a_errs = []
    a.on("pageerror", lambda e: a_errs.append(str(e)))
    a.goto(ASSAY, wait_until="domcontentloaded", timeout=60000)
    ready(a)
    a.evaluate("""() => {
      document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e=>e.remove());
      window.__t154RenderFailures = [];
      const old = window.safeRender;
      window.safeRender = function(l, fn) { return old(l, () => { try { return fn(); } catch (e) { window.__t154RenderFailures.push(String(l)+':'+e.message); throw e; } }); };
      safeRender('t154-canary', () => { throw Error('canary'); });
      showTab(2);
    }""")
    check("Assay swallowed-render canary active", a.evaluate("window.__t154RenderFailures.some(v => v.includes('canary'))"))
    a.evaluate("window.__t154RenderFailures = []")
    a.locator("#fileInput").set_input_files([str(collar_ns), str(survey), str(assay_ns), str(geol_ns)])
    a.wait_for_function("() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length === 4", timeout=60000)
    with a.expect_download(timeout=60000) as adl:
        a.evaluate("exportMasterForEstimation({length: 1, _allowStale: true})")
    a_out = tmp / "t154-assay-comp.csv"
    adl.value.save_as(str(a_out))
    a_comps = read_csv(a_out)
    a_vert = [r for r in a_comps if r["hole_id"] == "G0"]
    a_inc = [dict(r, md=(float(r["from_m"]) + float(r["to_m"])) / 2) for r in a_comps if r["hole_id"] == "INC1"]
    a_arc = [dict(r, md=(float(r["from_m"]) + float(r["to_m"])) / 2) for r in a_comps if r["hole_id"] == "ARC1"]
    check("Direct 4-file Assay places vertical bins at Z=[99.5, 98.5, 97.5, 96.5]",
          len(a_vert) == 4 and [round(float(r["midz"]), 6) for r in a_vert] == [99.5, 98.5, 97.5, 96.5],
          f"got {[r['midz'] for r in a_vert]}")
    a_inc_err = max(abs(float(r["midx"]) - (1000 + 0.5 * r["md"])) for r in a_inc) if a_inc else 999
    check("Direct 4-file Assay places inclined -60 deg east bins accurately (<1e-3 m)",
          a_inc_err < 1e-3, f"max_err={a_inc_err:.6f}")
    a_arc_err = 0.0
    for r in a_arc:
        theta = r["md"] / rad
        ex = 1000.0 + rad * (1.0 - math.cos(theta))
        ez = 100.0 - rad * math.sin(theta)
        a_arc_err = max(a_arc_err, abs(float(r["midx"]) - ex), abs(float(r["midz"]) - ez))
    check("Direct 4-file Assay places 90-deg arc bins accurately (<1e-3 m)",
          len(a_arc) == 4 and a_arc_err < 1e-3, f"max_arc_err={a_arc_err:.6f}")
    a_nosurv = [r for r in a_comps if r["hole_id"] == "NOSURV"]
    check("Direct 4-file Assay never infers a vertical hole on missing survey",
          len(a_nosurv) == 4 and all(r["midx"] == "" and r["midy"] == "" and r["midz"] == "" for r in a_nosurv),
          f"nosurv={[(r['midx'], r['midy'], r['midz']) for r in a_nosurv]}")

    # 3) Same-name replacement with collar shifted to Z=200 -> stale curve must NOT be reused
    collar_v2 = tmp / "t154-sub" / "t154-collar.csv"
    collar_v2.parent.mkdir(parents=True, exist_ok=True)
    collar_v2.write_text(
        "hole_id,x,y,z,depth\n"
        "G0,1000,1000,200,4\n"
        "INC1,1000,1000,200,4\n"
        "ARC1,1000,1000,200,4\n"
    )
    a.evaluate("showTab(2)")
    a.locator("#fileInput").set_input_files([str(collar_v2), str(survey), str(assay), str(geol)])
    a.wait_for_function("() => DATA.rows.length === 3 && Math.abs(DATA.rows[0][colIdx('midz')] - 198) < 1e-3", timeout=60000)
    with a.expect_download(timeout=60000) as adl2:
        a.evaluate("exportMasterForEstimation({length: 1, _allowStale: true})")
    a_out2 = tmp / "t154-assay-comp-v2.csv"
    adl2.value.save_as(str(a_out2))
    a_vert2 = [r for r in read_csv(a_out2) if r["hole_id"] == "G0"]
    check("Same-name replacement uses shifted Z=200 trace (no stale curve)",
          [round(float(r["midz"]), 6) for r in a_vert2] == [199.5, 198.5, 197.5, 196.5],
          f"got {[r['midz'] for r in a_vert2]}")

    # 4) Supplied midpoint-only single-station master CSV (no survey) must NOT collapse 4 bins to 98.0 or claim survey
    a.evaluate("showTab(2)")
    a.locator("#fileInput").set_input_files(str(master_csv))
    a.wait_for_function("() => DATA.rows.length === 3 && Math.abs(DATA.rows[0][colIdx('midz')] - 98) < 1e-3", timeout=60000)
    with a.expect_download(timeout=60000) as adl3:
        a.evaluate("exportMasterForEstimation({length: 1, _allowStale: true})")
    a_out3 = tmp / "t154-midpoint-only.csv"
    adl3.value.save_as(str(a_out3))
    mp_text = a_out3.read_text(encoding="utf-8-sig")
    mp_vert = [r for r in read_csv(a_out3) if r["hole_id"] == "G0"]
    mp_status = "survey" if "coordinate-basis: survey" in mp_text.lower() else "midpoint-only"
    check("Midpoint-only single-station export does not claim survey and does not collapse off-midpoint bins to 98",
          mp_status != "survey" and not all(r["midz"] == "98" for r in mp_vert),
          f"status={mp_status}, midz={[r['midz'] for r in mp_vert]}")

    # 5) Quick / Core parent context route + reviewed hard contact at 1.5 m
    q_res = a.evaluate("""async (bundleJson) => {
      const proj = JSON.parse(bundleJson);
      const oldCtx = OrebitHandoff.contexts;
      OrebitHandoff.contexts = () => [{ project: proj }];
      _coreParentCurveCache = { revision: null, curves: null };
      _assaySurveyCurves = null;
      const prov = _resolveAssayPositionProvider();
      const zs = [0.5, 1.5, 2.5, 3.5].map(md => prov.positionAt?.('G0', md)?.z ?? null);
      const incX = [0.5, 1.5, 2.5, 3.5].map(md => prov.positionAt?.('INC1', md)?.x ?? null);
      const arcPt = prov.positionAt?.('ARC1', 2.5) ?? null;
      // Verify source_length_unit:'ft' is NOT double-converted (Core CSVs are already in metres)
      const ftProj = JSON.parse(bundleJson);
      ftProj.sourceCapsule = { ...(ftProj.sourceCapsule || {}), revision: 't154-ft-rev' };
      ftProj.metadata = { ...(ftProj.metadata || {}), source_length_unit: 'ft' };
      ftProj.phase1 = {
        ...ftProj.phase1,
        collar_csv: "hole_id,x,y,z,depth\\nFT1,304.8,304.8,304.8,10\\n",
        survey_csv: "hole_id,depth,dip,azimuth\\nFT1,0,-90,0\\nFT1,10,-90,0\\n",
      };
      OrebitHandoff.contexts = () => [{ project: ftProj }];
      _coreParentCurveCache = { revision: null, curves: null };
      const ftProv = _resolveAssayPositionProvider();
      const ftPt = ftProv.positionAt?.('FT1', 0.5) ?? null;
      // Verify validation-scope v1 exclusion + cache invalidation when scope changes at same revision
      const scopedProj = JSON.parse(bundleJson);
      scopedProj.sourceCapsule = { ...(scopedProj.sourceCapsule || {}), revision: 't154-scope-rev' };
      const oldRaw = DATA?.schemaMeta?.raw;
      OrebitHandoff.contexts = () => [{ project: scopedProj }];
      _coreParentCurveCache = { revision: null, curves: null };
      const beforeScope = _resolveAssayPositionProvider().positionAt?.('G0', 0.5) ?? null;
      DATA.schemaMeta = { ...(DATA.schemaMeta || {}), raw: ['validation-scope: {"schema":"orebit-core-validation-scope","version":1,"excluded":[{"hole_id":"G0"}]}'] };
      const afterScope = _resolveAssayPositionProvider().positionAt?.('G0', 0.5) ?? null;
      if (DATA.schemaMeta) DATA.schemaMeta.raw = oldRaw;
      // Reviewed hard contact at 1.5 m via OrebitEstimationSpec.aggregatePreparedComposites + NOSURV check
      const source = {
        revision: 't154-rev',
        columns: ['hole_id', 'from_m', 'to_m', 'midx', 'midy', 'midz', 'au_gpt'],
        rows: [
          ['G0', 0, 4, 1000, 1000, 98, 2.0],
          ['NOSURV', 0, 2, 1000, 1000, 99, 1.0],
          ['NOSURV', 2, 4, 1000, 1000, 97, 1.0],
        ],
        parentObservationIds: ['assay:0:G0:0:4', 'assay:1:NOSURV:0:2', 'assay:2:NOSURV:2:4'],
      };
      const prep = {
        schema: 'orebit-prepared-composites',
        sourceRevision: 't154-rev',
        membershipRevision: 't154-mem',
        compositeSpec: { length: 1, minimumLength: 0 },
        prepared: [
          { sourceRowIndex: 0, holeId: 'G0', fromMD: 0, toMD: 1.5, supportLength: 1.5, geologicalDomainId: 'A', parentObservationId: 'assay:0:G0:0:4', gradeSupport: { au_gpt: { grade: 2.0 } } },
          { sourceRowIndex: 0, holeId: 'G0', fromMD: 1.5, toMD: 4.0, supportLength: 2.5, geologicalDomainId: 'B', parentObservationId: 'assay:0:G0:0:4', gradeSupport: { au_gpt: { grade: 2.0 } } },
          { sourceRowIndex: 1, holeId: 'NOSURV', fromMD: 0, toMD: 2.0, supportLength: 2.0, geologicalDomainId: 'A', parentObservationId: 'assay:1:NOSURV:0:2', gradeSupport: { au_gpt: { grade: 1.0 } } },
          { sourceRowIndex: 2, holeId: 'NOSURV', fromMD: 2, toMD: 4.0, supportLength: 2.0, geologicalDomainId: 'A', parentObservationId: 'assay:2:NOSURV:2:4', gradeSupport: { au_gpt: { grade: 1.0 } } },
        ],
      };
      OrebitHandoff.contexts = () => [{ project: proj }];
      _coreParentCurveCache = { revision: null, curves: null };
      const agg = OrebitEstimationSpec.aggregatePreparedComposites(source, prep, undefined, { positionAt: prov.positionAt });
      OrebitHandoff.contexts = oldCtx;
      return {
        basis: prov.basis, zs, incX, arcPt, ftPt, beforeScope, afterScope,
        nosurvPos: prov.positionAt?.('NOSURV', 0.5) ?? null,
        reviewed: agg.composites.filter(r => r.holeId === 'G0').map(r => ({ dom: r.geologicalDomainId, f: r.fromMD, t: r.toMD, z: r.coordinates?.z ?? null, status: r.coordinateStatus, sup: r.supportLength })),
        reviewedNosurv: agg.composites.filter(r => r.holeId === 'NOSURV').map(r => ({ coords: r.coordinates, status: r.coordinateStatus })),
      };
    }""", core_bundle_json)
    check("Quick Core parent context places vertical bins at Z=[99.5, 98.5, 97.5, 96.5] with survey basis",
          q_res["basis"] == "survey" and [round(v, 6) for v in q_res["zs"]] == [99.5, 98.5, 97.5, 96.5],
          str(q_res))
    q_inc_err = max(abs(x - (1000.0 + 0.5 * md)) for x, md in zip(q_res["incX"], [0.5, 1.5, 2.5, 3.5])) if all(v is not None for v in q_res["incX"]) else 999
    q_arc_theta = 2.5 / rad
    q_arc_err = max(
        abs(q_res["arcPt"]["x"] - (1000.0 + rad * (1.0 - math.cos(q_arc_theta)))),
        abs(q_res["arcPt"]["z"] - (100.0 - rad * math.sin(q_arc_theta))),
    ) if q_res["arcPt"] else 999
    check("Quick Core parent context matches inclined (-60 deg) and 90-deg arc traces (<1e-3 m)",
          q_inc_err < 1e-3 and q_arc_err < 1e-3, f"inc_err={q_inc_err:.6f} arc_err={q_arc_err:.6f}")
    check("Core bundle with source_length_unit:'ft' is not double-converted (stays at 304.8 m scale)",
          q_res["ftPt"] is not None
          and abs(q_res["ftPt"]["x"] - 304.8) < 1e-3
          and abs(q_res["ftPt"]["z"] - 304.3) < 1e-3,
          str(q_res["ftPt"]))
    check("Core parent curve cache invalidates when validation-scope v1 excludes a hole",
          q_res["beforeScope"] is not None and q_res["afterScope"] is None,
          f"before={q_res['beforeScope']} after={q_res['afterScope']}")
    check("Quick Core parent context leaves missing-survey hole unavailable", q_res["nosurvPos"] is None, str(q_res["nosurvPos"]))
    check("Reviewed hard-contact route at 1.5 m uses measured survey positions and conserves 4 m support",
          all(r["status"] == "survey" for r in q_res["reviewed"])
          and abs(sum(r["sup"] for r in q_res["reviewed"]) - 4.0) < 1e-6
          and [round(r["z"], 6) for r in q_res["reviewed"]] == [99.5, 98.75, 98.0, 97.0, 96.25],
          str(q_res["reviewed"]))
    check("Reviewed route leaves multi-interval NOSURV unavailable even with fabricated midpoints",
          len(q_res["reviewedNosurv"]) == 4
          and all(r["coords"] is None and r["status"] == "unavailable-within-measured-stations" for r in q_res["reviewedNosurv"]),
          str(q_res["reviewedNosurv"]))

    # 6) Exported CSV on Core parent context route with multi-interval fabricated NOSURV midpoints
    #    must keep NOSURV midx/midy/midz blank under '# coordinate-basis: survey'.
    fab_csv = tmp / "t154-core-fab-nosurv.csv"
    fab_csv.write_text(
        "hole_id,from_m,to_m,midx,midy,midz,au_gpt\n"
        "G0,0,4,1000,1000,98,2.0\n"
        "NOSURV,0,2,1000,1000,99,1.0\n"
        "NOSURV,2,4,1000,1000,97,1.0\n"
    )
    a.evaluate("showTab(2)")
    a.locator("#fileInput").set_input_files(str(fab_csv))
    a.wait_for_function("() => DATA.rows.length === 3 && DATA.rows.some(r => r[colIdx('hole_id')] === 'NOSURV')", timeout=60000)
    a.evaluate("""(bundleJson) => {
      window.__t154OldCtx = OrebitHandoff.contexts;
      OrebitHandoff.contexts = () => [{ project: JSON.parse(bundleJson) }];
      _coreParentCurveCache = { revision: null, curves: null };
      _assaySurveyCurves = null;
    }""", core_bundle_json)
    with a.expect_download(timeout=60000) as adl4:
        a.evaluate("exportMasterForEstimation({length: 1, _allowStale: true})")
    a.evaluate("() => { OrebitHandoff.contexts = window.__t154OldCtx; delete window.__t154OldCtx; }")
    a_out4 = tmp / "t154-core-ctx-export.csv"
    adl4.value.save_as(str(a_out4))
    ctx_text = a_out4.read_text(encoding="utf-8-sig")
    ctx_rows = read_csv(a_out4)
    ctx_g0 = [r for r in ctx_rows if r["hole_id"] == "G0"]
    ctx_ns = [r for r in ctx_rows if r["hole_id"] == "NOSURV"]
    check("Core parent context CSV export stamps survey basis, places G0 on trace, and keeps multi-interval NOSURV blank",
          "coordinate-basis: survey" in ctx_text.lower()
          and len(ctx_g0) == 4 and [round(float(r["midz"]), 6) for r in ctx_g0] == [99.5, 98.5, 97.5, 96.5]
          and len(ctx_ns) == 4 and all(r["midx"] == "" and r["midy"] == "" and r["midz"] == "" for r in ctx_ns),
          f"g0={[r['midz'] for r in ctx_g0]} ns={[(r['midx'], r['midy'], r['midz']) for r in ctx_ns]}")
    check("Direct Assay trace checks have no page or swallowed-render errors",
          not a_errs and a.evaluate("window.__t154RenderFailures.length === 0"), str(a_errs))
    a.close()


def case_no_coordinate_jitter(br, tmp):
    print("\n── Resource: exact sample coordinates without jitter (WP-155 / GSQ-06) ──")
    rows = [
        ("P1", 0, 1, 1000.000, 2000.000, 95.000, 1.5),
        ("P2", 0, 1, 1000.004, 2000.000, 95.000, 2.5),
        ("C1", 0, 1, 1010.000, 2000.000, 95.000, 2.0),
        ("C2", 0, 1, 1010.000, 2000.000, 95.000, 4.0),
        ("IND", 0, 1, 1020.000, 2000.000, 95.000, 3.0),
    ]
    source_xyz = {r[0]: (r[3], r[4], r[5]) for r in rows}
    fwd_csv = tmp / "t155-fwd.csv"
    rev_csv = tmp / "t155-rev.csv"
    hdr = "hole_id,from_m,to_m,midx,midy,midz,au_gpt\n"
    fwd_csv.write_text(hdr + "".join(f"{r[0]},{r[1]},{r[2]},{r[3]:.3f},{r[4]:.3f},{r[5]:.3f},{r[6]}\n" for r in rows))
    rev_csv.write_text(hdr + "".join(f"{r[0]},{r[1]},{r[2]},{r[3]:.3f},{r[4]:.3f},{r[5]:.3f},{r[6]}\n" for r in reversed(rows)))

    def load_and_read(csv_path, check_ui=False):
        pg = br.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(RESOURCE, wait_until="domcontentloaded", timeout=60000)
        ready(pg)
        pg.evaluate("""() => {
          document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e=>e.remove());
          window.__t155RenderFailures = [];
          const old = window.safeRender;
          window.safeRender = function(l, fn) { return old(l, () => { try { return fn(); } catch (e) { window.__t155RenderFailures.push(String(l)+':'+e.message); throw e; } }); };
          safeRender('t155-canary', () => { throw Error('canary'); });
          showTab(2);
        }""")
        canary_ok = pg.evaluate("window.__t155RenderFailures.some(v => v.includes('canary'))")
        pg.evaluate("window.__t155RenderFailures = []")
        pg.locator("#fileInput").set_input_files(str(csv_path))
        pg.wait_for_function("() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length === 5", timeout=60000)
        pg.evaluate("() => { setupState.element = 'au_gpt'; setupState.domain = 'all'; }")
        info = pg.evaluate("""() => {
          const samples = getSamples();
          const countOnly = getSamples({ countOnly: true });
          const byId = {};
          for (const s of samples) byId[String(s.rid)] = [s.x, s.y, s.z];
          const cg = typeof coincidentSampleGroups === 'function' ? coincidentSampleGroups(samples) : null;
          return { samplesLen: samples.length, countOnly, byId, cg, validRows: rowsFiltered().length };
        }""")
        ui_info = None
        est_info = None
        if check_ui:
            pg.evaluate("""() => {
              variogramState.model = { type: 'spherical', nugget: 0.1, sill: 1.0, range: 50 };
              blockState.blocks = [
                { cx: 1010, cy: 2000, cz: 95, idx: 0 },
                { cx: 1000, cy: 2000, cz: 95, idx: 1 },
              ];
              blockState.size = [5, 5, 5];
              blockState.origin = [997.5, 1997.5, 92.5];
              blockState.dims = [3, 1, 1];
              blockState.density = 2.7;
              blockState.densityUserSet = true;
              confirmEstimationCost = async () => true;
            }""")
            en_warn = pg.evaluate("""() => { applyLanguage('en'); showTab(6); const el = document.getElementById('coincidentSamplesWarn'); return el ? el.textContent : ''; }""")
            id_warn = pg.evaluate("""() => { applyLanguage('id'); showTab(6); const el = document.getElementById('coincidentSamplesWarn'); return el ? el.textContent : ''; }""")
            ui_info = {"en": en_warn, "id": id_warn}
            est_info = pg.evaluate("""async () => {
              const runWith = async (disableWorker) => {
                window._orebitDisableKrigingWorker = disableWorker;
                estimState.done = false;
                await runEstimation();
                const start = Date.now();
                while (!estimState.done && Date.now() - start < 30000) await new Promise(r => setTimeout(r, 100));
                const R = estimState.results;
                return {
                  engine: estimState.lastEngine,
                  done: estimState.done,
                  estimated: R?.estimated ?? null,
                  okUnavailable: R?.okUnavailable ?? null,
                  ok: R ? Array.from(R.ok).map(v => Number.isFinite(v) ? v : null) : null,
                  variance: R ? Array.from(R.variance).map(v => Number.isFinite(v) ? v : null) : null,
                  idw: R ? Array.from(R.idw).map(v => Number.isFinite(v) ? v : null) : null,
                  nn: R ? Array.from(R.nn).map(v => Number.isFinite(v) ? v : null) : null,
                };
              };
              const serial = await runWith(true);
              const worker = await runWith(false);
              const okWarnText = document.getElementById('okUnavailableWarn')?.textContent || '';
              const resOkWarnText = document.getElementById('estimResultsOkUnavailable')?.textContent || '';
              // Verify nonsingular distinct 4 mm near-pair (P1/P2 only, excluding C1/C2) stays finite
              const setEl = (id, v) => { const el = document.getElementById(id); if (el) el.value = String(v); };
              const oldSearch = { ...searchState };
              const oldInputs = ['srMaj', 'srSemi', 'srMin', 'sMinN', 'sMaxN'].map(id => [id, document.getElementById(id)?.value]);
              setEl('srMaj', 2); setEl('srSemi', 2); setEl('srMin', 2); setEl('sMinN', 2); setEl('sMaxN', 4);
              searchState.rMaj = 2; searchState.rSemi = 2; searchState.rMin = 2;
              searchState.minNeighbors = 2; searchState.maxNeighbors = 4;
              searchState.secondPass = false;
              blockState.blocks = [{ cx: 1000.002, cy: 2000, cz: 95, idx: 0 }];
              const nearSerial = await runWith(true);
              const nearWorker = await runWith(false);
              Object.assign(searchState, oldSearch);
              for (const [id, v] of oldInputs) if (v != null) setEl(id, v);
              const valP3 = validateDataP3();
              delete window._orebitDisableKrigingWorker;
              return { serial, worker, okWarnText, resOkWarnText, nearSerial, nearWorker, valP3 };
            }""")
        render_fails = pg.evaluate("window.__t155RenderFailures")
        pg.close()
        return info, ui_info, est_info, canary_ok, errs, render_fails

    fwd, ui, est, canary_ok, fwd_errs, fwd_rf = load_and_read(fwd_csv, check_ui=True)
    rev, _, _, _, rev_errs, rev_rf = load_and_read(rev_csv, check_ui=False)

    check("Resource canary active (WP-155)", canary_ok)
    fwd_xyz = {k: tuple(v) for k, v in fwd["byId"].items()}
    rev_xyz = {k: tuple(v) for k, v in rev["byId"].items()}
    check("Sample XYZ are exact and independent of row order (no 0.001 m jitter)",
          fwd_xyz == rev_xyz == source_xyz,
          f"fwd={fwd_xyz} rev={rev_xyz} expected={source_xyz}")
    check("getSamples({countOnly:true}) equals sample count and valid source rows",
          fwd["countOnly"] == fwd["samplesLen"] == fwd["validRows"] == 5,
          str(fwd))
    cg = fwd["cg"] or {}
    near_flagged = any("P1" in (g.get("holeIds") or []) or "P2" in (g.get("holeIds") or []) for g in (cg.get("groups") or []))
    check("Exact coincident detection finds 1 group (C1/C2) and does not flag near-pair P1/P2",
          cg.get("groupCount") == 1 and cg.get("totalRows") == 2 and not near_flagged,
          str(cg))
    check("Coincident-location diagnostic banner renders in EN and ID",
          "C1" in ui["en"] and "C2" in ui["en"] and "C1" in ui["id"] and "C2" in ui["id"] and ui["en"] != ui["id"],
          str(ui))
    serial, worker = est["serial"], est["worker"]
    check("Singular coincident neighborhood yields explicit unavailable OK (no fake zero variance) with serial==worker parity",
          serial["done"] and worker["done"]
          and serial["engine"] == "main-thread" and worker["engine"] == "worker"
          and serial["ok"] == worker["ok"]
          and serial["variance"] == worker["variance"]
          and serial["okUnavailable"] == worker["okUnavailable"]
          and (serial["okUnavailable"] or 0) >= 1
          and serial["ok"][0] is None and serial["variance"][0] is None,
          f"serial={serial} worker={worker}")
    near_s, near_w = est["nearSerial"], est["nearWorker"]
    check("Distinct 4 mm near-pair (P1/P2 without C1/C2) remains nonsingular with finite OK and variance (serial==worker)",
          near_s["engine"] == "main-thread" and near_w["engine"] == "worker"
          and near_s["okUnavailable"] == 0 and near_w["okUnavailable"] == 0
          and near_s["ok"][0] is not None and near_s["variance"][0] is not None
          and near_s["ok"] == near_w["ok"] and near_s["variance"] == near_w["variance"],
          f"near_s={near_s} near_w={near_w}")
    val_issues = est["valP3"]["issues"]
    dup_issue = next((i for i in val_issues if i.get("rows") == [3, 4]), None)
    check("Existing validateDataP3 reports coincident rows [3, 4] without claiming auto-jittering, and #okUnavailableWarn persists in results",
          dup_issue is not None and "auto-jitter" not in dup_issue["detail"].lower()
          and bool(est["okWarnText"]) and bool(est["resOkWarnText"]),
          f"dup={dup_issue} okWarn={est['okWarnText']!r} resOkWarn={est['resOkWarnText']!r}")
    check("WP-155 Resource checks have no page or swallowed-render errors",
          not fwd_errs and not rev_errs and not fwd_rf and not rev_rf,
          f"errs={fwd_errs + rev_errs} rf={fwd_rf + rev_rf}")


def case_holdout_shared_parents(br, tmp):
    print("\n── Resource: exclude shared assay parents in cross-validation (WP-156 / GSQ-07) ──")
    import json as _json
    # 6 isolated pairs of vertical holes (20 m inside pair, 100 m between pairs).
    # Each hole has 1 parent assay split into 4 x 1 m composites.
    # Squared errors across the 12 holes: 2*(5^2)*2 + 4*(2^2)*2 = 100 + 32 = 132.
    # Across 4 composites/hole: 528 / 48 = 11 -> exact independent NN RMSE = sqrt(11) g/t.
    pair_grades = [(10, 15), (10, 15), (10, 12), (10, 12), (10, 12), (10, 12)]
    vert_csv = tmp / "t156-vertical.csv"
    lines = ["hole_id,from_m,to_m,midx,midy,midz,au_gpt,parent_observation_ids\n"]
    for pi, (g0, g1) in enumerate(pair_grades):
        bx = 1000 + pi * 100
        for hi, (dx, g) in enumerate(((0, g0), (20, g1))):
            hid = f"G{pi * 2 + hi}"
            pid = f'["assay:0:{hid}:0:4"]'
            for k in range(4):
                lines.append(f'{hid},{k},{k + 1},{bx + dx},2000,{99.5 - k},{g},"{pid.replace(chr(34), chr(34) * 2)}"\n')
    vert_csv.write_text("".join(lines), encoding="utf-8")

    # 1) Parent-aware CV on the 48-composite / 12-parent vertical fixture
    pg = br.new_page()
    errs = []
    pg.on("pageerror", lambda e: errs.append(str(e)))
    pg.goto(RESOURCE, wait_until="domcontentloaded", timeout=60000)
    ready(pg)
    pg.evaluate("""() => {
      document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e=>e.remove());
      window.__t156RenderFailures = [];
      const old = window.safeRender;
      window.safeRender = function(l, fn) { return old(l, () => { try { return fn(); } catch (e) { window.__t156RenderFailures.push(String(l)+':'+e.message); throw e; } }); };
      safeRender('t156-canary', () => { throw Error('canary'); });
      showTab(2);
    }""")
    canary_ok = pg.evaluate("window.__t156RenderFailures.some(v => v.includes('canary'))")
    pg.evaluate("window.__t156RenderFailures = []")
    pg.locator("#fileInput").set_input_files(str(vert_csv))
    pg.wait_for_function("() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length === 48", timeout=60000)
    res = pg.evaluate("""async () => {
      setupState.element = 'au_gpt'; setupState.domain = 'all';
      variogramState.model = { type: 'spherical', nugget: 0.1, sill: 10.0, range: 60 };
      searchState.rMaj = 40; searchState.rSemi = 40; searchState.rMin = 40;
      searchState.azDeg = 0; searchState.dipDeg = 0; searchState.rakeDeg = 0;
      searchState.minNeighbors = 2; searchState.maxNeighbors = 8;
      searchState.useOctant = false; searchState.maxPerHole = 0;
      showTab(7);
      const lim = document.getElementById('cvLimit'); if (lim) lim.value = '200';
      runCrossVal();
      const start = Date.now();
      while (crossvalState._running && Date.now() - start < 30000) await new Promise(r => setTimeout(r, 50));
      return {
        diag: crossvalState.diagnostics || null,
        nnRmse: crossvalState.metrics?.nn?.rmse ?? null,
        validPairs: crossvalState.results?.actual?.length ?? 0,
      };
    }""")
    check("WP-156 canary active", canary_ok)
    diag = res["diag"] or {}
    check("WP-156 vertical 12-parent fixture: mode=='parent', 12 unique parents, 48 valid pairs, NN RMSE == sqrt(11) g/t",
          diag.get("mode") == "parent"
          and diag.get("uniqueParents") == 12
          and res["validPairs"] == 48
          and (diag.get("skipped", 0) + res["validPairs"]) == diag.get("targetCount") == 48
          and res["nnRmse"] is not None
          and abs(res["nnRmse"] - (11.0 ** 0.5)) < 1e-9,
          str(res))

    # 2) Direct intersection test for multi-parent rows: [A,B], [B,C], [C], [D]
    mp_res = pg.evaluate("""() => {
      if (typeof _buildParentExclusionSet !== 'function') return null;
      const sampleParents = [['A', 'B'], ['B', 'C'], ['C'], ['D']];
      const map = new Map();
      sampleParents.forEach((ps, i) => ps.forEach(p => { if (!map.has(p)) map.set(p, []); map.get(p).push(i); }));
      const excluded = Array.from(_buildParentExclusionSet(0, sampleParents[0], map)).sort((a, b) => a - b);
      return { excluded };
    }""")
    check("WP-156 multi-parent direct intersection: [A,B] excludes {0,1}, keeps 2 ([C]) eligible",
          mp_res is not None and mp_res["excluded"] == [0, 1], str(mp_res))

    # 3) Parentless CSV -> mode=='row' (no independence claim)
    no_parent_csv = tmp / "t156-noparent.csv"
    np_lines = ["hole_id,from_m,to_m,midx,midy,midz,au_gpt\n"]
    for i in range(12):
        np_lines.append(f"H{i},0,1,{1000 + i * 10},2000,95,{10 + (i % 3)}\n")
    no_parent_csv.write_text("".join(np_lines), encoding="utf-8")
    pg.evaluate("showTab(2)")
    pg.locator("#fileInput").set_input_files(str(no_parent_csv))
    pg.wait_for_function("() => DATA.rows.length === 12", timeout=60000)
    row_res = pg.evaluate("""async () => {
      setupState.element = 'au_gpt'; setupState.domain = 'all';
      variogramState.model = { type: 'spherical', nugget: 0.1, sill: 2.0, range: 60 };
      searchState.rMaj = 40; searchState.rSemi = 40; searchState.rMin = 40;
      searchState.minNeighbors = 2; searchState.maxNeighbors = 8;
      showTab(7);
      runCrossVal();
      const start = Date.now();
      while (crossvalState._running && Date.now() - start < 30000) await new Promise(r => setTimeout(r, 50));
      return { diag: crossvalState.diagnostics || null, validPairs: crossvalState.results?.actual?.length ?? 0 };
    }""")
    check("WP-156 parentless CSV labels mode=='row' with uniqueParents==None",
          (row_res["diag"] or {}).get("mode") == "row"
          and (row_res["diag"] or {}).get("uniqueParents") is None
          and row_res["validPairs"] == 12,
          str(row_res))

    # 4) Partial / malformed parent column -> mode=='unavailable'
    bad_parent_csv = tmp / "t156-badparent.csv"
    bp_lines = ["hole_id,from_m,to_m,midx,midy,midz,au_gpt,parent_observation_ids\n"]
    for i in range(12):
        val = '["p:' + str(i) + '"]' if i != 3 else 'not-json'
        bp_lines.append(f'H{i},0,1,{1000 + i * 10},2000,95,{10 + (i % 3)},"{val.replace(chr(34), chr(34) * 2)}"\n')
    bad_parent_csv.write_text("".join(bp_lines), encoding="utf-8")
    pg.evaluate("showTab(2)")
    pg.locator("#fileInput").set_input_files(str(bad_parent_csv))
    pg.wait_for_function("() => DATA.rows.length === 12 && colIdx('parent_observation_ids') >= 0", timeout=60000)
    bad_res = pg.evaluate("""async () => {
      setupState.element = 'au_gpt'; setupState.domain = 'all';
      variogramState.model = { type: 'spherical', nugget: 0.1, sill: 2.0, range: 60 };
      searchState.rMaj = 40; searchState.rSemi = 40; searchState.rMin = 40;
      searchState.minNeighbors = 2; searchState.maxNeighbors = 8;
      showTab(7);
      runCrossVal();
      const start = Date.now();
      while (crossvalState._running && Date.now() - start < 30000) await new Promise(r => setTimeout(r, 50));
      return { diag: crossvalState.diagnostics || null, metrics: crossvalState.metrics };
    }""")
    check("WP-156 malformed parent_observation_ids records mode=='unavailable' without row-only fallback",
          (bad_res["diag"] or {}).get("mode") == "unavailable" and bad_res["metrics"] is None,
          str(bad_res))
    check("WP-156 Resource checks have no page or swallowed-render errors",
          not errs and pg.evaluate("window.__t156RenderFailures.length === 0"), str(errs))
    pg.close()


def main():
    tmp = Path(tempfile.mkdtemp(prefix="estimation-inputs-"))
    pos = write_master(tmp / "master.csv")
    n_dense = write_dense_composites(tmp / "dense.csv")
    with sync_playwright() as p:
        br = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])

        print("\n── Assay: composite positions and coverage ──")
        pg = br.new_page(accept_downloads=True)
        pg.goto(ASSAY, wait_until="domcontentloaded", timeout=60000)
        ready(pg)
        pg.evaluate("showTab(2)")
        time.sleep(1.0)
        pg.locator("#fileInput").set_input_files(str(tmp / "master.csv"))
        pg.wait_for_function("() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length === 3", timeout=60000)
        time.sleep(1.5)
        with pg.expect_download(timeout=60000) as dl:
            pg.evaluate("exportMasterForEstimation({length: 2})")
        out = tmp / "comp.csv"
        dl.value.save_as(str(out))
        comps = read_csv(out)
        check("20 composites of 2 m over 40 m", len(comps) == 20, str(len(comps)))
        errs = []
        for c in comps:
            mid = (float(c["from_m"]) + float(c["to_m"])) / 2
            ex, _, ez = pos(mid)
            errs.append(max(abs(float(c["midx"]) - ex), abs(float(c["midz"]) - ez)))
        check("every composite sits at its own mid-depth on the hole (was: its raw interval's mid-point)",
              max(errs) < 1e-3, f"max error {max(errs):.4f} m")
        zs = [c["midz"] for c in comps]
        check("no two composites share a coordinate", len(set(zs)) == len(zs), f"{len(set(zs))} distinct of {len(zs)}")
        una = [c for c in comps if float(c["from_m"]) >= 20]
        check("composites inside the unassayed interval report coverage 0 (was 1.0)",
              una and all(float(c["coverage"]) == 0 and c["cu_pct"] == "" for c in una),
              str([(c["coverage"], c["cu_pct"]) for c in una[:3]]))
        asy = [c for c in comps if float(c["to_m"]) <= 20]
        check("assayed composites keep coverage 1", all(float(c["coverage"]) == 1 for c in asy))
        pg.close()

        print("\n── Resource: leave-one-out on a dense dataset ──")
        pg = br.new_page()
        pg.goto(RESOURCE, wait_until="domcontentloaded", timeout=60000)
        ready(pg)
        pg.evaluate("showTab(2)")
        time.sleep(1.0)
        pg.locator("#fileInput").set_input_files(str(tmp / "dense.csv"))
        pg.wait_for_function(f"() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length === {n_dense}", timeout=60000)
        time.sleep(1.5)
        pg.evaluate("showTab(3)")
        time.sleep(1.0)
        pg.evaluate("() => { const s = document.getElementById('setupElement'); if (s) { s.value = 'cu_pct'; s.dispatchEvent(new Event('change')); } }")
        time.sleep(1.0)
        pg.evaluate("showTab(4)")
        time.sleep(1.0)
        vg = "async () => { await computeVariogram(); await autoFitVariogram(false); return JSON.stringify(variogramState.model); }"
        m1 = pg.evaluate(vg)
        m2 = pg.evaluate(vg)
        check("same data, same variogram above the 5,000-sample cap (was Math.random)", m1 == m2, f"{m1} vs {m2}")
        time.sleep(1.0)
        pg.evaluate("showTab(7)")
        time.sleep(1.0)

        def cv_run():
            pg.evaluate("() => { crossvalState.metrics = null; }")
            pg.evaluate("async () => { await runCrossVal(); }")
            pg.wait_for_function("() => crossvalState && crossvalState.metrics && !crossvalState._running", timeout=120000)
            return pg.evaluate("({pairs: crossvalState.results.actual.length, ok: crossvalState.metrics.ok})")
        a = cv_run()
        check("the 200 left-out samples find neighbours among ALL samples (was: only among the 200)",
              a["pairs"] >= 190, f"{a['pairs']} valid pairs of 200")
        check("cross-validation on a smooth field is informative (OK r2 > 0.5)", a["ok"]["r2"] > 0.5, f"r2={a['ok']['r2']:.3f}")
        b = cv_run()
        check("same data, same cross-validation numbers (was Math.random)",
              a["pairs"] == b["pairs"] and abs(a["ok"]["rmse"] - b["ok"]["rmse"]) < 1e-12,
              f"rmse {a['ok']['rmse']:.6f} vs {b['ok']['rmse']:.6f}")
        pg.close()

        print("\n── Resource: domain boundary ──")
        pts = write_two_domains(tmp / "two-domains.csv")
        pg = br.new_page()
        pg.goto(RESOURCE, wait_until="domcontentloaded", timeout=60000)
        ready(pg)
        pg.evaluate("showTab(2)")
        time.sleep(1.0)
        pg.locator("#fileInput").set_input_files(str(tmp / "two-domains.csv"))
        pg.wait_for_function(f"() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length === {len(pts)}", timeout=60000)
        time.sleep(1.0)
        pg.evaluate("showTab(3)")
        time.sleep(1.0)
        pg.evaluate("""() => { const s = document.getElementById('setupElement'); if (s) { s.value = 'cu_pct'; s.dispatchEvent(new Event('change')); }
                              const d = document.getElementById('setupDomain'); if (d) { d.value = 'M1'; d.dispatchEvent(new Event('change')); } }""")
        time.sleep(1.0)
        pg.evaluate("showTab(4)")
        time.sleep(0.8)
        # A fixed model: this checks the boundary, not the variogram fit.
        pg.evaluate("() => { variogramState.model = {type: 'spherical', nugget: 0.1, sill: 1, range: 150}; }")
        pg.evaluate("showTab(5)")
        time.sleep(0.8)
        # Full-height columns: the default 3D envelope stops each column at its own M1
        # samples, so it holds no M0 ground for the boundary to remove.
        # test_resource_kriging_worker.py covers the boundary under the default envelope.
        pg.evaluate("setResourceEnvelope('xy', 25)")
        pg.evaluate("""async () => { ['bmX','bmY'].forEach(id => document.getElementById(id).value = 25);
                                     document.getElementById('bmZ').value = 4; await generateBlocks(); }""")
        pg.evaluate("showTab(6)")
        time.sleep(0.8)

        def run(bound):
            pg.evaluate("""(b) => { const set = (id, v) => { const el = document.getElementById(id); if (el.type === 'checkbox') el.checked = v; else el.value = v; };
                set('srMaj', 120); set('srSemi', 120); set('srMin', 120); set('sAz', 0); set('sDip', 0); set('sMinN', 2); set('sMaxN', 12);
                set('sDomainBound', b); estimState.done = false; }""", bound)
            pg.evaluate("async () => { await runEstimation(); }")
            pg.wait_for_function("() => estimState.done === true", timeout=120000)
            return pg.evaluate("""(() => { const r = estimState.results, out = [];
                for (let i = 0; i < blockState.blocks.length; i++) if (Number.isFinite(r.ok[i])) { const b = blockState.blocks[i]; out.push([b.cx, b.cy, b.cz, r.ok[i]]); }
                return {blocks: out, outside: r.outsideDomain || 0}; })()""")
        off, on = run(False), run(True)
        check("without the boundary, M1 grade reaches M0 ground", len(off["blocks"]) > len(on["blocks"]),
              f"{len(off['blocks'])} blocks off vs {len(on['blocks'])} on")
        wrong = 0
        for bx, by, bz, _ in on["blocks"]:
            near = min(pts, key=lambda q: (q[0] - bx) ** 2 + (q[1] - by) ** 2 + (q[2] - bz) ** 2)
            wrong += near[3] != "M1"
        check("with the boundary, every estimated block's nearest composite is M1 (computed here)",
              on["blocks"] and wrong == 0, f"{wrong} of {len(on['blocks'])} blocks sit next to M0")
        check("the boundary reports how many blocks it removed", on["outside"] > 0, str(on["outside"]))
        pg.close()

        print("\n── Resource: down-hole variogram on inclined holes ──")
        holes = write_inclined(tmp / "inclined.csv")
        pg = load_resource(br, tmp / "inclined.csv", sum(len(v) for v in holes.values()))
        pg.evaluate("async () => { await computeDownholeVariogram(); }")
        dh = pg.evaluate("(() => { const d = variogramState.downhole; return {lag: d.lagSize, maxH: d.maxDist, total: d.totalPairs, gammas: d.gammas, nug: d.suggestedNugget}; })()")
        want_total, want_g, want_nug = downhole_expected(holes, dh["lag"], dh["maxH"])
        check("every within-hole pair of the inclined holes is counted (was: <5 m horizontal only)",
              dh["total"] == want_total, f"app {dh['total']} vs {want_total} computed here")
        check("down-hole gammas match the ones computed here",
              len(dh["gammas"]) == len(want_g) and all(abs(a - b) <= 1e-9 * max(1, b) for a, b in zip(dh["gammas"], want_g)),
              f"{[round(x, 5) for x in dh['gammas'][:3]]} vs {[round(x, 5) for x in want_g[:3]]}")
        check("down-hole nugget = min of the first three lags", abs(dh["nug"] - want_nug) <= 1e-12, f"{dh['nug']:.5f}")
        fit = pg.evaluate("""async () => { await computeVariogram(); await autoFitVariogram(false);
            return {m: variogramState.model, from: variogramState.fitNuggetFrom}; }""")
        check("auto-fit holds the nugget at the down-hole value", fit["from"] == "downhole" and abs(fit["m"]["nugget"] - dh["nug"]) < 1e-12,
              f"nugget {fit['m']['nugget']:.5f} from {fit['from']}")
        pg.close()

        print("\n── Resource: a fit on an edge of the search is flagged ──")
        pg = load_resource(br, tmp / "noise.csv", write_noise(tmp / "noise.csv"))
        res = pg.evaluate("""async () => { await computeVariogram(); await autoFitVariogram(true);
            return {at: variogramState.fitAtBounds || [], m: variogramState.model,
                    note: (document.getElementById('varStatus') || {}).textContent || ''}; }""")
        check("pure noise: the fit lands on an edge of the search and says so", len(res["at"]) > 0, f"{res['at']} {res['m']}")
        check("…with a warning under the fit", "edge of what auto-fit searches" in res["note"] or "batas pencarian auto-fit" in res["note"],
              res["note"][-160:])
        pg.close()
        case_single_interval_trace(br, tmp)
        case_no_coordinate_jitter(br, tmp)
        case_holdout_shared_parents(br, tmp)
        br.close()
    print(f"\n  ESTIMATION INPUTS: {PASSED} passed, {FAILED} failed")
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
