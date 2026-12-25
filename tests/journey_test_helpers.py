"""Visible journey-mode helpers for browser tests of detailed-stage tools."""
import os
import runpy
from pathlib import Path


def require_fresh_dist():
    """Stop a test started by hand on an old dist/; its result would describe other code."""
    guard = Path(__file__).resolve().parents[2] / 'ops/scripts/guards/check-dist-fresh.py'
    if os.environ.get('OREBIT_TEST_DIST') or not guard.is_file():
        return  # another build was chosen explicitly, or the public tree (no guard)
    reason = runpy.run_path(str(guard))['stale_reason']()
    if reason:
        raise SystemExit(f'FATAL: {reason}')


require_fresh_dist()


def ensure_detailed_mode(page):
    """Reach expert controls through the rendered Quick/Detailed switch."""
    page.wait_for_selector('#journeyMode [data-journey-mode="detailed"]', timeout=15000)
    if page.locator('body').evaluate("el => el.classList.contains('journey-quick')"):
        page.locator('#journeyMode [data-journey-mode="detailed"]').click()
        page.wait_for_function("() => !document.body.classList.contains('journey-quick')")


def open_detailed_tab(page, tab):
    """Switch mode if needed, then activate the visible rail or phone drawer."""
    ensure_detailed_mode(page)
    target = page.locator(f'nav.tabs .tab[onclick="showTab({tab})"]')
    if target.is_visible():
        target.click()
    elif page.evaluate('innerWidth > 1079'):
        # Detailed Assay tools remain behind the visible desktop Advanced toggle.
        # A hidden desktop rail tab is not a reason to click the phone-only drawer.
        toggle = page.locator('#assayAdvancedToggle')
        if not toggle.count() or not toggle.is_visible():
            raise AssertionError(f'Detailed desktop tab {tab} is hidden and has no visible Advanced control')
        if not page.locator('body').evaluate("el => el.classList.contains('assay-advanced-open')"):
            toggle.click()
        page.wait_for_function('(n) => {const e=document.querySelector(`nav.tabs .tab[onclick="showTab(${n})"]`);return !!e&&getComputedStyle(e).display!=="none"}', arg=tab)
        target.click()
    else:
        group = page.evaluate("n => window.__orebitNavGroups?.find(g => g.tabs.some(tab => tab.idx === n))?.key || null", tab)
        if not group:
            raise AssertionError(f'Detailed tab {tab} has no visible native navigation route')
        opener = page.locator(f'#mobileBottomNav [data-group="{group}"]')
        opener.wait_for(state='visible')
        opener.click()
        page.locator(f'#mobileNavDrawer .sub-tab[data-tab="{tab}"]').click()
    page.wait_for_function('(n) => document.getElementById("tab"+n)?.classList.contains("active")', arg=tab)


def open_project_menu(page):
    """Reach retained preferences through their single visible header menu."""
    trigger = page.locator('#orebitProfileBtn')
    if trigger.get_attribute('aria-expanded') != 'true':
        trigger.click()
    page.locator('#orebitProfileMenu').wait_for(state='visible')


def open_help_menu(page):
    """Reach Help, screen references and tours through the header."""
    trigger = page.locator('#orebitHelpBtn')
    if trigger.get_attribute('aria-expanded') != 'true':
        trigger.click()
    page.locator('#orebitHelpMenu').wait_for(state='visible')


def start_header_tour(page):
    """Start the real current-screen tour without a duplicate bottom shortcut."""
    open_help_menu(page)
    page.locator('#orebitHelpMenu [data-action="tour"]').click()
