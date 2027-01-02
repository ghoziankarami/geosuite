"""Block-model CSV density, support volume and identity header (WP-121, MCP-01).

A kg/m3 grade is metal per volume, so the estimate uses weight 1 internally.
That weight is not a rock density and must never reach a file as one.
Real uploads, the native estimate and downloaded files; totals are recomputed here.
"""
import csv
import functools
import http.server
import io
import json
import math
import os
from pathlib import Path
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright

def _find_pitopt_env():
    """Return (python_exe, pitopt_root_or_None) using env vars or sibling checkouts."""
    chosen_py = os.environ.get("OREBIT_PITOPT_PYTHON")
    chosen_root = os.environ.get("OREBIT_PITOPT_ROOT")
    candidates = []
    if chosen_py:
        candidates.append((Path(chosen_py), Path(chosen_root) if chosen_root else None))
    else:
        for base in (ROOT.parent, *ROOT.parents[1:4]):
            repo = base / "pitopt"
            if (repo / "pitopt" / "geosuite_handoff.py").is_file():
                for py in (repo / ".venv" / "bin" / "python", repo / ".venv" / "Scripts" / "python.exe"):
                    if py.is_file():
                        candidates.append((py, repo))
    for py, repo in candidates:
        env = dict(os.environ)
        if repo is not None:
            env["PYTHONPATH"] = str(repo) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
        probe = subprocess.run(
            [str(py), "-c", "import pitopt.geosuite_handoff"],
            capture_output=True, text=True, env=env, timeout=30, check=False,
        )
        if probe.returncode == 0:
            return str(py), repo
        if chosen_py:
            raise AssertionError(
                f"OREBIT_PITOPT_PYTHON={chosen_py} cannot import pitopt.geosuite_handoff: {probe.stderr[-300:]}"
            )
    if chosen_py:
        raise AssertionError(f"OREBIT_PITOPT_PYTHON does not exist: {chosen_py}")
    return None, None


def pitopt_preview_check(csv_path):
    """Run PitOpt WP-42 preview_geosuite() when a PitOpt checkout is available."""
    py, repo = _find_pitopt_env()
    if not py:
        print("SKIP: PitOpt checkout not found (set OREBIT_PITOPT_PYTHON to run live preview cross-check)", flush=True)
        return None
    code = (
        "import json, sys; from pathlib import Path; "
        "from pitopt.geosuite_handoff import preview_geosuite, is_geosuite_audit_csv; "
        "p = Path(sys.argv[1]); "
        "assert is_geosuite_audit_csv(p), 'not detected as GeoSuite audit CSV'; "
        "print(json.dumps(preview_geosuite(p)))"
    )
    env = dict(os.environ)
    if repo is not None:
        env["PYTHONPATH"] = str(repo) + (os.pathsep + env["PYTHONPATH"] if env.get("PYTHONPATH") else "")
    proc = subprocess.run([py, "-c", code, str(csv_path)], capture_output=True, text=True, env=env, timeout=60)
    assert proc.returncode == 0, f"PitOpt preview failed ({proc.returncode}): {proc.stderr or proc.stdout}"
    return json.loads(proc.stdout)

ROOT = next(p for p in Path(__file__).resolve().parents if (p / "build/build.mjs").exists())
DIST = Path(os.environ.get("OREBIT_TEST_DIST", ROOT / "dist"))
passed = 0

HOLES = [(x, y) for x in range(0, 100, 20) for y in range(0, 100, 20)]


def check(condition, message):
    global passed
    assert condition, message
    passed += 1
    print("PASS:", message, flush=True)


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def composites(column, scale, extra="", extra_value="", head=""):
    rows = [f"hole_id,from_m,to_m,midx,midy,midz,{column}{extra}"]
    for i, (x, y) in enumerate(HOLES):
        rows.append(f"H{i:02},0,2,{x},{y},-1,{scale * (1 + (x + 2 * y) / 200):.4f}{extra_value}")
    return head + "\n".join(rows) + "\n"


def upload(page, path, column):
    page.evaluate("showTab(2)")
    page.locator("#fileInput").set_input_files(str(path))
    page.wait_for_function(
        "([c,n]) => DATA.name===n && DATA.columns.includes(c) && setupState.element===c", arg=[column, path.name]
    )


def generate(page, density=None):
    page.evaluate("showTab(5)")
    for key, value in (("bmX", "20"), ("bmY", "20"), ("bmZ", "2")):
        page.locator("#" + key).fill(value)
    if density is not None:
        page.locator("#bmDens").fill(str(density))
        page.locator("#bmDens").dispatch_event("change")
    page.locator("#bmGenBtn").click()
    page.wait_for_function("() => blockState.blocks?.length>0")


def set_unit(page, unit):
    page.evaluate("showTab(3)")
    page.locator("#setupGradeUnit").select_option(unit)


def estimate(page):
    page.evaluate("variogramState.model={type:'spherical',nugget:.1,sill:1,range:80}")
    page.evaluate("showTab(6)")
    page.evaluate("runEstimation()")
    page.wait_for_function("() => estimState.done && !estimState._running")


def download(page, script, folder, name):
    with page.expect_download(timeout=60000) as pending:
        page.evaluate(script)
    target = folder / name
    pending.value.save_as(str(target))
    text = target.read_text(encoding="utf-8-sig")
    head = [line for line in text.splitlines() if line.startswith("#")]
    rows = list(csv.DictReader(io.StringIO("\n".join(ln for ln in text.splitlines() if ln and not ln.startswith("#")))))
    return head, rows


def exports(page, folder, tag):
    audit = download(page, "exportBlockCSV('audit')", folder, tag + "-audit.csv")
    page.evaluate("showTab(1)")
    snapshot = download(page, "() => { exportResultSnapshotCSV(); }", folder, tag + "-snapshot.csv")
    version = page.evaluate("window.OREBIT_VERSION")
    for head, _ in (audit, snapshot):
        assert any(line.startswith(f"# Generated by Orebit GeoSuite {version} ") for line in head), head
    return audit, snapshot


def summary(head):
    line = next(ln for ln in head if ln.startswith("# snapshot_summary:"))
    return json.loads(line.split(":", 1)[1])


def tin_metal(rows):
    """Contained cassiterite in tonnes: volume x kg/m3 / 1000, without any density."""
    return sum(
        float(r["DX"]) * float(r["DY"]) * float(r["DZ"]) * float(r["OK_GRADE"]) / 1000 for r in rows if r["OK_GRADE"]
    )


def parse_csv_text(text):
    lines = text.splitlines()
    head = [line for line in lines if line.startswith("#")]
    meta = {}
    for line in head:
        body = line.lstrip("# ").strip()
        if ":" in body:
            k, v = body.split(":", 1)
            meta.setdefault(k.strip(), v.strip())
    body_text = "\n".join(ln for ln in lines if ln and not ln.startswith("#"))
    reader = csv.DictReader(io.StringIO(body_text))
    return head, meta, list(reader.fieldnames or []), list(reader)


def _strip_timestamp(head):
    return [ln for ln in head if not ln.startswith("# Generated by Orebit GeoSuite ")]


def test_pitopt_audit_transfer(page, folder, tin, nickel):
    """WP-150 (PITUI-01): Prepare for PitOpt exports the same audit rows with v1 metadata."""
    # Fresh tin dataset at estimate revision 7.
    upload(page, tin, "sn_kgm3")
    generate(page)
    page.evaluate("() => { resourceResultRevision = 6; }")
    estimate(page)
    # Tab 12 report requires classification labels (Tab 9) before rendering exports.
    page.evaluate("() => { showTab(9); runClassification(); }")
    page.wait_for_function("() => !!(classState && classState.labels)")
    page.evaluate("""() => {
        if (typeof AutoSave !== 'undefined') AutoSave._projectName = 'Timah\\nUji';
        const s = JSON.parse(localStorage.getItem('orebit.project.rev.v1') || '{}');
        s.Assay = { rev: 5, hash: 'a:1', ts: Date.now() };
        s.consumed = { Resource: { from: 'Assay', rev: 5 } };
        localStorage.setItem('orebit.project.rev.v1', JSON.stringify(s));
    }""")
    rev = page.evaluate("() => resourceAcceptedSnapshot()?.revision")
    check(rev == 7, f"Tin accepted snapshot revision is 7 (got {rev})")

    # Normal audit CSV on the same snapshot.
    audit_head, audit_rows = download(page, "exportBlockCSV('audit')", folder, "wp150-tin-audit.csv")
    _, _, audit_cols, audit_parsed = parse_csv_text((folder / "wp150-tin-audit.csv").read_text(encoding="utf-8-sig"))

    # Open Report tab (Tab 12) where exports live and click Prepare for PitOpt.
    page.evaluate("showTab(12)")
    btn = page.locator("[data-pitopt-prepare]")
    check(btn.count() == 1 and btn.is_enabled(), "Prepare for PitOpt button is present and enabled on valid revision 7")
    btn.click()
    dialog = page.locator("#pitoptTransferModal [role='dialog']")
    dialog.wait_for(state="visible", timeout=10000)

    # Cancel via button leaves Resource unchanged and triggers zero downloads.
    cancelled_downloads = []
    def _on_cancel_dl(dl):
        cancelled_downloads.append(dl)
    page.on("download", _on_cancel_dl)
    page.locator("#pitoptTransferCancel").click()
    dialog.wait_for(state="detached", timeout=10000)
    check(len(cancelled_downloads) == 0, "Cancelling Prepare for PitOpt triggers zero downloads")
    check(page.evaluate("() => resourceAcceptedSnapshot()?.revision") == 7, "Cancel leaves snapshot revision unchanged")

    # Open again and cancel via Escape.
    btn.click()
    dialog.wait_for(state="visible", timeout=10000)
    page.keyboard.press("Escape")
    dialog.wait_for(state="detached", timeout=10000)
    check(len(cancelled_downloads) == 0, "Escape closes Prepare for PitOpt dialog without download")
    page.remove_listener("download", _on_cancel_dl)

    # Open again, submit via Enter (keyboard) and capture download.
    btn.click()
    dialog.wait_for(state="visible", timeout=10000)
    with page.expect_download(timeout=60000) as pending:
        page.locator("#pitoptTransferSave").focus()
        page.keyboard.press("Enter")
    transfer_path = folder / "wp150-tin-transfer.csv"
    pending.value.save_as(str(transfer_path))
    t_head, meta, t_cols, rows_transfer = parse_csv_text(transfer_path.read_text(encoding="utf-8-sig"))
    rows_audit = audit_parsed

    check(t_cols == audit_cols, "Transfer CSV columns match normal audit CSV")
    check(rows_transfer == rows_audit, "Transfer CSV rows match normal audit CSV")
    extra_keys = ("# PitOpt handoff:", "# Estimate revision:", "# Source revision:", "# Project name:", "# Grade column:", "# Domain:", "# Block scope:")
    shared_transfer = [ln for ln in _strip_timestamp(t_head) if not ln.startswith(extra_keys)]
    shared_audit = [ln for ln in _strip_timestamp(audit_head) if not ln.startswith(extra_keys)]
    check(shared_transfer == shared_audit, "Shared header lines match audit CSV apart from timestamp and handoff keys")
    check(meta["PitOpt handoff"] == "1", "Transfer header sets PitOpt handoff: 1")
    check(meta["Estimate revision"] == "7", "Transfer header sets Estimate revision: 7")
    check(meta.get("Source revision") == "5", "Transfer header sets Source revision: 5 from non-stale upstream")
    check(meta["Grade column"] == "OK", "Transfer header sets Grade column: OK")
    check(meta["Block scope"] == "full", "Transfer header sets Block scope: full")
    check(meta.get("Project name") == "Timah Uji", "Project name sanitized to single line")
    check("Domain" not in meta, "Unfiltered 'all' domain is not fabricated in Domain header")
    page.evaluate("() => { localStorage.removeItem('orebit.project.rev.v1'); }")
    check("In PitOpt, choose Import from GeoSuite and select this file" in dialog.inner_text(), "EN dialog shows PitOpt import guidance")
    check("Browser download started" in page.locator("#pitoptTransferStatus").inner_text(), "Web save shows honest browser download note")
    check(page.locator("[data-pitopt-copy-hint]").is_visible(), "Copy instructions button is visible after save")
    page.locator("#pitoptTransferCancel").click()
    dialog.wait_for(state="detached", timeout=10000)

    # Non-OK grade column (IDW) + save-cancel returning false from orebitSaveFile.
    btn.click()
    dialog.wait_for(state="visible", timeout=10000)
    page.locator("#pitoptGradeCol").select_option("IDW")
    page.evaluate("() => { window.__origOrebitSaveFile = orebitSaveFile; window.orebitSaveFile = async () => false; }")
    page.locator("#pitoptTransferSave").click()
    page.wait_for_function("() => document.querySelector('#pitoptTransferStatus')?.textContent.includes('Save cancelled')")
    check("Save cancelled" in page.locator("#pitoptTransferStatus").inner_text(), "Save cancel keeps user in Resource with honest notice")
    page.evaluate("() => { window.orebitSaveFile = window.__origOrebitSaveFile; delete window.__origOrebitSaveFile; }")
    with page.expect_download(timeout=60000) as pending:
        page.locator("#pitoptTransferSave").click()
    idw_path = folder / "wp150-tin-idw.csv"
    pending.value.save_as(str(idw_path))
    _, idw_meta, _, _ = parse_csv_text(idw_path.read_text(encoding="utf-8-sig"))
    check(idw_meta.get("Grade column") == "IDW", "Selected IDW grade column is written to handoff header")
    page.locator("#pitoptTransferCancel").click()
    dialog.wait_for(state="detached", timeout=10000)

    # PitOpt WP-42 preview reads the tin transfer CSV without column remapping.
    tin_prev = pitopt_preview_check(transfer_path)
    if tin_prev is not None:
        check(tin_prev["revision"] == "7" and tin_prev["source_revision"] == "5"
              and tin_prev["grade_col"] == "OK" and tin_prev["selection"]["block_scope"] == "full",
              "PitOpt preview reads tin revision, source_revision, grade_col and block_scope")
        check(tin_prev["blocks"] == len(rows_transfer), "PitOpt tin block count matches transfer CSV")
        check(tin_prev["density_known"] is False, "PitOpt tin preview keeps unknown density")

    # Nickel (%) with entered density also round-trips through PitOpt preview cleanly.
    upload(page, nickel, "ni_pct")
    generate(page, 1.5)
    page.evaluate("() => { resourceResultRevision = 6; }")
    estimate(page)
    page.evaluate("() => { showTab(9); runClassification(); }")
    page.wait_for_function("() => !!(classState && classState.labels)")
    page.evaluate("showTab(12)")
    btn.click()
    dialog.wait_for(state="visible", timeout=10000)
    with page.expect_download(timeout=60000) as pending:
        page.locator("#pitoptTransferSave").click()
    ni_path = folder / "wp150-ni-transfer.csv"
    pending.value.save_as(str(ni_path))
    ni_prev = pitopt_preview_check(ni_path)
    if ni_prev is not None:
        check(ni_prev["revision"] == "7" and ni_prev["grade_col"] == "OK" and ni_prev["selection"]["block_scope"] == "full",
              "PitOpt preview reads nickel revision, grade_col and block_scope")
        check(ni_prev["density_known"] is True
              and math.isclose(ni_prev["density_stats"]["min"], 1.5, rel_tol=1e-9)
              and math.isclose(ni_prev["density_stats"]["max"], 1.5, rel_tol=1e-9)
              and ni_prev["density_stats"]["present_blocks"] == ni_prev["blocks"],
              "PitOpt preview reads nickel density 1.5 across all blocks")
    page.locator("#pitoptTransferCancel").click()
    dialog.wait_for(state="detached", timeout=10000)

    # Responsive + ID/EN checks at 390px and 1440px.
    for lang, expected_btn, expected_hint in (
        ("en", "Prepare for PitOpt", "Import from GeoSuite"),
        ("id", "Siapkan untuk PitOpt", "Impor dari GeoSuite"),
    ):
        page.evaluate(f"applyLanguage('{lang}')")
        page.evaluate("showTab(12)")
        for width in (390, 1440):
            page.set_viewport_size({"width": width, "height": 900})
            check(expected_btn in btn.inner_text(), f"Button label localized for {lang} at {width}px")
            btn.click()
            dialog.wait_for(state="visible", timeout=10000)
            check(expected_hint in dialog.inner_text(), f"Dialog hint localized for {lang} at {width}px")
            overflow = page.evaluate("""() => {
                const d = document.querySelector('#pitoptTransferModal [role="dialog"]');
                if (!d) return true;
                const r = d.getBoundingClientRect();
                return r.left < -1 || r.right > window.innerWidth + 1 || d.scrollWidth > d.clientWidth + 2;
            }""")
            check(not overflow, f"Dialog fits cleanly with no horizontal overflow for {lang} at {width}px")
            page.keyboard.press("Escape")
            dialog.wait_for(state="detached", timeout=10000)
    page.evaluate("applyLanguage('en')")
    page.set_viewport_size({"width": 1400, "height": 1000})

    # Mid-dialog domain switch must block save and emit zero downloads.
    stale_downloads = 0
    def _count_dl(_dl):
        nonlocal stale_downloads
        stale_downloads += 1
    page.on("download", _count_dl)
    page.evaluate("showTab(12)")
    btn.click()
    dialog.wait_for(state="visible", timeout=10000)
    page.evaluate("() => { setupState.domain = 'SWITCHED_MID_DIALOG'; }")
    page.locator("#pitoptTransferSave").click()
    page.wait_for_timeout(200)
    check(stale_downloads == 0, "Mid-dialog domain switch blocks transfer download")
    check(page.locator("#pitoptTransferStatus").inner_text().strip() != "", "Mid-dialog change shows error inside dialog")
    page.keyboard.press("Escape")
    dialog.wait_for(state="detached", timeout=10000)

    # Stale accepted snapshot (no override allowed) must block Prepare for PitOpt.
    page.evaluate("() => { openPitOptTransferDialog(); }")
    page.wait_for_timeout(200)
    check(stale_downloads == 0 and dialog.count() == 0, "Stale snapshot blocks opening PitOpt transfer dialog")

    # Upstream OrebitRevision stale must also block with zero downloads.
    upload(page, tin, "sn_kgm3")
    generate(page)
    estimate(page)
    page.evaluate("""() => {
        const s = JSON.parse(localStorage.getItem('orebit.project.rev.v1') || '{}');
        s.Assay = { rev: 5, hash: 'a:1', ts: Date.now() };
        s.consumed = { Resource: { from: 'Assay', rev: 2 } };
        localStorage.setItem('orebit.project.rev.v1', JSON.stringify(s));
        openPitOptTransferDialog();
    }""")
    page.wait_for_timeout(200)
    check(stale_downloads == 0 and dialog.count() == 0, "Upstream stale revision blocks PitOpt transfer without override")
    page.evaluate("() => { localStorage.removeItem('orebit.project.rev.v1'); }")

    # No estimation result must block with zero downloads.
    page.evaluate("() => { window.__resourceResultSnapshot = null; estimState.done = false; openPitOptTransferDialog(); }")
    page.wait_for_timeout(200)
    check(stale_downloads == 0 and dialog.count() == 0, "No-result state blocks PitOpt transfer")
    page.remove_listener("download", _count_dl)


def main():
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(DIST)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    with tempfile.TemporaryDirectory(prefix="orebit-export-density-") as raw, sync_playwright() as pw:
        folder = Path(raw)
        tin = folder / "tin.csv"
        tin.write_text(composites("sn_kgm3", 0.8, ",BD_TM3", ",1.9"), encoding="utf-8")
        tin_next = folder / "tin-next.csv"
        tin_next.write_text(composites("sn_kgm3", 0.5), encoding="utf-8")
        nickel = folder / "nickel.csv"
        nickel.write_text(composites("ni_pct", 1.1, head="# orebit-schema=v1\n# crs=EPSG:32751\n"), encoding="utf-8")
        browser = pw.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        try:
            page = browser.new_page(accept_downloads=True, viewport={"width": 1400, "height": 1000})
            errors = []
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(f"http://127.0.0.1:{server.server_port}/Resource.html", wait_until="domcontentloaded")
            page.wait_for_function("() => typeof showTab==='function' && window.__i18nBooted===true")
            if page.locator(".lang-picker-overlay").count():
                page.locator('.lang-picker-overlay [data-pick="en"]').click()

            # 1. Tin, rock density unknown.
            upload(page, tin, "sn_kgm3")
            generate(page)
            estimate(page)
            check(
                page.evaluate("gradeUnitFor(setupState.element)") == "kg/m³" and page.evaluate("blockState.density") == 1,
                "Tin estimate keeps the internal volume weight of 1",
            )
            (a_head, a_rows), (s_head, s_rows) = exports(page, folder, "tin")
            check(a_rows and all(r["DENSITY"] == "" for r in a_rows), "Tin audit CSV leaves unknown rock density blank")
            check(s_rows and all(r["DENSITY"] == "" for r in s_rows), "Tin snapshot CSV leaves unknown rock density blank")
            check(summary(s_head)["uniformDensity"] is None, "Snapshot summary does not state the weight 1 as a density")
            check(
                all(r["SUPPORT_VOLUME_M3"] == "" for r in a_rows + s_rows),
                "Support volume is blank, not 0, when no solid support was calculated",
            )
            for name, head in (("audit", a_head), ("snapshot", s_head)):
                check(
                    "# Element: sn_kgm3" in head and "# Grade unit: kg/m³" in head,
                    f"Tin {name} header names the element and grade unit",
                )
                check(
                    any("rock density not known" in ln for ln in head), f"Tin {name} header explains the blank density"
                )
                check(
                    "# Coordinate system: not recorded" in head
                    and not any(ln.lower().startswith("# crs") for ln in head),
                    f"Tin {name} header does not invent a CRS",
                )
            metal = tin_metal(s_rows)
            check(
                metal > 0 and math.isclose(summary(s_head)["metalTonnes"], metal, rel_tol=1e-9),
                "Contained cassiterite equals volume x grade recomputed from the file",
            )
            parsed = page.evaluate(
                "(t) => OrebitScreeningReport.parseResourceSnapshotCSV(t).totals.metalTonnes",
                (folder / "tin-snapshot.csv").read_text(encoding="utf-8-sig"),
            )
            check(math.isclose(parsed, metal, rel_tol=1e-9), "GeoSuite reads its own blank-density file back unchanged")

            # 2. The same tin with a rock density entered by the user.
            set_unit(page, "%")
            generate(page, 1.8)
            set_unit(page, "kg/m³")
            generate(page)
            estimate(page)
            (a_head, a_rows), (s_head, s_rows) = exports(page, folder, "tin-entered")
            check(
                all(float(r["DENSITY"]) == 1.8 for r in a_rows) and all(float(r["DENSITY"]) == 1.8 for r in s_rows),
                "Rock density entered by the user reaches both CSV files",
            )
            check(summary(s_head)["uniformDensity"] == 1.8, "Snapshot summary states the entered rock density")
            check(
                page.evaluate("blockState.density") == 1 and math.isclose(tin_metal(s_rows), metal, rel_tol=1e-12)
                and math.isclose(summary(s_head)["metalTonnes"], metal, rel_tol=1e-12),
                "Entering a rock density does not change the contained cassiterite",
            )

            # 3. That density belongs to the first dataset only.
            upload(page, tin_next, "sn_kgm3")
            generate(page)
            estimate(page)
            (_, a_rows), (_, s_rows) = exports(page, folder, "tin-next")
            check(
                all(r["DENSITY"] == "" for r in a_rows + s_rows),
                "A new dataset does not inherit the previous dataset's rock density",
            )

            # 4. Mass grade: values as before, plus identity lines.
            upload(page, nickel, "ni_pct")
            generate(page, 1.5)
            estimate(page)
            (a_head, a_rows), (s_head, s_rows) = exports(page, folder, "nickel")
            check(
                all(float(r["DENSITY"]) == 1.5 for r in a_rows + s_rows) and summary(s_head)["uniformDensity"] == 1.5,
                "Nickel CSV keeps the density used for tonnage",
            )
            tonnes = sum(
                float(r["DX"]) * float(r["DY"]) * float(r["DZ"]) * float(r["DENSITY"]) for r in s_rows if r["OK_GRADE"]
            )
            check(
                math.isclose(tonnes / 1e6, summary(s_head)["quantity"], rel_tol=1e-9),
                "Nickel tonnage recomputed from the file equals the summary",
            )
            for name, head in (("audit", a_head), ("snapshot", s_head)):
                check(
                    "# Element: ni_pct" in head and "# Grade unit: %" in head and "# CRS: EPSG:32751" in head,
                    f"Nickel {name} header records element, unit and the declared CRS",
                )

            def density_line(head):
                return next(ln for ln in head if ln.startswith("# Block size:"))

            check("uniform 1.5 t/m³" in density_line(a_head) and "assumed" not in density_line(a_head),
                  "An entered density is not labelled as assumed")

            # 5. Every density header the upload panel promises must reach the tonnage.
            for i, header in enumerate(("density", "Density", "density_t_m3", "bd_tm3", "BD_TM3", "bulk_density", "density_comp")):
                path = folder / f"alias-{i}.csv"
                path.write_text(composites("au_gpt", 1.2, "," + header, ",1.6"), encoding="utf-8")
                upload(page, path, "au_gpt")
                info = page.evaluate("resourceDensityPreflightInfo()")
                check(info["kind"] == "column" and info["value"] == 1.6 and info["count"] == len(HOLES),
                      f"Uploaded {header} column is read as measured density")
            generate(page)
            estimate(page)
            (a_head, a_rows), _ = exports(page, folder, "alias")
            check(a_rows and all(float(r["DENSITY"]) == 1.6 for r in a_rows), "Measured density reaches every exported block")
            check("per-sample" in density_line(a_head) and "assumed" not in density_line(a_head),
                  "Header names the measured source")

            # An explicit density column wins; the alias next to it is left alone.
            both = folder / "both.csv"
            both.write_text(composites("au_gpt", 1.2, ",BD_TM3,density", ",1.9,1.6"), encoding="utf-8")
            upload(page, both, "au_gpt")
            check(page.evaluate("[resourceDensityPreflightInfo().value, DATA.columns.includes('BD_TM3')]") == [1.6, True],
                  "An existing density column is never replaced by an alias")

            # 6. SG is not a dry bulk density; the file must say the default was assumed.
            sg = folder / "sg.csv"
            sg.write_text(composites("au_gpt", 1.2, ",SG", ",1.6"), encoding="utf-8")
            upload(page, sg, "au_gpt")
            check(page.evaluate("resourceDensityPreflightInfo().kind") == "assumed", "SG is not used as density")
            page.evaluate("showTab(5)")
            generate(page)
            estimate(page)
            (a_head, _), _ = exports(page, folder, "assumed")
            check("(assumed default, not measured)" in density_line(a_head), "Header says the uniform density was assumed")

            # 7. One measured hole far from the rest: the other blocks fall back, and the file says so.
            sparse = folder / "sparse.csv"
            text = composites("au_gpt", 1.2, ",BD_TM3", ",").splitlines()
            sparse.write_text("\n".join([text[0], text[1] + "1.6"] + text[2:]) + "\n", encoding="utf-8")
            upload(page, sparse, "au_gpt")
            generate(page)
            page.evaluate("variogramState.model={type:'spherical',nugget:.1,sill:1,range:80}; showTab(6)")
            fallback = page.evaluate("blockState.densityAssigned.filter(v => !v).length")
            uniform = page.evaluate("blockState.density")
            dialog = page.get_by_role("dialog").filter(has_text=f"{fallback} of 25 blocks")
            page.evaluate("void runEstimation()")
            dialog.wait_for(timeout=5000)
            check(f"{uniform:g} t/m³" in dialog.inner_text(), "Confirmation states the fallback block count and density")
            dialog.get_by_role("button", name="Cancel").click()
            check(page.evaluate("!estimState.done && !estimState._running && !estimState._confirming"), "Cancel stops estimation")
            page.evaluate("void runEstimation()")
            dialog.get_by_role("button", name="Continue").click(timeout=5000)
            page.wait_for_function("() => estimState.done && !estimState._running")
            (a_head, a_rows), _ = exports(page, folder, "sparse")
            check(fallback > 0 and any(float(r["DENSITY"]) == uniform for r in a_rows), "Sparse density leaves fallback blocks")
            check(f"; {fallback} blocks without a nearby value use {uniform:g} t/m³" in density_line(a_head),
                  "Header counts the blocks that use the fallback density")

            # 8. The declared CRS reaches the block CSV, whichever tool wrote it and however the file was mapped.
            def crs_line():
                return next(ln for ln in page.evaluate("_blockModelIdentityNote()") if "CRS" in ln or "Coordinate" in ln)

            for i, (line, want) in enumerate((
                ("# crs: EPSG:32748", "# CRS: EPSG:32748"),
                ("# crs=EPSG:32751", "# CRS: EPSG:32751"),
                ("# crs: UTM 48S", "# CRS: UTM 48S"),
                ("# crs: not declared", "# Coordinate system: not recorded"),
                ("# notes: none", "# Coordinate system: not recorded"),
            )):
                path = folder / f"crs-{i}.csv"
                path.write_text(composites("au_gpt", 1.2, head=line + "\n"), encoding="utf-8")
                upload(page, path, "au_gpt")
                check(crs_line() == want, f"Header '{line}' gives '{want}'")

            importer = """([name, text, crs]) => OrebitCommands.run('data.importPath', {crs},
                {diskFiles: [new File([text], name)]})"""
            unmapped = composites("au_gpt", 1.2).replace("midx", "zz", 1)
            result = page.evaluate(importer, ["unmapped.csv", unmapped, "EPSG:32750"])
            check(result.get("data", {}).get("pendingMapping"), "The unmapped file waits for column mapping")
            check(crs_line() == "# Coordinate system: not recorded", "A waiting file does not change the active dataset's CRS")
            page.locator('.colmap-sel[data-target="midx"]').select_option("zz")
            page.locator("#colmapGrade").select_option("au_gpt")
            page.evaluate("applyColumnMapping()")
            page.wait_for_function("() => DATA.name==='unmapped.csv'")
            check(crs_line() == "# CRS: EPSG:32750", "The CRS given at import survives column mapping")

            assay = browser.new_page(accept_downloads=True, viewport={"width": 1400, "height": 1000})
            assay.on("pageerror", lambda e: errors.append(str(e)))
            assay.goto(f"http://127.0.0.1:{server.server_port}/Assay.html", wait_until="domcontentloaded")
            assay.wait_for_function("() => typeof showTab==='function' && window.__i18nBooted===true")
            result = assay.evaluate(importer, ["core.csv", composites("au_gpt", 1.2, head="# crs: EPSG:32748\n"), None])
            check(result["ok"] and result["data"]["crs"] == "EPSG:32748", "Assay reads the CRS that Core writes")
            result = assay.evaluate(importer, ["plain.csv", composites("au_gpt", 1.2), "EPSG:32749"])
            check(result["ok"] and result["data"]["crs"] == "EPSG:32749", "Assay keeps the CRS given at import")
            assay.evaluate("showTab(9)")
            head, _ = download(assay, "() => { exportMasterForEstimation({_allowStale:true}); }", folder, "master.csv")
            check("# crs=EPSG:32749" in head, "The Assay composite CSV states the CRS")
            upload(page, folder / "master.csv", "au_gpt")
            check(crs_line() == "# CRS: EPSG:32749", "Resource reads the CRS from the Assay composite CSV")
            test_pitopt_audit_transfer(page, folder, tin, nickel)
            check(not errors, "No page errors: " + "; ".join(errors))
        finally:
            browser.close()
            server.shutdown()
            server.server_close()
    print(f"RESOURCE EXPORT DENSITY: {passed} passed")


if __name__ == "__main__":
    main()
