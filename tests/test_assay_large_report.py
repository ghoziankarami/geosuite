"""Real large Assay report/PDF, exact support, bounded work and editable treatments.

Owns its HTTP server. ASSAY_LARGE_REPORT_SITE or OREBIT_TEST_DIST can select a
built artifact for removed-fix controls. No timing threshold or analysis thinning.
"""
import csv
import functools
import http.server
import importlib.util
import os
import tempfile
import threading
import time
from pathlib import Path

import fitz
from playwright.sync_api import TimeoutError as PlaywrightTimeoutError, sync_playwright

def _workflow_options(page, disclosure):
    # Open the native task Options before editing, retaining all science checks.
    target = page.locator('#' + disclosure)
    if target.evaluate('e=>e.tagName==="DETAILS"'):
        if not target.evaluate('e=>e.open'):
            target.locator(':scope > summary').click()
        assert target.evaluate('e=>e.open'), 'Task Options must expose its actual controls'
    else:
        assert target.is_visible(), 'Task Options must expose its actual controls'


ROOT = next(p for p in Path(__file__).resolve().parents if (p / "build/build.mjs").is_file())
SITE = Path(os.environ.get("ASSAY_LARGE_REPORT_SITE", os.environ.get("OREBIT_TEST_DIST", ROOT / "dist")))
# Reuse the tested first-run controls and live safeRender canary, never force tabs.
_spec = importlib.util.spec_from_file_location("large_extent_controls", Path(__file__).with_name("test_resource_large_extent.py"))
controls = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(controls)
N = 150000
PASSED = 0


def check(condition, message):
    global PASSED
    assert condition, message
    PASSED += 1
    print("PASS: " + message, flush=True)


def settled(page):
    page.wait_for_function("()=>!window._domainValidationTimer&&!_plotQueueRunning&&!_plotQueue.length", timeout=45000)


def upload(page, source, rows):
    controls.nav(page, 2)
    page.locator("#fileInput").set_input_files(str(source))
    page.wait_for_function("(n)=>DATA.rows.length===n&&currentTab===3", arg=rows, timeout=60000)


def main():
    started = time.perf_counter()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(controls.Quiet, directory=str(SITE)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with tempfile.TemporaryDirectory(prefix="assay-large-report-") as temp, sync_playwright() as pw:
            folder = Path(temp)
            small = folder / "support-known-answer.csv"
            small.write_text("hole_id,from_m,to_m,au_gpt,cu_pct,lithology,domain,density,midx,midy\n"
                             "A,0,1,0,,L1,D1,2,0,0\nA,1,2,10,2,L2,D2,4,0,0\n"
                             "B,0,0.2,8,1,L1,D1,3,10,-10\nC,0,1,2,1,L1,D1,2,20,-20\n"
                             "C,0.5,1.5,6,3,L1,D1,4,20,-20\n")
            source = folder / "synthetic-150k.csv"
            with source.open("w", newline="") as handle:
                writer = csv.writer(handle)
                writer.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "lithology", "domain", "au_gpt", "cu_pct"])
                for i in range(N):
                    hole, depth = divmod(i, 30)
                    grade = 1 if hole % 2 else 10
                    writer.writerow([f"H{hole}", depth, depth + 1, (hole % 100) * 45.3,
                                     -(hole // 100) * 51.9, -depth - 0.5, "HOST",
                                     "A" if hole % 2 else "B", grade, grade * .2])
            browser = pw.chromium.launch(headless=True, args=["--no-sandbox", "--disable-dev-shm-usage"])
            try:
                context, page = controls.ready(browser, f"http://127.0.0.1:{server.server_port}", "Assay")
                upload(page, small, 5)
                answer = page.evaluate("computeComposites(2,.5,true,false)")
                comps = answer["composites"]
                check(len(comps) == 3 and [c["au_gpt_comp"] for c in comps] == [0, 10, 4], "independent zero-grade/contact/overlap composite answers")
                check([c["density_comp"] for c in comps] == [2, 4, 3] and [c["domain_dominant"] for c in comps] == ["D1", "D2", "D1"], "density support and domain contacts retain their scientific owners")
                check(answer["droppedTailLength"] == .2 and answer["droppedHoles"] == ["B"] and answer["overlapCount"] == 1 and comps[2]["coverage"] == 1.333, "short-tail reconciliation and overlap coverage match independent answers")
                c2_parents = page.evaluate("(c)=>JSON.parse(c.parent_observation_ids)", comps[2])
                check(len(c2_parents) == 2, f"multi-parent overlapping composite retains both parent_observation_ids: {c2_parents}")
                comp_edge_check = page.evaluate("""() => {
                  const prevData = DATA;
                  const refComposites = (rows, cols, length, minLength, breakAtLitho) => {
                    const ci = name => cols.indexOf(name);
                    const hi = ci('hole_id'), fi = ci('from_m'), ti = ci('to_m'), li = ci('lithology'), di = ci('domain');
                    const elemCols = ['au_gpt'];
                    const grouped = new Map();
                    const holes = [];
                    const sourceIndexByRow = new WeakMap();
                    rows.forEach((row, index) => {
                      sourceIndexByRow.set(row, index);
                      const h = row[hi];
                      if (!grouped.has(h)) { grouped.set(h, []); holes.push(h); }
                      grouped.get(h).push(row);
                    });
                    const out = [];
                    for (const h of holes) {
                      const intervals = grouped.get(h).filter(r => typeof r[fi] === 'number' && typeof r[ti] === 'number').sort((a, b) => a[fi] - b[fi]);
                      if (!intervals.length) continue;
                      let segments = [];
                      let segFrom = intervals[0][fi], segTo = intervals[0][ti];
                      let segLith = intervals[0][li], segDom = di >= 0 ? intervals[0][di] : null;
                      for (let idx = 1; idx < intervals.length; idx++) {
                        const f = intervals[idx][fi], t = intervals[idx][ti];
                        const lith = intervals[idx][li], dom = di >= 0 ? intervals[idx][di] : null;
                        if (!(breakAtLitho && li >= 0 && lith !== segLith) && !(di >= 0 && dom !== segDom)) {
                          if (t > segTo) segTo = t;
                        } else {
                          segments.push({ from: segFrom, to: segTo });
                          segFrom = f; segTo = t; segLith = lith; segDom = dom;
                        }
                      }
                      segments.push({ from: segFrom, to: segTo });
                      for (const seg of segments) {
                        let cFrom = seg.from;
                        while (cFrom < seg.to) {
                          const cTo = Math.min(cFrom + length, seg.to), cLen = cTo - cFrom;
                          const sums = Object.create(null), weights = Object.create(null);
                          const lithoTally = Object.create(null), domainTally = Object.create(null);
                          let totalWeight = 0;
                          for (const r of intervals) {
                            const f = r[fi], t = r[ti];
                            if (t <= cFrom || f >= cTo) continue;
                            const ov = Math.min(t, cTo) - Math.max(f, cFrom);
                            if (ov <= 0) continue;
                            totalWeight += ov;
                            for (const e of elemCols) {
                              const v = r[ci(e)];
                              if (typeof v === 'number') { sums[e] = (sums[e] || 0) + v * ov; weights[e] = (weights[e] || 0) + ov; }
                            }
                            if (li >= 0 && r[li]) lithoTally[r[li]] = (lithoTally[r[li]] || 0) + ov;
                            if (di >= 0 && r[di] != null && r[di] !== '') domainTally[r[di]] = (domainTally[r[di]] || 0) + ov;
                          }
                          if (cLen < minLength) { cFrom = cTo; continue; }
                          if (totalWeight > 0) {
                            out.push({
                              hole_id: h,
                              comp_from: +cFrom.toFixed(3),
                              comp_to: +cTo.toFixed(3),
                              litho_dominant: Object.keys(lithoTally).sort((a, b) => lithoTally[b] - lithoTally[a])[0] || null,
                              domain_dominant: Object.keys(domainTally).sort((a, b) => domainTally[b] - domainTally[a])[0] || null,
                              au_gpt_comp: weights.au_gpt ? +(sums.au_gpt / weights.au_gpt).toFixed(4) : null
                            });
                          }
                          cFrom = cTo;
                        }
                      }
                    }
                    return out;
                  };
                  try {
                    const cols = ['hole_id', 'from_m', 'to_m', 'au_gpt', 'lithology', 'domain'];
                    const overlapRows = [
                      ['H_OV', 0, 3, 2, 'L1', 'D1'],
                      ['H_OV', 0.5, 8, 6, 'L1', 'D1'],
                      ['H_OV', 2, 4, 10, 'L2', 'D2'],
                    ];
                    DATA = { ...prevData, columns: cols, cols, rows: overlapRows };
                    const ovGot = computeComposites(1, 0.5, false, false).composites;
                    const ovExp = refComposites(overlapRows, cols, 1, 0.5, false);
                    const overlapMatches = ovGot.length === ovExp.length && ovGot.every((c, i) =>
                      c.hole_id === ovExp[i].hole_id && c.comp_from === ovExp[i].comp_from &&
                      c.comp_to === ovExp[i].comp_to && c.litho_dominant === ovExp[i].litho_dominant &&
                      c.domain_dominant === ovExp[i].domain_dominant && c.au_gpt_comp === ovExp[i].au_gpt_comp
                    );
                    const numRows = [
                      ['H_NUM0', 0, 1, 4, '0', 0],
                      ['H_NUM1', 0, 1, 5, 1, 0],
                      ['H_NUM2', 0, 1, 6, 0, 0],
                    ];
                    DATA = { ...prevData, columns: cols, cols, rows: numRows };
                    const numGot = computeComposites(1, 0.5, false, false).composites;
                    const numExp = refComposites(numRows, cols, 1, 0.5, false);
                    const numericMatches = numGot.length === 3 &&
                      numGot[0].domain_dominant === '0' && typeof numGot[0].domain_dominant === 'string' &&
                      numGot[0].litho_dominant === '0' && typeof numGot[0].litho_dominant === 'string' &&
                      numGot[1].domain_dominant === '0' && typeof numGot[1].domain_dominant === 'string' &&
                      numGot[1].litho_dominant === '1' && typeof numGot[1].litho_dominant === 'string' &&
                      numGot[2].domain_dominant === '0' && typeof numGot[2].domain_dominant === 'string' &&
                      numGot[2].litho_dominant === null &&
                      numGot.every((c, i) => c.litho_dominant === numExp[i].litho_dominant && c.domain_dominant === numExp[i].domain_dominant);
                    return { overlapMatches, numericMatches, ovLen: ovGot.length, ovExpLen: ovExp.length };
                  } finally {
                    DATA = prevData;
                  }
                }""")
                check(comp_edge_check["overlapMatches"] and comp_edge_check["numericMatches"],
                      f"computeComposites overlapping domain-break segments and numeric domain/lithology keys match reference output: {comp_edge_check}")
                upload(page, source, N)
                page.evaluate("""()=>{
                  window.__reportRaw=JSON.stringify(DATA.rows);
                  window.__reportColCalls=0;window.__reportColOwner=colIdx;
                  window.colIdx=function(...args){
                    if(++__reportColCalls>5000000)throw Error('Report full-table work budget exceeded');
                    return __reportColOwner.apply(this,args);
                  };
                  window.__kcmiSqrtCalls=0;window.__origSqrt=Math.sqrt;
                  Math.sqrt=function(x){++__kcmiSqrtCalls;return window.__origSqrt(x);};
                }""")
                controls.nav(page, 13)
                state = page.evaluate("""()=>({
                  rows:DATA.rows.length,holes:new Set(DATA.rows.map(r=>r[__reportColOwner('hole_id')])).size,
                  element:primaryElement(),unit:elementMeta(primaryElement()).unit,
                  count:_compositeCache?.composites.length,
                  mean:_compositeCache?.composites.reduce((s,c)=>s+c.au_gpt_comp,0)/DATA.rows.length,
                  length:_compositeCache?.length,minimum:_compositeCache?.minLength,
                  tail:_compositeCache?.droppedTailLength,gap:_compositeCache?.gapLength,
                  overlap:_compositeCache?.overlapCount,dropped:_compositeCache?.droppedHoles.length,
                  checks:runValidationChecks(),blankCheck:qaqcSummary()?.blankRes?.dl,calls:__reportColCalls,
                  sqrtCalls:__kcmiSqrtCalls,
                  rawUnchanged:__reportRaw===JSON.stringify(DATA.rows),failures:__largeExtentFailures,
                  kcmi:document.getElementById('kcmiCommentary')?.innerText,
                  treatment:document.getElementById('reportTreatment')?.innerText
                })""")
                page.evaluate("window.colIdx=__reportColOwner;Math.sqrt=window.__origSqrt;")
                check(not state["failures"], "actual large Report has no swallowed owner failure")
                check(state["calls"] <= 50000, f"Report, KCMI and validation hoist colIdx outside 150k loops (calls={state['calls']})")
                check(state["sqrtCalls"] < 500000, f"KCMI NN spacing uses bounded k-d tree rather than 25M brute-force sqrt calls (calls={state['sqrtCalls']})")
                check(state["rows"] == N and state["holes"] == 5000 and state["count"] == N and state["mean"] == 5.5, "all150k native rows and composites retain5000 holes and independent mean5.5")
                check(state["length"] == 1 and state["minimum"] == .5 and state["tail"] == state["gap"] == state["overlap"] == state["dropped"] == 0, "default composite support retains every one-metre interval")
                check(state["element"] == "au_gpt" and state["unit"] == "g/t" and state["blankCheck"] is None and state["rawUnchanged"], "large report retains assigned gold units and raw rows without inventing a laboratory detection limit")
                check(len(state["checks"]) == 11 and all(c["severity"] == "pass" for c in state["checks"]), "independently complete fixture passes all11 validation checks")
                check(state["kcmi"] and "5000" in state["kcmi"] and "45" in state["kcmi"] and state["treatment"], "actual KCMI and treatment panels render the full population")
                with page.expect_download(timeout=90000) as result:
                    page.locator("#btnReportPdf").click(timeout=90000)
                pdf = folder / "native-report.pdf"
                result.value.save_as(str(pdf))
                with fitz.open(pdf) as document:
                    text = "\n".join(p.get_text() for p in document)
                    normalized_text = " ".join(text.split())
                    check(pdf.read_bytes().startswith(b"%PDF") and len(document) >= 3, "real report action downloads a genuine multi-page PDF")
                    check("150,000" in text and "5000 holes" in text and "5.500" in text and "Au (g/t) | All loaded rows" in text, "native PDF reports full input scope, hole count, mean and units")
                    check("11 checks passed" in text and text.count("[ OK ]") == 11 and "0 failed" in text, "PDF cover passed count matches the11 detailed validation results")
                    check("Selected-element support: input 150000.0000m; composite 150000.0000m" in normalized_text
                          and "Input 825000.000000; composite 825000.000000" in normalized_text,
                          "PDF support and grade-length conservation match independent full-data answers")
                if page.locator(".support-dismiss-btn").is_visible():
                    page.locator(".support-dismiss-btn").click()
                controls.nav(page, 8)
                settled(page)
                check(page.evaluate("statCDF.data[0].x.length<=2500&&statsSummary(DATA.rows.map(r=>r[colIdx('au_gpt')])).n===150000"), "large statistics retain all grades and bound only chart display")
                page.locator("#assayAdvancedToggle").click()
                controls.nav(page, 9)
                settled(page)
                _workflow_options(page, 'assayTopCutOptions');page.locator("#customCut").fill("9")
                reason='Synthetic reviewed cap for the large-population report check.'
                reason_input = page.locator('#topcutDecisionReason')
                reason_input.click()
                reason_input.fill(reason)
                try:
                    page.wait_for_function('''(value)=>document.querySelector("#topcutDecisionReason")?.value===value&&
                      window._topCutDrafts?.au_gpt?.reason===value''',arg=reason,timeout=5000)
                except PlaywrightTimeoutError as error:
                    state=page.evaluate('''()=>({
                      input:document.querySelector('#topcutDecisionReason')?.value,
                      active:document.activeElement?.id,
                      draft:window._topCutDrafts?.au_gpt?.reason||''
                    })''')
                    raise AssertionError('Native top-cut reason entry did not reach its draft: '+str(state)) from error
                page.locator('#tab9 button[onclick*="applyTopCutReviewed"]').click()
                page.wait_for_function('''(value)=>window._capLog?.au_gpt?.cut===9&&
                  window._capLog?.au_gpt?.reviewReason===value''',arg=reason)
                controls.nav(page, 13)
                capped = page.evaluate("""()=>({mean:_compositeCache.composites.reduce((s,c)=>s+c.au_gpt_comp,0)/150000,
                  records:dataTreatmentLog(),treatment:reportTreatment.innerText})""")
                check(capped["mean"] == 5 and len(capped["records"]) == 1 and capped["records"][0]["before"]["max"] == 10 and capped["records"][0]["after"]["max"] == 9 and capped["treatment"], "actual cap9 recomputes full composites and renders accurate before/after treatment: " + str(capped))
                controls.nav(page, 9)
                page.locator('nav.tabs .tab[onclick="showTab(9)"] .pipeline-badge').click()
                check(page.evaluate('currentTab===9'), "treatment count has the same destination as its tab")
                page.locator('#treatmentIndicator').click()
                page.wait_for_function('()=>currentTab===1')
                check(page.locator('#dashTreatmentWrap').is_visible() and page.evaluate('dataTreatmentLog().length===1'), "separate Data history action opens the actual recorded treatment")
                controls.nav(page, 9)
                page.locator('#tab9 button[data-element="au_gpt"][onclick="undoTopCut(this.dataset.element)"]:visible').first.click()
                controls.nav(page, 13)
                check(page.evaluate("__reportRaw===JSON.stringify(DATA.rows)&&_compositeCache.composites.reduce((s,c)=>s+c.au_gpt_comp,0)/150000===5.5"), "actual undo restores raw rows and rebuilds the report without stale grouping")
                controls.nav(page, 11)
                settled(page)
                page.locator("#domainMethodSelect").select_option("spatial")
                settled(page)
                check(page.evaluate("_domainPreviewAudit.method==='spatial'&&_domainAudit===null&&_domainTagged.length===150000&&new Set(_domainTagged.map(t=>t.domain)).size===4"), "actual spatial-domain control classifies all150k rows without argument overflow")
                page.locator("#domainMethodSelect").select_option("existing")
                settled(page)
                check(page.evaluate("__reportRaw===JSON.stringify(DATA.rows)&&new Set(_domainTagged.map(t=>t.domain)).size===2"), "existing-domain control restores both original labels and every raw value")
                # PERF-03: Dashboard summary must not run statsSummary() full sorts on 150k rows.
                dash_check = page.evaluate("""()=>{
                  const orig = window.statsSummary;
                  let sortCalls = 0;
                  window.statsSummary = function(){ sortCalls++; return orig.apply(this, arguments); };
                  try { showTab(1); } finally { window.statsSummary = orig; }
                  return { sortCalls, tableText: document.getElementById('dashStatsTable')?.innerText || '' };
                }""")
                check(dash_check["sortCalls"] == 0 and "150,000" in dash_check["tableText"] and "5.50" in dash_check["tableText"],
                      f"Assay dashboard computes n/mean/CV without full 150k array sorts: {dash_check}")
                check(not page.audit_errors and not page.evaluate("__largeExtentFailures"), "large report/PDF, cap undo and spatial-domain actions have no page or swallowed-render errors")
                print(f"PASS: {PASSED} large Assay checks in {time.perf_counter()-started:.1f}s", flush=True)
                context.close()
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()


if __name__ == "__main__":
    main()
