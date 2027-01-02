#!/usr/bin/env python3
"""The web build installs as an offline app — GeoSuite's macOS/Linux route.

Added 2026-09-25 (docs/PLAN-opensource-dan-excellence.md). The Desktop EXE is
Windows-only; everyone else installs the web build (Safari "Add to Dock",
Chrome/Edge "Install"). This checks, in Chromium, against dist/ + vendor/
served from its own root exactly as the web root is laid out:

  1. the manifest parses and Chromium reports the app as installable
     (CDP Page.getInstallabilityErrors == []);
  2. the service worker precaches the whole app shell on install;
  3. with the network OFF, GeoSuite.html and all three modules open and load
     their sample data;
  4. the "Install app" button replays the browser's install prompt;
  5. the button never appears inside the Desktop EXE (window.__OREBIT_RT__).
  6. the unified GeoSuite.html shell installs, registers ./service-worker.js,
     and reloads offline with the Core sample data;
  7. a real v5 -> v6 worker update replaces cached jsPDF on its first request;
     an interrupted update retains the old offline shell and saved projects.

Before this, the deployed service worker cached the module pages under their
pre-2026-08 URLs (/try-p2/, /try-p3/), i.e. never: offline held for the vendor
libraries only, and there was no manifest, so nothing was installable.

Needs: node build/build.mjs already run (dist/), Playwright + Chromium.
Starts its own HTTP server on a free port; no other server required.
"""

import functools
import os
import http.server
import urllib.parse
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path
from journey_test_helpers import open_project_menu

from playwright.sync_api import sync_playwright

PASSED = FAILED = 0


def check(name, ok, detail=""):
    global PASSED, FAILED
    if ok:
        PASSED += 1
        print(f"  ✅ {name}")
    else:
        FAILED += 1
        print(f"  ❌ {name}  {detail}")


def wait_async(page, expr, arg=None, timeout=60):
    """Poll an async JS expression via evaluate() because wait_for_function does not await Promises."""
    deadline = time.time() + timeout
    while time.time() < deadline:
        if page.evaluate(expr) if arg is None else page.evaluate(expr, arg):
            return
        time.sleep(0.25)
    raise TimeoutError(f"wait_async timed out after {timeout}s")


def repo_root() -> Path:
    for p in Path(__file__).resolve().parents:
        if (p / "build" / "build.mjs").exists():
            return p
    raise SystemExit("repo root not found")


def vendor_dir(root: Path) -> Path:
    for c in (root / "vendor", root / "exe-wrapper" / "pywebview" / "vendor"):
        if (c / "plotly.min.js").exists():
            return c
    raise SystemExit("vendor/ not found")


def serve(directory: Path):
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
        def send_response(self, code, message=None):
            self._test_status_code = code
            super().send_response(code, message)
        def end_headers(self):
            if urllib.parse.urlsplit(self.path).path.endswith('/service-worker.js'):
                # Each registration.update() must observe the edited worker,
                # including retries within HTTP Last-Modified's one second.
                self.send_header('Cache-Control', 'no-store')
            # Prime an actual long-lived HTTP cache entry before migration.
            # The worker must revalidate it; a fresh 200 cannot hide the 308.
            if not self.server.test_root_routes and urllib.parse.urlsplit(self.path).path in ['/try/'+mod+'.html' for mod in ('Core','Assay','Resource')]:
                self.send_header('Cache-Control','public, max-age=3600')
            super().end_headers()
        def do_GET(self):
            path=urllib.parse.urlsplit(self.path)
            is_worker_script = path.path.endswith('/service-worker.js')
            if self.server.test_root_routes and path.path in ['/try/'+mod+'.html' for mod in ('Core','Assay','Resource')]:
                self.send_response(308)
                self.send_header('Location',path.path.removeprefix('/try')+('?' + path.query if path.query else ''))
                self.end_headers()
                return
            failure=self.server.test_responses.get(urllib.parse.urlsplit(self.path).path)
            if failure:
                if len(failure)==3:
                    status,ctype,body=failure
                else:
                    status,body=failure
                    ctype='text/html'
                self.send_response(status);self.send_header('Content-Type',ctype);self.end_headers();self.wfile.write(body.encode());return
            try:
                return super().do_GET()
            finally:
                if is_worker_script:
                    self.server.test_worker_requests.append({
                        'path': path.path,
                        'exists': (Path(self.directory) / path.path.lstrip('/')).is_file(),
                        'status': getattr(self, '_test_status_code', None),
                    })
    handler = functools.partial(Quiet, directory=str(directory))
    # Bind port 0 directly: probing a free port and rebinding later races with
    # other test servers, and a stolen port serves another directory (404 worker).
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    httpd.test_responses={}
    httpd.test_worker_requests=[]
    httpd.test_root_routes=False
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, f"http://localhost:{port}"


SHELL = ["/GeoSuite.html", "/Core.html", "/Assay.html", "/Resource.html", "/vendor/plotly.min.js", "/vendor/jspdf.umd.min.js",
         "/vendor/html2canvas.min.js", "/vendor/jszip.min.js", "/vendor/three.min.js", "/manifest.webmanifest", "/pwa/icon-192.png",
         "/pwa/icon-512.png", "/pwa/icon-maskable-512.png", "/pwa/apple-touch-icon.png"]


def worker_upgrade(browser_type, site, new_worker):
    """Real registrations on a separate synthetic origin, never production storage.

    The legacy cache holds benign marker JavaScript, not a vulnerable binary
    fixture. The new cache must contain and execute the actual shipped jsPDF.
    Lightweight HTML keeps this lifecycle test independent of app renderers.
    """
    upgrade_site = Path(tempfile.mkdtemp(prefix="pwa-upgrade-site-"))
    profile = Path(tempfile.mkdtemp(prefix="pwa-upgrade-profile-"))
    httpd = ctx = None
    try:
        shutil.copytree(site / "vendor", upgrade_site / "vendor")
        shutil.copytree(site / "pwa", upgrade_site / "pwa")
        shutil.copy2(site / "manifest.webmanifest", upgrade_site / "manifest.webmanifest")
        html = '''<!doctype html><html><head><script>window.OREBIT_BUILD_ID="synthetic-pwa-upgrade";</script>
            <script src="./vendor/jspdf.umd.min.js"></script></head><body>PWA upgrade fixture
            <script>navigator.serviceWorker.register('./service-worker.js');</script></body></html>'''
        for module in ("Core", "Assay", "Resource"):
            (upgrade_site / (module + ".html")).write_text(html)
        # GeoSuite.html is validated through the shell protocol marker, not the
        # engine OREBIT_BUILD_ID, so the synthetic shell must carry it.
        (upgrade_site / "GeoSuite.html").write_text(
            '<!doctype html><html><head>'
            '<script>window.__OREBIT_SHELL_PROTO="orebit-shell-v1";</script>'
            '<link rel="manifest" href="./manifest.webmanifest"></head>'
            '<body>GeoSuite shell fixture'
            '<script>navigator.serviceWorker.register("./service-worker.js");</script>'
            '</body></html>')
        # Preserve the former v5 namespace and stale-while-revalidate strategy.
        # The independent checks below require literal v5/v6 cache identities.
        legacy_worker = new_worker.replace("'geosuite-app-v6:'", "'geosuite-app-v5:'")
        (upgrade_site / "service-worker.js").write_text(legacy_worker + "\n// legacy v5 fixture\n")
        old_vendor = "window.__pwaVendorIdentity='legacy-v5';\n"
        new_vendor = "window.__pwaVendorIdentity='updated-v6';\n" + (site / "vendor/jspdf.umd.min.js").read_text()
        vendor = upgrade_site / "vendor/jspdf.umd.min.js"
        vendor.write_text(old_vendor, newline="\n")
        httpd, base = serve(upgrade_site)
        ctx = browser_type.launch_persistent_context(
            str(profile), headless=True, args=["--no-sandbox", "--disable-gpu"])
        pg = ctx.new_page()
        # Low free disk puts Chromium under storage pressure and best-effort SW
        # registrations/caches can vanish mid-test. An installed app's persistent
        # storage is exempt; grant it so the lifecycle under test is the only variable.
        ctx.new_cdp_session(pg).send("Browser.grantPermissions",
                                     {"origin": base, "permissions": ["durableStorage"]})
        pg.goto(base + "/Core.html", wait_until="load")
        if not pg.evaluate("navigator.storage.persist()"):
            raise RuntimeError("persistent storage was not granted to the upgrade fixture")
        wait_async(pg, """async()=>navigator.serviceWorker.controller &&
            (await caches.keys()).includes('geosuite-app-v5:/') &&
            !!await (await caches.open('geosuite-app-v5:/')).match('/vendor/jspdf.umd.min.js')""", timeout=60)
        pg.reload(wait_until="load")
        # The reload starts a background soft update of the same worker. Let it
        # settle before the worker file is rewritten, or that in-flight fetch races
        # the rewrite and Chromium can discard the registration.
        # Let the reload's automatic update check settle before replacing the
        # fixture file. Calling update() again here can race Chromium's own
        # check and discard the otherwise active worker. The real v5→v6 update
        # below still calls update() and asserts failure, retry, activation,
        # cache replacement and project preservation.
        pg.wait_for_timeout(500)
        wait_async(pg, """async()=>{const r=await navigator.serviceWorker.getRegistration();
            return !!r&&!r.installing&&!r.waiting&&r.active?.state==='activated'&&!!navigator.serviceWorker.controller}""", timeout=60)
        check("upgrade fixture runs the cached legacy vendor", pg.evaluate("window.__pwaVendorIdentity==='legacy-v5'"))
        pg.evaluate("""async()=>{
            localStorage.setItem('pwa-upgrade-project','saved-project');
            const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('pwa-upgrade-projects',1);
                r.onupgradeneeded=()=>r.result.createObjectStore('projects');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
            await new Promise((resolve,reject)=>{const tx=db.transaction('projects','readwrite');
                tx.objectStore('projects').put({name:'synthetic-project',holes:['UPGRADE-001']},'saved');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close();
            const other=await caches.open('geosuite-app-v5:/other/');
            await other.put('/other/keep.txt',new Response('other-scope-shell'));
            const unrelated=await caches.open('unrelated-app-cache');
            await unrelated.put('/keep.txt',new Response('unrelated-shell'));
        }""")
        httpd.test_responses["/vendor/jspdf.umd.min.js"] = (503, "interrupted vendor download")
        (upgrade_site / "service-worker.js").write_text(new_worker)
        vendor.write_text(new_vendor, newline="\n")
        update = """async()=>{
            // getRegistration() can resolve undefined while the reloaded page re-registers;
            // serviceWorker.ready never settles without a registration, so poll with a deadline.
            let registration;
            for(const end=Date.now()+30000;!(registration=await navigator.serviceWorker.getRegistration());){
                if(Date.now()>end)throw new Error('no service worker registration after reload: url='+location.href
                    +' controller='+!!navigator.serviceWorker.controller+' all='+(await navigator.serviceWorker.getRegistrations()).map(r=>r.scope).join(',')
                    +' swFetch='+(await fetch('./service-worker.js',{cache:'no-store'}).then(r=>r.status).catch(e=>String(e)))
                    +' caches='+(await caches.keys()).join(','));
                await new Promise(r=>setTimeout(r,100));
            }
            window.__previousPwaWorker=navigator.serviceWorker.controller;
            let listener,timer;
            const finished=new Promise((resolve,reject)=>{
                timer=setTimeout(()=>reject(new Error('worker update did not finish')),45000);
                listener=()=>{const worker=registration.installing;
                    const state=()=>{if(worker.state==='redundant'||worker.state==='activated')resolve(worker.state)};
                    worker.addEventListener('statechange',state);state();};
                registration.addEventListener('updatefound',listener);
            });
            try {await registration.update();return await finished;}
            finally {clearTimeout(timer);registration.removeEventListener('updatefound',listener);}
        }"""
        state = pg.evaluate(update)
        check("interrupted vendor update rejects the new worker", state == "redundant", state)
        if state != "redundant":
            return  # The unsafe-install mutation is already a visible failure.
        httpd.test_responses.clear()
        httpd.test_responses["/manifest.webmanifest"] = (200, "application/json", '{"error":"Sign in required"}')
        manifest_state = pg.evaluate(update)
        check("login/error JSON disguised as HTTP 200 manifest rejects the new worker", manifest_state == "redundant", manifest_state)
        httpd.test_responses.clear()
        httpd.test_responses["/vendor/jspdf.umd.min.js"] = (200, "application/javascript", "   ")
        empty_js_state = pg.evaluate(update)
        check("empty HTTP 200 JS response rejects the new worker", empty_js_state == "redundant", empty_js_state)
        caches_after_failure = pg.evaluate("async()=>await caches.keys()")
        check("failed upgrade retains old shell without publishing an incomplete v6 cache",
              "geosuite-app-v5:/" in caches_after_failure and "geosuite-app-v6:/" not in caches_after_failure,
              str(caches_after_failure))
        ctx.set_offline(True)
        pg.reload(wait_until="load")
        check("old worker and vendor still open offline after interrupted update",
              pg.evaluate("window.__pwaVendorIdentity==='legacy-v5' && localStorage.getItem('pwa-upgrade-project')==='saved-project'"))
        ctx.set_offline(False)
        httpd.test_responses.clear()
        state = pg.evaluate(update)
        check("retry installs and activates the complete v6 worker", state == "activated", state)
        pg.wait_for_function("()=>navigator.serviceWorker.controller!==window.__previousPwaWorker", timeout=60000)
        activated_caches = pg.evaluate("async()=>await caches.keys()")
        has_v6 = "geosuite-app-v6:/" in activated_caches and "geosuite-app-v5:/" not in activated_caches
        check("retry activates the new cache version", has_v6, str(activated_caches))
        if not has_v6:
            return
        first_vendor = pg.evaluate("async()=>(await fetch('/vendor/jspdf.umd.min.js')).text()")
        check("first vendor response after activation is the new library", first_vendor == new_vendor,
              f"actual={len(first_vendor)}:{first_vendor[:64]!r} expected={len(new_vendor)}:{new_vendor[:64]!r}")
        cached_vendor = pg.evaluate("async()=>(await (await caches.open('geosuite-app-v6:/')).match('/vendor/jspdf.umd.min.js')).text()")
        check("v6 caches the new fixture marker and exact shipped jsPDF bytes", cached_vendor == new_vendor,
              f"actual={len(cached_vendor)}:{cached_vendor[:64]!r} expected={len(new_vendor)}:{new_vendor[:64]!r}")
        pg.reload(wait_until="load")
        check("updated page executes jsPDF 4.2.1 immediately",
              pg.evaluate("window.__pwaVendorIdentity==='updated-v6' && window.jspdf?.jsPDF.version==='4.2.1'"))
        ctx.set_offline(True)
        pg.reload(wait_until="load")
        check("updated jsPDF 4.2.1 also executes on offline reload",
              pg.evaluate("window.__pwaVendorIdentity==='updated-v6' && window.jspdf?.jsPDF.version==='4.2.1'"))
        retained = pg.evaluate("""async()=>{
            const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('pwa-upgrade-projects',1);r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
            const project=await new Promise((resolve,reject)=>{const r=db.transaction('projects').objectStore('projects').get('saved');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});db.close();
            const keys=await caches.keys();
            return {local:localStorage.getItem('pwa-upgrade-project'),project,keys,
                other:await (await (await caches.open('geosuite-app-v5:/other/')).match('/other/keep.txt')).text(),
                unrelated:await (await (await caches.open('unrelated-app-cache')).match('/keep.txt')).text()};
        }""")
        check("worker upgrade preserves localStorage and IndexedDB projects",
              retained["local"] == "saved-project" and retained["project"] == {"name": "synthetic-project", "holes": ["UPGRADE-001"]}, str(retained["project"]))
        check("activation removes only the obsolete cache of this scope",
              "geosuite-app-v5:/" not in retained["keys"] and "geosuite-app-v6:/" in retained["keys"]
              and retained["other"] == "other-scope-shell" and retained["unrelated"] == "unrelated-shell", str(retained["keys"]))
    except Exception as exc:
        details = {'error': str(exc).splitlines()[0], 'workerRequests': httpd.test_worker_requests if httpd else []}
        try:
            details['browser'] = pg.evaluate("""async()=>{
              const regs=await navigator.serviceWorker.getRegistrations();
              const response=await fetch('./service-worker.js',{cache:'no-store'});
              return {url:location.href,controller:navigator.serviceWorker.controller?.scriptURL,
                registrations:regs.map(r=>({scope:r.scope,active:r.active?.scriptURL,state:r.active?.state,
                  installing:r.installing?.scriptURL,waiting:r.waiting?.scriptURL})),
                fetch:{status:response.status,url:response.url,type:response.headers.get('content-type')}};
            }""")
        except Exception as diagnostic_error:
            details['diagnosticError'] = str(diagnostic_error).splitlines()[0]
        check("real v5-to-v6 browser upgrade completes", False, str(details)[:1200])
    finally:
        if ctx:
            ctx.close()
        if httpd:
            httpd.shutdown()
            httpd.server_close()
        shutil.rmtree(profile, ignore_errors=True)
        shutil.rmtree(upgrade_site, ignore_errors=True)


def verify_four_layouts(browser_type, dist, app_vendor, root):
    """Verify root, legacy /try/, staging and release layouts with shared vendor/landing preservation."""
    print("\n── Four layouts (root, /try/, staging, release) & landing assets ──")
    landing_vendor = root / "sites" / "geosuite.orebit.id" / "vendor"
    landing_files = [
        p for p in ("react-18.3.1.production.min.js", "react-dom-18.3.1.production.min.js", "REACT-LICENSE.txt")
        if (landing_vendor / p).is_file()
    ]
    layout_root = Path(tempfile.mkdtemp(prefix="pwa-layouts-"))
    httpd = ctx = None
    try:
        def populate_layout(dest: Path):
            dest.mkdir(parents=True, exist_ok=True)
            for f in ("GeoSuite.html", "Core.html", "Assay.html", "Resource.html", "manifest.webmanifest", "service-worker.js"):
                shutil.copy2(dist / f, dest / f)
            shutil.copytree(dist / "pwa", dest / "pwa")
            shutil.copytree(app_vendor, dest / "vendor")
            for name in landing_files:
                shutil.copy2(landing_vendor / name, dest / "vendor" / name)

        populate_layout(layout_root)
        for sub in ("try", "staging", "release"):
            populate_layout(layout_root / sub)
        expected_landing = {name: (landing_vendor / name).read_bytes() for name in landing_files}

        httpd, base = serve(layout_root)
        for layout_name, prefix in (("root", ""), ("legacy /try/", "/try"), ("staging", "/staging"), ("release", "/release")):
            scope = prefix + "/"
            cache_name = f"geosuite-app-v6:{scope}"
            profile = Path(tempfile.mkdtemp(prefix=f"pwa-layout-{prefix.strip('/') or 'root'}-"))
            ctx = browser_type.launch_persistent_context(
                str(profile), headless=True, args=["--no-sandbox", "--disable-gpu"]
            )
            try:
                pg = ctx.new_page()
                pg.goto(f"{base}{scope}Core.html", wait_until="load", timeout=90000)
                wait_async(
                    pg,
                    """async (expectedScope) => {
                        const r = await navigator.serviceWorker.getRegistration();
                        return !!navigator.serviceWorker.controller && !!r && r.active?.state === 'activated' && new URL(r.scope).pathname === expectedScope;
                    }""",
                    arg=scope,
                    timeout=60,
                )
                pg.evaluate(
                    """async (marker) => {
                        localStorage.setItem('layout-project-' + marker, 'keep-' + marker);
                        const db = await new Promise((res, rej) => {
                            const q = indexedDB.open('orebit-projects', 1);
                            q.onupgradeneeded = () => {
                                if (!q.result.objectStoreNames.contains('projects'))
                                    q.result.createObjectStore('projects', { keyPath: 'name' });
                            };
                            q.onsuccess = () => res(q.result);
                            q.onerror = () => rej(q.error);
                        });
                        const tx = db.transaction('projects', 'readwrite');
                        tx.objectStore('projects').put({ name: 'layout-' + marker, data: { ok: true } });
                        await new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); });
                        db.close();
                    }""",
                    arg=layout_name,
                )
                wait_async(
                    pg,
                    """async ([cname, pfx, shell]) => {
                        const c = await caches.open(cname);
                        for (const u of shell) if (!await c.match(pfx + u)) return false;
                        return true;
                    }""",
                    arg=[cache_name, prefix, SHELL],
                    timeout=60,
                )
                # Ensure a reload under the activated SW succeeds before cutting network.
                pg.reload(wait_until="load", timeout=60000)
                wait_async(
                    pg,
                    """async (expectedScope) => {
                        const r = await navigator.serviceWorker.getRegistration();
                        return !!navigator.serviceWorker.controller && !!r && r.active?.state === 'activated' && new URL(r.scope).pathname === expectedScope;
                    }""",
                    arg=scope,
                    timeout=60,
                )
                ctx.set_offline(True)
                for mod, ready_js in (
                    ("Core", "() => typeof STATE !== 'undefined' && STATE.assay && STATE.assay.length > 0"),
                    ("Assay", "() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length > 0"),
                    ("Resource", "() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length > 0"),
                ):
                    op = ctx.new_page()
                    op.goto(f"{base}{scope}{mod}.html?source=app", wait_until="load", timeout=60000)
                    op.wait_for_function(ready_js, timeout=60000)
                    ok = op.evaluate(
                        """async (marker) => {
                            const hasVendor = typeof Plotly !== 'undefined' && window.jspdf?.jsPDF?.version === '4.2.1';
                            const lsOk = localStorage.getItem('layout-project-' + marker) === 'keep-' + marker;
                            const db = await new Promise(res => { const q = indexedDB.open('orebit-projects', 1); q.onsuccess = () => res(q.result); q.onerror = () => res(null); });
                            const row = db ? await new Promise(res => { const g = db.transaction('projects').objectStore('projects').get('layout-' + marker); g.onsuccess = () => res(g.result); g.onerror = () => res(null); }) : null;
                            if (db) db.close();
                            return hasVendor && lsOk && !!row;
                        }""",
                        arg=layout_name,
                    )
                    check(f"{layout_name} layout works offline with vendor + preserved storage ({mod})", ok)
                    op.close()
                op = ctx.new_page()
                try:
                    op.goto(f"{base}{scope}GeoSuite.html?source=app", wait_until="load", timeout=60000)
                    op.wait_for_function("() => window.OrebitShell && OrebitShell.isReady('core')", timeout=60000)
                    check(f"{layout_name} layout opens the unified GeoSuite shell offline", True)
                except Exception as e:  # noqa: BLE001 -- the failure text is the finding
                    check(f"{layout_name} layout opens the unified GeoSuite shell offline", False,
                          str(e).splitlines()[0][:200])
                op.close()
                ctx.set_offline(False)
                vendor_dir_path = (layout_root / prefix.lstrip("/")) / "vendor" if prefix else layout_root / "vendor"
                landing_ok = all((vendor_dir_path / name).read_bytes() == raw for name, raw in expected_landing.items())
                check(f"{layout_name} layout preserves landing runtime assets & license", landing_ok and len(expected_landing) == 3)
            finally:
                ctx.close()
                shutil.rmtree(profile, ignore_errors=True)
    finally:
        if httpd:
            httpd.shutdown()
            httpd.server_close()
        shutil.rmtree(layout_root, ignore_errors=True)


def main():
    root = repo_root()
    dist = Path(os.environ.get("OREBIT_TEST_DIST",root / "dist"))
    if not (dist / "Core.html").exists() or not (dist / "manifest.webmanifest").exists():
        print("FATAL: run `node build/build.mjs` first (dist/ has no Core.html or manifest)")
        return 2
    site = Path(tempfile.mkdtemp(prefix="pwa-site-"))
    for f in ("GeoSuite.html", "Core.html", "Assay.html", "Resource.html", "manifest.webmanifest", "service-worker.js"):
        shutil.copy2(dist / f, site / f)
    shutil.copytree(dist / "pwa", site / "pwa")
    shutil.copytree(vendor_dir(root), site / "vendor")
    # Preserve a real former /try/ shell to exercise an existing SW registration,
    # then turn on the same entry redirects as the reviewed Nginx configuration.
    shutil.copytree(site, site.parent / (site.name+'-legacy'))
    shutil.move(str(site.parent / (site.name+'-legacy')), str(site / 'try'))
    httpd, base = serve(site)

    with sync_playwright() as p:
        print("\n── Cached v5 → v6 dependency upgrade and interrupted install ──")
        worker_upgrade(p.chromium, site, (site / "service-worker.js").read_text())
        # Installation is a normal-profile workflow. Recent Chromium correctly
        # reports `in-incognito` for Browser.new_context(), regardless of whether
        # the manifest and offline shell are valid. Keep the assertion strict;
        # exercise a profile a user can actually install an application into.
        profile = Path(tempfile.mkdtemp(prefix="pwa-profile-"))
        ctx = p.chromium.launch_persistent_context(
            str(profile), headless=True, args=["--no-sandbox", "--disable-gpu"])
        pg = ctx.new_page()

        print("\n── Manifest and installability ──")
        errors = []
        # The boot-time 03-latest.json update probe is the one documented optional
        # external request; its failure must not break boot (test_update_and_links).
        def _console_error(m, sink):
            if m.type == "error" and "03-latest.json" not in (m.location or {}).get("url", ""):
                sink.append(m.text)
        pg.on("pageerror", lambda e: errors.append(str(e)))
        pg.on("console", lambda m: _console_error(m, errors))
        pg.goto(f"{base}/GeoSuite.html", wait_until="load", timeout=90000)
        try:
            pg.wait_for_function("() => window.OrebitShell && OrebitShell.isReady('core')", timeout=60000)
        except Exception as e:  # noqa: BLE001 -- the failure text is the finding
            errors.append("shell boot: " + str(e).splitlines()[0][:160])
        try:
            pg.wait_for_function("() => navigator.serviceWorker && navigator.serviceWorker.controller", timeout=60000)
        except Exception as e:  # noqa: BLE001 -- the failure text is the finding
            errors.append("service worker control: " + str(e).splitlines()[0][:160])
        registered = pg.evaluate("async () => (await navigator.serviceWorker.getRegistration())?.active?.scriptURL || ''")
        check("GeoSuite.html registers ./service-worker.js", registered.endswith("/service-worker.js"), registered)
        try:
            manifest = pg.evaluate("async () => await (await fetch('./manifest.webmanifest')).json()")
        except Exception as e:  # noqa: BLE001 -- the failure text is the finding
            manifest = {}
            errors.append("manifest fetch: " + str(e).splitlines()[0][:160])
        icon_sizes = {(i.get("sizes"), i.get("purpose", "any")) for i in manifest.get("icons", [])}
        check("manifest starts the unified GeoSuite app in standalone mode",
              manifest.get("start_url") == "./GeoSuite.html?source=app" and manifest.get("display") == "standalone",
              str(manifest.get("start_url")))
        check("manifest declares 192, 512 and maskable app icons",
              {("192x192", "any"), ("512x512", "any"), ("512x512", "maskable")} <= icon_sizes,
              str(sorted(icon_sizes)))
        cdp = ctx.new_cdp_session(pg)
        man = cdp.send("Page.getAppManifest")
        check("manifest found and parsed without errors", man.get("url", "").endswith("/manifest.webmanifest")
              and not man.get("errors"), str(man.get("errors"))[:200])
        errs = cdp.send("Page.getInstallabilityErrors").get("installabilityErrors", [])
        check("Chromium reports the GeoSuite app as installable", errs == [], str(errs)[:300])
        check("GeoSuite boot has zero console/page errors", not errors, str(errors)[:300])

        print("\n── Service worker precache ──")
        deadline = time.time() + 60
        cached = []
        while time.time() < deadline:
            cached = pg.evaluate("""async (shell) => { const c = await caches.open('geosuite-app-v6:/');
                const out = []; for (const u of shell) if (await c.match(u)) out.push(u); return out; }""", SHELL)
            if len(cached) == len(SHELL):
                break
            time.sleep(1)
        missing = sorted(set(SHELL) - set(cached))
        check("the whole app shell is precached (unified shell, 3 modules, vendor, manifest, icons)", not missing, f"missing={missing}")

        print("\n── Offline ──")
        ctx.set_offline(True)
        op = ctx.new_page()
        offline_errors = []
        op.on("pageerror", lambda e: offline_errors.append(str(e)))
        op.on("console", lambda m: _console_error(m, offline_errors))
        try:
            op.goto(f"{base}/GeoSuite.html?source=app", wait_until="load", timeout=60000)
            op.wait_for_function("() => window.OrebitShell && OrebitShell.isReady('core')", timeout=60000)
            core_frame = next((f for f in op.frames if f.url.split('?')[0].rstrip('/').endswith('/Core.html')), None)
            core_ready = bool(core_frame) and core_frame.evaluate(
                "() => typeof STATE !== 'undefined' && STATE.assay && STATE.assay.length > 0")
            check("offline: GeoSuite.html reloads the unified workspace with the Core sample",
                  core_ready and not offline_errors, str(offline_errors)[:300])
        except Exception as e:  # noqa: BLE001 -- the failure text is the finding
            check("offline: GeoSuite.html reloads the unified workspace with the Core sample", False,
                  str(e).splitlines()[0][:200])
        op.close()
        for mod, ready_js in (("Core", "() => typeof STATE !== 'undefined' && STATE.assay && STATE.assay.length > 0"),
                              ("Assay", "() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length > 0"),
                              ("Resource", "() => typeof DATA !== 'undefined' && DATA && DATA.rows && DATA.rows.length > 0")):
            op = ctx.new_page()
            try:
                op.goto(f"{base}/{mod}.html?source=app", wait_until="load", timeout=60000)
                op.wait_for_function(ready_js, timeout=60000)
                plotly = op.evaluate("typeof Plotly !== 'undefined'")
                check(f"offline: {mod} opens with its sample data and Plotly", plotly)
            except Exception as e:  # noqa: BLE001 -- the failure text is the finding
                check(f"offline: {mod} opens with its sample data and Plotly", False, str(e).splitlines()[0][:200])
            op.close()
        ctx.set_offline(False)

        print("\n── Update and recovery ──")
        pg.evaluate("localStorage.setItem('pwa-project-canary','keep-project')")
        cached_before=pg.evaluate("async()=>{const c=await caches.open('geosuite-app-v6:/');return (await c.match('/Core.html')).text()}")
        httpd.test_responses['/Core.html']=(503,'temporary upstream failure')
        pg.goto(f"{base}/Core.html?source=app",wait_until='load')
        pg.wait_for_function("() => window.__i18nBooted===true")
        check('transient HTTP503 opens the working cached app',pg.evaluate("typeof showTab==='function'"))
        httpd.test_responses['/Core.html']=(401,'Sign in required')
        pg.goto(f"{base}/Core.html?source=app",wait_until='load')
        check('authentication failure stays visible rather than being bypassed with cache','Sign in required' in pg.inner_text('body'))
        httpd.test_responses['/Core.html']=(200,'<html><body>Wrong deployment page</body></html>')
        pg.goto(f"{base}/Core.html?source=app",wait_until='load')
        cached_after=pg.evaluate("async()=>{const c=await caches.open('geosuite-app-v6:/');return (await c.match('/Core.html')).text()}")
        check('an HTTP200 error page does not overwrite the valid offline module',cached_before==cached_after)
        ctx.set_offline(True)
        pg.goto(f"{base}/Core.html?source=app",wait_until='load')
        pg.wait_for_function("() => window.__i18nBooted===true")
        check('offline launch still works after failed update',pg.evaluate("localStorage.getItem('pwa-project-canary')==='keep-project'"))
        await_deleted=pg.evaluate("async()=>{const c=await caches.open('geosuite-app-v6:/');for(const key of await c.keys())if(new URL(key.url).pathname==='/Core.html')await c.delete(key)}")
        pg.goto(f"{base}/Core.html?source=app",wait_until='load')
        check('missing offline shell shows a useful retry screen instead of blank content','GeoSuite is not available offline yet' in pg.inner_text('body') and pg.get_by_role('button').count()==1)
        check('recovery never clears local project storage',pg.evaluate("localStorage.getItem('pwa-project-canary')==='keep-project'"))
        ctx.set_offline(False);httpd.test_responses.clear()
        core=site/'Core.html';core.write_text(core.read_text().replace('<head>','<head><script>window.__pwaUpdateCanary="new-version";</script>',1))
        pg.goto(f"{base}/Core.html?source=app",wait_until='load')
        pg.wait_for_function("() => window.__i18nBooted===true")
        check('reconnection opens the new app without reinstalling',pg.evaluate("window.__pwaUpdateCanary==='new-version' && localStorage.getItem('pwa-project-canary')==='keep-project'"))
        ctx.set_offline(True)
        pg.goto(f"{base}/Core.html?source=app",wait_until='load')
        pg.wait_for_function("() => window.__i18nBooted===true")
        check('updated module is available on the next offline launch',pg.evaluate("window.__pwaUpdateCanary==='new-version'"))
        ctx.set_offline(False)

        # Simulate a query-specific entry left by the previous worker.
        pg.evaluate("""async () => {
          const c = await caches.open('geosuite-app-v6:/');
          const old = await c.match('/Core.html', {ignoreSearch:true});
          await c.put('/Core.html?source=app', old);
          await c.delete('/Core.html');
        }""")
        ctx.set_offline(True)
        pg.goto(f"{base}/Core.html?source=app", wait_until="load")
        check("legacy query-only cache remains usable offline", pg.evaluate("window.__pwaUpdateCanary==='new-version'"))
        ctx.set_offline(False)
        # A standalone launch and an embedded engine share a module. Updating
        # one URL must not leave the oldest query variant first in Cache.match.
        core.write_text(core.read_text().replace('window.__pwaUpdateCanary="new-version"',
                                                'window.__pwaUpdateCanary="next-version"'))
        pg.goto(f"{base}/Core.html?embed=1", wait_until="load")
        check("embedded engine receives the next update", pg.evaluate("window.__pwaUpdateCanary==='next-version'"))
        ctx.set_offline(True)
        pg.goto(f"{base}/Core.html?source=app", wait_until="load")
        check("standalone offline launch uses the last embedded update",
              pg.evaluate("window.__pwaUpdateCanary==='next-version' && localStorage.getItem('pwa-project-canary')==='keep-project'"))
        ctx.set_offline(False)

        print("\n── Install button ──")
        pg.reload(wait_until="load")
        pg.wait_for_function("() => typeof showTab === 'function'", timeout=60000)
        pg.evaluate("""() => { const e = new Event('beforeinstallprompt'); e.prompt = () => { window.__prompted = true; };
            e.userChoice = Promise.resolve({ outcome: 'dismissed' }); window.__testInstallPrompt=e; window.dispatchEvent(e); }""")
        open_project_menu(pg)
        btn = pg.locator("[data-install-app]")
        check("the browser's install event shows an 'Install app' button", btn.count() == 1 and btn.is_visible())
        if btn.count():
            # Native Chromium installability can emit another event after reload
            # between fixture dispatch and the trusted Playwright click. Re-emit
            # the mock in click capture so this assertion tests the app handler
            # against that fixture in the same task, not which event won a race.
            # Real installability is independently checked with CDP above.
            btn.evaluate("""el => el.addEventListener('click', () => {
              window.__prompted=false;
              window.dispatchEvent(window.__testInstallPrompt);
            }, {capture:true,once:true})""")
            btn.click()
            check("clicking it opens the browser's install prompt", pg.evaluate("window.__prompted === true"))
        print("\n── Existing /try/ app → unified root ──")
        httpd.test_responses.clear()
        pg.goto(base+'/try/Core.html?project=synthetic-review',wait_until='load')
        wait_async(pg, "async()=>!!(await navigator.serviceWorker.getRegistrations()).find(r=>new URL(r.scope).pathname==='/try/'&&r.active)", timeout=60)
        pg.reload(wait_until='load')
        pg.wait_for_function("()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/try/service-worker.js')",timeout=60000)
        pg.evaluate("""async()=>{
            localStorage.setItem('root-migration-project','preserve-me');
            const db=await new Promise((resolve,reject)=>{const r=indexedDB.open('root-migration-fixture',1);r.onupgradeneeded=()=>r.result.createObjectStore('projects');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error)});
            await new Promise((resolve,reject)=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').put({name:'synthetic-review',holes:['FIX-001','FIX-002']},'saved');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error)});db.close();
        }""")
        httpd.test_root_routes=True
        pg.goto(base+'/try/Core.html?project=synthetic-review',wait_until='load')
        check('legacy Core entry lands at root and preserves query',pg.url==base+'/Core.html?project=synthetic-review',pg.url)
        pg.wait_for_function("()=>navigator.serviceWorker.controller?.scriptURL.endsWith('/service-worker.js')&&!navigator.serviceWorker.controller.scriptURL.includes('/try/')",timeout=60000)
        check('root migration preserves local project storage',pg.evaluate("localStorage.getItem('root-migration-project')==='preserve-me'"))
        saved=pg.evaluate("""async()=>{const db=await new Promise(resolve=>{const r=indexedDB.open('root-migration-fixture',1);r.onsuccess=()=>resolve(r.result)});const value=await new Promise(resolve=>{const r=db.transaction('projects').objectStore('projects').get('saved');r.onsuccess=()=>resolve(r.result)});db.close();return value;}""")
        check('root migration preserves indexed project records',saved=={'name':'synthetic-review','holes':['FIX-001','FIX-002']})
        for mod in ('Assay','Resource'):
            pg.goto(base+'/try/'+mod+'.html?project=synthetic-review',wait_until='load')
            check(mod+' old link opens the same root module',pg.url==base+'/'+mod+'.html?project=synthetic-review',pg.url)
        ctx.set_offline(True)
        for mod in ('Core','Assay','Resource'):
            pg.goto(base+'/'+mod+'.html?source=app',wait_until='load',timeout=60000)
            pg.wait_for_function("()=>typeof showTab==='function'",timeout=60000)
            check(mod+' root shell works offline after online migration',pg.evaluate("typeof Plotly==='object'&&localStorage.getItem('root-migration-project')==='preserve-me'"))
        ctx.set_offline(False)
        ctx.close()
        shutil.rmtree(profile, ignore_errors=True)

        br = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        exe = br.new_context()
        exe.add_init_script("window.__OREBIT_RT__ = { key: null };")
        ep = exe.new_page()
        ep.goto(f"{base}/Core.html", wait_until="load", timeout=60000)
        ep.wait_for_function("() => typeof showTab === 'function'", timeout=60000)
        ep.evaluate("() => { const e = new Event('beforeinstallprompt'); e.prompt = () => {}; window.dispatchEvent(e); }")
        check("no 'Install app' button inside the Desktop EXE", ep.locator("[data-install-app]").count() == 0)
        exe.close()
        br.close()
        verify_four_layouts(p.chromium, dist, vendor_dir(root), root)
    httpd.shutdown()
    shutil.rmtree(site, ignore_errors=True)
    print(f"\n  PWA INSTALL: {PASSED} passed, {FAILED} failed")
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
