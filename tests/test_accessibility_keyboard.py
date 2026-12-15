"""Actual keyboard cancellation, stored project recovery and guided navigation.

Bounded accessibility checks; this suite does not certify WCAG conformance.
OREBIT_TEST_DIST can replay the prior artifact. OREBIT_A11Y_CASE=confirm runs
the independent destructive-Cancel regression against its existing Core UI.
OREBIT_A11Y_CASE=stage-links runs the native top-stage Tab/Shift+Tab checks.
"""
import functools
import json
import tempfile
import http.server
import os
import re
import threading
from pathlib import Path
from playwright.sync_api import sync_playwright
from domain_native_fixture import write_domain_fixture
from geological_review_fixture import reviewed_packet

ROOT = next(p for p in Path(__file__).resolve().parents if (p / 'build/build.mjs').exists())
DIST = Path(os.environ.get('OREBIT_TEST_DIST', ROOT / 'dist'))
CASE = os.environ.get('OREBIT_A11Y_CASE', 'all')
passed = 0


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(
    ('127.0.0.1', 0), functools.partial(Quiet, directory=str(DIST))
)
threading.Thread(target=server.serve_forever, daemon=True).start()


def check(ok, message):
    global passed
    assert ok, message
    passed += 1
    print('PASS:', message, flush=True)


def boot(page, phase):
    page.goto(f'http://127.0.0.1:{server.server_port}/{phase}.html')
    page.wait_for_function('()=>window.__i18nBooted===true')
    page.wait_for_timeout(300)
    # Renderer exceptions are swallowed by safeRender; prove our detector works.
    page.evaluate("""() => {
      window.__keyboardRenderFailures=[];
      if(typeof safeRender!=='function')return;
      const original=safeRender;
      window.safeRender=(label,fn)=>original(label,()=>{
        try {const result=fn();if(result?.catch)return result.catch(e=>{window.__keyboardRenderFailures.push(String(label)+': '+e.message);throw e;});return result;}
        catch(e){window.__keyboardRenderFailures.push(String(label)+': '+e.message);throw e;}
      });
      safeRender('keyboard canary',()=>{throw new Error('keyboard canary');});
    }""")
    check('keyboard canary' in ' '.join(page.evaluate('window.__keyboardRenderFailures.splice(0)')),
          phase + ' swallowed-render detector catches its canary')


def active(page):
    return page.evaluate("Array.from(document.querySelectorAll('nav.tabs .tab')).findIndex(e=>e.classList.contains('active'))+1")


def raw(page):
    return page.evaluate("JSON.stringify(typeof DATA!=='undefined'?DATA.rows:[STATE.collar,STATE.survey,STATE.assay,STATE.geology])")


def assert_stage_context(page, message):
    # Wait for scroll position to settle, then inspect geometry. Waiting on every
    # finite animation in the document can hang here on unrelated transitions
    # (e.g. browser/native overlay animations); the bounded rAF poll is the
    # behavior this check needs and always completes within about two seconds.
    page.evaluate("""async()=>{
      let previous='',stable=0;
      for(let i=0;i<120&&stable<10;i++){
        await new Promise(requestAnimationFrame);
        const next=[scrollY,document.body.scrollTop,document.querySelector('.wrap').scrollTop].join(',');
        stable=next===previous?stable+1:0;previous=next;
      }
    }""")
    viewport = page.viewport_size
    for selector,part in (('header.orebit-header','header'),('header.orebit-header .brand','brand'),('#orebitToolbar','toolbar')):
        box = page.locator(selector).bounding_box()
        check(box and box['x'] >= -1 and box['y'] >= -1 and
              box['x']+box['width'] <= viewport['width']+1 and
              box['y']+box['height'] <= viewport['height']+1,
              message + ' keeps the entire ' + part + ' visible after scrolling settles')
    header = page.locator('header.orebit-header').bounding_box()
    heading = page.locator('.panel.active .assay-workflow-card h2').bounding_box()
    check(heading and heading['y'] >= header['y']+header['height']-1,
          message + ' keeps its stage heading below the persistent header')
    check(page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),
          message + ' contains horizontal content within the viewport')


def assert_stage_link_focus(page, message):
    # Start at the actual destination focused by Enter, without scrolling or
    # focusing a stage link ourselves: the browser owns sequential navigation.
    panel = page.locator('.panel.active')
    panel_id = panel.get_attribute('id')
    before = raw(page)
    links = panel.locator('.workflow-step-links > button')
    count = links.count()
    check(count >= 4 and panel.evaluate('e=>e===document.activeElement'),
          message + ' starts native stage-link navigation at its destination panel')
    # The journey strip leads every stage: its own buttons are the first Tab stops, in order.
    strip = panel.locator('#journeyBar button:visible:not(:disabled)')
    for position in range(strip.count()):
        page.keyboard.press('Tab')
        check(strip.nth(position).evaluate('e=>e===document.activeElement'),
              message + f' Tab stop {position+1} is journey stage button {position+1}')
    for key, indices in (('Tab', range(count)), ('Shift+Tab', range(count-2, -1, -1))):
        for index in indices:
            page.keyboard.press(key)
            # Allow browser focus scrolling and the next render frame to settle.
            page.evaluate('async()=>{await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);}')
            geometry = links.nth(index).evaluate("""e=>{
              const row=e.parentElement,r=row.getBoundingClientRect(),b=e.getBoundingClientRect();
              const text=document.createRange();text.selectNodeContents(e);const t=text.getBoundingClientRect();
              const left=r.left+row.clientLeft,right=left+row.clientWidth;
              return {focused:e===document.activeElement,label:e.textContent.trim(),
                buttonLeft:b.left,buttonRight:b.right,textLeft:t.left,textRight:t.right,
                stripLeft:left,stripRight:right,scrollLeft:row.scrollLeft};
            }""")
            check(geometry['focused'] and
                  geometry['buttonLeft'] >= geometry['stripLeft']-1 and
                  geometry['buttonRight'] <= geometry['stripRight']+1 and
                  geometry['textLeft'] >= geometry['stripLeft']-1 and
                  geometry['textRight'] <= geometry['stripRight']+1,
                  message + f' native {key} reveals stage {index+1} button and label: {geometry}')
    check(panel_id == page.locator('.panel.active').get_attribute('id') and raw(page) == before,
          message + ' sequential stage-link focus preserves the stage and raw measurements')


def stage(page, number, mobile):
    if mobile:
        if number == 1:
            page.locator('#mobileBottomNav [data-group="home"]').click()
        elif number == page.locator('nav.tabs .tab').count():
            page.locator('#mobileBottomNav [data-group="export"]').click()
        else:
            page.locator('#mobileBottomNav [data-group="analysis"]').click()
            target = page.locator(f'#mobileNavDrawer [data-tab="{number}"]')
            if not target.count():
                page.locator('#mobileNavDrawer .drawer-close').click()
                page.locator('#journeyMode [data-journey-mode="detailed"]').click()
                page.locator('#mobileBottomNav [data-group="analysis"]').click()
            target.click()
    else:
        # Expert-stage keyboard journeys use the real Detailed switch; Quick's
        # four-step rail is covered separately by test_journey_mode.py.
        if not page.locator(f'nav.tabs .tab[onclick="showTab({number})"]').is_visible():
            page.locator('#journeyMode [data-journey-mode="detailed"]').click()
        page.locator(f'nav.tabs .tab[onclick="showTab({number})"]').click()


def profile_projects(page):
    page.locator('button.orebit-help-bubble').click()
    support = page.locator('#orebitHelpMenu a[href="https://saweria.co/orebitindonesia"]')
    # Read actual browser styles; calculate WCAG relative luminance independently.
    def ratio():
        colors = support.evaluate('e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor]')
        def luminance(color):
            rgb = [float(value)/255 for value in re.findall(r'[\d.]+',color)[:3]]
            linear = [value/12.92 if value <= 0.04045 else ((value+0.055)/1.055)**2.4 for value in rgb]
            return sum(value*weight for value,weight in zip(linear,[0.2126,0.7152,0.0722]))
        values = sorted(luminance(color) for color in colors)
        return (values[1]+0.05)/(values[0]+0.05)
    check(ratio() >= 4.5, 'Visible profile support text meets normal-text contrast minimum')
    support.hover()
    check(ratio() >= 4.5, 'Hovered profile support text meets normal-text contrast minimum')
    page.keyboard.press('Escape')
    page.locator('button.orebit-avatar').click()
    page.locator('.orebit-profile-menu [data-act="open"]').focus()
    page.keyboard.press('Enter')
    page.locator('#projectManagerModal').wait_for(state='visible')


def assert_dialog(page, dialog, message):
    check(dialog.get_attribute('role') == 'dialog' and dialog.get_attribute('aria-modal') == 'true',
          message + ' has modal dialog semantics')
    check(bool(dialog.evaluate("e=>(e.getAttribute('aria-label')||(e.getAttribute('aria-labelledby')||'').split(/\\s+/).map(id=>document.getElementById(id)?.textContent||'').join(' ')).trim()")),
          message + ' has an accessible name')
    check(dialog.evaluate('e=>e.contains(document.activeElement)'), message + ' receives keyboard focus')
    dialog.evaluate("e=>Promise.all(e.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finished.catch(()=>{})))")
    box = dialog.bounding_box()
    viewport = page.viewport_size
    check(box and box['x'] >= -1 and box['y'] >= -1 and
          box['x']+box['width'] <= viewport['width']+1 and
          box['y']+box['height'] <= viewport['height']+1,
          message + ' fits the actual viewport')
    for _ in range(9):
        page.keyboard.press('Tab')
        check(dialog.evaluate('e=>e.contains(document.activeElement)'), message + ' retains Tab focus')
    for _ in range(9):
        page.keyboard.press('Shift+Tab')
        check(dialog.evaluate('e=>e.contains(document.activeElement)'), message + ' retains Shift+Tab focus')


def delete_button(page, name, phase):
    if phase == 'Core':
        return page.locator('#projectManagerModal [data-action="delete"]').filter(has_text='Delete').first
    return page.locator('#projectManagerModal .danger').first


def cancel_confirmation(page, phase, language, name, full=True):
    delete = delete_button(page, name, phase)
    delete.click()
    cancel_text = 'Batal' if language == 'id' else 'Cancel'
    # The baseline Assay/Resource box lacks role=dialog; select its real cancel button.
    cancel = page.get_by_role('button', name=cancel_text, exact=True).last
    cancel.wait_for(state='visible')
    check(cancel.evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' destructive confirmation focuses Cancel initially')
    if full:
        dialog = cancel.locator('xpath=../..')
        assert_dialog(page, dialog, phase + ' confirmation')
        # Re-check that pressing Enter immediately from initial Cancel focus (or refocusing Cancel after Tab test) preserves the project.
        cancel.focus()
    page.keyboard.press('Enter')
    page.wait_for_timeout(120)
    check(delete_button(page, name, phase).count() == 1,
          phase + ' focused Cancel + Enter preserves the saved project')
    check(page.locator('#projectManagerModal').evaluate('e=>e.contains(document.activeElement)'),
          phase + ' cancellation restores focus in the parent project manager')
    if full:
        for _ in range(9):
            page.keyboard.press('Tab')
            check(page.locator('#projectManagerModal').evaluate('e=>e.contains(document.activeElement)'),
                  phase + ' parent focus trap resumes after nested cancellation')


def bundle_fallback(page, phase, language):
    boot(page, phase)
    stage(page, 2, page.viewport_size['width'] < 1080)
    with tempfile.TemporaryDirectory() as folder:
        if phase == 'Core':
            paths = write_domain_fixture(Path(folder), measured_ends=True)
            page.locator('#fileInput').set_input_files(paths)
            page.wait_for_function('()=>STATE.collar[0]?.hole_id==="L00"&&STATE.assay.length===75')
        else:
            source = Path(folder) / 'synthetic-export.csv'
            source.write_text('hole_id,from_m,to_m,midx,midy,midz,ni_pct,domain\nL00,0,1,700000,9800000,99,1.2,SAP\nL01,0,1,700020,9800000,99,1.8,SAP\n')
            page.locator('#fileInput').set_input_files(source)
            page.wait_for_function('()=>DATA.rows?.length===2')
    before = raw(page)
    page.evaluate("()=>{window.prompt=()=>{throw new Error('prompt() is not supported')}}")
    downloads = []
    page.on('download', lambda download: downloads.append(download))
    page.locator('button.orebit-avatar').click()
    page.locator('[data-act="export"]').click()
    dialog = page.locator('#bundleFilenameDialog [role="dialog"]')
    dialog.wait_for(state='visible', timeout=5000)
    assert_dialog(page, dialog, phase + ' unsupported-prompt export')
    field = page.locator('#bundleFilename')
    check(field.input_value().endswith('-' + phase + '.orebit'), phase + ' retains its default bundle filename')
    cancel = page.locator('#bundleFilenameCancel')
    cancel.focus()
    page.keyboard.press('Enter')
    check(not page.locator('#bundleFilenameDialog').count() and not downloads, phase + ' focused Cancel + Enter does not export')
    check(page.locator('button.orebit-avatar').evaluate('e=>e===document.activeElement'), phase + ' export cancel restores the visible profile trigger')
    page.locator('button.orebit-avatar').click()
    page.locator('[data-act="export"]').click()
    page.locator('#bundleFilename').fill('')
    page.locator('#bundleFilenameSave').click()
    check(page.locator('#bundleFilenameDialog').is_visible() and not downloads, phase + ' blank filename does not export')
    filename = 'review-"<literal>-' + language
    page.locator('#bundleFilename').fill(filename)
    with page.expect_download() as result:
        page.locator('#bundleFilenameSave').click()
    check(result.value.suggested_filename.endswith('.orebit'), phase + ' adds the native bundle extension')
    check(raw(page) == before, phase + ' filename entry and download preserve raw measurements')
    with tempfile.TemporaryDirectory() as folder:
        saved = Path(folder) / 'roundtrip.orebit'
        result.value.save_as(saved)
        page.reload()
        page.wait_for_function('()=>window.__i18nBooted===true')
        page.locator('button.orebit-avatar').click()
        with page.expect_file_chooser() as chooser:
            page.locator('[data-act="import"]').click()
        chooser.value.set_files(saved)
        if phase == 'Resource':
            page.wait_for_function('(name)=>document.getElementById("dashProjectName")?.textContent===name', arg=json.loads(saved.read_text())['name'])
        else:
            page.locator('.toast.toast-good').first.wait_for(state='visible')
        check(json.loads(raw(page)) == json.loads(before), phase + ' native bundle import restores every raw value')


def menus_and_picker(page, phase, language, mobile):
    """Profile/Help menu arrow keys, Escape focus return, language-picker focus trap."""
    # Profile menu: role=menu, menuitems, ArrowDown/Up wrap, Home/End, Escape returns focus.
    avatar = page.locator('#orebitProfileBtn')
    menu = page.locator('#orebitProfileMenu')
    avatar.click()
    menu.wait_for(state='visible')
    check(menu.get_attribute('role') == 'menu' and avatar.get_attribute('aria-expanded') == 'true',
          phase + ' ' + language + ' profile menu exposes role=menu and aria-expanded')
    items = menu.locator('[role="menuitem"]:visible')
    count = items.count()
    check(count >= 3, phase + ' ' + language + ' profile menu has at least three menuitems')
    page.keyboard.press('Home')
    check(items.nth(0).evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' profile Home focuses first menuitem')
    page.keyboard.press('End')
    check(items.nth(count - 1).evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' profile End focuses last menuitem')
    page.keyboard.press('ArrowDown')
    check(items.nth(0).evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' profile ArrowDown wraps from last to first')
    page.keyboard.press('ArrowUp')
    check(items.nth(count - 1).evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' profile ArrowUp wraps from first to last')
    page.keyboard.press('Escape')
    menu.wait_for(state='hidden')
    check(avatar.evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' profile Escape returns focus to its trigger')

    # Help menu: same keyboard model, Escape returns focus to the help bubble.
    bubble = page.locator('button.orebit-help-bubble')
    bubble.click()
    help_menu = page.locator('.orebit-help-menu')
    help_menu.wait_for(state='visible')
    check(help_menu.get_attribute('role') == 'menu',
          phase + ' ' + language + ' help menu exposes role=menu')
    help_items = help_menu.locator('[role="menuitem"]:visible')
    check(help_items.count() >= 3, phase + ' ' + language + ' help menu has menuitems')
    page.keyboard.press('End')
    last = help_items.count() - 1
    check(help_items.nth(last).evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' help End focuses last menuitem')
    page.keyboard.press('ArrowDown')
    check(help_items.nth(0).evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' help ArrowDown wraps to first menuitem')
    page.keyboard.press('Escape')
    help_menu.wait_for(state='hidden')
    check(bubble.evaluate('e=>e===document.activeElement'),
          phase + ' ' + language + ' help Escape returns focus to the help bubble')

    # Language picker: modal dialog traps Tab and Escape closes it.
    page.evaluate("window.OrebitI18n.showLangPicker()")
    picker = page.locator('.lang-picker')
    picker.wait_for(state='visible')
    check(picker.get_attribute('role') == 'dialog' and picker.get_attribute('aria-modal') == 'true',
          phase + ' ' + language + ' language picker is a modal dialog')
    for _ in range(12):
        page.keyboard.press('Tab')
        inside = picker.evaluate('e=>e.contains(document.activeElement)')
        if not inside:
            break
    check(inside, phase + ' ' + language + ' language picker keeps Tab focus inside the dialog')
    page.keyboard.press('Escape')
    page.locator('.lang-picker-overlay').wait_for(state='detached')
    check(page.locator('.lang-picker-overlay').count() == 0,
          phase + ' ' + language + ' language picker Escape closes the dialog')


def destructive_and_history_focus(page, phase, language, mobile):
    """Destructive Cancel initial focus, version-history restore opener return, and Assay Apply focus."""
    cancel_text = 'Batal' if language == 'id' else 'Cancel'
    close_label = 'Tutup' if language == 'id' else 'Close'
    if phase == 'Core':
        # (a) Core Quick repair confirmation focuses Cancel initially; immediate Enter aborts without changing STATE.
        before = raw(page)
        repair_btn = page.locator('#coreCheckSummary [data-check-action="repair-sample"]')
        if repair_btn.count() and repair_btn.is_visible():
            repair_btn.focus()
            page.keyboard.press('Enter')
            cancel = page.get_by_role('button', name=cancel_text, exact=True).last
            cancel.wait_for(state='visible')
            check(cancel.evaluate('e=>e===document.activeElement'),
                  f'Core {language} repair confirmation focuses Cancel initially')
            page.keyboard.press('Enter')
            page.wait_for_timeout(120)
            check(raw(page) == before, f'Core {language} immediate Enter on destructive Cancel leaves STATE unchanged')

        # (b) Version-history restore keeps Project Manager opener so Escape returns to profile trigger.
        profile_projects(page)
        pm = page.locator('#projectManagerModal')
        name = 'Version restore test'
        for _ in (1, 2):
            pm.evaluate("e => { e.dataset.stalePm = '1'; }")
            pm.locator('#pmNewName').fill(name)
            pm.locator('#pmCreateNew').click()
            page.wait_for_function(
                "(n) => { const pm = document.getElementById('projectManagerModal'); return !!pm && !pm.dataset.stalePm && !!pm.querySelector('.pm-row[data-name=\"' + n + '\"]'); }",
                arg=name,
                timeout=5000,
            )
        pm.locator(f'.pm-row[data-name="{name}"] [data-action="history"]').click()
        hist = page.locator('#historyModal')
        hist.wait_for(state='visible')
        check(hist.locator('.modal-close').get_attribute('aria-label') == close_label,
              f'Core {language} history modal close button uses localized aria-label')
        hist.locator('button[data-version="1"]').click()
        cancel = page.get_by_role('button', name=cancel_text, exact=True).last
        cancel.wait_for(state='visible')
        check(cancel.evaluate('e=>e===document.activeElement'),
              f'Core {language} version restore confirmation focuses Cancel initially')
        confirm_box = cancel.locator('xpath=../..')
        confirm_box.locator('button').last.focus()
        page.keyboard.press('Enter')
        hist.wait_for(state='detached', timeout=5000)
        pm.wait_for(state='visible', timeout=5000)
        page.keyboard.press('Escape')
        pm.wait_for(state='detached', timeout=5000)
        check(page.locator('button.orebit-avatar').evaluate('e=>e===document.activeElement'),
              f'Core {language} Escape after version-history restore returns focus to profile trigger')
    elif phase == 'Assay':
        # (b) Assay version-history restore keeps Project Manager opener & localized Close label.
        profile_projects(page)
        pm = page.locator('#projectManagerModal')
        save_btn = pm.locator('button[onclick="saveCurrentProject()"]')
        save_btn.click()
        page.wait_for_timeout(200)
        save_btn.click()
        page.wait_for_timeout(200)
        page.keyboard.press('Escape')
        pm.wait_for(state='detached', timeout=5000)
        profile_projects(page)
        pm.locator('button[onclick^="showProjectHistoryP2"]').first.click()
        hist = page.locator('#historyModalP2')
        hist.wait_for(state='visible')
        check(hist.locator('button[onclick*="historyModalP2"]').get_attribute('aria-label') == close_label,
              f'Assay {language} history modal close button uses localized aria-label')
        restore_btn = hist.locator('button[data-version]').first
        if restore_btn.count():
            restore_btn.click()
            cancel = page.get_by_role('button', name=cancel_text, exact=True).last
            cancel.wait_for(state='visible')
            check(cancel.evaluate('e=>e===document.activeElement'),
                  f'Assay {language} version restore confirmation focuses Cancel initially')
            cancel.locator('xpath=../..').locator('button').last.focus()
            page.keyboard.press('Enter')
            hist.wait_for(state='detached', timeout=5000)
            pm.wait_for(state='visible', timeout=5000)
            page.keyboard.press('Escape')
            pm.wait_for(state='detached', timeout=5000)
            check(page.locator('button.orebit-avatar').evaluate('e=>e===document.activeElement'),
                  f'Assay {language} Escape after version-history restore returns focus to profile trigger')
        else:
            page.keyboard.press('Escape')
            hist.wait_for(state='detached', timeout=5000)
            page.keyboard.press('Escape')
            pm.wait_for(state='detached', timeout=5000)

        # (c) Assay estimation Apply moves focus cleanly to the destination Stats panel.
        pkt = reviewed_packet(
            {'v': [[0,0,6],[100,0,6],[100,100,6],[0,100,6],[0,0,0],[100,0,0],[100,100,0],[0,100,0]],
             'f': [[0,1,2],[0,2,3],[4,6,5],[4,7,6],[0,4,5],[0,5,1],[1,5,6],[1,6,2],[2,6,7],[2,7,3],[3,7,4],[3,4,0]]},
            60000,
        )
        seeded = page.evaluate("""async base => {
          const cols = DATA.columns || DATA.cols;
          const context = await OrebitAssayWorkflow.estimationContext();
          const geologicalRevision = await _opcSha256(base);
          const sourceRevision = await _opcAssayDataRevision({columns:cols,rows:DATA.rows});
          const intervals = DATA.rows.map((row,index) => {
            const from = Number(row[cols.indexOf('from_m')]), to = Number(row[cols.indexOf('to_m')]);
            const spans = [{state:'inside',entryMD:from,exitMD:to,supportLength:to-from}];
            return {parentObservationId:context.parentObservationIds[index],holeId:String(row[cols.indexOf('hole_id')]),
              from:row[cols.indexOf('from_m')],to:row[cols.indexOf('to_m')],status:'inside',geometryStatus:'measured',
              domains:[{code:'SAP',status:'inside',insideLength:to-from,outsideLength:0,boundaryLength:0,spans}],
              spans:spans.map(s=>({...s,geologicalDomainId:'SAP'}))};
          });
          const packet = {schema:'orebit-assay-interval-membership',version:1,sourceRevision,geologicalRevision,intervals};
          packet.revision = await _opcSha256(packet);
          base.intervalMembership = packet;
          await OrebitHandoff.acceptReturnedDomain(base);
          return true;
        }""", pkt)
        check(seeded is True, f'Assay {language} seeded measured domain membership for estimation Apply')
        stage(page, 11, mobile)
        page.locator('#assay-estimation-domain-0').wait_for(state='visible')
        page.locator('#assay-estimation-domain-0').check()
        page.locator('#assay-estimation-boundary').select_option('hard')
        page.locator('.workflow-estimation-spec input[id="assay-estimation-reviewer"]').fill('a11y-reviewer')
        page.locator('.workflow-estimation-spec textarea[id="assay-estimation-reason"]').fill('Keyboard Apply focus check')
        preview_btn = page.locator('.workflow-estimation-spec [data-action-role="inspect"]')
        preview_btn.focus()
        page.keyboard.press('Enter')
        apply_btn = page.locator('.workflow-estimation-spec [data-action-role="apply"]')
        page.wait_for_function("()=>!document.querySelector('.workflow-estimation-spec [data-action-role=\"apply\"]').disabled", timeout=3000)
        apply_btn.focus()
        page.keyboard.press('Enter')
        page.wait_for_function("()=>OrebitAssayWorkflow.estimationSpecReadiness().then(r=>r.status==='approved')", timeout=5000)
        page.wait_for_function("()=>currentTab===8&&OrebitAssayWorkflow.reviewedEDAStatus()?.status==='current'", timeout=5000)
        check(page.evaluate("()=>document.activeElement!==document.body&&document.activeElement===document.querySelector('#tab8.panel.active')"),
              f'Assay {language} estimation Apply moves focus cleanly to the destination Stats panel (not lost to body)')
        page.keyboard.press('Tab')
        check(page.evaluate("()=>document.querySelector('#tab8.panel.active').contains(document.activeElement)"),
              f'Assay {language} Tab after estimation Apply stays inside the active Stats panel')


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        phases = ('Core',) if CASE == 'confirm' else ('Core','Assay','Resource')
        for phase in phases:
            for width,height,language in ((1440,1000,'en'),(1440,1000,'id'),(390,844,'en'),(390,844,'id')):
                context = browser.new_context(viewport={'width':width,'height':height},is_mobile=width<1080,has_touch=width<1080)
                context.add_init_script(f"localStorage.setItem('orebit.lang','{language}')")
                page = context.new_page()
                errors = []
                page.on('pageerror', lambda e: errors.append(str(e)))
                mobile = width < 1080
                if CASE in ('all', 'bundle'):
                    bundle_fallback(page, phase, language)
                    check(not errors, phase + ' unsupported-prompt fallback has no unhandled errors')
                    context.close()
                    if CASE == 'bundle':
                        continue
                    # Existing keyboard journeys retain their fresh-project precondition.
                    context = browser.new_context(viewport={'width':width,'height':height},is_mobile=width<1080,has_touch=width<1080)
                    context.add_init_script(f"localStorage.setItem('orebit.lang','{language}')")
                    page = context.new_page()
                    errors = []
                    page.on('pageerror', lambda e: errors.append(str(e)))
                if CASE in ('all', 'menus'):
                    boot(page, phase)
                    menus_and_picker(page, phase, language, mobile)
                    destructive_and_history_focus(page, phase, language, mobile)
                    check(not errors and not page.evaluate('window.__keyboardRenderFailures.length'),
                          phase + ' ' + language + ' menus and picker have no uncaught or swallowed errors')
                    context.close()
                    if CASE == 'menus':
                        continue
                    context = browser.new_context(viewport={'width':width,'height':height},is_mobile=width<1080,has_touch=width<1080)
                    context.add_init_script(f"localStorage.setItem('orebit.lang','{language}')")
                    page = context.new_page()
                    errors = []
                    page.on('pageerror', lambda e: errors.append(str(e)))
                if CASE != 'stage-links':
                    boot(page, 'Core')
                    stage(page, 2, mobile)
                    page.locator('#btnOpenProject').click()
                    page.locator('#pmNewName').wait_for(state='visible')
                    name = 'Synthetic keyboard project'
                    page.locator('#pmNewName').fill(name)
                    page.locator('#pmCreateNew').click()
                    page.locator('#projectManagerModal [data-action="delete"]').wait_for(state='visible')
                    if CASE == 'confirm':
                        cancel_confirmation(page, phase, language, name, full=False)
                        context.close()
                        continue
                    page.locator('#pmClose').click()
                boot(page, phase)
                before = raw(page)
                key = {'Core':'core','Assay':'asy','Resource':'res'}[phase]
                reference = page.locator(f'#tab1 [data-i18n="{key}.wf.title"]')
                check(reference.inner_text() == ('Referensi semua alat' if language == 'id' else 'All tools reference'),
                      phase + ' dashboard names optional reference without implying extra required stages')
                def press_primary(selector='#tab1 .workflow-actions [data-action-role="next"]'):
                    primary = page.locator(selector).first
                    primary.focus()
                    page.keyboard.press('Enter')
                    page.wait_for_function("()=>document.activeElement===document.querySelector('.panel.active')", timeout=3000)
                quick_core = phase == 'Core' and page.evaluate("localStorage.getItem('orebit.journeyMode.v1')") != 'detailed'
                press_primary('#tab1 .workflow-actions [data-dashboard-action="import"]' if quick_core else '#tab1 .workflow-actions [data-action-role="next"]')
                # Quick (the default) leads Core with Add data; Detailed starts the review at Validation.
                check(active(page) == {'Core':2 if quick_core else 7,'Assay':3,'Resource':3}[phase],
                      phase + ' primary Enter opens its intended stage')
                check(page.locator('.panel.active').evaluate('e=>e===document.activeElement') and
                      page.locator('.panel.active').get_attribute('tabindex') == '-1',
                      phase + ' primary Enter focuses the named destination without adding a tab stop')
                if quick_core:
                    check(page.locator('#dropzone').is_visible() and page.locator('#quickChooseFiles').is_visible() and
                          page.locator('.panel.active .workflow-step-links > button:visible').count() == 0,
                          f'Core {language} {width}px Quick Add data shows the drop target and Choose files without the Detailed stage strip')
                    # The top-stage strip belongs to the Detailed stage pages: open Detailed with the real switch.
                    page.locator('#journeyMode [data-journey-mode="detailed"]').click()
                    stage(page, 1, mobile)
                    resume = page.locator('#tab1 .workflow-actions [data-action-role="next"]').first.inner_text()
                    press_primary()
                    # Import was the last main stage visited, so Detailed offers Resume Import.
                    check(active(page) == 2 and resume.startswith('Lanjutkan' if language == 'id' else 'Resume'),
                          f'Core {language} {width}px Detailed primary resumes the last visited stage: {resume}')
                assert_stage_context(page, phase + ' primary navigation')
                if mobile:
                    assert_stage_link_focus(page, f'{phase} {language} {width}px')
                if CASE == 'stage-links':
                    check(not errors and not page.evaluate('window.__keyboardRenderFailures.length'),
                          phase + ' native stage-link navigation has no uncaught or swallowed render errors')
                    context.close()
                    continue
                if phase == 'Resource':
                    check(page.locator('#tab3 .action-key').count() == 0,
                          'Resource Setup shows no action-role legend')
                    check(page.locator('#setupElement').is_visible() and page.locator('#setupDomain').is_visible() and
                          page.locator('#setupGradeUnit').is_visible() and page.locator('#tab3 .workflow-stage-bar-next').is_visible(),
                          'Resource Setup keeps essential parameter controls and continuation available')
                    page.locator('#tab3 .workflow-stage-bar-next').focus()
                    page.keyboard.press('Enter')
                    check(active(page) == 4, 'Resource actual Setup continuation opens Variography')
                    check(page.evaluate('variogramState.model === null'),
                          'Resource begins continuation without a computed variogram model')
                    page.locator('#tab4 .workflow-stage-bar-next').focus()
                    page.keyboard.press('Enter')
                    page.wait_for_function("()=>document.activeElement===document.querySelector('#tab5.panel.active')", timeout=5000)
                    check(active(page) == 5 and page.evaluate('!!variogramState.model && Number.isFinite(variogramState.model.range) && variogramState.model.range>0'),
                          'Resource actual variogram owner computes before continuation focuses Block Model')
                    assert_stage_context(page, 'Resource asynchronous continuation')
                    check(raw(page) == before, 'Resource asynchronous continuation preserves raw measurements')
                if phase == 'Assay':
                    table = page.locator('#tbl')
                    table.locator('xpath=..').hover()
                    page.mouse.wheel(160, 0)
                    page.wait_for_function("()=>{const t=document.getElementById('tbl');return t.scrollLeft>0||t.parentElement.scrollLeft>0;}", timeout=3000)
                    check(page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),
                          'Assay actual horizontal table scrolling stays inside the viewport')
                    reviewed = page.locator('nav.tabs .tab[onclick="showTab(3)"]')
                    check(not reviewed.evaluate('e=>e.classList.contains("workflow-reviewed")'),
                          'Assay visiting Data does not mark analyst approval')
                    page.locator('#tab3 .workflow-notes>summary').click()
                    page.locator('#assay-stage-note-3').fill('Keyboard accessibility review')
                    page.locator('#tab3 .workflow-stage-bar-next').focus()
                    page.keyboard.press('Enter')
                    page.wait_for_function("()=>document.activeElement===document.querySelector('#tab12.panel.active')", timeout=3000)
                    check(active(page) == 12 and reviewed.evaluate('e=>e.classList.contains("workflow-reviewed")'),
                          'Assay Record and continue focuses QAQC and retains the Data approval badge')
                    check(not page.locator('nav.tabs .tab[onclick="showTab(12)"]').evaluate('e=>e.classList.contains("workflow-reviewed")'),
                          'Assay continuation does not approve the destination stage')
                    assert_stage_context(page, 'Assay Record and continue')
                    stage(page, 13, mobile)
                    page.locator('.workflow-review-list>summary').click()
                    check(page.locator('.workflow-review-row').filter(has_text='Keyboard accessibility review').count() == 1,
                          'Assay actual report retains the recorded analyst note')
                    check(raw(page) == before, 'Assay recording and continuation preserve raw measurements')
                stage(page, 1, mobile)
                if not mobile:
                    selected = page.locator('nav.tabs .tab.active')
                    selected.focus()
                    expected = {'Core':[2,7],'Assay':[2,3,12],'Resource':[2,3,4]}[phase]
                    for target in expected:
                        page.keyboard.press('ArrowDown')
                        check(active(page) == target, phase + ' ArrowDown follows disclosed main stage order')
                        check(page.locator('nav.tabs .tab.active').evaluate('e=>e===document.activeElement'),
                              phase + ' keyboard selection and focus agree')
                    page.keyboard.press('Home')
                    check(active(page) == 1, phase + ' Home selects the first disclosed stage')
                    page.keyboard.press('End')
                    final_stage = {'Core':13,'Assay':13,'Resource':12}[phase]
                    final_action = 'last visible workflow stage'
                    check(active(page) == final_stage, phase + ' End selects the ' + final_action)
                    check(page.locator('nav.tabs .tab[tabindex="0"]').count() == 1,
                          phase + ' selected tab is the single tab-list stop')
                    panel = page.locator('.panel.active')
                    check(panel.get_attribute('aria-labelledby') == page.locator('nav.tabs .tab.active').get_attribute('id'),
                          phase + ' selected panel is named by its tab')
                else:
                    trigger = page.locator('#mobileBottomNav [data-group="analysis"]')
                    trigger.click()
                    assert_dialog(page, page.locator('#mobileNavDrawer'), phase + ' phone navigation')
                    page.keyboard.press('Escape')
                    check(trigger.evaluate('e=>e===document.activeElement'), phase + ' drawer Escape restores its trigger')
                profile_projects(page)
                manager = page.locator('#projectManagerModal').locator('xpath=./*').first
                assert_dialog(page, manager, phase + ' project manager')
                check(page.get_by_role('button',name='Tutup' if language=='id' else 'Close',exact=True).count() >= 1,
                      phase + ' project-manager close control has a name')
                cancel_confirmation(page, phase, language, name)
                page.keyboard.press('Escape')
                check(page.locator('#projectManagerModal').count() == 0, phase + ' project-manager Escape closes it')
                check(page.locator('button.orebit-avatar').evaluate('e=>e===document.activeElement'),
                      phase + ' project-manager Escape returns to visible profile trigger')
                # Reload actually reads browser storage; cancellation must survive it.
                boot(page, phase)
                profile_projects(page)
                check(delete_button(page, name, phase).count() == 1,
                      phase + ' cancelled deletion survives IndexedDB reopen')
                delete_button(page, name, phase).click()
                cancel = page.get_by_role('button',name='Batal' if language=='id' else 'Cancel',exact=True).last
                confirm = cancel.locator('xpath=../..')
                confirm.locator('button').last.focus()
                page.keyboard.press('Enter')
                page.wait_for_timeout(150)
                check(delete_button(page, name, phase).count() == 0,
                      phase + ' focused affirmative + Enter performs the intended deletion')
                check(raw(page) == before, phase + ' dialog/navigation actions preserve raw measurements')
                page.keyboard.press('Escape')
                check(page.locator('button.orebit-avatar').evaluate('e=>e===document.activeElement'),
                      phase + ' refreshed project manager returns to its original visible trigger')
                if not mobile:
                    for action,overlay in (('reference','.obh-panel'),('glossary','#glossaryOverlay')):
                        page.locator('button.orebit-help-bubble').click()
                        page.locator('.orebit-help-menu [data-workflow-reference]' if action=='reference' else f'.orebit-help-menu [data-action="{action}"]').focus()
                        page.keyboard.press('Enter')
                        dialog = page.locator(overlay) if action=='reference' else page.locator(overlay + ' [role="dialog"]')
                        if action=='reference':
                            page.wait_for_function("() => document.querySelector('.obh-panel.obh-on')?.contains(document.activeElement)")
                        assert_dialog(page, dialog, phase + ' ' + action)
                        page.keyboard.press('Escape')
                        check(page.locator('button.orebit-help-bubble').evaluate('e=>e===document.activeElement'),
                              phase + ' ' + action + ' Escape returns to visible help trigger')
                tour_trigger = page.locator('button.orebit-help-bubble')
                tour_trigger.click()
                page.locator('.orebit-help-menu [data-action="tour"]').focus()
                page.keyboard.press('Enter')
                assert_dialog(page, page.locator('#tourCard'), phase + ' tour')
                page.keyboard.press('Escape')
                check(tour_trigger.evaluate('e=>e===document.activeElement'),
                      phase + ' tour Escape returns to its visible trigger')
                check(raw(page) == before, phase + ' tour Escape preserves raw measurements')
                check(not errors and not page.evaluate('window.__keyboardRenderFailures.length'),
                      phase + ' actual actions have no uncaught or swallowed render errors')
                context.close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()
print(f'{passed} bounded keyboard/dialog checks passed')
