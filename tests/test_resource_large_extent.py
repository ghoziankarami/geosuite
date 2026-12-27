"""Native Assay master uploads retain large Resource extents and grid controls.

Uses deterministic synthetic data, actual navigation/import/export controls and
the existing calculation owners. RESOURCE_LARGE_EXTENT_SITE (or OREBIT_TEST_DIST)
can select an immutable built artifact for a removed-fix control. Owns its server.
Wall time is reported, not used as a machine-dependent performance assertion.
"""
import csv
import functools
import http.server
import math
import os
import tempfile
import threading
import time
from pathlib import Path
from journey_test_helpers import open_project_menu, start_header_tour

from playwright.sync_api import sync_playwright

ROOT = next(p for p in Path(__file__).resolve().parents if (p / "build/build.mjs").exists())
SITE = Path(os.environ.get("RESOURCE_LARGE_EXTENT_SITE", os.environ.get("OREBIT_TEST_DIST", ROOT / "dist")))
N = 150000
EXPECTED = [[0, 99 * 45.3], [-49 * 51.9, 0], [-29.5, -0.5]]
PASSED = 0


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def check(condition, message):
    global PASSED
    assert condition, message
    PASSED += 1
    print("PASS: " + message, flush=True)


def nav(page, number):
    # These are main stages in both modules; never force hidden navigation.
    target = page.locator(f'nav.tabs .tab[onclick="showTab({number})"]')
    if page.viewport_size['width'] < 1080 and not target.is_visible():
        page.locator('#mobileBottomNav [data-group="analysis"]').click()
        target = page.locator(f'#mobileNavDrawer .sub-tab[data-tab="{number}"]')
    check(target.is_visible(), f"stage {number} is reachable in the main navigation")
    target.click()
    page.wait_for_function('(n)=>document.getElementById("tab"+n).classList.contains("active")', arg=number)


def ready(browser, base, module, viewport=None, language="en"):
    viewport = viewport or {"width": 1440, "height": 1000}
    context = browser.new_context(accept_downloads=True, service_workers="block", viewport=viewport,
                                  is_mobile=viewport["width"] < 1080, has_touch=viewport["width"] < 1080)
    context.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base + "/") else route.abort())
    page = context.new_page()
    page.audit_errors = []
    page.on("pageerror", lambda error: page.audit_errors.append(str(error)))
    page.goto(base + "/" + module + ".html")
    page.wait_for_function("()=>window.__i18nBooted===true")
    # Open real first-run controls when this build does not open them itself.
    if not page.locator(".lang-picker-overlay").is_visible():
        open_project_menu(page)
        page.locator("#lang-switch").click()
    page.locator(f'.lang-picker-overlay [data-pick="{language}"]').click()
    if not page.locator(".tour-skip").is_visible():
        if viewport["width"] < 1080:
            start_header_tour(page)
        else:
            page.locator("button.orebit-help-bubble").click()
            page.locator('.orebit-help-menu [data-action="tour"]').click()
    page.locator(".tour-skip").click()
    page.wait_for_function("()=>!window._tourActive&&!document.querySelector('.lang-picker-overlay')")
    mode = page.locator('#journeyMode')
    mode.locator('[data-journey-mode="detailed"]').click()
    detailed_nav = mode.locator('[data-journey-mode="detailed"]').get_attribute('aria-pressed') == 'true' and \
                   page.locator('#journeyBar [data-journey-stage]').count() == 7
    if viewport['width'] >= 1080:
        detailed_nav = detailed_nav and page.locator('nav.tabs .workflow-nav-heading').is_visible()
    check(detailed_nav,
          module + " opens Detailed navigation for its native stage journey")
    page.evaluate("""()=>{
      window.__largeExtentFailures=[];
      const owner=window.safeRender;
      window.safeRender=(label,fn)=>owner(label,()=>{
        try{return fn()}catch(error){__largeExtentFailures.push(String(label)+': '+error.message);throw error}
      });
      safeRender('large-extent-canary',()=>{throw Error('large-extent-canary')});
    }""")
    check(page.evaluate("__largeExtentFailures.splice(0).some(x=>x.includes('large-extent-canary'))"), module + " swallowed-render detector has a live canary")
    return context, page


def native_master(browser, base, folder):
    source = folder / "synthetic-large-assay.csv"
    with source.open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "lithology", "domain", "au_gpt", "cu_pct"])
        for i in range(N):
            hole, depth = divmod(i, 30)
            grade = 1 if hole % 2 else 10
            writer.writerow([f"H{hole}", depth, depth + 1, (hole % 100) * 45.3, -(hole // 100) * 51.9, -depth - 0.5, "HOST", "A" if hole % 2 else "B", grade, grade * 0.2])
    context, page = ready(browser, base, "Assay")
    try:
        nav(page, 2)
        page.locator("#fileInput").set_input_files(str(source))
        page.wait_for_function("(n)=>DATA.rows.length===n&&currentTab===3", arg=N, timeout=60000)
        nav(page, 13)
        with page.expect_download(timeout=60000) as result:
            page.locator('#tab13 button[onclick="exportMasterForEstimation()"]:visible').click()
        master = folder / "native-assay-master.csv"
        result.value.save_as(str(master))
        text = master.read_text()
        check("orebit-schema=v1 source=phase2-eda composite=1m" in text and "# units: au_gpt=gpt, cu_pct=pct" in text, "native Assay export records its 1m composite owner and both grade units")
        count = 0
        grade_sum = 0
        holes = set()
        bounds = [[math.inf, -math.inf] for _ in range(3)]
        with master.open() as handle:
            for row in csv.DictReader(line for line in handle if not line.startswith("#")):
                count += 1
                holes.add(row["hole_id"])
                grade_sum += float(row["au_gpt"])
                for axis, column in enumerate(["midx", "midy", "midz"]):
                    value = float(row[column])
                    bounds[axis][0] = min(bounds[axis][0], value)
                    bounds[axis][1] = max(bounds[axis][1], value)
        check(count == N and len(holes) == 5000 and grade_sum / count == 5.5, "native master retains all 150,000 composites, 5,000 holes and the independent 5.5 g/t grade mean")
        check(bounds == EXPECTED, "native master retains independently generated zero and negative coordinate bounds")
        check(not page.audit_errors and not page.evaluate("__largeExtentFailures"), "large native Assay upload/export has no page or swallowed-render failure")
        return master, bounds
    finally:
        context.close()


def inspect_grid(page, bounds):
    result = page.evaluate("""()=>({
      bounds:_resourceExtents(getSamples()), rows:DATA.rows.length,samples:getSamples().length,
      unit:gradeUnitFor(setupState.element),xyz:_blockGridStats(75,75,8),
      preview:(()=>{const mode=blockState.envelopeMode;
        try{blockState.envelopeMode='xy';return _blockGridStats(75,75,8);}
        finally{blockState.envelopeMode=mode;}})(),
      unchanged:window.__largeExtentRaw===JSON.stringify(DATA.rows),failures:__largeExtentFailures
    })""")
    check(result["bounds"] == bounds, "full Resource sample bounds match the independent oracle")
    dims = [math.ceil((hi - lo) / size) + 1 for (lo, hi), size in zip(bounds, [75, 75, 8])]
    check([result["preview"][key] for key in ["nx", "ny", "nz"]] == dims and result["preview"]["total"] == math.prod(dims), "existing grid preview uses the complete independently bounded population")
    dims[2] = math.ceil(30 / 8)
    xyz = result["xyz"]
    check(xyz["origin"] == [bounds[0][0], bounds[1][0], -30] and
          [xyz[k] for k in ("nx", "ny", "nz")] == dims and xyz["total"] == math.prod(dims),
          "XYZ preview keeps collar-to-toe layers with or without horizontal buffer")
    check(result["rows"] == N and result["samples"] == N and result["unit"] == "g/t" and result["unchanged"] and not result["failures"], "extent mode changes preserve every raw row, eligible sample and assigned unit")


def main():
    started = time.perf_counter()
    complete = False
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    try:
        with tempfile.TemporaryDirectory(prefix="resource-large-extent-") as temp, sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"])
            try:
                master, bounds = native_master(browser, base, Path(temp))
                context, page = ready(browser, base, "Resource")
                nav(page, 2)
                page.locator("#fileInput").set_input_files(str(master))
                page.wait_for_function("(n)=>DATA.rows.length===n&&DATA.name==='native-assay-master.csv'", arg=N, timeout=60000)
                page.evaluate("window.__largeExtentRaw=JSON.stringify(DATA.rows)")
                nav(page, 4)
                page.locator('#variogramSampling > summary').click()
                page.locator('#varDir').select_option('custom')
                page.locator('#varMaxH').fill('')
                page.locator('#varComputeBtn').click()
                page.wait_for_function("()=>Number(document.querySelector('#varMaxH').value)===2250", timeout=60000)
                check(not page.audit_errors and page.evaluate('DATA.rows.length') == N,
                      'Custom variogram calculates automatic distance for the full uploaded population without changing it')
                if not page.locator('#variogramAdvanced').evaluate('(e)=>e.open'):
                    page.locator('#variogramAdvanced > summary').click()
                if not page.locator('#variogramMapTool').evaluate('(e)=>e.open'):
                    page.locator('#variogramMapTool > summary').click()
                page.locator('#vmapMaxH').fill('')
                page.locator('button[onclick="computeVariogramMap()"]:visible').click()
                page.wait_for_function('()=>variogramState.variogramMap!==null', timeout=60000)
                map_result = page.evaluate('variogramState.variogramMap')
                check(map_result['maxH'] == 1000 and map_result['samplesUsed'] == 5000 and not page.audit_errors,
                      'Variogram map uses the full uploaded extent before its documented display subsampling')
                # Real navigation catches failures that safeRender deliberately swallows.
                nav(page, 5)
                failures = page.evaluate("__largeExtentFailures")
                check(not failures, "Block Model main navigation renders the uploaded population: " + str(failures))
                check(page.locator("#bmX").is_visible() and page.locator("#bmGenBtn").is_visible(), "large upload exposes real editable block controls and Generate Grid")
                inspect_grid(page, bounds)
                edges = page.evaluate("""()=>{
                  const points=[{x:0,y:-30,z:0},{x:-50,y:0,z:-100},{x:15,y:-5,z:9},{x:NaN,y:Infinity,z:-Infinity},{x:undefined,y:undefined,z:undefined},{x:'-11',y:'19',z:'0'}];
                  const before=JSON.stringify(points),result=_resourceExtents(points);
                  const signed=_resourceExtents([{x:-0,y:0,z:-0},{x:0,y:-0,z:0}]);
                  const empty=_resourceExtents([]);
                  return {result,unchanged:before===JSON.stringify(points),signed:signed.every(a=>Object.is(a[0],-0)&&Object.is(a[1],0)),empty:empty.every(a=>a[0]===Infinity&&a[1]===-Infinity)};
                }""")
                check(edges["result"] == [[-50,15],[-30,19],[-100,9]] and edges["unchanged"] and edges["signed"] and edges["empty"], "extent owner retains zero, signed zero, negative and numeric-string values while filtering nonfinite fields without mutation")
                page.locator("#blockAdvanced > summary").click()
                page.locator("#bmExtentMode").select_option("buffered")
                page.locator("#blockAdvanced > summary").click()
                page.locator("#bmExtentBuffer").fill("17.5")
                page.locator("#bmExtentBuffer").press("Tab")
                inspect_grid(page, [[lo - 17.5, hi + 17.5] for lo, hi in bounds])
                page.locator("#blockAdvanced > summary").click()
                page.locator("#bmExtentMode").select_option("sample")
                inspect_grid(page, bounds)
                for selector, value in [("#bmX","75"),("#bmY","75"),("#bmZ","8")]:
                    page.locator(selector).fill(value)
                check(page.locator("#blockPreview").inner_text().strip() != "", "actual size edits refresh the visible grid preview")
                page.locator("#bmGenBtn").click()
                page.wait_for_function("()=>!!blockState.blocks?.length", timeout=60000)
                grid = page.evaluate("""()=>({
                  dims:blockState.dims,origin:blockState.origin,size:blockState.size,count:blockState.blocks.length,
                  aligned:blockState.blocks.every(b=>['cx','cy','cz'].every((k,a)=>Math.abs((b[k]-blockState.origin[a])/blockState.size[a]-.5-Math.round((b[k]-blockState.origin[a])/blockState.size[a]-.5))<1e-8)),
                  unchanged:window.__largeExtentRaw===JSON.stringify(DATA.rows),unit:gradeUnitFor(setupState.element),failures:__largeExtentFailures
                })""")
                # WP-148: sparse xyz grids anchor Z to collar-to-toe interval bounds
                # (1m vertical composites: midz in [-29.5, -0.5] -> Z in [-30.0, 0.0], no extra overflow layer).
                z_bounds = [bounds[2][0] - 0.5, bounds[2][1] + 0.5]
                dims = [
                    math.ceil((bounds[0][1] - bounds[0][0]) / 75) + 1,
                    math.ceil((bounds[1][1] - bounds[1][0]) / 75) + 1,
                    max(1, math.ceil((z_bounds[1] - z_bounds[0]) / 8)),
                ]
                expected_origin = [bounds[0][0], bounds[1][0], z_bounds[0]]
                check(grid["dims"] == dims and grid["origin"] == expected_origin and grid["size"] == [75,75,8] and 0 < grid["count"] <= math.prod(dims) and grid["aligned"], "Generate Grid executes the existing owner with the chosen dimensions, origin and cell centres")
                check(grid["unchanged"] and grid["unit"] == "g/t" and not grid["failures"] and not page.audit_errors, "grid generation retains all raw grades/coordinates and units without hidden failures")
                page.evaluate("() => { window.__resourceBeforeRepeat=DATA; window.__resourceOldGrid=blockState.blocks; }")
                nav(page, 2)
                page.locator("#fileInput").set_input_files([])
                page.locator("#fileInput").set_input_files(str(master))
                page.wait_for_function("n=>DATA!==window.__resourceBeforeRepeat&&DATA.rows.length===n&&currentTab===2", arg=N, timeout=60000)
                repeated=page.evaluate("""()=>({rows:DATA.rows.length,oldRows:window.__resourceBeforeRepeat.rows.length,
                  replaced:DATA!==window.__resourceBeforeRepeat,blocks:blockState.blocks,estimate:estimState.done,
                  failures:__largeExtentFailures})""")
                check(repeated["replaced"] and repeated["rows"] == repeated["oldRows"] == N, "repeat upload replaces the prior large dataset without truncating the full population")
                nav(page, 5)
                check(repeated["blocks"] is None and not repeated["estimate"] and page.locator("#bmGenBtn").is_visible() and not page.evaluate("__largeExtentFailures") and not page.audit_errors, "repeat large upload releases stale grid/results and revisiting Block Model stays clean")
                # PERF-02 regressions: full-population preview, exact k-d tree collar spacing, and non-blocking Compute All overlay yield.
                nav(page, 2)
                preview_text = page.locator("#tab2 #dataPreview").inner_text()
                check("150,000" in preview_text and "5000" in preview_text and "5.5" in preview_text, "data preview reports exact 150k composites, 5000 holes and 5.5 mean")
                page.evaluate("""() => {
                  window.__origHypot = Math.hypot;
                  window._setupNnHypotCalls = 0;
                  Math.hypot = function(...xs) {
                    if (++window._setupNnHypotCalls > 500000) throw new Error('Setup NN hypot budget exceeded');
                    return window.__origHypot.apply(this, xs);
                  };
                  setupState.declusterCell = null;
                }""")
                nav(page, 3)
                setup_check = page.evaluate("""() => {
                  Math.hypot = window.__origHypot;
                  const brute = (pts) => {
                    if (pts.length < 2) return 100;
                    let s = 0, c = 0;
                    for (const p of pts) {
                      let nd = Infinity;
                      for (const q of pts) {
                        if (p === q) continue;
                        const d = Math.hypot(p.x - q.x, p.y - q.y);
                        if (d < nd) nd = d;
                      }
                      if (Number.isFinite(nd)) { s += nd; c++; }
                    }
                    return c > 0 ? s / c : 100;
                  };
                  const cases = [
                    Array.from({length: 100}, (_, i) => ({x: (i % 10) * 45.3, y: Math.floor(i / 10) * 51.9})),
                    Array.from({length: 80}, () => ({x: 12.5, y: -34.5})),
                    Array.from({length: 120}, (_, i) => ({x: 10, y: i * 3.7})),
                    Array.from({length: 150}, (_, i) => ({x: Math.sin(i * 12.9898) * 1000, y: Math.cos(i * 78.233) * 1000})),
                  ];
                  const nnExact = cases.every(pts => Math.abs(_meanCollarNNSpacing(pts) - brute(pts)) === 0);
                  return {
                    calls: window._setupNnHypotCalls,
                    declusterCell: setupState.declusterCell,
                    nnExact,
                    text: document.getElementById('setupContent')?.textContent || ''
                  };
                }""")
                check(setup_check["calls"] < 500000 and setup_check["nnExact"] and setup_check["declusterCell"] == 45 and "5000" in setup_check["text"] and "45.3 m" in setup_check["text"],
                      "Setup collar spacing uses bounded exact k-d tree (5000 holes, 45.3 m exact spacing): " + str({k: v for k, v in setup_check.items() if k != "text"}))
                # PERF-03 regression: betweenHoleStats uses exact 3D k-d tree with zero brute-force drift.
                bh_check = page.evaluate("""() => {
                  const brute = (pts, holeIdx) => {
                    const n = pts.length;
                    if (n < 2) return { medNN: 0, p90NN: 0, maxNN: 0 };
                    const stride = Math.max(1, Math.floor(n / 300));
                    const probe = [];
                    for (let i = 0; i < n; i += stride) probe.push(i);
                    const nnDist = [];
                    for (const pi of probe) {
                      const a = pts[pi];
                      let best = Infinity;
                      for (let j = 0; j < n; j++) {
                        if (j === pi) continue;
                        if (holeIdx >= 0 && a.rid !== undefined && pts[j].rid !== undefined && a.rid === pts[j].rid) continue;
                        const dx = a.x - pts[j].x, dy = a.y - pts[j].y, dz = a.z - pts[j].z;
                        const d2 = dx * dx + dy * dy + dz * dz;
                        if (d2 < best) best = d2;
                      }
                      if (best < Infinity) nnDist.push(Math.sqrt(best));
                    }
                    nnDist.sort((a, b) => a - b);
                    return {
                      medNN: nnDist[Math.floor(nnDist.length / 2)] || 0,
                      p90NN: nnDist[Math.floor(nnDist.length * 0.9)] || 0,
                      maxNN: nnDist[nnDist.length - 1] || 0
                    };
                  };
                  const pts = Array.from({length: 420}, (_, i) => ({
                    x: Math.sin(i * 12.9898) * 500,
                    y: Math.cos(i * 78.233) * 500,
                    z: -(i % 15) * 3.5,
                    rid: 'H' + Math.floor(i / 14)
                  }));
                  const sameHole = Array.from({length: 300}, (_, i) => ({ x: i * 10, y: 0, z: -i, rid: 'ONLY1' }));
                  const got = betweenHoleStats(pts, 0);
                  const exp = brute(pts, 0);
                  const gotSame = betweenHoleStats(sameHole, 0);
                  const exactParity = got.medNN === exp.medNN && got.p90NN === exp.p90NN && got.maxNN === exp.maxNN &&
                                      gotSame.medNN === 0 && gotSame.p90NN === 0 && gotSame.maxNN === 0;
                  const s150 = getSamples();
                  const bh150 = betweenHoleStats(s150, colIdx('hole_id'));
                  const nanPts = Array.from({length: 300}, (_, i) => ({
                    x: i === 17 ? NaN : Math.sin(i * 12.9898) * 500,
                    y: i === 111 ? Infinity : Math.cos(i * 78.233) * 500,
                    z: -(i % 15) * 3.5,
                    rid: 'H' + Math.floor(i / 14)
                  }));
                  const gotNan = betweenHoleStats(nanPts, 0);
                  const expNan = brute(nanPts, 0);
                  const nanParity = gotNan.medNN === expNan.medNN && gotNan.p90NN === expNan.p90NN && gotNan.maxNN === expNan.maxNN;
                  const fp0 = _resourceDatasetFingerprint();
                  const orig0 = DATA.rows[0][1], orig1 = DATA.rows[1][1];
                  DATA.rows[0][1] = 888;
                  const fpMut0 = _resourceDatasetFingerprint();
                  DATA.rows[1][1] = 999;
                  const fpMut1 = _resourceDatasetFingerprint();
                  DATA.rows[0][1] = orig0;
                  DATA.rows[1][1] = orig1;
                  const fpRestored = _resourceDatasetFingerprint();
                  const fpMutationOk = fp0 && fpMut0 !== fp0 && fpMut1 !== fpMut0 && fpRestored === fp0;
                  return { exactParity, nanParity, fpMutationOk, bh150 };
                }""")
                check(bh_check["exactParity"] and bh_check["nanParity"] and bh_check["fpMutationOk"] and abs(bh_check["bh150"]["medNN"] - 45.3) < 1e-6,
                      "betweenHoleStats 3D k-d tree (incl. NaN >=256 fallback) & _resourceDatasetFingerprint in-place cell mutations match brute-force/main exactly: " + str(bh_check))
                nav(page, 1)
                page.evaluate("""() => {
                  window.__setupRanYet = false;
                  window.__overlayPaintedBeforeSetup = false;
                  const origSetup = window.renderSetupTab;
                  window.__origRenderSetupTab = origSetup;
                  window.renderSetupTab = function() {
                    window.__setupRanYet = true;
                    return origSetup.apply(this, arguments);
                  };
                  document.getElementById('btnComputeAll').addEventListener('click', () => {
                    setTimeout(() => {
                      window.__overlayPaintedBeforeSetup = !!document.getElementById('computeOverlayCancel') && !window.__setupRanYet;
                    }, 0);
                  }, { capture: true, once: true });
                }""")
                page.locator("#btnComputeAll").click()
                page.wait_for_function("()=>!!document.getElementById('computeOverlayCancel')", timeout=30000)
                page.locator("#computeOverlayCancel").click()
                page.wait_for_function("()=>window.__resourceEstimateAttempt?.status==='cancelled'", timeout=90000)
                yield_ok = page.evaluate("""() => {
                  window.renderSetupTab = window.__origRenderSetupTab;
                  return window.__overlayPaintedBeforeSetup && window.__largeExtentRaw === JSON.stringify(DATA.rows);
                }""")
                check(yield_ok, "Compute All renders #computeOverlayCancel and yields to the event loop before Setup, and cancel preserves all 150k raw rows")
                context.close()
                complete = True
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
        print(f"RESOURCE LARGE EXTENT: {'PASS' if complete else 'FAILED'}; {PASSED} checks passed; {time.perf_counter()-started:.1f}s wall time", flush=True)


if __name__ == "__main__":
    main()
