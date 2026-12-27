#!/usr/bin/env python3
"""The build checks the official update endpoint and exposes its links once.

The profile menu carries the app/source links and the Help menu carries
the shared contact action.
"""

import http.server
import json
import socket
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = next(
    p for p in Path(__file__).resolve().parents if (p / "build" / "build.mjs").exists()
)
DIST = ROOT / "dist"


def main():
    package = ROOT / "ops/opensource/public/package.json"
    if not package.exists():
        package = ROOT / "package.json"
    version = "v" + json.loads(package.read_text(encoding="utf-8"))["version"]
    for module in ("Core", "Assay", "Resource", "GeoSuite"):
        head = (DIST / f"{module}.html").read_text(encoding="utf-8")[:2500]
        assert f'<meta name="product-version" content="{version}">' in head, (
            module,
            version,
        )

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]

    def handler(*args, **kwargs):
        return http.server.SimpleHTTPRequestHandler(
            *args, directory=str(DIST), **kwargs
        )

    server = http.server.ThreadingHTTPServer(("127.0.0.1", port), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(headless=True, args=["--no-sandbox"])
            page = browser.new_page(viewport={"width": 1366, "height": 900})
            seen = []

            def release(route):
                seen.append(route.request.url)
                route.fulfill(
                    status=200,
                    content_type="application/json",
                    headers={"Access-Control-Allow-Origin": "*"},
                    body='{"version":"v9.0.0"}',
                )

            page.route("https://geosuite.orebit.id/03-latest.json", release)
            page.goto(
                f"http://localhost:{port}/Core.html", wait_until="load", timeout=90000
            )
            page.wait_for_function(
                "() => window.__orebitLatest === 'v9.0.0'", timeout=30000
            )
            assert (
                seen and page.locator(".orebit-avatar.orebit-has-update").count() == 1
            )
            page.locator("button.orebit-help-bubble").click()
            links = page.locator(".orebit-help-menu a").evaluate_all(
                "(els) => els.map(e => e.href)"
            )
            assert any(
                x == "https://github.com/ghoziankarami/geosuite" for x in links
            ), links
            assert not any("issues/new?template=" in x for x in links), links
            page.keyboard.press("Escape")
            page.locator("button.orebit-help-bubble").first.click()
            help_menu = page.locator(".orebit-help-menu")
            contact = help_menu.locator("[data-action='contact-us']")
            assert contact.count() == 1 and contact.is_visible()
            assert (
                contact.get_attribute("href")
                == "mailto:contact@orebit.id?subject=Orebit%20GeoSuite"
            )
            assert not help_menu.locator("[data-action^='report-']").count()
            assert page.evaluate("window.OREBIT_VERSION") == version
            assert "-dirty" not in page.evaluate("window.OREBIT_BUILD_ID")

            # Failed / offline 03-latest.json check must not break boot or trigger a false update badge.
            offline_ctx = browser.new_context(viewport={"width": 1366, "height": 900})
            offline_page = offline_ctx.new_page()
            page_errors = []
            offline_page.on("pageerror", lambda err: page_errors.append(str(err)))
            offline_page.route(
                "https://geosuite.orebit.id/03-latest.json",
                lambda route: route.fulfill(
                    status=503, content_type="text/html", body="Service Unavailable"
                ),
            )
            offline_page.goto(
                f"http://localhost:{port}/Core.html", wait_until="load", timeout=90000
            )
            offline_page.wait_for_function(
                "() => typeof showTab === 'function'", timeout=30000
            )
            offline_page.wait_for_timeout(500)
            assert not page_errors, page_errors
            assert offline_page.locator(".orebit-avatar.orebit-has-update").count() == 0
            offline_ctx.close()
            browser.close()
    finally:
        server.shutdown()
    print("PASS: update origin, one home per link, clean build ID")


if __name__ == "__main__":
    main()
