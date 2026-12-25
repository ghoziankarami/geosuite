"""Uploaded labels stay literal through Resource preview, calculation and project reopen.

Uses only synthetic data and harmless in-page markers, blocks external requests,
and owns its temporary server. RESOURCE_SECURITY_TEST_SITE supports an immutable
artifact or a removed-fix control; the default is the canonical built dist/.
"""
import csv
import functools
import http.server
import io
import json
import os
import tempfile
import threading
from pathlib import Path
from journey_test_helpers import open_project_menu

from playwright.sync_api import sync_playwright

def open_task_options(page, disclosure):
    target = page.locator('#' + disclosure)
    if not target.evaluate('e=>e.open'):
        target.locator(':scope > summary').click()
    assert target.evaluate('e=>e.open'), 'Parameter editing must follow the native task Options'


ROOT = next(p for p in Path(__file__).resolve().parents if (p / "build/build.mjs").exists())
SITE = Path(os.environ.get("RESOURCE_SECURITY_TEST_SITE", ROOT / "dist"))
PAYLOAD = '</textarea><img src=x onerror="window.__resourceInputMarker=(window.__resourceInputMarker||0)+1">DOMAIN<&\'"'
PASSED = 0
FAILURES = []


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def check(condition, message):
    global PASSED
    if condition:
        PASSED += 1
        print("PASS: " + message, flush=True)
    else:
        FAILURES.append(message)
        print("FAIL: " + message, flush=True)


def nav(page, number):
    target = page.locator(f'nav.tabs .tab[onclick="showTab({number})"]')
    if not target.is_visible():
        page.locator("nav.tabs .screening-advanced-toggle").click()
    target.click()
    page.wait_for_function('(n)=>document.getElementById("tab"+n).classList.contains("active")', arg=number)


def ready(context, base):
    page = context.new_page()
    page.audit_errors = []
    page.on("pageerror", lambda err: page.audit_errors.append(str(err)))
    page.goto(base + "/Resource.html")
    page.wait_for_function("()=>window.__i18nBooted===true")
    if page.locator(".lang-picker-overlay").count():
        page.locator('.lang-picker-overlay [data-pick="en"]').click()
    page.evaluate("""()=>{
      window.__resourceInputMarker=0;window.__resourceInputFailures=[];
      const owner=window.safeRender;
      window.safeRender=(name,fn)=>owner(name,()=>{
        try{return fn();}catch(e){window.__resourceInputFailures.push(name+': '+e.message);throw e;}
      });
      safeRender('resource-input-canary',()=>{throw Error('resource-input-canary');});
    }""")
    check(page.evaluate("window.__resourceInputFailures.splice(0).some(x=>x.includes('resource-input-canary'))"), "swallowed-render detector has a live canary")
    return page


def literal_boundary(page, selector, marker, message):
    page.wait_for_timeout(150)
    result = page.locator(selector).evaluate("""el=>({
      elements:el.querySelectorAll('img,script,iframe').length,
      text:el.tagName==='TEXTAREA'?el.value:el.textContent,
      marker:window.__resourceInputMarker
    })""")
    check(result["elements"] == 0 and PAYLOAD in result["text"] and result["marker"] == marker, message)


def select_domain(page):
    nav(page, 3)
    marker = page.evaluate("window.__resourceInputMarker")
    page.locator("#setupDomain").select_option(PAYLOAD)
    literal_boundary(page, "#elementSummary", marker, "selected domain remains literal text without executing markup")


def calculate(page):
    nav(page, 4)
    page.locator("#variogramSampling > summary").click()
    page.locator("#varDir").select_option("vert")
    page.locator("#varLag").fill("2")
    page.locator("#varMaxH").fill("20")
    page.locator('#tab4 button[onclick="computeVariogram()"]').click()
    page.wait_for_function("()=>!!variogramState.experimental")
    for details in page.locator("#varNugget").locator("xpath=ancestor::details").all():
        if details.get_attribute("open") is None:
            details.locator(":scope > summary").click()
    for selector, value in [("#varNugget", "0.01"), ("#varSill", "0.1"), ("#varRange", "100")]:
        page.locator(selector).fill(value)
    page.locator('#tab4 button[onclick="updateModel()"]').click()
    page.wait_for_function("()=>!!variogramState.model")
    nav(page, 5)
    for selector, value in [("#bmX", "25"), ("#bmY", "25"), ("#bmZ", "2.5")]:
        page.locator(selector).fill(value)
    page.locator("#bmGenBtn").click()
    page.wait_for_function("()=>!!blockState.blocks?.length")
    nav(page, 6)
    open_task_options(page,"resourceSearchOptions")
    for selector in ["#srMaj", "#srSemi", "#srMin"]:
        page.locator(selector).fill("100")
    page.locator("#resourceRunEstimate").click()
    page.wait_for_function("()=>estimState.done", timeout=30000)
    check(page.evaluate("estimState.results.estimated>0"), "real uploaded samples produce an estimate through existing controls")
    check(page.evaluate("Array.from(estimState.results.ok).filter(Number.isFinite).length>=20"), "uploaded sensitivity fixture has at least twenty estimated blocks")
    before_sensitivity = page.evaluate("JSON.stringify({rows:DATA.rows,model:variogramState.model,search:searchState,ok:Array.from(estimState.results.ok),signature:estimState.appliedSignature})")
    page.locator('button[onclick="runVariogramSensitivity()"]:visible').click()
    try:
        page.wait_for_function("()=>document.getElementById('sensTornado')?.data?.length===6")
    except Exception:
        print('Sensitivity browser errors:', page.audit_errors, flush=True)
        raise
    check(page.locator('#sensResults tbody tr').count()==6, "native sensitivity click renders all six perturbation scenarios")
    check('Ni (%)' in page.locator('#sensResults thead').inner_text(), "sensitivity output labels the actual selected grade and unit")
    check(page.evaluate("document.getElementById('sensTornado').data.every(t=>t.x.every(Number.isFinite))"), "sensitivity tornado contains finite changes, not an empty success message")
    check(page.evaluate("JSON.stringify({rows:DATA.rows,model:variogramState.model,search:searchState,ok:Array.from(estimState.results.ok),signature:estimState.appliedSignature})")==before_sensitivity, "optional variogram sensitivity preserves uploaded source, model, search and accepted estimates")
    check(not page.audit_errors and not page.evaluate("window.__resourceInputFailures"), "sensitivity completes without uncaught or swallowed rendering failures")
    nav(page, 7)
    open_task_options(page, 'resourceCVOptions')
    # Help text may sit behind its ? mark; the guidance is still the stage's own text.
    cv_help = page.locator('#tab7').text_content()
    check('R² > 0.4' not in cv_help and 'no universal R² acceptance threshold' in cv_help,
          'native LOO help avoids a universal R squared acceptance threshold')
    check('reproducible subsample' in cv_help and 'Same-drillhole neighbours may remain' in cv_help,
          'native LOO help distinguishes limited targets and within-hole validation leakage')
    page.locator('#resourceRunCrossval').click()
    page.wait_for_function('()=>!!crossvalState.metrics&&!crossvalState._running')
    nav(page, 9)
    page.locator('#tab9 button[onclick="runClassification()"]').click()
    page.wait_for_function("()=>!!classState.labels")
    badges = page.locator('#tab9 .quick-insight .class-badge').all_text_contents()
    check(badges == ['H', 'M', 'L'], 'native confidence summary uses computational H/M/L labels, not Mineral Resource categories')
    insight = page.locator('#tab9 .quick-insight').inner_text()
    check('Resource:' not in insight and 'Recommended method:' not in insight,
          'confidence insight does not imply a Mineral Resource or choose an estimator from R squared alone')
    check(not any(word in insight.lower() for word in ['reliable', 'andal']),
          'estimation coverage is not labelled scientific reliability')
    check('R² alone does not select an estimator' in insight,
          'actual completed LOO comparison requires errors, bias and spatial validation')
    before_language = page.evaluate('JSON.stringify({rows:DATA.rows,results:estimState.results,labels:classState.labels,metrics:crossvalState.metrics})')
    open_project_menu(page)
    page.locator('#lang-switch').click()
    if page.locator('.lang-picker-overlay').is_visible():
        page.locator('.lang-picker-overlay [data-pick="id"]').click()
    page.wait_for_function('()=>document.documentElement.lang==="id"')
    insight_id = page.locator('#tab9 .quick-insight').inner_text()
    check(page.locator('#tab9 .quick-insight .class-badge').all_text_contents()==['H','M','L']
          and 'R² saja tidak menentukan estimator' in insight_id and 'andal' not in insight_id.lower(),
          'native Indonesian language change retains H/M/L and the LOO limitation')
    check(page.evaluate('JSON.stringify({rows:DATA.rows,results:estimState.results,labels:classState.labels,metrics:crossvalState.metrics})')==before_language,
          'confidence language-only redraw preserves all raw rows, estimates, class assignments and CV metrics')
    nav(page, 7)
    check('Tidak ada ambang penerimaan R² universal' in page.locator('#tab7').text_content(),
          'Indonesian LOO help preserves the same acceptance limitation')
    nav(page, 9)
    open_project_menu(page)
    page.locator('#lang-switch').click()
    if page.locator('.lang-picker-overlay').is_visible():
        page.locator('.lang-picker-overlay [data-pick="en"]').click()
    page.wait_for_function('()=>document.documentElement.lang==="en"')
    marker = page.evaluate("window.__resourceInputMarker")
    nav(page, 12)
    literal_boundary(page, "#kcmiNarrative", marker, "report textarea preserves the complete domain without a closing-tag injection")


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    try:
        with tempfile.TemporaryDirectory(prefix="resource-input-security-") as temp, sync_playwright() as pw:
            folder = Path(temp)
            fixture_name = "O'Neil & <img src=x onerror=\"window.__resourceInputMarker=(window.__resourceInputMarker||0)+1\">.csv"
            rows = []
            for hole, (x, y) in enumerate([(0, 0), (50, 0), (0, 50), (50, 50)]):
                for interval in range(10):
                    rows.append([f"AUDIT{hole + 1}<&'\"", interval, interval + 1, 500000 + x, 9000000 + y, 100 - interval, "ORE<&'\"", PAYLOAD, 1 + interval / 100 + hole / 20])
            for index, domain in enumerate(["__proto__", "constructor", "toString"]):
                litho = ["__proto__", "constructor", "toString"][index]
                rows.append([domain, 0, 1, 500025 + index, 9000025 + index, 100, litho, domain, 1])
            # A file payload keeps the hostile filename valid on Windows too, where
            # the filesystem rejects quotes and angle brackets in a name.
            buffer = io.StringIO(newline="")
            writer = csv.writer(buffer)
            writer.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "lithology", "domain", "ni_pct"])
            writer.writerows(rows)
            fixture = {"name": fixture_name, "mimeType": "text/csv", "buffer": buffer.getvalue().encode("utf-8")}
            browser = pw.chromium.launch(headless=True, args=["--no-sandbox"])
            context = browser.new_context(accept_downloads=True, viewport={"width":1440,"height":1000})
            external_requests = []
            external_after_boot = []
            booted = False
            def handle_route(route):
                if route.request.url.startswith(base + "/"):
                    route.continue_()
                else:
                    external_requests.append(route.request.url)
                    if booted:
                        external_after_boot.append(route.request.url)
                    route.abort()
            context.route("**/*", handle_route)
            page = ready(context, base)
            booted = True
            nav(page, 2)
            page.locator("#fileInput").set_input_files(fixture)
            page.wait_for_function("args=>DATA.name===args[0]&&DATA.rows.length===43", arg=[fixture_name])
            check(fixture_name in page.locator("#dataTag").inner_text() and "&amp;" not in page.locator("#dataTag").inner_text(), "dataTag textContent renders special characters literally without double-escaping")
            literal_boundary(page, "#tab2 #dataPreview", 0, "CSV upload preview shows literal labels and never executes a handler")
            preview = page.locator("#tab2 #dataPreview").inner_text()
            check(all("D" + name + "=1" in preview for name in ["__proto__", "constructor", "toString"]), "all arbitrary domain labels retain their true counts")
            check(page.evaluate("p=>DATA.rows.filter(r=>rowVal(r,'domain')===p).length===40", PAYLOAD), "import keeps every original domain value in the analytical data")
            nav(page, 1)
            dash_domains = page.locator("#dashDomainTable").inner_text()
            check(all(name in dash_domains and "function" not in dash_domains for name in ["__proto__", "constructor", "toString"]), "Resource dashboard domain tally handles prototype keys cleanly")
            select_domain(page)
            calculate(page)
            nav(page, 5)
            for details in page.locator("#densityTableEditor").locator("xpath=ancestor::details").all():
                if details.get_attribute("open") is None:
                    details.locator(":scope > summary").click()
            page.locator("#densityTableEditor input.dens-tbl-input").first.wait_for(state="visible")
            page.locator('#densityTableEditor button[onclick="applyDensityTable()"]').click()
            check(page.evaluate("()=>blockState.densityTableActive===true&&Number.isFinite(blockState.densityTable.toString)"), "variable density editor handles prototype-key lithologies without prototype collision")
            for language in ["id", "en"]:
                marker = page.evaluate("window.__resourceInputMarker")
                page.evaluate("lang=>applyLanguage(lang)", language)
                literal_boundary(page, "#kcmiNarrative", marker, language + " report redraw keeps the uploaded label inert")
            nav(page, 2)
            before_reject = page.evaluate("()=>JSON.stringify({name:DATA.name,rows:DATA.rows.length,est:estimState.results?.estimated})")
            malformed = folder / "malformed.orebit"
            malformed.write_text("{broken", encoding="utf-8")
            with page.expect_file_chooser() as chooser:
                page.locator('#tab2 button[onclick="importBundle()"]').click()
            chooser.value.set_files(str(malformed))
            page.wait_for_timeout(200)
            check(page.evaluate("()=>JSON.stringify({name:DATA.name,rows:DATA.rows.length,est:estimState.results?.estimated})") == before_reject, "malformed .orebit import is rejected without mutating active Resource project")
            check(page.evaluate("()=>{try{parseProjectBundleText('x'.repeat(OREBIT_PROJECT_MAX_BYTES+1));return false;}catch(e){return e.code==='PROJECT_TOO_LARGE';}}"), "parseProjectBundleText enforces OREBIT_PROJECT_MAX_BYTES")
            page.locator("button.orebit-avatar").click()
            page.once("dialog", lambda dialog: dialog.accept("../../traversal-Resource.orebit"))
            with page.expect_download() as result:
                page.locator('.orebit-profile-menu [data-act="export"]').click()
            check(result.value.suggested_filename == "traversal-Resource.orebit", "exportBundle strips directory traversal from filename")
            project = folder / "synthetic-resource-labels.orebit"
            result.value.save_as(str(project))
            bundle = json.loads(project.read_text())
            domain_index = bundle["data"]["cols"].index("domain")
            check(sum(row[domain_index] == PAYLOAD for row in bundle["data"]["rows"]) == 40, "native project retains exact uploaded domain values")
            booted = False
            reopened = ready(context, base)
            booted = True
            nav(reopened, 2)
            with reopened.expect_file_chooser() as chooser:
                reopened.locator('#tab2 button[onclick="importBundle()"]').click()
            chooser.value.set_files(str(project))
            reopened.wait_for_function("args=>DATA.rows.length===43&&DATA.name===args[0]", arg=[fixture_name])
            literal_boundary(reopened, "#tab2 #dataPreview", 0, "native project reopen renders labels literally without executing markup")
            select_domain(reopened)
            check(page.evaluate("window.__resourceInputMarker===0") and reopened.evaluate("window.__resourceInputMarker===0"), "no uploaded script ran anywhere in either browser page")
            check(all(u == "https://geosuite.orebit.id/03-latest.json" for u in external_requests), "only the documented optional update-check endpoint is ever requested at boot: " + repr(external_requests))
            check(external_after_boot == [], "zero external requests occur after boot during upload, estimation, export, or reopen: " + repr(external_after_boot))
            for current in [page, reopened]:
                check(not current.audit_errors and current.evaluate("window.__resourceInputFailures.length===0"), "workflow produces no page or swallowed-render failures")
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print(f"RESOURCE INPUT SECURITY: {PASSED} passed, {len(FAILURES)} failed", flush=True)
    if FAILURES:
        raise AssertionError("; ".join(FAILURES))


if __name__ == "__main__":
    main()
