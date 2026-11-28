"""Real imported domain names remain literal and editable through native exports.

Uses legitimate apostrophes, quotes, angle text and property-like labels only;
no executable input. Owns its server and accepts an immutable artifact directory.
"""

import csv
import functools
import http.server
import importlib.util
import json
import os
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = next(
    p for p in Path(__file__).resolve().parents if (p / "build/build.mjs").exists()
)
SITE = Path(
    os.environ.get(
        "ASSAY_DOMAIN_NAMES_SITE", os.environ.get("OREBIT_TEST_DIST", ROOT / "dist")
    )
)
spec = importlib.util.spec_from_file_location(
    "domain_name_controls", Path(__file__).with_name("test_resource_large_extent.py")
)
controls = importlib.util.module_from_spec(spec)
spec.loader.exec_module(controls)
LABELS = ['O\'Neil & <oxide> "north"', "__proto__", "constructor", "toString"]
RENAMED = 'O\'Neil <reviewed> & "north"'
RENAMED_SECOND = 'D2/LIM review'
PASSED = 0


def check(value, message):
    global PASSED
    assert value, message
    PASSED += 1
    print("PASS: " + message, flush=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


def tagged(page):
    return page.evaluate("()=>_domainTagged.map(t=>({domain:t.domain,label:t.label}))")


def main():
    server = http.server.ThreadingHTTPServer(
        ("127.0.0.1", 0), functools.partial(Quiet, directory=str(SITE))
    )
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}"
    try:
        with tempfile.TemporaryDirectory(
            prefix="assay-domain-names-"
        ) as temp, sync_playwright() as pw:
            folder = Path(temp)
            source = folder / "synthetic-domain-names.csv"
            with source.open("w", newline="") as handle:
                writer = csv.writer(handle)
                writer.writerow(
                    [
                        "hole_id",
                        "from_m",
                        "to_m",
                        "midx",
                        "midy",
                        "midz",
                        "lithology",
                        "domain",
                        "ni_pct",
                    ]
                )
                for index, label in enumerate(LABELS):
                    for interval in range(3):
                        writer.writerow(
                            [
                                f"H{index+1}",
                                interval,
                                interval + 1,
                                500000 + index * 30,
                                9000000,
                                100 - interval,
                                "HOST",
                                label,
                                1 + interval / 10,
                            ]
                        )
            browser = pw.chromium.launch(headless=True, args=["--no-sandbox"])
            try:
                for language, width, height in (("en", 1440, 1000), ("id", 390, 844)):
                    context, page = controls.ready(
                        browser,
                        base,
                        "Assay",
                        {"width": width, "height": height},
                        language,
                    )
                    controls.nav(page, 11)
                    page.wait_for_function(
                        "()=>document.querySelectorAll(\'#tab11 input[data-method=\"existing\"]\').length===2",
                        timeout=15000,
                    )
                    seeded = page.locator('#tab11 input[data-method="existing"]')
                    check(
                        [seeded.nth(i).get_attribute("data-domain") for i in range(2)]
                        == ["D2-LIM", "D1-SAP"],
                        language + " built-in sample keeps independent D2-LIM and D1-SAP name owners",
                    )
                    check(
                        [seeded.nth(i).get_attribute("placeholder") for i in range(2)]
                        == ["D2-LIM", "D1-SAP"],
                        language + " each built-in domain field exposes its own source label",
                    )
                    controls.nav(page, 2)
                    page.locator("#fileInput").set_input_files(str(source))
                    page.wait_for_function("()=>DATA.rows.length===12&&currentTab===3")
                    before = page.evaluate(
                        "()=>JSON.stringify(DATA.rows.map(r=>DATA.cols.filter(c=>c!=='domain').map(c=>r[colIdx(c)])))"
                    )
                    controls.nav(page, 11)
                    check(
                        page.locator("#domainMethodSelect").input_value() == "existing",
                        language
                        + " imported source domains use the actual existing-domain method",
                    )
                    check(
                        [t["label"] for t in tagged(page)]
                        == [label for label in LABELS for _ in range(3)],
                        language
                        + " property-like and quoted names retain every exact initial label",
                    )
                    field = page.get_by_placeholder(LABELS[0], exact=True)
                    check(
                        field.count() == 1 and field.is_visible(),
                        language
                        + " actual custom-name field identifies the quoted source domain",
                    )
                    field.fill(RENAMED)
                    field.press("Tab")
                    page.wait_for_function(
                        "args=>_domainNames.existing[args[0]]===args[1]",
                        arg=[LABELS[0], RENAMED],
                        timeout=5000,
                    )
                    second_field = page.get_by_placeholder(LABELS[1], exact=True)
                    check(
                        second_field.count() == 1 and second_field.is_visible(),
                        language + " second dynamic domain has its own keyed name input",
                    )
                    second_field.fill(RENAMED_SECOND)
                    second_field.press("Tab")
                    page.wait_for_function(
                        "args=>_domainNames.existing[args[0]]===args[1]",
                        arg=[LABELS[1], RENAMED_SECOND],
                        timeout=5000,
                    )
                    check(
                        page.evaluate(
                            "args=>_domainNames.existing[args[0]]===args[1]&&_domainNames.existing[args[2]]===args[3]",
                            [LABELS[0], RENAMED, LABELS[1], RENAMED_SECOND],
                        ),
                        language + " each repeated name control changes only its own data-domain key",
                    )
                    raw_domains = page.evaluate(
                        "()=>DATA.rows.map(r=>r[colIdx('domain')])"
                    )
                    check(
                        raw_domains == [label for label in LABELS for _ in range(3)],
                        language + " custom name remains a preview until Apply",
                    )
                    page.locator("#domainProposalApply").click()
                    check(
                        page.evaluate("window._domainApplied===null"),
                        language + " missing review reason cannot apply a proposal",
                    )
                    page.locator("#domainProposalReason").fill(
                        "Synthetic population review; original geological labels retained"
                    )
                    # Arrange the same viewport position where a user reaches
                    # the reason field near the sticky bar; use native Tab next.
                    page.evaluate("""()=>{
                      const rect=document.getElementById('domainProposalApply').getBoundingClientRect();
                      window.scrollBy(0,rect.bottom-window.innerHeight+2);
                    }""")
                    page.locator("#domainProposalReason").press("Tab")
                    try:
                        page.wait_for_function("""()=>{
                          const button=document.getElementById('domainProposalApply'),r=button.getBoundingClientRect();
                          const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                          return document.activeElement===button&&(hit===button||button.contains(hit));
                        }""", timeout=5000)
                    except Exception:
                        print('FOCUS_DIAGNOSTIC', language, page.locator('#domainProposalApply').evaluate("""button=>{
                          const r=button.getBoundingClientRect(),hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
                          const panel=button.closest('.panel'),bar=panel.querySelector('.workflow-stage-bar');
                          return {active:document.activeElement.outerHTML.slice(0,300),hit:hit?.outerHTML.slice(0,300),
                            rect:r.toJSON(),bar:bar?.getBoundingClientRect().toJSON(),viewport:innerHeight};
                        }"""), flush=True)
                        raise
                    check(True, language + " native Tab reaches Apply without stage-bar or mobile-nav occlusion")
                    page.locator("#domainProposalApply").click()
                    check(
                        page.evaluate("_domainApplied.sourceDomains") == raw_domains,
                        language + " Apply preserves every original source label",
                    )
                    expected = (
                        [RENAMED for _ in range(3)]
                        + [RENAMED_SECOND for _ in range(3)]
                        + [label for label in LABELS[2:] for _ in range(3)]
                    )
                    check(
                        [t["label"] for t in tagged(page)] == expected,
                        language
                        + " actual onchange applies each exact literal name only to its own source domain",
                    )
                    check(
                        [t["domain"] for t in tagged(page)]
                        == [label for label in LABELS for _ in range(3)],
                        language
                        + " raw source-domain association survives interpretation",
                    )
                    check(
                        page.evaluate(
                            "before=>JSON.stringify(DATA.rows.map(r=>DATA.cols.filter(c=>c!=='domain').map(c=>r[colIdx(c)])))===before",
                            before,
                        ),
                        language
                        + " rename preserves all source grades, support, hole IDs and coordinates",
                    )
                    with page.expect_download() as domain_download:
                        page.locator(
                            '#tab11 button[onclick="exportDomainCSV()"]'
                        ).click()
                    domain_csv = folder / (language + "-domains.csv")
                    domain_download.value.save_as(str(domain_csv))
                    records = list(
                        csv.reader(
                            line
                            for line in domain_csv.read_text().splitlines()
                            if not line.startswith("#")
                        )
                    )
                    csv_domain = records[0].index("domain")
                    check(
                        [row[csv_domain] for row in records[1:]] == expected,
                        language
                        + " native CSV retains exact literal names with standard quoting",
                    )
                    controls.nav(page, 2)
                    page.locator("button.orebit-avatar").click()
                    page.once(
                        "dialog",
                        lambda dialog: dialog.accept("synthetic-domain-names.orebit"),
                    )
                    with page.expect_download() as download:
                        page.locator('.orebit-profile-menu [data-act="export"]').click()
                    project = folder / (language + "-domains.orebit")
                    download.value.save_as(str(project))
                    bundle = json.loads(project.read_text())
                    di = bundle["data"]["cols"].index("domain")
                    check(
                        [row[di] for row in bundle["data"]["rows"]] == expected,
                        language
                        + " native project stores exact materialized interpretation and unrenamed property labels",
                    )
                    reopened_context, reopened = controls.ready(browser, base, "Assay")
                    controls.nav(reopened, 2)
                    with reopened.expect_file_chooser() as chooser:
                        reopened.locator(
                            '#tab2 button[onclick="importBundle()"]'
                        ).click()
                    chooser.value.set_files(str(project))
                    reopened.wait_for_function(
                        "name=>DATA.rows.length===12&&DATA.name===name",
                        arg=bundle["data"]["name"],
                    )
                    controls.nav(reopened, 11)
                    check(
                        [t["label"] for t in tagged(reopened)] == expected,
                        language
                        + " real native project reopen retains exact domain interpretation",
                    )
                    reopened.locator("#domainProposalUndo").click()
                    check(reopened.evaluate("buildBundle('undo-proof').statisticalDomainHistory.map(event=>event.action)") == ['apply', 'undo'], language + " Undo remains in the portable decision history")
                    check(
                        reopened.evaluate("()=>DATA.rows.map(r=>r[colIdx('domain')])")
                        == raw_domains,
                        language
                        + " native Undo after reopen restores exact source labels",
                    )
                    reopened.locator("#domainProposalReason").fill(
                        "Second reviewed interpretation"
                    )
                    reopened.locator("#domainProposalApply").click()
                    before_rejected = reopened.evaluate("()=>JSON.stringify(DATA.rows)")
                    bad = reopened.evaluate("buildBundle('invalid')")
                    bad["statisticalDomainReview"]["version"] = 999
                    reopened.evaluate("applyBundle", bad)
                    check(
                        reopened.evaluate("()=>JSON.stringify(DATA.rows)")
                        == before_rejected,
                        language
                        + " unsupported project metadata cannot replace current data",
                    )
                    controls.nav(reopened, 2)
                    reopened.locator("#fileInput").set_input_files(str(source))
                    reopened.wait_for_function(
                        "()=>DATA.rows.length===12&&currentTab===3"
                    )
                    check(
                        reopened.evaluate(
                            "_domainApplied===null&&_domainProposal===null&&_domainAudit===null"
                        ),
                        language + " new CSV clears review, preview and accepted audit",
                    )
                    for current in (page, reopened):
                        check(
                            not current.audit_errors
                            and not current.evaluate("__largeExtentFailures"),
                            language
                            + " names workflow has no page or swallowed-render failure",
                        )
                    reopened_context.close()
                    context.close()
                test_assay_literal_sinks_and_bounds(browser, base, folder)
            finally:
                browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print(f"ASSAY DOMAIN NAMES: {PASSED} checks passed", flush=True)


def test_assay_literal_sinks_and_bounds(browser, base, folder):
    """Quoted/HTML grade columns, CRM labels, prototype keys and bundle bounds stay safe."""
    def open_tab(page, n):
        target = page.locator(f'nav.tabs .tab[onclick="showTab({n})"]')
        if not target.is_visible():
            toggle = page.locator("#assayAdvancedToggle, nav.tabs .screening-advanced-toggle").first
            if toggle.count() and toggle.is_visible():
                toggle.click()
        target.click()
        page.wait_for_function('(n)=>document.getElementById("tab"+n).classList.contains("active")', arg=n)

    grade_col = 'grade au \'"> <img src=x onerror="window.__assayXss=(window.__assayXss||0)+1">\');window.__assayXss=(window.__assayXss||0)+1;//'
    crm_id = 'STD-O\'Neil\');window.__assayXss=(window.__assayXss||0)+1;//<img src=x onerror="window.__assayXss=(window.__assayXss||0)+1">'
    csv_path = folder / "assay-security.csv"
    with csv_path.open("w", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(["hole_id", "from_m", "to_m", "midx", "midy", "midz", "lithology", "domain", "sample_type", grade_col])
        for i, (hid, lith, dom) in enumerate([
            ("__proto__", "__proto__", "__proto__"),
            ("constructor", "constructor", "constructor"),
            ("toString", "toString", "toString"),
            (crm_id, "HOST<img src=x onerror=\"window.__assayXss=(window.__assayXss||0)+1\">", "D1'\"<img src=x onerror=\"window.__assayXss=(window.__assayXss||0)+1\">"),
        ]):
            writer.writerow([hid, 0, 1, 500000 + i * 25, 9000000, 100, lith, dom, "CRM" if hid == crm_id else "SAMPLE", 1.5 + i])
            writer.writerow([hid, 1, 2, 500000 + i * 25, 9000000, 99, lith, dom, "SAMPLE", 2.5 + i])
    ctx, page = controls.ready(browser, base, "Assay", {"width": 1440, "height": 1000}, "en")
    try:
        page.evaluate("()=>{window.__assayXss=0;}")
        open_tab(page, 2)
        page.locator("#fileInput").set_input_files(str(csv_path))
        page.wait_for_function("()=>DATA.rows.length===8&&currentTab===3")
        open_tab(page, 8)
        page.wait_for_function("()=>!!document.querySelector('#statQQ')?.data")
        page.locator("#st .card.compact[data-element]").first.evaluate("el=>el.scrollIntoView({block:'center'})")
        page.locator("#st .card.compact[data-element]").first.click()
        page.wait_for_function("()=>!!document.querySelector('#statQQ')?.data")
        page.locator("#assayTransformOptions > summary").click()
        page.locator("#logTransformReason").evaluate("el=>el.scrollIntoView({block:'center'})")
        page.locator("#logTransformReason").fill("Literal column check")
        page.locator('#st button[onclick^="applyLogTransformReviewed"]').evaluate("el=>el.scrollIntoView({block:'center'})")
        page.locator('#st button[onclick^="applyLogTransformReviewed"]').click()
        page.locator('#st button[onclick^="applyNormalScore"]').evaluate("el=>el.scrollIntoView({block:'center'})")
        page.locator('#st button[onclick^="applyNormalScore"]').click()
        open_tab(page, 9)
        page.locator('#assayTopCutMatrix > summary').click()
        page.locator('#tc tr[data-element]').first.evaluate("el=>el.scrollIntoView({block:'center'})")
        page.locator('#tc tr[data-element]').first.click()
        page.locator('#customCut').fill("2.0")
        page.locator('#topcutDecisionReason').fill("Literal cap check")
        page.locator('#assayTopCutOptions button[onclick^="applyTopCutReviewed"]').evaluate("el=>el.scrollIntoView({block:'center'})")
        page.locator('#assayTopCutOptions button[onclick^="applyTopCutReviewed"]').click()
        open_tab(page, 1)
        check(page.locator("#procHistoryCard").is_visible(), "processing history renders with literal/HTML column names")
        page.locator('#procHistoryCard button[data-undo-element]').first.click()
        open_tab(page, 12)
        crm_inp = page.locator('input[data-crm-group]').first
        crm_inp.fill("1.5")
        crm_inp.press("Tab")
        open_tab(page, 13)
        check(page.locator("#kcmi").is_visible() and "function" not in page.locator("#kcmi").inner_text(), "Assay KCMI report renders literal/prototype labels without prototype pollution")
        before = page.evaluate("()=>JSON.stringify({name:DATA.name,rows:DATA.rows.length})")
        bad_file = folder / "bad.orebit"
        bad_file.write_text("{broken", encoding="utf-8")
        open_tab(page, 2)
        with page.expect_file_chooser() as chooser:
            page.locator('#tab2 button[onclick="importBundle()"]').click()
        chooser.value.set_files(str(bad_file))
        page.wait_for_timeout(200)
        check(page.evaluate("()=>JSON.stringify({name:DATA.name,rows:DATA.rows.length})") == before, "Assay malformed .orebit import leaves active dataset untouched")
        check(page.evaluate("()=>{try{parseProjectBundleText('x'.repeat(OREBIT_PROJECT_MAX_BYTES+1));return false;}catch(e){return e.code==='PROJECT_TOO_LARGE';}}"), "Assay parseProjectBundleText enforces OREBIT_PROJECT_MAX_BYTES")
        page.locator("button.orebit-avatar").click()
        page.once("dialog", lambda dialog: dialog.accept("../../evil-Assay.orebit"))
        with page.expect_download() as dl:
            page.locator('.orebit-profile-menu [data-act="export"]').click()
        check(dl.value.suggested_filename == "evil-Assay.orebit", "Assay exportBundle strips path traversal from filename")
        check(page.evaluate("window.__assayXss===0"), "no injected script executed across Assay stats, top-cut, history, QAQC, or report")
        check(not page.audit_errors and not page.evaluate("__largeExtentFailures"), "Assay literal-sink security suite completes without page or swallowed-render failures")
    finally:
        ctx.close()


if __name__ == "__main__":
    main()
