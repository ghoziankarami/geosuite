"""Actual finding-to-cell corrections, without replacing confirmations or data.

Fresh desktop/phone, default source restoration, real CSV uploads, exact record
navigation, Add/Apply, invalid geometry gating, same-name replacement and audit.
OREBIT_TEST_DIST can replay a previous immutable artifact for regression controls.
"""
import functools
import http.server
import json
import os
import tempfile
import threading
from pathlib import Path
from journey_test_helpers import open_project_menu

import fitz
from playwright.sync_api import sync_playwright, expect
import practice_sample  # Validation repair runs on the practice copy of the sample
practice_sample.enable()

def _workflow_options(page, disclosure):
    # Open the native task Options before editing, retaining all science checks.
    target = page.locator('#' + disclosure)
    if not target.evaluate('e=>e.open'):
        target.locator(':scope > summary').click()
    assert target.evaluate('e=>e.open'), 'Task Options must expose its actual controls'


ROOT = next(p for p in Path(__file__).resolve().parents if (p / 'build/build.mjs').exists())
DIST = Path(os.environ.get('OREBIT_TEST_DIST', ROOT / 'dist'))
PROOF = Path(os.environ['OREBIT_PROOF_DIR']) if os.environ.get('OREBIT_PROOF_DIR') else None


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


passed = 0


def check(value, name):
    global passed
    assert value, name
    passed += 1
    print('PASS ' + name, flush=True)


def ready(context, base):
    page = context.new_page()
    page.goto(base + '/Core.html')
    page.wait_for_function('()=>window.__i18nBooted===true')
    if page.locator('.lang-picker-overlay').count():
        page.locator('.lang-picker-overlay [data-pick="en"]').click()
    page.evaluate('''()=>{window.__repairErrors=[];const owner=window.safeRender;
      window.safeRender=(name,fn)=>owner(name,()=>{try{return fn();}catch(e){window.__repairErrors.push(String(e));throw e;}});
      safeRender('repair-canary',()=>{throw Error('repair-canary');});}''')
    check(page.evaluate('()=>window.__repairErrors.splice(0).some(x=>x.includes("repair-canary"))'), 'Live swallowed-render canary')
    page.locator('#tab1 .workflow-actions [data-action-role="next"]').click()
    page.wait_for_function('()=>document.getElementById("tab7").classList.contains("active")')
    check(page.locator('#coreValidationResults').count() == 1, 'Concrete results exist before any repair')
    return page


def stage(page, n):
    lbl = {2: 'Import', 7: 'Validation'}[n]
    (page.locator('nav.tabs .tab').filter(has_text=lbl) if page.locator('nav.tabs .tab').first.is_visible() else page.locator('.panel.active .workflow-step-links button').filter(has_text=lbl)).click()
    page.wait_for_function('(n)=>document.getElementById("tab"+n).classList.contains("active")', arg=n)


def upload(page, paths):
    stage(page, 2)
    before = page.evaluate('()=>STATE.collar.length+":"+STATE.survey.length')
    page.locator('#fileInput').set_input_files([str(p) for p in paths])
    page.wait_for_function('()=>STATE.collar.some(r=>r.hole_id==="FIX-001")')
    stage(page, 7)
    return before


def edit(page, table, idx, col, value, keyboard=False):
    cell = page.locator(f'#{table}Panel tr[data-idx="{idx}"] td[data-col="{col}"]')
    if keyboard:
        expect(cell).to_have_attribute("tabindex", "0")
        cell.focus()
        expect(cell).to_be_focused()
        cell.press('Enter')
    else:
        cell.click()
    cell.locator('input').fill(str(value))
    cell.locator('input').press('Enter')


def apply(page, table):
    page.locator(f'#{table}Panel button[onclick="applyChanges(\'{table}\')"]').click()


def revalidate(page, table):
    page.locator(f'#{table}Panel [data-repair-return]').click()
    page.wait_for_function('()=>document.getElementById("tab7").classList.contains("active")')


def issue(page, identity):
    return page.locator('#coreValidationResults [data-repair-issue]').filter(
        has=page.locator(f'[data-repair-locate="{identity}"]')
    )


def diagnostic_summary(page):
    # WP-95: the exported Markdown is sanitized; capture exactly what the
    # button writes, then assert the raw measured values are not in it.
    return page.evaluate('''async () => {
      const original = navigator.clipboard && navigator.clipboard.writeText;
      let captured = '';
      if (!navigator.clipboard) navigator.clipboard = {};
      navigator.clipboard.writeText = async text => { captured = text; };
      document.getElementById('btnCopyDiagnosticSummary').click();
      await new Promise(resolve => setTimeout(resolve, 150));
      if (original) navigator.clipboard.writeText = original;
      return captured;
    }''')


def diagnostic_copy_failure(page):
    # WP-119: a failed automatic copy must show the sanitized summary in a
    # selectable field instead of asking the user to select hidden text.
    return page.evaluate('''async () => {
      const original = navigator.clipboard && navigator.clipboard.writeText;
      if (!navigator.clipboard) navigator.clipboard = {};
      navigator.clipboard.writeText = async () => { throw new Error('copy denied'); };
      document.getElementById('btnCopyDiagnosticSummary').click();
      await new Promise(resolve => setTimeout(resolve, 150));
      const area = document.getElementById('coreDiagnosticFallback');
      const result = area ? {
        value: area.value, tag: area.tagName, visible: !!(area.offsetWidth || area.offsetHeight),
        disabled: !!area.disabled, readOnly: !!area.readOnly, label: area.getAttribute('aria-label') || '',
        width: area.style.width
      } : null;
      if (original) navigator.clipboard.writeText = original; else delete navigator.clipboard.writeText;
      return result;
    }''')


def diagnostic_copy_recovery(page):
    # A copy that succeeds after a visible fallback must remove the stale field.
    return page.evaluate('''async () => {
      const original = navigator.clipboard && navigator.clipboard.writeText;
      let captured = '';
      if (!navigator.clipboard) navigator.clipboard = {};
      navigator.clipboard.writeText = async text => { captured = text; };
      document.getElementById('btnCopyDiagnosticSummary').click();
      await new Promise(resolve => setTimeout(resolve, 150));
      const removed = document.getElementById('coreDiagnosticFallback') === null;
      if (original) navigator.clipboard.writeText = original; else delete navigator.clipboard.writeText;
      return {copied: captured.length > 0, removed};
    }''')


def main():
    server = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(DIST)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f'http://127.0.0.1:{server.server_port}'
    try:
        with tempfile.TemporaryDirectory() as temp, sync_playwright() as pw:
            folder = Path(temp)
            if PROOF:
                PROOF.mkdir(parents=True, exist_ok=True)
            browser = pw.chromium.launch()
            for viewport in [{'width':1440,'height':960}, {'width':390,'height':844}]:
                context = browser.new_context(viewport=viewport, accept_downloads=True)
                # This suite walks the Detailed review journey (Start review / Resume); Quick leads with Import.
                context.add_init_script("try{localStorage.setItem('orebit.journeyMode.v1','detailed')}catch(e){}")
                errors = []
                context.on('page', lambda p: p.on('pageerror', lambda e: errors.append(e.stack or str(e))))
                page = ready(context, base)
                expected_warnings = page.evaluate("_p1RunValidationChecks().filter(c=>c.severity==='warn').map(c=>({name:c.name,value:String(c.value??'')}))")
                warning_rows = page.locator('#coreValidationResults .core-validation-notices li').all_text_contents()
                check(len(warning_rows) == len(expected_warnings), 'Every counted warning remains visible after translating its summary')
                raw_warnings = page.evaluate("_p1RunValidationChecks().filter(c=>c.severity==='warn').map(c=>({name:c.name,value:String(c.value??'')}))")
                check(raw_warnings == expected_warnings, 'Localized warning summaries do not mutate machine-readable validation checks')
                check(any('No geology log is loaded for' in row and 'collar holes' in row for row in warning_rows), 'Missing geology is explained as an interpretation-readiness warning')
                check(not any('Collar without Geology' in row for row in warning_rows), 'Internal warning label is not exposed as participant-facing copy')
                check(any('Minimum-curvature' in row for row in warning_rows), 'Coordinate-source warning explains the minimum-curvature assumption without inventing a source-row error')
                check(page.evaluate('()=>{const r=document.getElementById("coreValidationResults"),m=document.getElementById("coreValidationRemedies"),a=document.querySelector("#tab7 .workflow-actions"),n=document.querySelector("#tab7 .workflow-next-action");return !!(n?.querySelector("[data-workflow-repair]")&&n.compareDocumentPosition(r)&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(r.compareDocumentPosition(m)&Node.DOCUMENT_POSITION_FOLLOWING)&&!!(r.compareDocumentPosition(a)&Node.DOCUMENT_POSITION_FOLLOWING);}'), 'Primary next action precedes grouped findings; remedies and generic actions remain below')
                check(page.locator('#coreValidationMapping').get_attribute('open') is None, 'Mapping stays secondary to actual findings')
                check(page.locator('#coreValidationResults [data-repair-locate^="missing-collar:"]').count() == 2, 'Default names both exact orphan IDs instead of generic table links')
                check(page.locator('#coreValidationResults [data-repair-locate^="missing-collar:"]').first.get_attribute('data-action-role') == 'inspect', 'Inspecting a finding uses the shared secondary action hierarchy')
                if PROOF:
                    page.locator('#coreValidationResults').screenshot(path=str(PROOF / f'default-findings-{viewport["width"]}.png'))
                prior = page.evaluate('()=>JSON.stringify([STATE.assay,STATE.survey])')
                # The main footer action must be the real fix for the bundled sample, never a loop back to Import data.
                footer = page.locator('#tab7 [data-workflow-repair]').first
                check(footer.inner_text().strip() == page.locator('#coreRepairSource').inner_text().strip() and 'Import' not in footer.inner_text(), 'Sample footer action is Repair from bundled original source, not Import')
                page.locator('#coreRepairSource').click()
                page.get_by_role('dialog').get_by_role('button', name='Cancel', exact=True).click()
                check(page.locator('#coreRepairSource').is_visible(), 'Actual Cancel preserves unresolved sample')
                page.locator('#coreRepairSource').click()
                page.get_by_role('dialog').get_by_role('button', name='Continue', exact=True).click()
                page.wait_for_function('()=>!_p1RunValidationChecks().some(c=>c.severity==="fail")')
                check(page.locator('#tab7 [data-workflow-next]').is_enabled(), 'Known original restoration clears real gate')
                check(page.evaluate('()=>JSON.stringify([STATE.assay,STATE.survey])') == prior, 'Automatic correction preserves measured assay and survey')

                tables = {
                    'collar': 'hole_id,x,y,z,depth\nFIX-001,,2000,300,10\n',
                    'survey': 'hole_id,depth,dip,azimuth\nFIX-001,0,-120,0\nFIX-002,0,-90,0\n',
                    'assay': 'hole_id,from_m,to_m,ni_pct\nFIX-001,0,10,1.1\nFIX-002,0,10,1.4\n',
                    'geology': 'hole_id,from_m,to_m,lith1\nFIX-001,0,10,SAP\nFIX-002-WRONG,0,10,SAP\n',
                }
                paths = []
                for name, text in tables.items():
                    path = folder / (name + '.csv')
                    path.write_text(text)
                    paths.append(path)
                upload(page, paths)
                raw_grades = page.evaluate('()=>JSON.stringify(STATE.assay)')
                check(page.locator('#coreRepairSource').count() == 0, 'Uploaded project cannot restore bundled sample')
                summary_text = diagnostic_summary(page)
                check(summary_text.startswith('### GeoSuite Diagnostic Summary'), 'Copy Diagnostic Summary emits a valid Markdown diagnostic block')
                check('GEO-VAL-003' in summary_text, 'Diagnostic summary counts the active GEO-VAL codes')
                raw_leak = page.evaluate('()=>[STATE.collar[0].hole_id,String(STATE.collar[0].x),String(STATE.collar[0].y),String(STATE.assay[0].ni_pct)]')
                check(all(value and value not in summary_text for value in raw_leak), 'Diagnostic summary leaks no hole ID, coordinate or assay grade')
                check('/Users/' not in summary_text and 'C:\\\\' not in summary_text, 'Diagnostic summary leaks no local file path')
                mapped = page.evaluate("()=>window.OrebitCoreRepair.findings().map(item=>({code:item.code,table:item.table,diag:item.diagnosticCode||null}))")
                check(mapped and all(item['diag'] for item in mapped), 'Every grouped validation finding has a diagnostic code')
                check('\n  - none' not in summary_text, 'Blocking findings never export as an empty "none" summary')
                failed_copy = diagnostic_copy_failure(page)
                check(failed_copy is not None and failed_copy['tag'] == 'TEXTAREA', 'Failed clipboard copy shows the summary in a text field')
                check(failed_copy and failed_copy['value'].startswith('### GeoSuite Diagnostic Summary'), 'Selectable copy fallback contains the sanitized summary')
                check(failed_copy and failed_copy['visible'] and not failed_copy['disabled'] and failed_copy['readOnly'], 'Copy fallback text is visible, selectable and read-only')
                check(failed_copy and failed_copy['width'] == '100%', 'Copy fallback text field spans the full diagnostic panel width')
                check(failed_copy and all(value and value not in failed_copy['value'] for value in raw_leak), 'Selectable copy fallback leaks no raw measured values')
                recovered = diagnostic_copy_recovery(page)
                check(recovered['copied'] and recovered['removed'], 'Successful clipboard copy removes the selectable fallback')
                check(page.locator('#btnCopyDiagnosticSummary').is_visible(), 'Copy Diagnostic Summary is visible in Stage 07 Validation')
                check(page.locator('#tab7 [data-workflow-next]').is_disabled(), 'Structural errors block actual continuation')
                # Follow the actual top-stage link even while the source is invalid.
                # The Desurvey primary must locate findings, rather than offer only
                # an unexplained disabled Merge action or fabricate missing geometry.
                (page.locator('nav.tabs .tab').filter(has_text='Desurvey') if page.locator('nav.tabs .tab').first.is_visible() else page.locator('#tab7 .workflow-step-links button').filter(has_text='Desurvey')).click()
                page.wait_for_function('()=>document.getElementById("tab10").classList.contains("active")')
                expect(page.locator('#tab10 .workflow-stage-bar-next')).to_be_visible()
                check(page.locator('#tab10 [data-workflow-next]').is_hidden(), 'Blocked Desurvey prioritizes a real remedy over unavailable Merge')
                remedy = page.locator('#tab10 .assay-workflow-card button[data-workflow-repair]')
                footer = page.locator('#tab10 .workflow-stage-bar-next')
                check(
                    remedy.count() == 1
                    and footer.count() == 1
                    and remedy.inner_text() == footer.inner_text(),
                    'Blocked Desurvey card remedy is mirrored by the sticky footer action',
                )
                help_box = page.locator('#tab10 .workflow-help')
                # UX-320-2 removed the action-role legend, the only content of Core's help disclosure.
                check(help_box.count() == 0, 'Stage card carries no empty help disclosure')
                if PROOF:
                    page.locator('#tab10 .assay-workflow-card').screenshot(path=str(PROOF / f'desurvey-source-remedy-{viewport["width"]}.png'))
                check(page.locator('#tab10 .workflow-purpose').is_visible(), 'Stage purpose stays visible without a disclosure')
                page.locator('#tab10 .workflow-stage-bar-next').click()
                page.wait_for_function('()=>document.getElementById("tab7").classList.contains("active")')
                check(page.locator('#coreValidationResults').is_visible(), 'Desurvey footer remedy returns to the actual source findings')
                check(page.evaluate('()=>JSON.stringify(STATE.assay)') == raw_grades, 'Desurvey remedy and help preserve uploaded measurements')
                page.locator('[data-core-skip]').click()
                check(page.locator('[data-core-scope-preview] [data-action-role="next"]').is_disabled(), 'Skip is unavailable when no independently validated population remains')
                page.locator('[data-core-scope-preview] button').filter(has_text='Cancel').click()
                check(page.evaluate('()=>!document.getElementById("linkageMap").data.some(d=>Array.from(d.x||[]).length)'), 'Missing X never appears at an invented zero location in the validation map')
                check(page.evaluate('async()=>await _p1RenderCollarMapForPDF()') is None, 'Native PDF map excludes collars without measured XY')
                check(page.evaluate('()=>STATE.collar[0].x===null&&STATE.collar[0].y===2000'), 'Map filtering preserves missing raw coordinates')
                page.locator('[data-repair-locate="missing-collar:FIX-002"]').click()
                check(page.locator('#collarPanel .core-repair-context').is_visible(), 'Missing collar opens its exact-ID correction context')
                check(page.locator('#collarPanel .editable-table tbody tr').count() == 0, 'Missing collar is visibly absent instead of showing unrelated good rows')
                page.locator('#collarPanel [data-repair-add]').click()
                check(page.evaluate('()=>STATE.newRows.collar[0].hole_id==="FIX-002"&&["x","y","z","depth"].every(k=>STATE.newRows.collar[0][k]===null)'), 'Add prefills only identifier, never coordinates or depth')
                check(page.locator('#collarPanel [data-repair-apply]').get_attribute('data-action-role') == 'apply' and page.locator('#collarPanel [data-repair-apply]').evaluate('(el)=>getComputedStyle(el).backgroundColor') == 'rgb(8, 126, 130)', 'Applying source corrections uses the shared prominent primary action')
                check(page.locator('#collarPanel [data-repair-apply]').is_visible() and 'draft' in page.locator('#collarPanel .core-repair-context').inner_text(), 'New collar clearly identifies its draft and Apply/revalidate action')
                check('entire table' in page.locator('#collarPanel .hint').last.inner_text(), 'Field-error counts explicitly describe the whole table during a focused correction')
                check(page.locator('#tab3 [data-workflow-next]').count() == 0, 'Focused correction removes unrelated advance-to-Survey action')
                # Hold the real compact editor through its one-second UI sync.
                page.wait_for_timeout(1100)
                check(not errors and not page.evaluate('()=>window.__repairErrors'), 'Focused correction survives its real periodic renderer')
                if PROOF:
                    page.wait_for_function('()=>!document.querySelector(".toast")')
                    page.locator('#collarPanel').screenshot(path=str(PROOF / f'missing-collar-{viewport["width"]}.png'))
                for col, value in [('x',1100),('y',2100),('z',301),('depth',10)]:
                    edit(page, 'collar', 1, col, value)
                apply(page, 'collar')
                revalidate(page, 'collar')
                check(page.locator('[data-repair-locate="missing-collar:FIX-002"]').count() == 0, 'Applied collar resolves that finding')
                check(page.locator('#tab7 [data-workflow-next]').is_disabled(), 'Other defects remain blocked after one correction')

                page.locator('[data-repair-locate="missing-collar:FIX-002-WRONG"]').click()
                page.locator('#collarPanel [data-repair-source="geology"]').click()
                check(page.locator('#geologyPanel .editable-table tbody tr').count() == 1, 'ID comparison opens only the exact affected geology record')
                check(page.locator('#geologyPanel td.cell-validation-focus[data-col="hole_id"]').count() == 1 and page.locator('#geologyPanel td.cell-validation-focus[data-col="hole_id"]').inner_text() == 'FIX-002-WRONG', 'Actual wrong ID is highlighted')
                check(page.locator('#geologyPanel [data-core-linked-finding]').is_visible() and page.locator('#geologyPanel .hint.good').count() == 0, 'Unresolved cross-table ID never displays an overall green no-issues message')
                edit(page, 'geology', 1, 'hole_id', 'FIX-002')
                apply(page, 'geology')
                revalidate(page, 'geology')
                check(page.locator('[data-repair-locate="missing-collar:FIX-002-WRONG"]').count() == 0, 'Verified ID correction resolves orphan without adding fabricated collar')

                page.locator('[data-repair-issue="measurement:survey"] [data-repair-row="0"]').click()
                check(page.locator('#surveyPanel td.cell-validation-focus[data-col="dip"]').inner_text() == '-120', 'Survey action identifies the exact invalid measured dip')
                edit(page, 'survey', 0, 'dip', -90)
                apply(page, 'survey')
                revalidate(page, 'survey')
                page.locator('[data-repair-issue="completeness:collar"] [data-repair-row="0"]').click()
                check(page.locator('#collarPanel td.cell-validation-focus[data-col="x"]').inner_text() == '', 'Missing-coordinate action targets the empty X cell')
                edit(page, 'collar', 0, 'x', 1000, keyboard=viewport['width'] == 1440)
                page.locator('#collarPanel [data-repair-apply]').click()
                page.wait_for_function('()=>document.getElementById("tab7").classList.contains("active")')
                check(page.locator('#tab7 [data-workflow-next]').is_enabled(), 'All reviewed structural corrections enable Desurvey')
                check(page.evaluate('()=>JSON.stringify(STATE.assay)') == raw_grades, 'Repair journey never changes grades')
                saved = page.evaluate('async()=>await OrebitProject.save("validation-resolution")')
                diffs = [d for e in saved['metadata']['audit']['changes'] for d in e.get('diffs', [])]
                check(any(d.get('kind') == 'added' and d.get('col') == 'x' and d.get('new') == 1100 for d in diffs), 'Added collar coordinates are recorded in project audit')
                check(any(d.get('col') == 'hole_id' and d.get('old') == 'FIX-002-WRONG' and d.get('new') == 'FIX-002' for d in diffs), 'Exact before/after ID correction survives project export')
                check(any(e['action'] == 'Source correction' for e in saved['metadata']['audit']['pipeline']), 'Manual corrections reach PDF pipeline owner')
                if PROOF:
                    page.locator('#coreValidationResults').screenshot(path=str(PROOF / f'corrected-results-{viewport["width"]}.png'))
                for n in [7, 10, 11]:
                    page.locator(f'#tab{n} .workflow-stage-bar-next').click()
                    page.wait_for_function('(n)=>!document.getElementById("tab"+n).classList.contains("active")', arg=n)
                    if n == 10:
                        if page.locator('#computeMergeBtn').count():
                            page.locator('#computeMergeBtn').click()
                        page.wait_for_function('()=>STATE.merged?.length===2')
                    if n == 7:
                        check('2 drillhole trajectories available' in page.locator('#tab10 .workflow-insight p').first.inner_text(), 'Desurvey insight counts calculated trajectories rather than raw imported tables')
                    if n == 10:
                        check('2 prepared intervals' in page.locator('#tab11 .workflow-insight p').first.inner_text(), 'Merge insight describes actual prepared intervals')
                check(page.evaluate('()=>STATE.merged?.length===2&&STATE.desurvey?.holes["FIX-002"]'), 'Real primary route desurveys and merges the corrected holes')
                with page.expect_download() as result:
                    page.locator('#pdf-export-btn').click()
                report = folder / 'corrected-core.pdf'
                result.value.save_as(str(report))
                with fitz.open(report) as doc:
                    text = '\n'.join(p.get_text() for p in doc)
                if PROOF:
                    (PROOF / 'last-native-text.txt').write_text(text)
                check('Source correction' in text and 'FIX-002-WRONG' in text, 'Native PDF records the corrections and original wrong ID')
                if PROOF and viewport['width'] == 1440:
                    import shutil
                    shutil.copy2(report, PROOF / 'core-native-corrected.pdf')
                    with fitz.open(report) as doc:
                        doc[0].get_pixmap(matrix=fitz.Matrix(1, 1)).save(PROOF / 'core-native-cover.png')
                if page.locator('#orebit-support-moment .support-close-btn').is_visible():
                    page.locator('#orebit-support-moment .support-close-btn').click()
                page.once('dialog', lambda dialog: dialog.accept('corrected-source.orebit'))
                with page.expect_download() as result:
                    page.locator('#btnExportBundle').click()
                project = folder / 'corrected-source.orebit'
                result.value.save_as(str(project))
                exported = json.loads(project.read_text())
                check(any(e['action'] == 'Source correction' for e in exported['metadata']['audit']['pipeline']), 'Native project download includes correction audit')
                stage(page, 2)
                page.evaluate('()=>{window.__beforeRepairProject=STATE.collar;}')
                with page.expect_file_chooser() as choice:
                    page.locator('#btnImportBundle').click()
                choice.value.set_files(str(project))
                page.wait_for_function('()=>STATE.collar!==window.__beforeRepairProject&&STATE.collar.some(r=>r.hole_id==="FIX-002"&&r.x===1100)')
                stage(page, 7)
                check(page.locator('#tab7 [data-workflow-next]').is_enabled() and page.locator('#coreRepairSource').count() == 0, 'Actual project reopen preserves corrected validation without sample restoration')
                # A malformed later source field used to replace the earlier
                # collar, reset scope and clear audit before failing. Exercise
                # the native project picker, not a synthetic applyBundle call.
                stage(page, 2)
                state_snapshot = '''()=>JSON.stringify({tables:[STATE.collar,STATE.survey,STATE.assay,STATE.geology],
                  rawRows:STATE.rawRows,rawHeaders:STATE.rawHeaders,crs:STATE.crs,units:STATE.units,
                  changes:STATE.CHANGE_LOG,pipeline:window._pipelineLog,scope:OrebitCoreScope.record()})'''
                preserved = page.evaluate(state_snapshot)
                malformed = json.loads(json.dumps(exported))
                malformed['phase1']['collar_csv'] = malformed['phase1']['collar_csv'].replace('1000', '99999', 1)
                malformed['phase1']['survey_csv'] = {'invalid': 'CSV must be text'}
                broken = folder / 'invalid-source.orebit'
                broken.write_text(json.dumps(malformed))
                with page.expect_file_chooser() as choice:
                    page.locator('#btnImportBundle').click()
                choice.value.set_files(str(broken))
                page.wait_for_function('()=>Array.from(document.querySelectorAll(".toast,#toast")).some(e=>e.textContent.includes("Failed to parse .orebit file"))')
                check(page.evaluate(state_snapshot) == preserved, 'Failed native project import retains all tables, raw columns, units and audit atomically')
                check('survey' in page.locator('.toast,#toast').filter(has_text='Failed to parse .orebit file').first.inner_text(), 'Invalid project names the affected source and keeps a CSV import remedy')
                malformed = json.loads(json.dumps(exported))
                malformed['schemaVersion'] = 999
                broken.write_text(json.dumps(malformed))
                page.wait_for_function('()=>!document.querySelector(".toast")')
                with page.expect_file_chooser() as choice:
                    page.locator('#btnImportBundle').click()
                choice.value.set_files(str(broken))
                page.wait_for_function('()=>Array.from(document.querySelectorAll(".toast,#toast")).some(e=>e.textContent.includes("This project format is unsupported"))')
                check(page.evaluate(state_snapshot) == preserved, 'Unsupported project version cannot replace current measured data')
                stage(page, 7)
                # Defects beyond missing values need their comparison rows, not
                # a generic table switch. Replace the same actual CSV files.
                tables['collar'] = 'hole_id,x,y,z,depth\nFIX-001,1000,2000,300,10\nFIX-001,1001,2001,300,10\nFIX-002,1100,2100,301,10\n'
                tables['survey'] = 'hole_id,depth,dip,azimuth\nFIX-001,0,-90,0\nFIX-002,0,-90,0\n'
                tables['assay'] = 'hole_id,from_m,to_m,ni_pct\nFIX-001,0,7,1.1\nFIX-001,6,10,1.2\nFIX-002,0,10,1.4\n'
                tables['geology'] = 'hole_id,from_m,to_m,lith1\nFIX-001,0,10,SAP\nFIX-002,0,10,SAP\n'
                for name, text in tables.items():
                    (folder / (name + '.csv')).write_text(text)
                stage(page, 2)
                page.evaluate('()=>{window.__beforeRepairCsv=STATE.collar;}')
                page.locator('#fileInput').set_input_files([str(p) for p in paths])
                page.wait_for_function('()=>STATE.collar!==window.__beforeRepairCsv&&STATE.collar.length===3')
                stage(page, 7)
                check(page.locator('[data-repair-issue="duplicate:collar"]').count() == 1 and page.locator('[data-repair-issue="overlaps:assay"]').count() == 1, 'Corrected same-name reimport refreshes actual duplicate/overlap findings')
                page.locator('[data-repair-issue="duplicate:collar"] [data-repair-row="1"]').click()
                check(page.locator('#collarPanel .editable-table tbody tr').count() == 2, 'Duplicate inspection shows both exact-ID collar records')
                page.locator('#collarPanel button[onclick="deleteRow(\'collar\', 1, false)"]').click()
                apply(page, 'collar')
                revalidate(page, 'collar')
                check(page.locator('[data-repair-issue="duplicate:collar"]').count() == 0 and page.locator('#tab7 [data-workflow-next]').is_disabled(), 'Reviewed duplicate deletion resolves only that finding')
                page.locator('[data-repair-issue="overlaps:assay"] [data-repair-row="1"]').click()
                check(page.locator('#assayPanel .editable-table tbody tr').count() == 2 and page.locator('#assayPanel td.cell-validation-focus[data-col="from_m"]').count() == 2, 'Overlap inspection shows the two actual neighbouring interval boundaries')
                open_project_menu(page)
                page.locator('#lang-switch').click()
                if page.locator('.lang-picker-overlay').count():
                    page.locator('.lang-picker-overlay [data-pick="id"]').click()
                page.wait_for_function('()=>document.documentElement.lang==="id"')
                check(page.locator('#assayPanel .core-repair-context').inner_text().find('tumpang') >= 0 and page.locator('#assayPanel tr[data-idx="1"]').count() == 1, 'Indonesian redraw retains exact correction context')
                edit(page, 'assay', 1, 'from_m', 7)
                apply(page, 'assay')
                revalidate(page, 'assay')
                check(page.locator('[data-repair-issue="overlaps:assay"]').count() == 0 and page.locator('#tab7 [data-workflow-next]').is_enabled() and page.evaluate('()=>JSON.stringify(STATE.assay.map(r=>r.ni_pct))') == '[1.1,1.2,1.4]', 'Verified interval edit revalidates without modifying grades')
                audit = page.evaluate('async()=>await OrebitProject.save("duplicate-overlap")')
                changes = [d for e in audit['metadata']['audit']['changes'] for d in e.get('diffs', [])]
                check(any(d.get('kind') == 'deleted' and d.get('col') == 'x' and d.get('old') == 1001 for d in changes), 'Deleted source values remain in the saved correction audit')
                open_project_menu(page)
                page.locator('#lang-switch').click()
                if page.locator('.lang-picker-overlay').count():
                    page.locator('.lang-picker-overlay [data-pick="en"]').click()
                page.wait_for_function('()=>document.documentElement.lang==="en"')
                tables['collar'] = 'hole_id,E_custom,N_custom,Z_custom,TD_custom\nFIX-001,1000,2000,300,10\nFIX-002,1100,2100,301,10\n'
                tables['assay'] = 'hole_id,from_m,to_m,ni_pct\nFIX-001,0,7,1.1\nFIX-001,7,10,1.2\nFIX-002,0,10,1.4\n'
                for name, text in tables.items():
                    (folder / (name + '.csv')).write_text(text)
                stage(page, 2)
                page.evaluate('()=>{window.__beforeMappingCsv=STATE.collar;}')
                page.locator('#fileInput').set_input_files([str(p) for p in paths])
                page.wait_for_function('()=>STATE.collar!==window.__beforeMappingCsv&&STATE.collar.length===2')
                stage(page, 7)
                check(page.locator('#tab7 [data-workflow-next]').is_disabled() and page.evaluate('()=>STATE.collar.every(r=>r.x===null)&&STATE.rawHeaders.collar.includes("E_custom")'), 'Unknown coordinate headers remain available for manual assignment without new aliases')
                page.locator('[data-repair-issue="completeness:collar"] [data-repair-row="0"]').click()
                page.locator('#collarPanel [data-repair-mapping="collar"]').click()
                check(page.locator('#map_collar_x').is_visible() and page.evaluate('()=>document.activeElement.id==="map_collar_x"'), 'Contextual mapping opens and focuses the actual affected column selector')
                for key, value in [('x','E_custom'),('y','N_custom'),('z','Z_custom'),('depth','TD_custom')]:
                    page.locator('#map_collar_' + key).select_option(value)
                page.locator('#coreValidationMapping button[onclick="applyColumnMapping(\'collar\')"]').click()
                check(page.evaluate('()=>JSON.stringify(STATE.collar.map(r=>[r.x,r.y,r.z,r.depth]))') == '[[1000,2000,300,10],[1100,2100,301,10]]', 'Normal Apply Mapping uses verified raw coordinates without entering replacement measurements')
                check(page.locator('#tab7 [data-workflow-next]').is_enabled() and page.locator('[data-repair-issue="completeness:collar"]').count() == 0, 'Mapping Apply refreshes actual findings and main continuation immediately')
                mapping_project = page.evaluate('async()=>await OrebitProject.save("mapped-source")')
                check(any(e['action'] == 'Column mapping' and 'E_custom' in e['detail'] for e in mapping_project['metadata']['audit']['pipeline']) and page.evaluate('()=>JSON.stringify(STATE.assay.map(r=>r.ni_pct))') == '[1.1,1.2,1.4]', 'Source column assignments are recorded and measured grades remain unchanged')
                zero = folder / 'collar.csv'
                zero.write_text('hole_id,x,y,z,depth\nFIX-001,0,0,0,10\nFIX-002,1100,2100,301,10\n')
                stage(page, 2)
                page.locator('#fileInput').set_input_files(str(zero))
                page.wait_for_function('()=>STATE.collar[0].x===0&&STATE.collar[0].y===0')
                stage(page, 7)
                check(page.evaluate('()=>document.getElementById("linkageMap").data.some(d=>Array.from(d.x||[]).some((x,i)=>x===0&&d.y[i]===0))'), 'Actual measured zero XY remains visible after CSV correction')
                check(page.evaluate('async()=>{const id=await _p1RenderCollarMapForPDF();const div=document.getElementById(id);const ok=div?.data.some(d=>Array.from(d.x||[]).some((x,i)=>x===0&&d.y[i]===0));if(div){Plotly.purge(div);div.remove();}return ok;}'), 'Native PDF map retains genuine zero coordinates')
                render_errors = page.evaluate('()=>window.__repairErrors')
                assert not errors and not render_errors, {'page_errors': errors, 'renderer_errors': render_errors}
                check(True, 'Complete correction journey has no renderer or page errors')
                check(page.evaluate('()=>document.documentElement.scrollWidth<=innerWidth+1'), 'Phone/desktop correction journey fits the viewport')
                context.close()
                context=browser.new_context(viewport=viewport,accept_downloads=True)
                # This suite walks the Detailed review journey (Start review / Resume); Quick leads with Import.
                context.add_init_script("try{localStorage.setItem('orebit.journeyMode.v1','detailed')}catch(e){}")
                page=ready(context,base)
                errors=[]
                page.on('pageerror',lambda e:errors.append(str(e)))
                tables={
                    'collar':'hole_id,x,y,z,depth\nFIX-001,1000,2000,300,10\nFIX-002,1100,2100,301,10\n',
                    'survey':'hole_id,depth,dip,azimuth\nFIX-001,0,-90,0\nFIX-002,0,-120,0\n',
                    'assay':'hole_id,from_m,to_m,ni_pct\nFIX-001,0,10,1.1\nFIX-002,0,5,1.4\nFIX-002,5,10,1.5\n',
                    'geology':'hole_id,from_m,to_m,lith1\nFIX-001,0,10,SAP\nFIX-002,0,10,SAP\n'
                }
                for name,text in tables.items():
                    (folder/(name+'.csv')).write_text(text)
                upload(page,paths)
                raw=page.evaluate('JSON.stringify([STATE.collar,STATE.survey,STATE.assay,STATE.geology])')
                page.locator('[data-core-skip]').click()
                preview=page.locator('[data-core-scope-preview]')
                check('1 holes / 1 assay intervals' in preview.inner_text() and '5 source records' in preview.inner_text(),'Skip previews independently validated whole-hole exclusions')
                preview.locator('[data-action-role="next"]').click()
                check(page.locator('#tab7').evaluate('e=>e.classList.contains("active")') and page.locator('#coreScopeNote').evaluate('e=>!e.validity.valid'),'Skip cannot proceed without a recorded reason')
                page.locator('#coreScopeNote').fill('Survey orientation awaits source verification.')
                preview.locator('[data-action-role="next"]').click()
                page.wait_for_function('()=>document.getElementById("tab10").classList.contains("active")')
                check(page.evaluate('JSON.stringify([STATE.collar,STATE.survey,STATE.assay,STATE.geology])')==raw,'Skip keeps all original source records and measurements')
                check(page.evaluate('Object.keys(STATE.desurvey.holes).join()')=='FIX-001','Scoped desurvey never calculates the excluded invalid trace')
                check('5 source records excluded' in page.locator('[data-core-analysis-scope]').inner_text(),'Main stages visibly disclose the scoped population')
                page.locator('#tab10 .workflow-stage-bar-next').click()
                page.wait_for_function('()=>document.getElementById("tab11").classList.contains("active")')
                if page.locator('#computeMergeBtn').count():
                    page.locator('#computeMergeBtn').click()
                    page.wait_for_function('()=>STATE.merged?.length===1')
                check(page.evaluate('JSON.stringify(STATE.merged.map(r=>[r.hole_id,r.ni_pct,r.midx,r.midy,r.midz]))')=='[["FIX-001",1.1,1000,2000,295]]','Scoped merge agrees with independent vertical geometry and untouched grade')
                page.locator('#tab11 .workflow-stage-bar-next').click()
                page.wait_for_function('()=>document.getElementById("tab13").classList.contains("active")')
                with page.expect_download() as result:
                    page.locator('button[onclick="exportMasterCSV()"]').click()
                result.value.save_as(str(folder/'scoped-master.csv'))
                master=(folder/'scoped-master.csv').read_text()
                records=[line for line in master.splitlines() if line and not line.startswith('#')]
                check(len(records)==2 and 'FIX-001' in records[1] and 'FIX-002' not in records[1] and '# validation-scope:' in master,'Actual CSV handoff contains only validated analysis rows and records scope')
                assay=context.new_page()
                assay.goto(base+'/Assay.html')
                assay.wait_for_function('()=>window.__i18nBooted===true')
                if assay.locator('.lang-picker-overlay').count():
                    assay.locator('.lang-picker-overlay [data-pick="en"]').click()
                assay.locator('#tab1 .workflow-actions [data-action-role="inspect"]').click()
                assay.locator('#fileInput').set_input_files(str(folder/'scoped-master.csv'))
                assay.wait_for_function('()=>DATA?.rows?.length===1')
                check('5 source records excluded' in assay.evaluate('OrebitScreeningReport.sourceScope(DATA.schemaMeta).summary'),'Actual Assay CSV import discloses upstream Core exclusions')
                # Primary stage links reach the existing composite/report owner.
                (assay.locator('nav.tabs .tab').filter(has_text='Compos') if assay.locator('nav.tabs .tab').first.is_visible() else assay.locator('.panel.active .workflow-step-links button').filter(has_text='Compos')).click()
                _workflow_options(assay, 'assayCompositeOptions');assay.locator('#compLength').fill('2')
                assay.locator('#compLength').press('Tab')
                (assay.locator('nav.tabs .tab').filter(has_text='Report') if assay.locator('nav.tabs .tab').first.is_visible() else assay.locator('.panel.active .workflow-step-links button').filter(has_text='Report')).click()
                with assay.expect_download() as result:
                    assay.locator('#tab13 button[onclick="exportMasterForEstimation()"]').click()
                composites=folder/'scoped-composites.csv'
                result.value.save_as(str(composites))
                check('# validation-scope:' in composites.read_text() and 'Survey orientation awaits source verification' in composites.read_text(),'Actual Assay composite export preserves Core exclusion rationale')
                resource=context.new_page()
                resource.goto(base+'/Resource.html')
                resource.wait_for_function('()=>window.__i18nBooted===true')
                if resource.locator('.lang-picker-overlay').count():
                    resource.locator('.lang-picker-overlay [data-pick="en"]').click()
                resource.locator('#tab1 .workflow-actions [data-action-role="inspect"]').click()
                resource.locator('#fileInput').set_input_files(str(composites))
                resource.wait_for_function('()=>DATA?.rows?.length===5')
                check('5 source records excluded' in resource.evaluate('OrebitScreeningReport.sourceScope(_lastSchemaMeta).summary'),'Actual Resource import retains Core source scope through Assay compositing')
                check('validation-scope:' in resource.evaluate('_provHeader(true).join("\\n")') and resource.evaluate('!!buildBundle("scoped-resource").schemaMeta.raw.some(line=>line.startsWith("validation-scope:"))'),'Resource block export and project owners retain source scope')
                assay.close()
                resource.close()
                with page.expect_download() as result:
                    page.locator('#pdf-export-btn').click()
                report=folder/'scoped-core.pdf'
                result.value.save_as(str(report))
                with fitz.open(report) as doc:
                    text='\n'.join(p.get_text() for p in doc)
                check('Scoped screening' in text and 'Survey orientation awaits source verification' in text and 'FIX-002' in text,'Native scoped PDF preserves unresolved evidence, scope and user rationale')
                if page.locator('#orebit-support-moment .support-close-btn').is_visible():
                    page.locator('#orebit-support-moment .support-close-btn').click()
                page.once('dialog',lambda dialog:dialog.accept('scoped.orebit'))
                with page.expect_download() as result:
                    page.locator('#btnExportBundle').click()
                project=folder/'scoped.orebit'
                result.value.save_as(str(project))
                saved=json.loads(project.read_text())
                scope=saved['metadata']['audit']['validationScope']
                check(scope['included']==['FIX-001'] and len(scope['excluded'])==5 and scope['note']=='Survey orientation awaits source verification.','Native project stores explicit whole-hole scope and complete excluded rows')
                check('FIX-002' in saved['phase1']['assay_csv'] and len([line for line in saved['phase1']['merged_csv'].splitlines() if line and not line.startswith('#')])==2,'Project preserves full raw sources separately from its scoped handoff')
                stage(page,2)
                scoped_snapshot = '''()=>JSON.stringify({raw:[STATE.collar,STATE.survey,STATE.assay,STATE.geology],
                  scope:OrebitCoreScope.record(),geometry:STATE.desurvey,merged:STATE.merged,
                  units:STATE.units,crs:STATE.crs,audit:STATE.CHANGE_LOG,pipeline:window._pipelineLog})'''
                scoped_before = page.evaluate(scoped_snapshot)
                invalid_scope_project = json.loads(json.dumps(saved))
                invalid_scope_project['phase1']['geology_csv'] = []
                broken_scope = folder / 'invalid-scope-source.orebit'
                broken_scope.write_text(json.dumps(invalid_scope_project))
                page.wait_for_function('()=>!document.querySelector(".toast")')
                with page.expect_file_chooser() as choice:
                    page.locator('#btnImportBundle').click()
                choice.value.set_files(str(broken_scope))
                page.wait_for_function('()=>Array.from(document.querySelectorAll(".toast,#toast")).some(e=>e.textContent.includes("Failed to parse .orebit file"))')
                check(page.evaluate(scoped_snapshot) == scoped_before, 'Failed project import preserves accepted screening scope, derived coordinates and complete rationale')
                with page.expect_file_chooser() as choice:
                    page.locator('#btnImportBundle').click()
                choice.value.set_files(str(project))
                page.wait_for_function('()=>window.OrebitCoreScope.record()?.note==="Survey orientation awaits source verification."')
                stage(page,7)
                check(page.locator('#tab7 [data-workflow-next]').is_enabled() and page.evaluate('_p1RunValidationChecks().some(c=>c.severity==="fail")'),'Reopen revalidates the selected scope while retaining regional failures')
                page.locator('.panel.active [data-core-analysis-scope] button').click()
                check(page.locator('#tab7 [data-workflow-next]').is_disabled() and page.evaluate('STATE.merged===null&&STATE.desurvey===null&&OrebitCoreScope.record()===null'),'Returning to full validation clears scoped results and restores the true regional gate')
                check(page.evaluate('JSON.stringify([STATE.collar,STATE.survey,STATE.assay,STATE.geology])')==raw,'Clearing scope does not alter raw data')
                page.locator('[data-core-skip]').click()
                page.locator('#coreScopeNote').fill('Pending orientation')
                page.locator('[data-core-scope-preview] [data-action-role="next"]').click()
                # Same-name corrected import must retire every scoped derived result.
                (page.locator('nav.tabs .tab').filter(has_text='Import') if page.locator('nav.tabs .tab').first.is_visible() else page.locator('#tab10 .workflow-step-links button').filter(has_text='Import')).click()
                (folder/'survey.csv').write_text(tables['survey'].replace('-120','-90'))
                page.locator('#fileInput').set_input_files(str(folder/'survey.csv'))
                page.wait_for_function('()=>STATE.survey[1].dip===-90')
                stage(page,7)
                check(page.evaluate('OrebitCoreScope.record()===null&&STATE.desurvey===null&&STATE.merged===null') and page.locator('#tab7 [data-workflow-next]').is_enabled(),'Corrected source import retires scope and enables the full valid population')
                check(not errors and not page.evaluate('__repairErrors.length'),'Scoped continuation has no page or swallowed-render errors')
                # Real long notes and repeated decisions must paginate the log.
                tables['collar']='hole_id,x,y,z,depth\nFIX-001,1000,2000,300,10\nFIX-002,1100,2100,301,500\n'
                tables['survey']='hole_id,depth,dip,azimuth\nFIX-001,0,-90,0\nFIX-002,0,-120,0\n'
                tables['assay']='hole_id,from_m,to_m,ni_pct\nFIX-001,0,10,1.1\n'+''.join(f'FIX-002,{i},{i+1},1.4\n' for i in range(500))
                tables['geology']='hole_id,from_m,to_m,lith1\nFIX-001,0,10,SAP\nFIX-002,0,500,SAP\n'
                for name,value in tables.items():
                    (folder/(name+'.csv')).write_text(value)
                upload(page,paths)
                for iteration in range(1,6):
                    page.locator('[data-core-skip]').click()
                    page.locator('#coreScopeNote').fill('Survey orientation awaits original source verification. '*30+f'AUDIT-NOTE-{iteration}-END')
                    page.locator('[data-core-scope-preview] [data-action-role="next"]').click()
                    page.wait_for_function('()=>document.getElementById("tab10").classList.contains("active")')
                    if iteration<5:
                        page.locator('.panel.active [data-core-analysis-scope] button').click()
                        (page.locator('nav.tabs .tab').filter(has_text='Validation') if page.locator('nav.tabs .tab').first.is_visible() else page.locator('.panel.active .workflow-step-links button').filter(has_text='Validation')).click()
                for n in [10,11]:
                    if n == 11 and page.locator('#computeMergeBtn').count():
                        page.locator('#computeMergeBtn').click()
                    page.locator(f'#tab{n} .workflow-stage-bar-next').click()
                with page.expect_download() as result:
                    page.locator('#pdf-export-btn').click()
                long_report=folder/'long-processing-log.pdf'
                result.value.save_as(str(long_report))
                with fitz.open(long_report) as doc:
                    log_pages=[p for p in doc if 'Transforms applied this session' in p.get_text()]
                    log_text='\n'.join(p.get_text() for p in log_pages)
                    if PROOF:
                        import shutil
                        shutil.copy2(long_report, PROOF/'core-native-long-log.pdf')
                        log_pages[0].get_pixmap(matrix=fitz.Matrix(1,1)).save(PROOF/'core-native-long-log-page.png')
                    check(len(log_pages)>1 and all(f'AUDIT-NOTE-{i}-END' in log_text for i in range(1,6)), 'Long processing notes retain every scoped decision on paginated log pages')
                    spans=[span for p in log_pages for block in p.get_text('dict')['blocks'] for line in block.get('lines',[]) for span in line['spans'] if span['size']>=8.9 and span['bbox'][3]>p.rect.height-40]
                    check(not spans,'Processing log body never enters the footer or falls off the PDF page')
                    detail_spans=[span for p in log_pages for block in p.get_text('dict')['blocks'] for line in block.get('lines',[]) for span in line['spans'] if abs(span['bbox'][0]-55*72/25.4)<1]
                    check(all(span['bbox'][2]<=(log_pages[0].rect.width-38*72/25.4)+1 for span in detail_spans), 'Processing log detail stays clear of the separate time column')
                context.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print(f'Core validation resolution: {passed} checks passed', flush=True)


if __name__ == '__main__':
    main()
