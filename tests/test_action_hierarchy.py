"""Real-browser checks for Resource disclosure, action effects and small-screen reading."""

import functools, http.server, json, os, threading
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = next(
    p for p in Path(__file__).resolve().parents if (p / "build/build.mjs").exists()
)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(
    ("127.0.0.1", 0), functools.partial(Quiet, directory=str(ROOT / "dist"))
)
threading.Thread(target=server.serve_forever, daemon=True).start()
passed = 0


def check(value, message):
    global passed
    assert value, message
    passed += 1
    print("PASS:", message, flush=True)


evidence = (
    Path(os.environ["OREBIT_UX_EVIDENCE"])
    if os.environ.get("OREBIT_UX_EVIDENCE")
    else None
)
if evidence:
    evidence.mkdir(parents=True, exist_ok=True)
try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name in ("Core", "Assay", "Resource"):
            page = browser.new_page(viewport={"width": 1440, "height": 1000})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/{name}.html")
            page.wait_for_function("() => window.__i18nBooted===true")
            page.evaluate(
                "document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e=>e.remove());applyLanguage('en');"
            )
            page.evaluate("""() => {
              window.__uxRenderFailures=[];
              if (typeof safeRender==='function') {
                const original=safeRender;
                window.safeRender=(label,fn)=>original(label,()=>{
                  try { const value=fn(); if(value?.catch) return value.catch(e=>{window.__uxRenderFailures.push(String(label)+': '+e.message);throw e;}); return value; }
                  catch(e){window.__uxRenderFailures.push(String(label)+': '+e.message);throw e;}
                });
                safeRender('UX canary',()=>{throw new Error('UX canary');});
              }
            }""")
            if page.evaluate("typeof safeRender==='function'"):
                check(
                    "UX canary"
                    in " ".join(page.evaluate("window.__uxRenderFailures.splice(0)")),
                    name + " swallowed-render detector catches its canary",
                )
            if name == "Core":
                page.evaluate("showTab(2)")
                check(page.evaluate("(()=>{const c=document.querySelectorAll('#tab2 .core-import-choice'),fmt=document.getElementById('coreColumnFormatTitle'),chk=document.getElementById('coreCheckSummaryImport'),tmpl=document.getElementById('coreImportTemplatesAndSample');return c.length===3 && fmt && chk && tmpl && !tmpl.open && !!(c[0].compareDocumentPosition(fmt)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(fmt.compareDocumentPosition(chk)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(chk.compareDocumentPosition(tmpl)&Node.DOCUMENT_POSITION_FOLLOWING);})()"),
                      "Core Import places 3 entry choices -> format -> data check -> folded templates/sample (A-1/D4)")
                page.evaluate("showTab(10)")
                check(page.locator('#desurveyPanel button[onclick="exportDesurveyCSV()"]').count() == 1,
                      "Core Desurvey removes duplicate trace CSV export button (A-6)")
                page.evaluate("showTab(13)")
                check(page.evaluate("(()=>{const exp=document.getElementById('exportPanel'),pdf=document.getElementById('pdf-export-btn'),prev=document.getElementById('dataPreview'),audit=document.getElementById('coreExportAuditDetails');return exp && pdf && prev && audit && !audit.open && !!(exp.compareDocumentPosition(prev)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(prev.compareDocumentPosition(audit)&Node.DOCUMENT_POSITION_FOLLOWING);})()"),
                      "Core Export places primary outputs -> preview -> folded log/history (A-7)")
                page.locator("#orebitProfileBtn").click()
                check(page.evaluate("(()=>{const p=document.getElementById('orebitProfileBtn'),m=document.getElementById('orebitProfileMenu'),secs=[...m.querySelectorAll('.orebit-profile-sec')].map(s=>s.dataset.profileGroup),about=document.querySelector('#orebitHelpMenu [data-profile-group=\"about\"]');return !p.textContent.includes('GK') && !!p.querySelector('svg') && secs.join(',')==='project,display' && !!about && !!document.getElementById('orebitAiHeaderBtn');})()"),
                      "Shell uses project icon without GK initials, keeps Project/Display in Project menu, About in Help menu, and AI in header (M-4)")
                page.keyboard.press("Escape")
                page.evaluate("showTab(3)")
                page.locator(
                    '#tab3 .workflow-stage-bar-next'
                ).first.wait_for()
                check(
                    page.locator('#tab3 .workflow-stage-bar-next').count()
                    > 0,
                    "Core next action has an explicit shared role",
                )
            if name == "Core":
                page.evaluate("showTab(7)")
                check(not page.locator('#coreValidationInspect').evaluate('e=>e.open')
                      and page.locator('#coreValidationResults').is_visible(),
                      "Core supplementary inspection is closed while real findings stay first")
                raw = page.evaluate("JSON.stringify({collar:STATE.collar,survey:STATE.survey,assay:STATE.assay,geology:STATE.geology})")
                blocked = page.locator('#tab7 .workflow-stage-bar-next').is_disabled()
                check(not page.locator('#coreValidationMapping').evaluate('e=>e.open'),
                      "Core mapper is a closed task Options disclosure")
                page.locator('#tab7 .assay-workflow-card').get_by_role('button', name='Options', exact=True).click()
                check(page.locator('#coreValidationMapping').evaluate('e=>e.open'),
                      "Core Options target the mapper instead of a map filter")
                check(page.evaluate("document.activeElement===document.querySelector('#coreValidationMapping>summary')"),
                      "Core Options navigation focuses its named disclosure")
                check(page.locator('#tab7 .workflow-stage-bar-next').is_disabled() == blocked
                      and page.evaluate("JSON.stringify({collar:STATE.collar,survey:STATE.survey,assay:STATE.assay,geology:STATE.geology})") == raw,
                      "Opening Core Options changes neither validation gate nor measurements")
                page.evaluate("applyLanguage('id')")
                check(page.locator('#coreValidationMapping').evaluate('e=>e.open')
                      and 'Opsi' in page.locator('#coreValidationMapping>summary').inner_text(),
                      "Core Options retain view state and translate on locale redraw")
                if evidence:
                    page.evaluate('scrollTo(0,0)')
                    page.wait_for_timeout(100)
                    page.screenshot(path=str(evidence / 'core-options-desktop.png'), full_page=True)
                page.set_viewport_size({'width':390,'height':900})
                page.wait_for_timeout(200)
                check(page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
                      "Core task Options do not widen the phone viewport")
                if evidence:
                    page.evaluate('scrollTo(0,0)')
                    page.wait_for_timeout(100)
                    page.screenshot(path=str(evidence / 'core-options-phone.png'), full_page=True)
                page.set_viewport_size({'width':1440,'height':1000})
                page.locator('#coreValidationMapping>summary').focus()
                page.keyboard.press('Enter')
                check(not page.locator('#coreValidationMapping').evaluate('e=>e.open'),
                      "Core task Options close with the keyboard")
                page.evaluate("applyLanguage('en')")
            if name == "Assay":
                page.wait_for_function(
                    '() => document.body.classList.contains("assay-guided")'
                )
                check(
                    page.evaluate("(()=>{const tabs=Array.from(document.querySelectorAll('nav.tabs .tab')).map((e,i)=>({tab:i+1,step:Number(e.dataset.workflowStep||0)})).filter(x=>x.step>0).sort((a,b)=>a.step-b.step).map(x=>x.tab);return tabs.join(',')==='2,3,12,8,11,7,13';})()"),
                    "Assay guided order places QA/QC before Statistics and Composite after Domain (H-3/H-7)",
                )
                page.evaluate("showTab(12)")
                check(page.locator("#qaqc .hint.warn").is_visible() and "sample_type" in page.locator("#qaqc").inner_text(),
                      "Assay QA/QC shows informative empty state naming expected columns/patterns when no QC samples exist (A-10)")
                page.evaluate("showTab(8)")
                check(page.evaluate("(()=>{const qi=document.querySelector('#st .quick-insight'),hist=document.getElementById('statHist'),tr=document.getElementById('assayTransformOptions');return qi && hist && tr && !tr.open && !!(qi.compareDocumentPosition(hist)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(hist.compareDocumentPosition(tr)&Node.DOCUMENT_POSITION_FOLLOWING);})()"),
                      "Assay Statistics places Quick Insight above plots and folds transforms into Options (A-8)")
                page.evaluate("showTab(11)")
                check(page.evaluate("(()=>{const dm=document.getElementById('dm'),val=document.getElementById('domainValidation'),rev=document.getElementById('domainProposalReview');return dm && val && rev && !!(dm.compareDocumentPosition(val)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(val.compareDocumentPosition(rev)&Node.DOCUMENT_POSITION_FOLLOWING) && !dm.querySelector('button[onclick*=\"exportMasterForEstimation\"]') && !dm.querySelector('button[onclick*=\"sendResourceHandoff\"]') && !!document.getElementById('sendAssayEDAReferenceToCore');})()"),
                      "Assay Domain places proposals/evidence -> validation -> reasoned decision + Core reference without Stage 5 export leapfrog (A-4/D6)")
                page.evaluate("showTab(7)")
                check(page.evaluate("(()=>{const rec=document.getElementById('compRecomputeBtn'),opts=document.getElementById('assayCompositeOptions'),hist=document.getElementById('cmpHist'),sens=document.getElementById('compositeSensitivity'),foot=document.getElementById('cmpFooter');return rec && opts && !opts.open && hist && sens && foot && !!(rec.compareDocumentPosition(hist)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(hist.compareDocumentPosition(sens)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(sens.compareDocumentPosition(foot)&Node.DOCUMENT_POSITION_FOLLOWING);})()"),
                      "Assay Composite places visible Re-compute -> comparison -> sensitivity -> footer (A-9)")
                page.evaluate("showTab(8)")
                check(
                    page.locator(
                        '.assay-workflow-card button[data-action-role="inspect"]'
                    ).count()
                    > 0,
                    "Assay inspect action is separate from continue",
                )
                next_button = page.locator(
                    '#tab8 .workflow-stage-bar-next'
                )
                check(
                    next_button.count() == 1,
                    "Assay has one primary continue action in a review stage",
                )
                old = page.evaluate("JSON.stringify(window._capLog||{})")
                if evidence:
                    page.screenshot(
                        path=str(evidence / "assay-actions-desktop.png"), full_page=True
                    )
                page.evaluate("showTab(9)")
                check(page.evaluate("(()=>{const card=document.querySelector('#tab9 .assay-workflow-card'),qi=document.querySelector('#tc .quick-insight'),box=document.getElementById('tcBox'),dec=document.getElementById('assayTopCutOptions'),mat=document.getElementById('assayTopCutMatrix');return card && qi && box && dec && mat && !!(card.compareDocumentPosition(qi)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(box.compareDocumentPosition(dec)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(dec.compareDocumentPosition(mat)&Node.DOCUMENT_POSITION_FOLLOWING);})()"),
                      "Assay Top-cut places title -> tail/cap impact evidence -> visible decision card -> folded matrix (A-3/D5)")
                check(not page.locator("#assayTopCutMatrix").evaluate("e=>e.open"),
                      "Assay Top-cut matrix starts closed without hiding the decision card")
                page.locator('#tab9 .assay-workflow-card button[data-action-role="custom"]').click()
                check(page.locator("#assayTopCutMatrix").evaluate("e=>e.open"),
                      "Assay Options opens the all-element matrix without hiding the visible decision card")
                check(not page.locator('#assayTopCutDiagnostics').evaluate('e=>e.open')
                      and not page.locator('#assayTopCutImpact').evaluate('e=>e.open'),
                      "Assay keeps one primary plot without removing inspection or diagnostics")
                check(page.locator('#assayTopCutMatrix table').is_visible(),
                      "Full all-element comparison remains accessible through native inspection")
                page.locator('#assayTopCutMatrix>summary').click()
                page.locator('#assayTopCutDiagnostics>summary').focus()
                page.keyboard.press('Enter')
                check(page.locator('#tcLogProb').is_visible()
                      and page.locator('#tcMeanVar').is_visible()
                      and page.locator('#tcCumMetal').is_visible(),
                      "Keyboard-open Advanced retains every actual diagnostic plot")
                page.wait_for_function("()=>{const p=document.getElementById('tcLogProb');return p._fullLayout&&Math.abs(p._fullLayout.width-p.clientWidth)<=2}")
                check(page.locator('#tcLogProb').evaluate('e=>Math.abs(e._fullLayout.width-e.clientWidth)<=2'),
                      "An opened diagnostic plot uses its actual viewport width")
                page.keyboard.press('Enter')
                check(page.locator("#customCut").is_visible() and page.locator("#tcBox").is_visible(),
                      "Threshold controls and actual diagnostic plot remain accessible")
                check(
                    page.evaluate("JSON.stringify(window._capLog||{})") == old,
                    "Opening custom controls does not apply grade treatment",
                )
                check(page.locator('#tab9 :is(.grid-2,.grid-3):has(.js-plotly-plot)').evaluate_all("els=>els.every(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length===1)"),
                      "Assay plots share the single primary reading column")
                if evidence:
                    page.evaluate('scrollTo(0,0)')
                    page.wait_for_timeout(100)
                    page.screenshot(path=str(evidence / 'assay-options-desktop.png'), full_page=True)
                page.set_viewport_size({'width':390,'height':900})
                page.wait_for_timeout(200)
                check(page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),
                      "Assay task Options do not widen the phone viewport")
                if evidence:
                    page.evaluate('scrollTo(0,0)')
                    page.wait_for_timeout(100)
                    page.screenshot(path=str(evidence / 'assay-options-phone.png'), full_page=True)
                page.set_viewport_size({'width':1440,'height':1000})
                check(
                    page.locator("#assayAdvancedToggle").get_attribute(
                        "data-action-role"
                    )
                    == "advanced",
                    "Advanced navigation has its own role",
                )
            if name == "Resource":
                page.evaluate("showTab(3)")
                check(
                    not page.locator("#resourceSetupInspect").evaluate("(e)=>e.open"),
                    "Resource inspection is initially collapsed",
                )
                check(
                    not page.locator("#resourceSetupAdvanced").evaluate("(e)=>e.open"),
                    "Resource advanced diagnostics are initially collapsed",
                )
                check(
                    page.locator("#setupElement").is_visible()
                    and page.locator("#setupDomain").is_visible()
                    and page.locator("#setupGradeUnit").is_visible(),
                    "Element, domain and unit remain directly editable",
                )
                check(
                    page.locator("#resourceSetupQuickInsight").inner_text().count("\n")
                    >= 2,
                    "Resource shows a compact valid-grade summary",
                )
                state = page.evaluate(
                    "JSON.stringify({element:setupState.element,domain:setupState.domain,unit:setupState.gradeUnit,decluster:setupState.decluster})"
                )
                if evidence:
                    page.screenshot(
                        path=str(evidence / "resource-setup-simple-desktop.png"),
                        full_page=True,
                    )
                page.locator("#resourceSetupInspect>summary").click()
                page.wait_for_function(
                    "() => document.getElementById('setupSpatialMap').classList.contains('js-plotly-plot')"
                )
                check(
                    page.locator("#elementSummary").is_visible(),
                    "Full statistics are available in Inspect data",
                )
                page.locator("#resourceSetupAdvanced>summary").click()
                check(
                    page.locator("#declusterCell").is_visible()
                    and page.locator("#topCutVal").is_visible(),
                    "Both optional diagnostics remain usable",
                )
                check(
                    page.evaluate(
                        "JSON.stringify({element:setupState.element,domain:setupState.domain,unit:setupState.gradeUnit,decluster:setupState.decluster})"
                    )
                    == state,
                    "Disclosure does not change effective estimation settings",
                )
                check(
                    page.locator(".resource-inspect-grid").evaluate(
                        "e=>getComputedStyle(e).gridTemplateColumns.split(' ').length===1"
                    ),
                    "Setup plots have one reading column",
                )
                if evidence:
                    page.screenshot(
                        path=str(evidence / "resource-setup-inspect-desktop.png"),
                        full_page=True,
                    )
                page.evaluate("applyLanguage('id')")
                check(
                    "Kontinuitas" in page.locator("#tab3 .workflow-stage-bar-next").inner_text(),
                    "Primary Resource CTA is translated",
                )
                page.set_viewport_size({"width": 320, "height": 900})
                page.wait_for_timeout(300)
                check(
                    page.evaluate(
                        "document.documentElement.scrollWidth<=window.innerWidth+1"
                    ),
                    "Resource Setup does not overflow a 320px viewport",
                )
                if evidence:
                    page.screenshot(
                        path=str(evidence / "resource-setup-mobile.png"), full_page=True
                    )
                page.locator("#tab3 .workflow-stage-bar-next").click()
                check(
                    page.evaluate("currentTab") == 4,
                    "Primary next CTA opens the existing Variography stage",
                )
                page.set_viewport_size({"width": 1440, "height": 1000})
                page.wait_for_timeout(300)
                check(
                    page.locator("#varPlot").evaluate(
                        "e=>getComputedStyle(e.parentElement.parentElement).gridTemplateColumns.split(' ').length===1"
                    ),
                    "Variography uses one plot reading column before computation",
                )
                model = page.evaluate("JSON.stringify(variogramState.model)")
                page.locator('#tab4 .assay-workflow-card').get_by_role('button', name='Opsi', exact=True).click()
                check(page.locator('#variogramSampling').evaluate('e=>e.open')
                      and page.locator('#varLag').is_visible(),
                      "Resource task Options open real sampling controls")
                # WP-94: Step 1 is auto-first. Continuity and the Variogram Map are
                # open by default; Options still must not fit or apply a model.
                check(page.evaluate("JSON.stringify(variogramState.model)") == model
                      and page.locator('#variogramAdvanced').evaluate('e=>e.open')
                      and page.locator('#variogramMapTool').evaluate('e=>e.open'),
                      "Resource Options do not fit a model; Step 1 Variogram Map is open by default")
                # The map is now the one non-optional diagnostic; it stays a real
                # disclosure that the keyboard can close and reopen.
                map_tool = page.locator('#variogramMapTool')
                map_tool.locator(':scope > summary').focus()
                page.keyboard.press('Enter')
                check(not map_tool.evaluate('e=>e.open'),
                      'variogramMapTool can be closed by keyboard')
                page.keyboard.press('Enter')
                check(map_tool.evaluate('e=>e.open')
                      and map_tool.locator('input').first.is_visible(),
                      'variogramMapTool reopens with its actual controls by keyboard')
                for tool in ['variogramScanTool']:
                    disclosure=page.locator('#'+tool)
                    check(not disclosure.evaluate('e=>e.open'),
                          tool+' is a distinct optional investigation')
                    disclosure.locator(':scope > summary').focus()
                    page.keyboard.press('Enter')
                    check(disclosure.evaluate('e=>e.open')
                          and disclosure.locator('input').first.is_visible(),
                          tool+' opens its own actual controls by keyboard')
                    page.keyboard.press('Enter')
                for tool in ['variogramDownholeTool','variogramNestedTool']:
                    disclosure=page.locator('#'+tool)
                    check(not disclosure.evaluate('e=>e.open'),
                          tool+' is a distinct optional investigation')
                    disclosure.locator(':scope > summary').focus()
                    page.keyboard.press('Enter')
                    check(disclosure.evaluate('e=>e.open')
                          and disclosure.locator('input').first.is_visible(),
                          tool+' opens its own actual controls by keyboard')
                    page.keyboard.press('Enter')
                check(page.evaluate('JSON.stringify(variogramState.model)') == model
                      and page.evaluate('!variogramState.directionalScan.results && !variogramState.downhole.lags'),
                      'Auto Variogram Map and optional tools never apply a model; scan and downhole stay uncalculated')
                page.evaluate("showTab(6)")
                check(page.evaluate("(()=>{const s=document.getElementById('srMaj'),n=document.getElementById('sMaxN'),run=document.getElementById('resourceRunEstimate'),res=document.getElementById('estimResults');return s && n && run && res && !!(s.compareDocumentPosition(run)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(n.compareDocumentPosition(run)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(run.compareDocumentPosition(res)&Node.DOCUMENT_POSITION_FOLLOWING) && !document.querySelector('#tab6 .assay-workflow-card #resourceRunEstimate');})()"),
                      "Resource Estimation keeps essential search parameters visible before Run Estimation (A-2)")
                page.evaluate("showTab(9)")
                check("(screening)" in page.locator(".tab[onclick='showTab(9)']").text_content().lower() and "(screening)" in page.locator("#tab9 .resource-step-tab[data-step-tab='9']").inner_text().lower() and "(screening)" in page.locator("#tab9 > h2").text_content().lower(),
                      "Resource Confidence carries the (screening) label (H-5)")
                page.evaluate("showTab(12)")
                check(page.evaluate("(()=>{const chk=document.getElementById('rpeDomainCheck'),pdf=document.getElementById('pdf-export-btn'),save=document.getElementById('kcmiSaveProjectBtn'),audit=document.getElementById('resourceReportAuditDetails');return chk && pdf && save && audit && !audit.open && !!(chk.compareDocumentPosition(pdf)&Node.DOCUMENT_POSITION_FOLLOWING) && !!(pdf.compareDocumentPosition(audit)&Node.DOCUMENT_POSITION_FOLLOWING);})()"),
                      "Resource Handoff Report places checklist -> PDF/save -> folded processing log/history (A-12)")
                page.evaluate("(() => { window.__prevEst=estimState; window.__prevSize=blockState.size; blockState.size=blockState.size||[10,10,10]; estimState={done:true,results:{ok:new Float32Array([1.5]),variance:new Float32Array([0.1]),nearestDist:new Float32Array([5]),nNb:new Int16Array([4])}}; showTab(9); })()")
                check(page.locator("#classCanonicalCutoffCard").is_visible() and page.locator("#thCutoff").count() == 0,
                      "Resource Confidence references the canonical reporting cutoff without a competing cutoff input (A-11)")
                page.evaluate("(() => { estimState=window.__prevEst; blockState.size=window.__prevSize; delete window.__prevEst; delete window.__prevSize; })()")
                for stage in range(4, 13):
                    page.evaluate(f"showTab({stage})")
                    page.wait_for_timeout(180)
                    check(
                        page.locator(
                            ".panel.active :is(.grid-2,.grid-3,.fb-grid):has(.plot-container,.js-plotly-plot)"
                        ).evaluate_all(
                            "els=>els.every(e=>getComputedStyle(e).gridTemplateColumns.split(' ').length===1)"
                        ),
                        f"Resource stage {stage} does not put plots side by side",
                    )
                # Keyboard disclosure and focus must remain visible independently of color.
                page.evaluate("showTab(3)")
                page.locator("#resourceSetupAdvanced>summary").focus()
                page.keyboard.press("Enter")
                check(
                    not page.locator("#resourceSetupAdvanced").evaluate("(e)=>e.open"),
                    "Advanced disclosure supports keyboard interaction",
                )
                page.evaluate("applyLanguage('en');showTab(2)")
                csv_text = "hole_id,from_m,to_m,midx,midy,midz,au_gpt,domain\nH0,0,1,100,200,10,0,D1\nH1,0,1,110,200,10,1,D1\nH2,0,1,120,200,10,,D1\n"
                page.locator("#fileInput").set_input_files(
                    {
                        "name": "missing-grade.csv",
                        "mimeType": "text/csv",
                        "buffer": csv_text.encode(),
                    }
                )
                page.wait_for_function("() => DATA.rows.length===3")
                page.evaluate("showTab(3)")
                page.locator("#resourceSetupInspect").evaluate("(e)=>e.open=true")
                page.wait_for_function(
                    "() => document.getElementById('setupSpatialMap').data?.length===2"
                )
                traces = page.evaluate(
                    "document.getElementById('setupSpatialMap').data.map(r=>({color:r.marker.color,text:r.text,x:r.x}))"
                )
                check(
                    traces[0]["color"] == [0, 1],
                    "Map retains a measured zero grade as a real numeric value",
                )
                check(
                    traces[1]["color"] == "#8794a8"
                    and traces[1]["x"] == [120]
                    and "Grade not measured" in traces[1]["text"][0],
                    "Unmeasured grades are separate gray points instead of numeric zero",
                )
            if name in ("Assay", "Resource"):
                page.evaluate("showTab(2)")
                raw = "hole_id,from_m,to_m,midx,midy,midz,ni_pct,au_gpt,domain\nZ1,0,1,100,200,10,0,,D1\nZ2,0,1,110,200,10,0,,D1\nZ3,0,1,120,200,10,0,,D1\n"
                page.locator("#fileInput").set_input_files(
                    {
                        "name": "measured-zero.csv",
                        "mimeType": "text/csv",
                        "buffer": raw.encode(),
                    }
                )
                page.wait_for_function("() => DATA.rows.length===3")
                detected = page.evaluate(
                    "availableElements()"
                    if name == "Assay"
                    else "detectActiveElements()"
                )
                check(
                    "ni_pct" in detected,
                    name + " retains a grade column containing only measured zeros",
                )
                check(
                    "au_gpt" not in detected,
                    name + " excludes an entirely unmeasured schema column",
                )
            check(
                not page.evaluate("window.__uxRenderFailures"),
                name + " has no swallowed renderer failures",
            )
            check(not errors, name + " has no page errors")
            page.close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()
print("ACTION HIERARCHY:", passed, "passed", flush=True)
