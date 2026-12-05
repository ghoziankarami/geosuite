"""Real fresh-start, responsive navigation and complete tour journeys.

No forced showTab before initial layout. Keep the actual tour overlay and use
real bottom-nav/drawer buttons. Check rendered controls, not merely overflow
hidden on the page root. OREBIT_TEST_DIST can replay the previous artifact.
"""

import functools
import http.server
import os
import threading
from pathlib import Path
from journey_test_helpers import open_project_menu, open_help_menu, start_header_tour
from playwright.sync_api import sync_playwright
import practice_sample  # this suite checks the sample's known defects, so it uses the practice copy
practice_sample.enable()

ROOT = next(
    p for p in Path(__file__).resolve().parents if (p / "build/build.mjs").exists()
)
DIST = Path(os.environ.get("OREBIT_TEST_DIST", ROOT / "dist"))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


server = http.server.ThreadingHTTPServer(
    ("127.0.0.1", 0), functools.partial(Quiet, directory=str(DIST))
)
threading.Thread(target=server.serve_forever, daemon=True).start()
passed = 0
STAGES = {
    # Domain stage14 is a visible main-workflow destination after Export.
    # Export remains its own final bottom-nav group (stage13).
    "Core": [2, 7, 10, 11, 14],
    "Assay": [2, 3, 12, 8, 11, 7],
    # UX-RES-5: five steps (Data 2,3 · Continuity 4 · Block & support 5 ·
    # Estimation 6 · Validation & report 7,8,9,10 + final group 12); 3D is Advanced.
    "Resource": [2, 3, 4, 5, 6, 7, 8, 9, 10],
}
TOUR = {
    "Core": [1, 1, 2, 7, 7, 13],
    "Assay": [1, 2, 3, 8, 11, 13],
    "Resource": [1, 2, 3, 4, 5, 12],
}


def check(ok, msg):
    global passed
    assert ok, msg
    passed += 1
    print("PASS:", msg, flush=True)


def active(page):
    return page.evaluate(
        'Array.from(document.querySelectorAll("nav.tabs .tab")).findIndex(b=>b.classList.contains("active"))+1'
    )


def fits(page, locator):
    r = locator.bounding_box()
    v = page.viewport_size
    return bool(
        r
        and r["width"] > 0
        and r["height"] > 0
        and r["x"] >= -1
        and r["y"] >= -1
        and r["x"] + r["width"] <= v["width"] + 1
        and r["y"] + r["height"] <= v["height"] + 1
    )


def drawer_settled(page):
    # The test immediately selects an advanced stage after opening this drawer.
    # Playwright correctly refuses to click a node whose transform is still
    # moving; wait on the actual CSS transition instead of guessing a delay.
    page.wait_for_function(
        '''()=>{const e=document.getElementById("mobileNavDrawer");return !!e?.classList.contains("show")&&!e.getAnimations().some(a=>a.playState==="running")}'''
    )


def raw(page):
    return page.evaluate(
        'JSON.stringify(typeof DATA!=="undefined"?DATA.rows:[STATE.collar,STATE.survey,STATE.assay,STATE.geology])'
    )


def tour_has_no_side_effects(page, name):
    if name == "Resource":
        check(
            page.evaluate(
                "!blockState.blocks?.length && !estimState.done && !variogramState.model"
            ),
            "Resource tour does not create a grid, fit a model or run an estimate",
        )
    if name == "Core":
        check(
            page.evaluate("STATE.desurvey===null && STATE.merged===null"),
            "Core tour does not calculate geometry or merge invalid records",
        )
    if name == "Assay":
        check(
            page.evaluate("!Object.keys(window._capLog||{}).length"),
            "Assay tour does not apply a top-cut",
        )


def tour(page, name, language, expected_stages=None):
    page.evaluate('showTab(1)')
    is_quick = page.evaluate("document.body.classList.contains('journey-quick')")
    start = active(page)
    before = raw(page)
    stages = expected_stages if expected_stages is not None else ([start] * 4 if is_quick else TOUR[name])
    # The Help menu tour starts at the active stage (T-3); in Quick the rail may
    # already sit on a later stage, so start the full tour at step 1 directly.
    if is_quick:
        page.evaluate("() => { if (typeof startTour === 'function') startTour(); }")
    else:
        start_header_tour(page)
    for i, stage in enumerate(stages):
        page.wait_for_function(
            '(i)=>document.getElementById("tourStepInfo").textContent.includes(String(i+1))',
            arg=i,
        )
        page.wait_for_timeout(100)
        if not is_quick:
            check(
                active(page) == stage,
                f"{name} {language} tour {i+1} opens its described stage",
            )
        check(
            fits(page, page.locator("#tourCard")),
            f"{name} {language} tour {i+1} card fits the viewport",
        )
        for control in page.locator("#tourCard button:visible").all():
            check(
                fits(page, control) and control.bounding_box()["height"] >= 43,
                f"{name} tour {i+1} controls fit and have touch-sized targets",
            )
        title = page.locator("#tourTitle").inner_text()
        body = page.locator("#tourBody").inner_text()
        check(
            title and body and "tour.p" not in title + body and "tour.quick" not in title + body,
            f"{name} {language} tour {i+1} has translated copy",
        )
        if not is_quick and name == "Resource" and i == 0:
            expected_words = ("Data", "Continuity", "Block & support", "Estimation", "Validation & report") if language == "en" else ("Data", "Kontinuitas", "Blok & support", "Estimasi", "Validasi & laporan")
            check(
                all(w in body for w in expected_words),
                f"Resource {language} tour step 1 uses current rail names (T-2): {body}",
            )
        target = page.evaluate("(i)=>window.TOUR_STEPS[i].target", i)
        check(
            page.locator(target).evaluate(
                "e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=-1&&r.right<=innerWidth+1}"
            ),
            f"{name} tour {i+1} stage surface fits horizontally",
        )
        check(
            page.locator(target).is_visible(),
            f"{name} tour {i+1} points to an actual visible stage control",
        )
        check(
            page.locator("#tourCard").evaluate(
                "(e)=>e.contains(document.activeElement)"
            ),
            f"{name} tour {i+1} keeps keyboard focus inside the dialog",
        )
        for gate in page.locator(".panel.active .workflow-gate:visible").all():
            check(
                gate.evaluate("e=>getComputedStyle(e).position==='static' && getComputedStyle(e).pointerEvents!=='none'"),
                f"{name} tour {i+1} validation feedback stays in the stage flow",
            )
            check(
                gate.evaluate("e=>{const r=e.getBoundingClientRect(),c=e.closest('.assay-workflow-card').getBoundingClientRect(),next=e.nextElementSibling?.getBoundingClientRect();return r.left>=c.left&&r.right<=c.right&&r.top>=c.top&&r.bottom<=c.bottom&&(!next||next.top>=r.bottom-1)}"),
                f"{name} tour {i+1} feedback does not cover contextual checks",
            )
        if i == 2:
            page.locator("#tourPrev").click()
            if not is_quick:
                check(
                    active(page) == stages[1],
                    name + " previous revisits the right stage",
                )
            page.locator("#tourNext").click()
            page.wait_for_timeout(100)
        page.locator("#tourNext").click()
    check(
        not page.locator("#tourOverlay").evaluate('e=>e.classList.contains("open")')
        and active(page) == start,
        name + " Done closes the tour and returns to the original stage",
    )
    check(raw(page) == before, name + " full tour preserves every raw row")
    tour_has_no_side_effects(page, name)


def tour_smoke(page, name, language):
    """Check responsive localized rendering without replaying every tour step."""
    page.evaluate('showTab(1)')
    is_quick = page.evaluate("document.body.classList.contains('journey-quick')")
    start = active(page)
    before = raw(page)
    stage = start if is_quick else TOUR[name][0]
    if is_quick:
        page.evaluate("() => { if (typeof startTour === 'function') startTour(); }")
    else:
        start_header_tour(page)
    page.wait_for_function(
        '()=>document.getElementById("tourStepInfo").textContent.includes("1")'
    )
    if not is_quick:
        check(active(page) == stage, f"{name} {language} tour opens its described stage")
    check(fits(page, page.locator("#tourCard")), f"{name} {language} tour card fits")
    for control in page.locator("#tourCard button:visible").all():
        check(
            fits(page, control) and control.bounding_box()["height"] >= 43,
            f"{name} {language} tour controls fit and have touch-sized targets",
        )
    title = page.locator("#tourTitle").inner_text()
    body = page.locator("#tourBody").inner_text()
    check(
        title and body and "tour.p" not in title + body and "tour.quick" not in title + body,
        f"{name} {language} tour has translated copy",
    )
    target = page.evaluate("()=>window.TOUR_STEPS[0].target")
    check(
        page.locator(target).evaluate(
            "e=>{const r=e.getBoundingClientRect();return r.width>0&&r.left>=-1&&r.right<=innerWidth+1}"
        )
        and page.locator(target).is_visible(),
        f"{name} {language} tour points to an actual visible stage control",
    )
    check(
        page.locator("#tourCard").evaluate("e=>e.contains(document.activeElement)"),
        f"{name} {language} tour keeps keyboard focus inside the dialog",
    )
    page.locator("#tourCard .tour-skip").click()
    check(
        not page.locator("#tourOverlay").evaluate('e=>e.classList.contains("open")')
        and active(page) == start,
        f"{name} {language} tour Skip closes and restores the starting stage",
    )
    check(raw(page) == before, f"{name} {language} tour Skip preserves every raw row")
    tour_has_no_side_effects(page, name)


try:
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for name in ("Core", "Assay", "Resource"):
            for width, height in (
                (1440, 1000),
                (320, 568),
                (390, 844),
                (768, 1024),
                (1024, 768),
            ):
                page = browser.new_page(
                    viewport={"width": width, "height": height},
                    is_mobile=width < 1080,
                    has_touch=width < 1080,
                )
                page.add_init_script("localStorage.setItem('orebit.lang','en')")
                errors = []
                page.on("pageerror", lambda e: errors.append(str(e)))
                page.goto(f"http://127.0.0.1:{server.server_port}/{name}.html")
                page.wait_for_function("()=>window.__i18nBooted===true")
                page.wait_for_timeout(800)
                if page.locator(".lang-picker-overlay").count():
                    page.locator('.lang-picker-overlay [data-pick="en"]').click()
                check(
                    active(page) == 1, name + " opens Dashboard without a forced render"
                )
                check(
                    page.evaluate(
                        "Array.from(document.body.childNodes).filter(n=>n.nodeType===3).every(n=>!/@media|\\.mobile-nav-drawer/.test(n.textContent))"
                    ),
                    name + " shell styles are CSS rather than leaked page text",
                )
                if name == "Core":
                    check(
                        "Synthetic sample"
                        in page.locator("#dashQualitySub").inner_text(),
                        "Core explains default findings as synthetic validation evidence",
                    )
                    check(
                        page.locator(".toast").count() == 0,
                        "Core initial load does not cover the start action with a reset toast",
                    )
                check(
                    page.evaluate("()=>{const e=document.createElement('p');e.setAttribute('role','status');e.textContent='Live status regression';document.querySelector('.panel.active').append(e);const s=getComputedStyle(e),ok=s.position==='static'&&s.pointerEvents!=='none';e.remove();return ok}"),
                    name + " an inline live status is not styled as a floating toast",
                )
                if width == 1440:
                    check(page.locator('nav.tabs #journeyBar [data-journey-stage]').count() == 4
                          and page.locator('nav.tabs .tab:visible').count() == 0,
                          name + ' fresh Quick has one four-step sidebar, without competing stage links')
                    page.locator('#journeyMode [data-journey-mode="detailed"]').click()
                    rail = page.locator("nav.tabs .tab:visible").all()
                    positions = sorted([b.bounding_box()["y"] for b in rail])
                    heading = page.locator(".workflow-nav-heading")
                    group = heading.bounding_box()
                    check(
                        heading.count() == 1 and positions[0] < group["y"] < positions[1],
                        name + " groups review stages directly below Dashboard",
                    )
                    check(
                        positions[1] - positions[0] - group["height"] < 70
                        and all(b - a < 70 for a, b in zip(positions[1:], positions[2:])),
                        name + " fresh main-stage sidebar has no utility gap beyond its labelled group",
                    )
                    foot = page.locator(".orebit-rail-foot")
                    if foot.count():
                        check(
                            foot.bounding_box()["y"] > max(positions),
                            name + " utility footer follows all main stages",
                        )
                    check(
                        not page.locator("#mobileBottomNav").is_visible(),
                        name + " desktop uses only the sidebar",
                    )
                    check(
                        not page.locator("#mobileTourBtn").is_visible(),
                        name + " mobile-only Tour stays out of the desktop rail",
                    )
                    page.locator('#journeyMode [data-journey-mode="quick"]').click()
                    page.set_viewport_size({"width": 390, "height": 844})
                check(
                    page.locator("#mobileBottomNav").is_visible(),
                    name + " mobile/tablet navigation exists after load or resize",
                )
                for button in page.locator("#mobileBottomNav button").all():
                    check(
                        fits(page, button) and button.bounding_box()["height"] >= 43,
                        name + " bottom-nav controls fit " + str(width),
                    )
                page.evaluate(
                    """() => {window.__mobileErrors=[];if(typeof safeRender==='function'){const old=safeRender;window.safeRender=(label,fn)=>old(label,()=>{try{return fn()}catch(e){__mobileErrors.push(String(e));throw e}});safeRender('mobile-canary',()=>{throw Error('mobile-canary')});}}"""
                )
                if page.evaluate('typeof safeRender==="function"'):
                    check(
                        "mobile-canary"
                        in " ".join(page.evaluate("__mobileErrors.splice(0)")),
                        name + " swallowed-render detector is live",
                    )
                check(not page.locator(".orebit-phase-pill").count(), name + " web header has no Free badge")
                # Browser install availability is an external browser event, not
                # a test-created button. Reproduce the previously untested header.
                page.evaluate("""() => {window.__installClicks=0;const event=new Event('beforeinstallprompt');event.prompt=()=>{window.__installClicks++};event.userChoice=Promise.resolve({outcome:'dismissed'});window.dispatchEvent(event);}""")
                menu=page.locator('#mobileBottomNav [data-group="analysis"]')
                install=page.locator("[data-install-app]")
                help_btn=page.locator("button.orebit-help-bubble.orebit-help-header")
                profile_btn=page.locator("button.orebit-avatar")
                for control in (menu,help_btn,profile_btn):
                    check(fits(page,control) and control.bounding_box()["width"]>=43 and control.bounding_box()["height"]>=43 and control.evaluate("e=>{const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))}"),name + " header control is touch-sized and unobscured with install visible " + str(width))
                open_project_menu(page)
                for control in (install,page.locator("#lang-switch")):
                    control.scroll_into_view_if_needed()
                    check(fits(page,control) and control.bounding_box()["width"]>=43 and control.bounding_box()["height"]>=43,name + " Project control fits and remains touch-sized after native menu scroll")
                check(install.get_attribute("aria-label")=="Install app",name + " compact install icon has an accessible label")
                install.click()
                check(page.evaluate("__installClicks")==1,name + " install invokes the browser prompt exactly once")
                menu.click()
                check(page.locator("#mobileNavDrawer").evaluate('e=>e.classList.contains("show")') and menu.get_attribute("aria-expanded")=="true",name + " real header hamburger opens Steps with install visible")
                page.locator("#mobileNavDrawer .drawer-close").click()
                check(menu.get_attribute("aria-expanded")=="false",name + " closing the menu resets the real hamburger")
                page.wait_for_function("()=>{const e=document.getElementById('mobileNavDrawer');return e.inert&&e.getBoundingClientRect().right<=0;}")
                primary = page.locator('#tab1 .workflow-actions [data-action-role="next"]')
                # Centre it: merely being inside the viewport can leave it under the fixed bottom bar.
                primary.evaluate("e=>e.scrollIntoView({block:'center'})")
                check(
                    primary.evaluate("e=>{const r=e.getBoundingClientRect();return [.1,.5,.9].every(x=>[.2,.5,.8].every(y=>e.contains(document.elementFromPoint(r.x+x*r.width,r.y+y*r.height))))}")
                    and not page.locator("#mobileTourBtn").count()
                    and help_btn.is_visible()
                    and not page.locator(".orebit-help-bubble:not(.orebit-help-header)").is_visible(),
                    name + " mobile dashboard action is fully unobscured while header Help remains reachable without a duplicate Tour",
                )
                # M-1: Help & Project menus open cleanly and stay inside viewport on phone
                help_btn.click()
                check(
                    page.locator(".orebit-help-menu.open").is_visible()
                    and fits(page, page.locator(".orebit-help-menu"))
                    and all(b.bounding_box()["height"] >= 43 for b in page.locator(".orebit-help-menu :is(button,a):visible").all()),
                    name + f" Help menu is usable and touch-sized at {width}px",
                )
                page.keyboard.press("Escape")
                profile_btn.click()
                check(
                    page.locator(".orebit-profile-menu.open").is_visible()
                    and fits(page, page.locator(".orebit-profile-menu"))
                    and all(b.bounding_box()["height"] >= 43 for b in page.locator(".orebit-profile-menu .orebit-profile-act:visible").all()),
                    name + f" Project/Profile menu is usable and touch-sized at {width}px",
                )
                page.keyboard.press("Escape")
                before = raw(page)
                # Quick mode drawer (M-5): stage navigation only (4 Quick steps, no .drawer-links)
                page.locator('#mobileBottomNav [data-group="analysis"]').click()
                drawer_settled(page)
                check(
                    page.locator("#mobileNavDrawer").evaluate('e=>e.classList.contains("show")')
                    and active(page) == 1
                    and page.locator("#mobileNavDrawer .drawer-links").count() == 0
                    and page.locator("#mobileNavDrawer .sub-tab").count() == 4,
                    name + " Quick drawer holds only the 4-step stage navigation (M-5)",
                )
                page.locator("#mobileNavDrawer .drawer-close").click()
                page.wait_for_function("()=>!document.getElementById('mobileNavDrawer').classList.contains('show')")
                # Switch to Detailed mode to verify grouped Detailed drawer, Export and Advanced
                page.locator('#journeyMode [data-journey-mode="detailed"]').click()
                page.locator('#mobileBottomNav [data-group="analysis"]').click()
                check(
                    page.locator("#mobileNavDrawer").evaluate(
                        'e=>e.classList.contains("show")'
                    )
                    and active(page) == 1
                    and page.locator("#mobileNavDrawer .drawer-links").count() == 0
                    and page.locator("#mobileNavDrawer .drawer-group-label").count() >= 1,
                    name + " Detailed Steps opens grouped stage navigation without brand links or silently changing stage",
                )
                expected_detailed_tabs = list(dict.fromkeys(STAGES[name] + ([13] if name in ("Core", "Assay") else [12])))
                check(
                    page.locator("#mobileNavDrawer .sub-tab").evaluate_all(
                        "els=>els.map(e=>Number(e.dataset.tab))"
                    )
                    == expected_detailed_tabs,
                    name + " Detailed mobile stages match the desktop guided order",
                )
                if name == "Core":
                    page.locator("#mobileNavDrawer .drawer-close").click()
                    page.wait_for_function("()=>!document.getElementById('mobileNavDrawer').classList.contains('show')")
                    page.locator('#mobileBottomNav [data-group="export"]').click()
                    check(
                        active(page) == 13,
                        "Core mobile Export group opens stage13 while Domain remains a visible analysis route",
                    )
                    page.locator('#mobileBottomNav [data-group="analysis"]').click()
                    drawer_settled(page)
                drawer_settled(page)
                check(
                    fits(page, page.locator("#mobileNavDrawer .drawer-close")),
                    name + " drawer has an accessible close control",
                )
                page.locator("#mobileNavDrawer .sub-tab").first.click(no_wait_after=True)
                check(
                    active(page) == 2
                    and not page.locator("#mobileNavDrawer").evaluate(
                        'e=>e.classList.contains("show")'
                    ),
                    name + " drawer selection navigates and closes",
                )
                page.locator('#mobileBottomNav [data-group="results"]').click()
                drawer_settled(page)
                advanced = page.locator("#mobileNavDrawer .sub-tab").evaluate_all(
                    "els=>els.map(e=>Number(e.dataset.tab))"
                )
                expected = page.locator(
                    'nav.tabs .tab[data-workflow-advanced="true"]'
                ).evaluate_all(
                    'els=>els.map(e=>Array.from(e.parentElement.querySelectorAll(".tab")).indexOf(e)+1)'
                )
                check(
                    advanced == expected and advanced and page.locator("#mobileNavDrawer .drawer-links").count() == 0,
                    name + " Advanced lists every optional owner independently without brand links",
                )
                page.locator("#mobileNavDrawer .sub-tab").first.click(no_wait_after=True)
                check(
                    active(page) == advanced[0]
                    and page.locator(
                        '#mobileBottomNav [data-group="results"]'
                    ).get_attribute("aria-current")
                    == "page",
                    name + " directly opened advanced stage stays highlighted",
                )
                if name == "Assay" and advanced[0] == 4:
                    compact = page.evaluate("""() => ({
                      rows: document.getElementById('bvScatter')?.layout?.grid?.rows,
                      heatmapVariables: document.getElementById('bvHeatmap')?.data?.[0]?.x?.length,
                      note: document.querySelector('[data-bv-scatter-compact]')?.textContent,
                      shown: Number(document.querySelector('[data-bv-scatter-compact]')?.dataset.shown),
                      total: Number(document.querySelector('[data-bv-scatter-compact]')?.dataset.total) || document.getElementById('bvHeatmap')?.data?.[0]?.x?.length,
                      viewportWidth: innerWidth
                    })""")
                    expected_rows = min(
                        3 if compact["viewportWidth"] <= 600 else 5,
                        compact["heatmapVariables"],
                    )
                    check(
                        compact["rows"] == expected_rows
                        and compact["heatmapVariables"] == compact["total"]
                        and (
                            compact["viewportWidth"] <= 600
                            and compact["shown"] == 3
                            and compact["total"] > compact["shown"]
                            and bool(compact["note"])
                            or compact["viewportWidth"] > 600
                            and compact["note"] is None
                        ),
                        "Assay scatter matrix follows the phone breakpoint while the heatmap retains every variable: " + str(compact),
                    )
                page.locator('#mobileBottomNav [data-group="home"]').click()
                check(
                    before == raw(page), name + " mobile navigation preserves raw data"
                )
                for language in ("en", "id"):
                    if page.locator("html").get_attribute("lang") != language:
                        open_project_menu(page)
                        page.locator("#lang-switch").click()
                        if page.locator(".lang-picker-overlay").count():
                            page.locator(
                                f'.lang-picker-overlay [data-pick="{language}"]'
                            ).click()
                    page.wait_for_function(
                        "(lang)=>document.documentElement.lang===lang", arg=language
                    )
                    check(
                        page.locator(
                            '#mobileBottomNav [data-group="analysis"] span'
                        ).inner_text()
                        == ("Steps" if language == "en" else "Alur"),
                        name + " mobile labels follow the real language control",
                    )
                    check(install.get_attribute("aria-label")==("Install app" if language=="en" else "Install aplikasi"),name + " install accessible label follows EN/ID")
                    check(menu.get_attribute("aria-label")==("Steps" if language=="en" else "Alur"),name + " Steps accessible label follows EN/ID")
                    check(menu.inner_text().strip()==("Steps" if language=="en" else "Alur"),name + " Steps visible text follows EN/ID")
                    if width == 390:
                        # Tour is mode-aware. Exercise both Detailed and Quick full tours in both locales.
                        tour(page, name, language)
                        # T-3: Help menu "Tour this screen" starts at active stage
                        target_tab = 7 if name == "Core" else 3 if name == "Assay" else 4
                        page.evaluate("(n)=>showTab(n)", target_tab)
                        help_btn.click()
                        page.locator('.orebit-help-menu [data-action="tour"]').click()
                        page.wait_for_function("()=>window._tourActive===true")
                        check(active(page) == target_tab, f"{name} {language} Help menu tour starts on active stage {target_tab} (T-3)")
                        page.locator("#tourCard .tour-skip").click()
                        page.locator('#journeyMode [data-journey-mode="quick"]').click()
                        tour(page, name, language)
                        page.locator('#journeyMode [data-journey-mode="detailed"]').click()
                    elif width != 1440:
                        tour_smoke(page, name, language)
                page.locator('#journeyMode [data-journey-mode="quick"]').click()
                start_header_tour(page)
                page.set_viewport_size({"width": 568, "height": 320})
                page.wait_for_timeout(100)
                check(
                    fits(page, page.locator("#tourCard")),
                    name + " active tour follows landscape resize",
                )
                page.keyboard.press("Escape")
                check(
                    not page.locator("#tourOverlay").evaluate(
                        'e=>e.classList.contains("open")'
                    ),
                    name + " Escape exits the tour",
                )
                if os.environ.get("OREBIT_UX_EVIDENCE"):
                    folder = Path(os.environ["OREBIT_UX_EVIDENCE"])
                    folder.mkdir(parents=True, exist_ok=True)
                    page.set_viewport_size({"width": width, "height": height})
                    page.screenshot(
                        path=str(folder / f"{name}-{width}-mobile-tour.png")
                    )
                page.set_viewport_size({"width": 1440, "height": 1000})
                page.locator('nav.tabs #journeyBar').wait_for(state='visible')
                check(page.locator('nav.tabs #journeyBar [aria-current="step"]').count() == 1,
                      name + ' resize back restores the single current Quick desktop journey')
                page.locator('#journeyMode [data-journey-mode="detailed"]').click()
                check(
                    not page.locator("#mobileBottomNav").is_visible()
                    and page.locator("nav.tabs .tab.active").is_visible(),
                    name + " resize back restores desktop navigation",
                )
                check(
                    not errors and not page.evaluate("__mobileErrors.length"),
                    name
                    + " tour and mobile navigation have no page or swallowed failures: "
                    + str(errors),
                )
                page.close()
        # WP-23 matrix: 320/390/768/1280/1440 x portrait/landscape x 200% zoom x EN/ID x light/dark,
        # plus offline banner and ready-sample state-aware tour checks.
        matrix_viewports = (
            (320, 568, True),
            (568, 320, True),
            (390, 844, True),
            (844, 390, True),
            (768, 1024, True),
            (1024, 768, False),
            (1280, 800, False),
            (1440, 1000, False),
        )
        for name in ("Core", "Assay", "Resource"):
            ctx = browser.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True)
            page = ctx.new_page()
            # Clear practice flag to verify default ready-sample state (T-1)
            page.add_init_script("try{localStorage.removeItem('orebit.samplePractice.v1');localStorage.setItem('orebit.lang','en');}catch(e){}")
            m_errors = []
            page.on("pageerror", lambda e: m_errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/{name}.html")
            page.wait_for_function("()=>window.__i18nBooted===true")
            page.evaluate("()=>{window.__matrixErrors=[];if(typeof safeRender==='function'){const o=safeRender;window.safeRender=(l,f)=>o(l,()=>{try{return f()}catch(e){window.__matrixErrors.push(String(e));throw e}});safeRender('matrix-canary',()=>{throw Error('matrix-canary')});}}")
            check("matrix-canary" in " ".join(page.evaluate("window.__matrixErrors.splice(0)")), f"{name} matrix swallowed-render canary is live")
            if name == "Core":
                # T-1: Ready default sample Quick tour step 2 must NOT claim missing collar
                start_header_tour(page)
                page.wait_for_function("()=>window._tourActive===true")
                page.locator("#tourNext").click()
                page.wait_for_function("()=>document.getElementById('tourStepInfo').textContent.includes('2')")
                s2_body = page.locator("#tourBody").inner_text()
                check("missing collar" not in s2_body.lower() and "ready" in s2_body.lower(), f"Core ready-sample Quick tour step 2 matches sample state (T-1): {s2_body}")
                page.locator("#tourCard .tour-skip").click()
            # Offline banner check (EN & ID)
            page.evaluate("window.scrollTo(0, 0)")
            ctx.set_offline(True)
            page.evaluate("window.dispatchEvent(new Event('offline'))")
            page.wait_for_function("()=>!document.getElementById('offlineBanner').hidden")
            check(page.locator("#offlineBanner").is_visible() and fits(page, page.locator("#offlineBanner")), f"{name} offline banner is visible and fits 390px EN")
            open_project_menu(page)
            page.locator("#lang-switch").click()
            if page.locator(".lang-picker-overlay").count():
                page.locator('.lang-picker-overlay [data-pick="id"]').click()
            page.wait_for_function("()=>document.documentElement.lang==='id'")
            check("Mode offline" in page.locator("#offlineBanner").inner_text(), f"{name} offline banner translates to ID")
            help_text = page.locator(".orebit-help-menu").inner_text()
            check("help." not in help_text and "Tur layar ini" in help_text, f"{name} Help menu translates cleanly to ID without raw keys")
            ctx.set_offline(False)
            page.evaluate("window.dispatchEvent(new Event('online'))")
            page.wait_for_function("()=>document.getElementById('offlineBanner').hidden")
            for w, h, mobile in matrix_viewports:
                page.set_viewport_size({"width": w, "height": h})
                for theme in ("light", "dark"):
                    if page.evaluate("document.documentElement.getAttribute('data-theme')||'light'") != theme:
                        page.evaluate("toggleTheme()")
                    for zoom in (1, 2):
                        page.evaluate("(z)=>{document.documentElement.style.zoom=String(z);window.scrollTo(0,0)}", zoom)
                        page.wait_for_timeout(40)
                        overflow = page.evaluate("document.documentElement.scrollWidth > innerWidth + 2")
                        check(not overflow, f"{name} {w}x{h} {theme} zoom={zoom}x has no horizontal overflow")
                        if zoom == 1:
                            for sel in ("button.orebit-help-bubble.orebit-help-header", "button.orebit-avatar"):
                                box = page.locator(sel).bounding_box()
                                check(box and box["width"] >= 43 and box["height"] >= 43, f"{name} {w}x{h} {theme} {sel} >=44px")
                            open_project_menu(page)
                            lang_box = page.locator("#lang-switch").bounding_box()
                            check(lang_box and lang_box["width"] >= 43 and lang_box["height"] >= 43, f"{name} {w}x{h} {theme} Project #lang-switch >=44px")
                            page.keyboard.press("Escape")
                            if w < 1080:
                                q_stages = page.locator("#journeyBar.is-quick [data-journey-stage]")
                                check(q_stages.count() == 4 and all(q_stages.nth(i).is_visible() for i in range(4)), f"{name} {w}x{h} {theme} shows 4-step Quick rail")
                                open_help_menu(page)
                                check(page.locator('#orebitHelpMenu [data-action="tour"]').bounding_box()["height"] >= 43, f"{name} {w}x{h} {theme} menu Tour >=44px")
                                page.keyboard.press("Escape")
                        page.evaluate("document.documentElement.style.zoom='1'")
            check(not m_errors and not page.evaluate("window.__matrixErrors.length"), f"{name} matrix has no uncaught or swallowed errors: {m_errors}")
            ctx.close()
        browser.close()
finally:
    server.shutdown()
    server.server_close()
print("MOBILE AND TOUR:", passed, "passed", flush=True)
