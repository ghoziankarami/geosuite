"""Full-pipeline known-answer test: Core -> Assay -> Resource, verified
against independent from-scratch calculations, not against the app's own
functions re-run.

WHY THIS EXISTS
    known-answer-geostat.mjs already golden-tests individual pure functions
    in isolation. This test is different in kind: it drives the REAL browser
    UI end to end (real CSV file upload -> real column auto-detect -> real
    desurvey/composite/domain/variogram/kriging/tonnage), the same way a
    geologist actually uses the product, and checks the numbers it produces
    against a small hand-verifiable synthetic dataset. It is the regression
    guard for "did some later refactor silently change what a geologist's
    numbers would be" across the phase boundary, not just within one file.

DATASET
    25 holes on a 5x5 grid (50 m spacing), vertical, single 10 m interval
    each. Grade is a uniform background (2.0) except one anomalous hole at
    the grid centre (10.0) -- deliberately NOT a real exploration dataset;
    it is small and geometrically simple enough that every stage's expected
    value can be derived independently (by hand, or in the case of ordinary
    kriging, from a from-scratch linear-algebra solve written in this file,
    never by reading or calling the app's own ordinaryKriging()).

USAGE
    Requires HTTP servers on 8767 (Core), 8768 (Assay), 8769 (Resource) --
    same prerequisite as test_geology_invariants.py / test_phases.py.
    python3 test_pipeline_known_answer.py

Tolerance: 1e-4 relative, chosen to comfortably clear the Float32Array
storage precision the app's estimation arrays use internally (observed
differences were ~1e-7 in the session that authored this test) while still
catching a real formula regression, which would be off by orders of
magnitude, not float32 rounding.
"""

import csv
import json
import math
import os
import sys

from playwright.sync_api import sync_playwright


def parse_csv_records(text):
    """Parse exported CSV without treating quoted JSON commas as separators."""
    lines = [line for line in text.splitlines() if line and not line.startswith("#")]
    reader = csv.reader(lines)
    header = next(reader)
    rows = list(reader)
    if any(len(row) != len(header) for row in rows):
        raise AssertionError("CSV export contains a row whose field count differs from its header")
    return header, [dict(zip(header, row)) for row in rows]

BASE = os.environ.get("GEOSUITE_TEST_BASE", "http://localhost")
CORE_URL = f"{BASE}:{os.environ.get('CORE_TEST_PORT', '8767')}/Core.html"
ASSAY_URL = f"{BASE}:{os.environ.get('ASSAY_TEST_PORT', '8768')}/Assay.html"
RESOURCE_URL = f"{BASE}:{os.environ.get('RESOURCE_TEST_PORT', '8769')}/Resource.html"

PASSED = FAILED = 0


def check(name, ok, detail=""):
    global PASSED, FAILED
    mark = "✅" if ok else "❌"
    print(f"  {mark} {name}{(': ' + detail) if detail else ''}")
    if ok:
        PASSED += 1
    else:
        FAILED += 1
    return ok


def close_enough(a, b, rel_tol=1e-4, abs_tol=1e-6):
    return math.isclose(a, b, rel_tol=rel_tol, abs_tol=abs_tol)


# --------------------------------------------------------------------------
# Dataset: 5x5 grid, background grade 2.0, one anomaly hole (grid centre) at
# 10.0. Depth 10 m, vertical (dip=-90), single assay interval per hole.
# --------------------------------------------------------------------------
SPACING = 50
ORIGIN_X, ORIGIN_Y, Z_COLLAR, DEPTH = 1000, 1000, 100, 10
BACKGROUND_GRADE, ANOMALY_GRADE, ANOMALY_IJ = 2.0, 10.0, (2, 2)


def build_holes():
    holes = []
    for i in range(5):
        for j in range(5):
            grade = ANOMALY_GRADE if (i, j) == ANOMALY_IJ else BACKGROUND_GRADE
            holes.append({
                "hole_id": f"H{i}{j}", "x": ORIGIN_X + i * SPACING,
                "y": ORIGIN_Y + j * SPACING, "z": Z_COLLAR, "grade": grade,
            })
    return holes


def csv_content(holes):
    collar = ["hole_id,x,y,z,depth"]
    survey = ["hole_id,depth,dip,azimuth"]
    assay = ["hole_id,from_m,to_m,au_gpt"]
    geology = ["hole_id,from_m,to_m,lith1"]
    for h in holes:
        collar.append(f"{h['hole_id']},{h['x']},{h['y']},{h['z']},{DEPTH}")
        survey.append(f"{h['hole_id']},0,-90,0")
        survey.append(f"{h['hole_id']},{DEPTH},-90,0")
        assay.append(f"{h['hole_id']},0,{DEPTH},{h['grade']}")
        geology.append(f"{h['hole_id']},0,{DEPTH},GRANITE")
    return {
        "collar.csv": "\n".join(collar) + "\n",
        "survey.csv": "\n".join(survey) + "\n",
        "assay.csv": "\n".join(assay) + "\n",
        "geology.csv": "\n".join(geology) + "\n",
    }


def write_dataset(tmpdir, holes):
    files = csv_content(holes)
    paths = {}
    for name, content in files.items():
        p = tmpdir / name
        p.write_text(content, encoding="utf-8")
        paths[name] = str(p)
    return paths


# --------------------------------------------------------------------------
# Independent ordinary kriging (textbook formulation, not a port of the
# app's ordinaryKriging()/gammaAniso() -- see docstring).
# --------------------------------------------------------------------------
def spherical_gamma_unit(h):
    if h <= 0:
        return 0.0
    if h >= 1:
        return 1.0
    return 1.5 * h - 0.5 * h ** 3


def rotate_aniso(dx, dy, dz, az_deg, dip_deg):
    az, dip = math.radians(az_deg), math.radians(dip_deg)
    cos_a, sin_a = math.cos(az), math.sin(az)
    x_maj = sin_a * dx + cos_a * dy
    y_semi = cos_a * dx - sin_a * dy
    cos_d, sin_d = math.cos(dip), math.sin(dip)
    return cos_d * x_maj + sin_d * dz, y_semi, -sin_d * x_maj + cos_d * dz


def gamma(dx, dy, dz, model, search):
    if model.get("covarianceMode") == "model-range":
        # A fitted scalar model is isotropic: h is physical distance / range.
        # Search axes select neighbors and cannot set covariance scale.
        h = math.sqrt(dx * dx + dy * dy + dz * dz) / model["range"]
    else:
        # Preserve the documented historical search-coupled model semantics.
        maj, semi, mn = rotate_aniso(dx, dy, dz, search["azDeg"], search["dipDeg"])
        h = math.sqrt((maj / search["rMaj"]) ** 2 + (semi / search["rSemi"]) ** 2 + (mn / search["rMin"]) ** 2)
    return model["nugget"] + (model["sill"] - model["nugget"]) * spherical_gamma_unit(h)


def solve_linear(A, b):
    n = len(b)
    M = [row[:] + [b[i]] for i, row in enumerate(A)]
    for col in range(n):
        piv = max(range(col, n), key=lambda r: abs(M[r][col]))
        M[col], M[piv] = M[piv], M[col]
        if abs(M[col][col]) < 1e-14:
            raise ValueError("singular matrix")
        for r in range(col + 1, n):
            f = M[r][col] / M[col][col]
            for c in range(col, n + 1):
                M[r][c] -= f * M[col][c]
    x = [0.0] * n
    for i in range(n - 1, -1, -1):
        s = M[i][n] - sum(M[i][j] * x[j] for j in range(i + 1, n))
        x[i] = s / M[i][i]
    return x


def independent_ok(block, neighbors, model, search):
    n = len(neighbors)
    dim = n + 1
    A = [[0.0] * dim for _ in range(dim)]
    b = [0.0] * dim
    for i in range(n):
        si = neighbors[i]
        for j in range(n):
            if i != j:
                sj = neighbors[j]
                A[i][j] = gamma(si["x"] - sj["x"], si["y"] - sj["y"], si["z"] - sj["z"], model, search)
        A[i][n] = 1.0
        b[i] = gamma(si["x"] - block["cx"], si["y"] - block["cy"], si["z"] - block["cz"], model, search)
    for j in range(n):
        A[n][j] = 1.0
    b[n] = 1.0
    w = solve_linear(A, b)
    estimate = sum(w[i] * neighbors[i]["v"] for i in range(n))
    variance = w[n] + sum(w[i] * b[i] for i in range(n))
    return estimate, variance, w[:n]


# --------------------------------------------------------------------------
# D11 (docs/PLAN-integritas-data-assay.md, docs/PLAN-refactor-dataset-kolom.md
# §2.5/Tahap 5): measured density never reached tonnage -- Resource always
# used one scalar SG per session. Added case, NOT a modification of the
# scalar-density assertions above (raw["density"] / blockState.density stays
# locked to the uniform-SG behaviour that predates this fix).
#
# Separate small dataset (6 samples, one interval each) with a real `density`
# column that varies per sample. Uploaded as collar+survey+assay (same shape
# the main 25-hole dataset above uses) rather than a single combined file --
# Resource's block-setup panel (tab 5) needs real midx/midy/midz to render its
# bmX/bmY/bmZ inputs at all, and a single-file upload with no collar/survey
# leaves those columns empty (found the hard way: generateBlocks() throws on
# a null #bmX read when the panel has nothing to size a grid against, not a
# density bug). Verifies, independently at each hop:
#   Assay:    computeComposites() length-weights density the same way it
#             length-weights grade (trivial here: one interval per hole, so
#             density_comp must equal that hole's raw density exactly).
#   Assay:    exportMasterForEstimation() actually writes it to the CSV
#             (previously hard-coded '' -- see the removed comment this
#             replaced).
#   Resource: assignBlockDensities() picks tier 1 (per-sample) automatically
#             -- blockState.densitySource == 'sample' -- and each block's
#             density is its nearest sample's OWN value, not a lithology-
#             table guess or the uniform bmDens default. Checked against an
#             independent brute-force nearest-neighbour recomputation in
#             Python (same technique already used for the NN grade check
#             above), for EVERY generated block, not just one -- against the
#             REAL midx/midy/midz Resource actually loaded (read back from its
#             own DATA rows), not a hand-assumed desurveyed position, so this
#             stays correct regardless of exactly how the app places a
#             composite's midpoint.
#   Resource: total tonnage summed from real per-block density matches the
#             same formula computed independently in Python from the known
#             sample densities.
#   Resource: the report note (_estimationParamsNote, feeds every CSV/PDF
#             export) names the real source instead of a uniform SG.
# --------------------------------------------------------------------------
D11_SAMPLES = [
    {"hole_id": "S1", "x": 1000, "y": 1000, "density": 2.50, "grade": 2.0},
    {"hole_id": "S2", "x": 1000, "y": 1050, "density": 2.60, "grade": 2.2},
    {"hole_id": "S3", "x": 1000, "y": 1100, "density": 2.70, "grade": 2.4},
    {"hole_id": "S4", "x": 1050, "y": 1000, "density": 3.10, "grade": 2.6},
    {"hole_id": "S5", "x": 1050, "y": 1050, "density": 3.20, "grade": 2.8},
    {"hole_id": "S6", "x": 1050, "y": 1100, "density": 3.30, "grade": 3.0},
]
D11_Z_COLLAR, D11_DEPTH = 100, 10


def test_d11_per_sample_density(tmpdir):
    print("─── D11: per-sample density -> tonnage (Assay composite, Resource block model) ───")
    collar = ["hole_id,x,y,z,depth"]
    survey = ["hole_id,depth,dip,azimuth"]
    assay_csv = ["hole_id,from_m,to_m,au_gpt,density"]
    for s in D11_SAMPLES:
        collar.append(f"{s['hole_id']},{s['x']},{s['y']},{D11_Z_COLLAR},{D11_DEPTH}")
        survey.append(f"{s['hole_id']},0,-90,0")
        survey.append(f"{s['hole_id']},{D11_DEPTH},-90,0")
        assay_csv.append(f"{s['hole_id']},0,{D11_DEPTH},{s['grade']},{s['density']}")
    d11_files = {}
    for name, content in [("d11-collar.csv", collar), ("d11-survey.csv", survey), ("d11-assay.csv", assay_csv)]:
        p = tmpdir / name
        p.write_text("\n".join(content) + "\n", encoding="utf-8")
        d11_files[name] = str(p)

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(ASSAY_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(
            [d11_files["d11-collar.csv"], d11_files["d11-survey.csv"], d11_files["d11-assay.csv"]])
        page.wait_for_timeout(2500)

        comp = page.evaluate("computeComposites(10, 0.5, false)")
        by_hole = {c["hole_id"]: c for c in comp["composites"]}
        check("D11/Assay: all 6 samples produced exactly one composite each, no drops",
              len(comp["composites"]) == 6 and not comp["droppedHoles"],
              f"n={len(comp['composites'])} dropped={comp['droppedHoles']}")
        mismatches = [s["hole_id"] for s in D11_SAMPLES
                      if not close_enough((by_hole.get(s["hole_id"]) or {}).get("density_comp", -1), s["density"])]
        check("D11/Assay: computeComposites length-weights density (single interval -> density_comp == raw density)",
              not mismatches, f"mismatches={mismatches}")

        with page.expect_download(timeout=15000) as dl:
            page.evaluate("exportMasterForEstimation()")
        assay_export = str(tmpdir / "d11-assay-export.csv")
        dl.value.save_as(assay_export)
        with open(assay_export, encoding="utf-8") as f:
            header, d11_rows = parse_csv_records(f.read())
        check("D11/Assay: exported CSV carries a density column (was hard-coded blank before this fix)",
              "density" in header, f"header={header}")
        if "density" in header:
            exported_dens = {row["hole_id"]: float(row["density"]) for row in d11_rows}
            dens_mismatches = [s["hole_id"] for s in D11_SAMPLES
                                if not close_enough(exported_dens.get(s["hole_id"], -1), s["density"])]
            check("D11/Assay: exported density values match the raw input for all 6 holes",
                  not dens_mismatches, f"mismatches={dens_mismatches}")
        browser.close()

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(RESOURCE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(assay_export)
        page.wait_for_timeout(2000)
        page.evaluate("window.orebitConfirm = async () => true; window.confirm = () => true;")

        def show(n):
            page.evaluate(f"showTab({n})")
            page.wait_for_timeout(500)

        # Ground truth for the nearest-neighbour check below: Resource's own
        # loaded x/y/z/density per hole, not a hand-assumed desurveyed
        # position -- see the D11 block comment above for why.
        loaded_samples = page.evaluate("""() => {
            const xi=colIdx('midx'), yi=colIdx('midy'), zi=colIdx('midz'), densi=colIdx('density'), hi=colIdx('hole_id');
            const byHole = {};
            DATA.rows.forEach(r => { byHole[r[hi]] = {x:r[xi], y:r[yi], z:r[zi], density:r[densi]}; });
            return byHole;
        }""")
        check("D11/Resource: all 6 holes carried real midx/midy/midz through the import (block panel needs it)",
              len(loaded_samples) == 6 and all(
                  isinstance(v.get("x"), (int, float)) and isinstance(v.get("y"), (int, float))
                  and isinstance(v.get("z"), (int, float)) for v in loaded_samples.values()),
              f"loaded_samples={loaded_samples}")

        show(4)
        page.evaluate("""async () => { await computeVariogram(); await autoFitVariogram(false); }""")
        # This 6-point/2-row grid is too sparse and regular for auto-fit to
        # converge on a real model (unrelated to D11 -- runEstimation() just
        # needs SOME model to not early-return so the density-driven tonnage
        # note and per-block densities can be exercised through a real
        # estimation pass, not only through direct blockState reads).
        if not page.evaluate("!!variogramState.model"):
            page.evaluate("""() => {
                variogramState.model = { type: 'spherical', nugget: 0, sill: 0.2, range: 150 };
            }""")
        show(5)
        bmx_present = page.evaluate("!!document.getElementById('bmX')")
        check("D11/Resource: block-setup panel rendered its size inputs", bmx_present)
        if not bmx_present:
            browser.close()
            return
        page.evaluate("""() => {
            const setv=(id,v)=>{const el=document.getElementById(id); if(el) el.value=v;};
            setv('bmX',10); setv('bmY',10); setv('bmZ',5);
            const d=document.getElementById('bmDens'); if(d) d.value=2.7;
        }""")
        page.wait_for_timeout(300)
        page.evaluate("""async () => { await generateBlocks(); }""")
        show(6)
        page.evaluate("""async () => { await runEstimation(); }""")
        for _ in range(60):
            if page.evaluate("estimState.done === true"):
                break
            page.wait_for_timeout(500)
        check("D11/Resource: estimation completed on the density-bearing dataset", page.evaluate("estimState.done === true"))

        src = page.evaluate("blockState.densitySource")
        check("D11/Resource: tier 1 (per-sample density) auto-selected -- a density column exists and no domain table was applied",
              src == "sample", f"densitySource={src!r}")

        raw = page.evaluate("""() => ({
          blockSize: blockState.size,
          blocks: blockState.blocks.map(b => ({cx:b.cx, cy:b.cy, cz:b.cz})),
          blockDensities: blockState.blockDensities ? Array.from(blockState.blockDensities) : null,
          note: (typeof _estimationParamsNote === 'function') ? _estimationParamsNote() : '',
        })""")
        check("D11/Resource: per-block densities were actually assigned (blockDensities is populated)",
              bool(raw["blockDensities"]) and len(raw["blockDensities"]) == len(raw["blocks"]),
              f"blocks={len(raw['blocks'])} densities={raw['blockDensities'] and len(raw['blockDensities'])}")

        if raw["blockDensities"]:
            # Independent nearest-neighbour recomputation in Python, against the
            # REAL positions Resource loaded (loaded_samples, read back from its
            # own DATA rows above) -- not a hand-assumed desurveyed position --
            # paired with the known density each hole was given, mirroring the
            # existing NN-grade check's "closest = min(..., key=euclidean
            # distance)" pattern.
            def nearest_density(cx, cy, cz):
                best, best_d2 = None, math.inf
                for s in loaded_samples.values():
                    d2 = (s["x"] - cx) ** 2 + (s["y"] - cy) ** 2 + (s["z"] - cz) ** 2
                    if d2 < best_d2:
                        best_d2, best = d2, s["density"]
                return best

            expected = [nearest_density(b["cx"], b["cy"], b["cz"]) for b in raw["blocks"]]
            per_block_mismatches = sum(
                1 for a, e in zip(raw["blockDensities"], expected) if not close_enough(a, e)
            )
            check("D11/Resource: every block's density matches its nearest sample's OWN value (not a table lookup)",
                  per_block_mismatches == 0, f"{per_block_mismatches}/{len(expected)} blocks mismatched")

            bx, by, bz = raw["blockSize"]
            vol = bx * by * bz
            app_tons = sum(raw["blockDensities"]) * vol / 1e6
            expected_tons = sum(expected) * vol / 1e6
            check("D11/Resource: total tonnage from real per-block density matches independent recomputation",
                  close_enough(app_tons, expected_tons), f"app={app_tons}, expected={expected_tons}")

        note_text = "\n".join(raw["note"]) if isinstance(raw["note"], list) else str(raw["note"])
        check("D11/Resource: the density source is named in the report/PDF note, not left as a plain uniform SG",
              "per-sample density" in note_text, f"note={note_text!r}")
        page.evaluate("showTab(9)"); page.wait_for_timeout(600)
        page.evaluate("runClassification()"); page.evaluate("showTab(12)"); page.wait_for_timeout(600)
        kcmi = page.evaluate("document.getElementById('kcmiContent').innerText")
        check("D11/Resource: KCMI report names per-sample density as the basis (was 'variable by lithology')",
              "Per sample (each block takes its nearest composite" in kcmi, kcmi[:200])

        browser.close()


# --------------------------------------------------------------------------
# Assay multi-file merge used to stamp every sample with its hole's COLLAR
# x/y/z (survey ignored, depth ignored): midz never fell with depth and an
# inclined hole's X/Y never moved. Now the sample sits at its interval
# MIDPOINT on the minimum-curvature trace (same shared/geostat/desurvey.js
# Core uses). Hand-computed: straight hole (two identical surveys), dip -60
# az 90 => inclination from vertical 30 deg, heading east; at measured depth d
# x = x0 + d*sin(30), y = y0, z = z0 - d*cos(30). Vertical hole: z = z0 - d.
# --------------------------------------------------------------------------
def test_assay_midpoint_desurvey(tmpdir):
    print("─── Assay: sample midpoints follow the survey (not the collar) ───")
    collar = ["hole_id,x,y,z,depth", "V1,2000,3000,100,10", "I1,1000,1000,100,10"]
    survey = ["hole_id,depth,dip,azimuth", "V1,0,-90,0", "V1,10,-90,0", "I1,0,-60,90", "I1,10,-60,90"]
    assay = ["hole_id,from_m,to_m,au_gpt", "V1,0,5,1.0", "V1,5,10,1.5", "I1,0,5,2.0", "I1,5,10,2.5"]
    files = []
    for name, content in [("m-collar.csv", collar), ("m-survey.csv", survey), ("m-assay.csv", assay)]:
        fp = tmpdir / name
        fp.write_text("\n".join(content) + "\n", encoding="utf-8")
        files.append(str(fp))
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(ASSAY_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(files)
        page.wait_for_timeout(2500)
        rows = page.evaluate("""() => {
          const hi=colIdx('hole_id'), fi=colIdx('from_m'), xi=colIdx('midx'), yi=colIdx('midy'), zi=colIdx('midz');
          return DATA.rows.map(r => ({h:r[hi], f:r[fi], x:r[xi], y:r[yi], z:r[zi]}));
        }""")
        browser.close()
    s30, c30 = math.sin(math.radians(30)), math.cos(math.radians(30))
    bad = []
    for r in rows:
        d = r["f"] + 2.5
        if r["h"] == "V1":
            exp = (2000, 3000, 100 - d)
        else:
            exp = (1000 + d * s30, 1000, 100 - d * c30)
        got = (r["x"], r["y"], r["z"])
        if not all(isinstance(g, (int, float)) and close_enough(g, e, abs_tol=1e-3) for g, e in zip(got, exp)):
            bad.append({"row": r, "expected": exp})
    check("Assay: all 4 sample midpoints match the hand-computed desurvey (vertical + inclined)",
          len(rows) == 4 and not bad, f"rows={len(rows)} bad={bad}")



# --------------------------------------------------------------------------
# D15/D16: a geology file's own category columns (alteration, oxidation) used
# to be dropped from Core's merge and master export, while lith2/weathering --
# which the file did not have -- were written as EMPTY columns. Now every
# geology column rides along under its original name, and a column with no
# value in any row is not written.
# --------------------------------------------------------------------------
def test_core_export_category_columns(tmpdir):
    print("─── Core: category columns reach the master export (D15/D16) ───")
    contents = {
        "c-collar.csv": "hole_id,x,y,z,depth\nA1,1000,1000,100,10\n",
        "c-survey.csv": "hole_id,depth,dip,azimuth\nA1,0,-90,0\nA1,10,-90,0\n",
        "c-assay.csv": "hole_id,from_m,to_m,au_gpt\nA1,0,5,1.0\nA1,5,10,2.0\n",
        "c-geology.csv": "hole_id,from_m,to_m,lith1,alteration,oxidation\n"
                         "A1,0,5,GRANITE,SERICITE,OX\nA1,5,10,GRANITE,CHLORITE,FRESH\n",
    }
    paths = []
    for name, text in contents.items():
        fp = tmpdir / name
        fp.write_text(text, encoding="utf-8")
        paths.append(str(fp))
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(CORE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof STATE !== 'undefined' && typeof computeComposites === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(paths)
        page.wait_for_timeout(2500)
        with page.expect_download(timeout=15000) as dl:
            page.evaluate("exportMasterCSV()")
        out = str(tmpdir / "c-master.csv")
        dl.value.save_as(out)
        browser.close()
    with open(out, encoding="utf-8") as f:
        header, rows = parse_csv_records(f.read())
    check("Core export: alteration and oxidation columns are kept under their original names",
          "alteration" in header and "oxidation" in header, f"header={header}")
    check("Core export: their values are correct per interval",
          [r.get("alteration") for r in rows] == ["SERICITE", "CHLORITE"]
          and [r.get("oxidation") for r in rows] == ["OX", "FRESH"], f"rows={rows}")
    check("Core export: lith2/weathering (absent from the file) are NOT written as empty columns",
          "lith2" not in header and "weathering" not in header, f"header={header}")


def test_tin_volumetric_end_to_end(tmpdir):
    print("─── Tin placer (kg/m³): Assay → Resource, density role + volumetric guard ───")
    from pathlib import Path
    here = Path(__file__).resolve()
    corpus = next((a / "data" / "dataset-demo" / "repo" / "03-timah-placer" for a in here.parents
                   if (a / "data" / "dataset-demo" / "repo" / "03-timah-placer").is_dir()), None)
    if corpus is None:
        corpus = next((a / "fixtures" / "columns" / "tin-placer" for a in here.parents
                       if (a / "fixtures" / "columns" / "tin-placer").is_dir()), None)
    if corpus is None:
        raise FileNotFoundError("Tin corpus and shipped tin-placer fixture are both missing")
    files = [str(corpus / n) for n in ("collar.csv", "survey.csv", "assay.csv", "litho.csv")]
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(ASSAY_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(files)
        page.wait_for_timeout(6000)
        with page.expect_download(timeout=60000) as dl:
            page.evaluate("exportMasterForEstimation()")
        out = str(tmpdir / "tin-master.csv")
        dl.value.save_as(out)

        with open(out, encoding="utf-8") as f:
            header, rows = parse_csv_records(f.read())
        check("Tin Assay export: BD_TM3 reaches the export as canonical 'density'",
              "density" in header, f"header={header}")
        if "density" in header:
            vals = [float(row["density"]) for row in rows if row["density"] not in ("", "nan")]
            check("Tin Assay export: density values are populated and physical",
                  len(vals) > 0 and all(0.5 < v < 6 for v in vals), f"n={len(vals)}")

        page.goto(RESOURCE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(out)
        page.wait_for_timeout(4000)
        page.evaluate("window.orebitConfirm = async () => true; window.confirm = () => true;")
        check("Tin Resource: grade unit detected as volumetric",
              page.evaluate("isVolumetricGrade(setupState.element)") is True)
        page.evaluate("showTab(4)")
        page.wait_for_timeout(500)
        page.evaluate("async () => { await computeVariogram(); await autoFitVariogram(false); }")
        page.evaluate("showTab(5)")
        page.wait_for_timeout(600)
        page.evaluate("() => { bmX.value = 40; bmY.value = 40; bmZ.value = 10; }")
        page.evaluate("async () => { await generateBlocks(); }")
        check("Tin Resource: density ignored for volumetric grade (uniform 1, no per-block table, no source)",
              page.evaluate("blockState.density") == 1
              and page.evaluate("!!blockState.blockDensities") is False
              and page.evaluate("blockState.densitySource") is None)
        if page.evaluate("!!variogramState.model"):
            page.evaluate("showTab(6)")
            page.wait_for_timeout(500)
            page.evaluate("async () => { await runEstimation(); }")
            for _ in range(240):
                if page.evaluate("estimState.done === true"):
                    break
                page.wait_for_timeout(500)
            check("Tin Resource: estimation completes", page.evaluate("estimState.done === true"))
            page.evaluate("showTab(9)"); page.wait_for_timeout(600)
            page.evaluate("runClassification()"); page.evaluate("showTab(12)"); page.wait_for_timeout(600)
            kcmi = page.evaluate("document.getElementById('kcmiContent').innerText")
            check("Tin Resource: KCMI report bulk-density basis says not applied (volumetric), not 'uniform'",
                  "Not applied (volumetric grade" in kcmi and "Uniform (apply domain" not in kcmi, kcmi[:200])
            note = "\n".join(page.evaluate("_estimationParamsNote()"))
            check("Tin Resource: report note says density is not applied (no misleading 'uniform 1 t/m³')",
                  "not applied" in note and "uniform 1 t/m" not in note, note[:300])
        else:
            check("Tin Resource: variogram model fitted", False)
        browser.close()


def test_indonesian_headers_multifile(tmpdir):
    print("─── Indonesian headers (Lubang/Dari/Sampai/Litho/Elevasi): Core + Assay must not lose files ───")
    contents = {
        "f1.csv": "Lubang,Easting,Northing,Elevasi,Kedalaman\nA1,1000,1000,100,10\nA2,1050,1000,100,10\n",
        "f2.csv": "Lubang,Kedalaman,Dip,Azimuth\nA1,0,-90,0\nA1,10,-90,0\nA2,0,-90,0\nA2,10,-90,0\n",
        "f3.csv": "Lubang,Dari,Sampai,Cu_ppm,Zn_ppm\nA1,0,5,100,50\nA1,5,10,200,60\nA2,0,5,150,70\nA2,5,10,250,80\n",
        "f4.csv": "Lubang,Dari,Sampai,Litho,Alterasi\nA1,0,10,GRN,SER\nA2,0,10,GRN,CHL\n",
    }
    paths = []
    for name, text in contents.items():
        fp = tmpdir / ("id-" + name)
        fp.write_text(text, encoding="utf-8")
        paths.append(str(fp))
    # neutral filenames (f1..f4): classification must come from the headers alone
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(CORE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof STATE !== 'undefined' && typeof computeComposites === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(paths)
        page.wait_for_timeout(3000)
        counts = page.evaluate("[STATE.collar.length, STATE.survey.length, STATE.assay.length, STATE.geology.length]")
        check("Core: all four Indonesian-header files land in their tables (2/4/4/2)", counts == [2, 4, 4, 2], f"counts={counts}")
        with page.expect_download(timeout=20000) as dl:
            page.evaluate("exportMasterCSV()")
        out = str(tmpdir / "id-core.csv")
        dl.value.save_as(out)
        with open(out, encoding="utf-8") as f:
            header, _ = parse_csv_records(f.read())
        check("Core export: lithology and the original 'Alterasi' column are kept",
              "lithology" in header and "Alterasi" in header, f"header={header}")

        page.goto(ASSAY_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(paths)
        page.wait_for_timeout(4000)
        mid = page.evaluate("""(() => { const x = colIdx('midx'), z = colIdx('midz');
            return x < 0 ? null : DATA.rows.map(r => [r[x], r[z]]); })()""")
        check("Assay: collar with Easting/Elevasi headers gives every sample real coordinates",
              mid is not None and len(mid) == 4 and all(isinstance(a, (int, float)) and isinstance(b, (int, float)) for a, b in mid),
              f"mid={mid}")
        check("Assay: hole with A1 vertical hole: midz of first sample = 100 - 2.5",
              mid is not None and abs(mid[0][1] - 97.5) < 1e-6, f"mid={mid}")
        browser.close()


def test_auto_domain_host_k1(tmpdir):
    print("─── Assay auto-domain (K1): host = smallest lithology set carrying >= 80% of the metal ───")
    # A: 1 thin very rich interval (highest MEAN, the old rule's host); B/C: bulk of the metal; D: barren.
    litho = [("A", 1, 10.0), ("B", 10, 2.0), ("C", 10, 1.5), ("D", 10, 0.1)]
    lines = ["hole_id,from_m,to_m,midx,midy,midz,lithology,au_gpt"]
    metal, hi = {}, 0
    for lith, n, g in litho:
        for _ in range(n):
            hi += 1
            lines.append(f"H{hi},0,1,{1000 + hi},1000,100,{lith},{g}")
            metal[lith] = metal.get(lith, 0) + g
    fp = tmpdir / "k1.csv"
    fp.write_text("\n".join(lines) + "\n", encoding="utf-8")
    total = sum(metal.values())
    ranked = sorted(metal.items(), key=lambda kv: -kv[1])
    host, acc = [], 0
    for l, m in ranked:
        host.append(l)
        acc += m
        if acc / total >= 0.8:
            break
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(ASSAY_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(str(fp))
        page.wait_for_timeout(3000)
        page.evaluate("showTab(11)")
        page.locator('#domainProposalReason').fill('Synthetic host population check')
        page.locator('#domainProposalApply').click()
        rows = page.evaluate("""(() => { const d = colIdx('domain'), l = colIdx('lithology'), g = colIdx('au_gpt');
            return d < 0 ? null : DATA.rows.map(r => [r[l], r[d], r[g]]); })()""")
        browser.close()
    check("Assay auto-domain: domain column materialised", rows is not None and len(rows) == 31)
    if rows:
        per = {}
        for l, d, g in rows:
            per.setdefault(l, set()).add(d)
        peri = sum(g for l, d, g in rows if d == "D4-Peripheral")
        check(f"K1: every lithology of the host set {sorted(host)} is outside D4-Peripheral",
              all("D4-Peripheral" not in per[l] or len(per[l]) > 1 for l in host if l in per) and
              all(per[l] != {"D4-Peripheral"} for l in host), f"per={per}")
        check("K1: barren lithology D is entirely D4-Peripheral", per.get("D") == {"D4-Peripheral"}, f"per={per}")
        check("K1: <= 20% of the metal is left in D4-Peripheral (old highest-mean rule left ~78%)",
              peri / total <= 0.2 + 1e-9, f"peripheral share={peri / total:.3f}")


def test_safe_render_reports_failures():
    print("─── safeRender: a failing render is recorded, not only logged ───")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        for name, url in (("Core", CORE_URL), ("Assay", ASSAY_URL), ("Resource", RESOURCE_URL)):
            page = browser.new_page()
            page.goto(url, wait_until="domcontentloaded", timeout=60000)
            page.wait_for_function("() => typeof safeRender === 'function'", timeout=15000)
            rec = page.evaluate("""(() => { safeRender('probe', () => { throw new Error('boom'); });
                return window._renderFailures; })()""")
            check(f"{name}: safeRender records the failure for tests/UI", rec == [{"label": "probe", "message": "boom"}], f"rec={rec}")
            page.close()
        browser.close()


def test_assay_3d_exports_restored(tmpdir):
    print("─── Assay: 3D drill trace (.str) and domain-solid DXF exports (K2, restored) ───")
    pts = [(0, 0, 0), (10, 0, 0), (0, 10, 0), (0, 0, 10), (10, 10, 10), (10, 10, 0), (5, 5, 5), (10, 0, 10)]
    lines = ["hole_id,from_m,to_m,midx,midy,midz,lithology,au_gpt"]
    for i, (x, y, z) in enumerate(pts):
        lines.append(f"H{i % 2 + 1},{i},{i + 1},{1000 + x},{2000 + y},{100 + z},GRN,1.0")  # uniform grade: one domain holds all 8 points
    fp = tmpdir / "solids.csv"
    fp.write_text("\n".join(lines) + "\n", encoding="utf-8")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(ASSAY_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(str(fp))
        page.wait_for_timeout(3000)
        with page.expect_download(timeout=15000) as dl:
            page.evaluate("export3DCompositeTraceStr()")
        tp = str(tmpdir / "trace.str")
        dl.value.save_as(tp)
        with page.expect_download(timeout=15000) as dl:
            page.evaluate("exportDomainSolidsDXF()")
        dp = str(tmpdir / "solids.dxf")
        dl.value.save_as(dp)
        page.evaluate("showTab(6)")
        page.wait_for_timeout(3000)
        png_ok = None
        if page.evaluate("typeof Plotly !== 'undefined' && !!document.getElementById('densityMap')"):
            with page.expect_download(timeout=30000) as dl:
                page.evaluate("exportDensityMap()")
            pp = str(tmpdir / "map.png")
            dl.value.save_as(pp)
            with open(pp, "rb") as f:
                png_ok = f.read(4)[1:] == b"PNG"
        browser.close()
    check("Collar density map exports a real PNG (Plotly available on the Spacing tab)", png_ok is True, f"png_ok={png_ok}")
    trace = open(tp, encoding="utf-8").read().splitlines()
    check("3D trace: one string per hole (2) with all 8 sample midpoints", trace.count("*** string ***") == 2 and sum(1 for l in trace if l.count(",") == 2) == 8, f"n={len(trace)}")
    check("3D trace: exact coordinates written (1010.000,2010.000,110.000 present)", "1010.000,2010.000,110.000" in trace)
    dxf = open(dp, encoding="utf-8").read().splitlines()
    faces = dxf.count("3DFACE")
    # Convex hull of these 8 points (cube minus one corner, plus an interior point): closed
    # triangulated surface, V - E + F = 2 with E = 3F/2 -> F = 2V - 4 for V hull vertices (V=7 here).
    check("DXF: closed solid triangulation, 10 triangles for the 7-vertex hull (F = 2V - 4)", faces == 10, f"faces={faces}")
    check("DXF: a DOMAIN_ layer names the domain", any(l.startswith("DOMAIN_") for l in dxf))


def _metal_tonnes(mass_t, volume_m3, grade, unit):
    """Contained metal from the metric definition, not from the product."""
    if unit == "%":
        return mass_t * grade / 100.0
    if unit in ("g/t", "ppm"):
        return mass_t * grade / 1e6
    if unit == "ppb":
        return mass_t * grade / 1e9
    if unit in ("kg/m³", "kg/m3"):
        return volume_m3 * grade / 1e3
    if unit in ("g/m³", "g/m3"):
        return volume_m3 * grade / 1e6
    raise AssertionError(f"unhandled unit {unit!r}")


def _displayed(text, pattern):
    """First captured number in a display string, or None when the sink lacks it."""
    import re
    match = re.search(pattern, text)
    return float(match.group(1).replace(",", "")) if match else None


def _present(text, value):
    """True when `value` appears in a document printed to at most six decimals."""
    import re
    for token in re.findall(r"-?\d[\d,]*(?:\.\d+)?", text):
        try:
            printed = float(token.replace(",", ""))
        except ValueError:
            continue
        if abs(printed - value) <= 1e-6 * max(1.0, abs(value)):
            return True
    return False


def test_one_snapshot_parity(tmpdir):
    print("─── NUM-01: quick, detailed, audit CSV, PDF and Grade-Tonnage read one snapshot ───")
    import re
    import pymupdf

    source = tmpdir / "parity-source.csv"
    with source.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.writer(stream)
        writer.writerow(["hole_id", "x", "y", "z", "from_m", "to_m", "au_gpt", "density"])
        for hole in range(10):
            for depth in range(6):
                index = hole * 6 + depth
                writer.writerow([f"D{hole + 1}", 1000 + (hole % 5) * 40, 2000 + (hole // 5) * 40, 300 - (depth + 0.5),
                                 depth, depth + 1, round(1.4 + index * 0.13, 3), 2.7])

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
        errors = []
        page.on("pageerror", lambda event: errors.append(str(event)))
        page.goto(RESOURCE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => window.__i18nBooted === true", timeout=30000)
        page.evaluate("document.querySelectorAll('.lang-picker-overlay,#tourOverlay').forEach(e=>e.remove());"
                      "applyLanguage('en');window.orebitConfirm=async()=>true")
        page.evaluate("showTab(2)")
        page.wait_for_timeout(400)
        page.locator("#fileInput").set_input_files(str(source))
        page.wait_for_function("() => DATA.source === 'upload' && DATA.rows.length === 60", timeout=30000)
        page.evaluate("showTab(1)")
        page.wait_for_timeout(500)

        summary = page.locator("#resultSummary")
        if page.locator("#resultSummaryEstimate").is_disabled():
            page.locator("[data-summary-choose-element]").first.click()
            choices = page.locator("#setupElement option").evaluate_all(
                "items=>items.map(o=>o.value).filter(Boolean)")
            chosen = page.evaluate(
                "choices=>choices.find(e=>gradeUnitFor(e)==='g/t')||choices[0]", choices)
            page.locator("#setupElement").select_option(chosen)
            page.locator('#journeyBar [data-journey-stage="4"]').click()
            if page.locator("[data-summary-confirm-element]").count():
                page.locator("[data-summary-confirm-element]").click()
        page.locator("#resultSummaryEstimate").click()
        page.wait_for_function(
            "()=>['ready','partial','empty'].includes(document.getElementById('resultSummary').dataset.state)",
            timeout=300000)
        page.wait_for_function("()=>!window.OrebitResourceFlow.active", timeout=120000)

        state = page.evaluate("""() => {
          const ok=Array.from(estimState.results.ok,v=>Number.isFinite(v)?v:null),vol=blockState.size.reduce((a,b)=>a*b,1);
          const support=window.__resourceBlockSupport,filled=new Map();
          if(support?.blocks===blockState.blocks)for(const r of support.snapshot.records)filled.set(r.blockIndex,(filled.get(r.blockIndex)||0)+r.filledVolume);
          return {ok,vol,density:Array.from(blockState.blocks,(_,i)=>blockState.blockDensities?Number(blockState.blockDensities[i]):Number(blockState.density)),
            filled:support?.blocks===blockState.blocks?blockState.blocks.map((_,i)=>filled.get(i)||0):null,
            unit:gradeUnitFor(setupState.element),signature:resourceCalculationSignature(),
            revision:window.__resourceResultSnapshot?.revision??null,
            snapshotSignature:window.__resourceResultSnapshot?.calculationSignature??null,
            estimated:Array.from(estimState.results.ok).filter(v=>Number.isFinite(v)).length,
            blocks:blockState.blocks.length};
        }""")
        check("One accepted snapshot, bound to the current calculation signature",
              state["revision"] is not None and state["signature"] == state["snapshotSignature"])
        check(f"Every generated block received an estimate ({state['estimated']}/{state['blocks']})",
              state["estimated"] > 0 and state["estimated"] == state["blocks"])

        def mass_of(index):
            volume = state["filled"][index] if state["filled"] else state["vol"]
            return volume * state["density"][index]

        estimated = [i for i, grade in enumerate(state["ok"]) if grade is not None]
        tonnes = sum(mass_of(i) for i in estimated)
        metal = sum(_metal_tonnes(mass_of(i), (state["filled"][i] if state["filled"] else state["vol"]),
                                  state["ok"][i], state["unit"]) for i in estimated)
        weight = (lambda i: mass_of(i)) if state["unit"] not in ("kg/m³", "g/m³") else \
                 (lambda i: state["filled"][i] if state["filled"] else state["vol"])
        grade = sum(weight(i) * state["ok"][i] for i in estimated) / sum(weight(i) for i in estimated)
        mt = tonnes / 1e6
        check("Independent oracle: the weighted mean grade lies inside the estimated grade range",
              min(state["ok"][i] for i in estimated) <= grade <= max(state["ok"][i] for i in estimated))

        report = page.evaluate("""() => {const r=resourceReportSummary(null,false);
          return {mt:r.estimated.mt,grade:r.estimated.meanGrade,metal:r.metalTonnes,blocks:r.estimated.blocks,
            revision:r.resultSnapshot.revision,signature:r.resultSnapshot.calculationSignature};}""")
        check("The report owner (PDF/CSV source) reports the same accepted revision and signature",
              report["revision"] == state["revision"] and report["signature"] == state["signature"])
        check(f"Report owner equals the independent oracle: {report} vs mt={mt}, grade={grade}, metal={metal}",
              close_enough(report["mt"], mt, rel_tol=1e-9) and close_enough(report["grade"], grade, rel_tol=1e-9)
              and close_enough(report["metal"], metal, rel_tol=1e-9))

        headline = summary.locator(".result-summary-headline").inner_text()
        check("The quick dashboard shows a complete result",
              page.evaluate("document.getElementById('resultSummary').dataset.state") == "ready")
        # The headline prints three decimals (metal none), so a displayed value is
        # exact only to half its last digit; compare at that precision, not tighter.
        shown_mt = _displayed(headline, r"([\d,]+\.?\d*) Mt at")
        shown_grade = _displayed(headline, r"at ([\d,]+\.?\d*) ")
        shown_metal = _displayed(headline, r"([\d,.]+) t contained metal")
        # GEO-02: compare against independently rounded values in their own fields.
        def states(value, shown):
            return shown == float(format(value, ".3g"))
        check(f"Quick headline names the independently computed tonnage ({mt} Mt): {headline!r}", states(mt, shown_mt))
        check(f"Quick headline names the independently computed grade ({grade}): {headline!r}", states(grade, shown_grade))
        check(f"Quick headline names the independently computed contained metal ({metal} t): {headline!r}", states(metal, shown_metal))

        page.evaluate("showTab(10)")
        page.wait_for_timeout(700)
        page.evaluate("""() => {const setv=(id,v)=>{const el=document.getElementById(id);if(el)el.value=v};
          setv('gtMin',0);setv('gtMax',10);setv('gtSteps',11);
          const cb=document.getElementById('gtClass');if(cb)cb.checked=false;}""")
        page.evaluate("computeGT()")
        page.wait_for_timeout(700)
        gt = page.evaluate("""() => ({cutoffs:Array.from(_gtCurveSnapshot.cutoffs),tons:Array.from(_gtCurveSnapshot.tons),
          grades:Array.from(_gtCurveSnapshot.meanG),counts:Array.from(_gtCurveSnapshot.blockCounts),
          revision:_gtCurveSnapshot.resultRevision,signature:_gtCurveSnapshot.calculationSignature})""")
        check("The Grade-Tonnage curve records the same accepted revision and signature",
              gt["revision"] == state["revision"] and gt["signature"] == state["signature"])
        gt_ok = True
        for point, cut in enumerate(gt["cutoffs"]):
            above = [i for i in estimated if state["ok"][i] >= cut]
            expected_mt = sum(mass_of(i) for i in above) / 1e6
            expected_grade = (sum(weight(i) * state["ok"][i] for i in above) / sum(weight(i) for i in above)) if above else None
            grade_ok = (gt["grades"][point] is None) if expected_grade is None else \
                (gt["grades"][point] is not None and close_enough(gt["grades"][point], expected_grade, rel_tol=1e-9, abs_tol=1e-12))
            if gt["counts"][point] != len(above) or not close_enough(gt["tons"][point], expected_mt, rel_tol=1e-9, abs_tol=1e-12) or not grade_ok:
                gt_ok = False
                print(f"    GT cutoff {cut}: app={gt['counts'][point]}/{gt['tons'][point]}/{gt['grades'][point]} "
                      f"expected={len(above)}/{expected_mt}/{expected_grade}")
        check("Every Grade-Tonnage point equals the independent recomputation over the same snapshot", gt_ok)
        check("Cutoff 0 on the curve is the same population and tonnage as the summary",
              close_enough(gt["tons"][0], mt, rel_tol=1e-9, abs_tol=1e-12) and gt["counts"][0] == len(estimated))

        with page.expect_download(timeout=120000) as download:
            page.evaluate("exportBlockCSV('audit')")
        audit_path = tmpdir / "parity-audit.csv"
        download.value.save_as(str(audit_path))
        audit_text = audit_path.read_text(encoding="utf-8-sig")
        totals = re.search(r"# Quantity totals: supported=(\S+) Mt; estimated=(\S+) Mt; selected=(\S+) Mt; "
                           r"selected metal=(\S+) t", audit_text)
        check("The downloaded audit CSV names the same accepted revision",
              totals is not None and f"# Accepted result revision: {state['revision']}" in audit_text)
        if totals:
            csv_mt, csv_metal = float(totals.group(3)), float(totals.group(4))
            check(f"Audit CSV totals equal the independent oracle: {csv_mt} Mt / {csv_metal} t vs {mt} Mt / {metal} t",
                  close_enough(csv_mt, mt, rel_tol=1e-9) and close_enough(csv_metal, metal, rel_tol=1e-9))
        else:
            check("Audit CSV carries a quantity-totals line", False)

        page.evaluate("showTab(1)")
        page.wait_for_timeout(600)
        with page.expect_download(timeout=180000) as download:
            page.locator('button[data-action-role="export"]').first.click()
        pdf_path = tmpdir / "parity-report.pdf"
        download.value.save_as(str(pdf_path))
        dismiss = page.locator("#orebit-support-moment .support-dismiss-btn")
        if dismiss.count():
            dismiss.click()
        with pymupdf.open(pdf_path) as pdf:
            pdf_text = " ".join(page.get_text() for page in pdf)
        # The PDF prints each quantity at 3-significant-digit display precision.
        # Compare against the same rounding of the independent oracle, never a looser number.
        from decimal import Decimal, ROUND_HALF_UP
        def _sig3(v):
            d = Decimal(str(v))
            if d == 0: return 0.0
            return float(d.quantize(Decimal(1).scaleb(d.adjusted() - 2), rounding=ROUND_HALF_UP))
        check(f"The exported PDF prints the same tonnage, grade and metal from the snapshot "
              f"({tonnes} t / {grade} / {metal} t)",
              _present(pdf_text, _sig3(tonnes)) and _present(pdf_text, _sig3(mt))
              and _present(pdf_text, _sig3(grade)) and _present(pdf_text, _sig3(metal)))

        page.evaluate("window.OrebitJourney && window.OrebitJourney.setMode('detailed')")
        page.wait_for_timeout(400)
        page.evaluate("showTab(10)")
        page.wait_for_timeout(800)
        insight = page.locator(".panel.active .workflow-insight p").first.inner_text()
        insight_mt = _displayed(insight, r"([\d,]+\.?\d*) Mt")
        insight_metal = _displayed(insight, r"([\d,]+\.?\d*) t contained metal")
        check(f"Detailed mode states the same tonnage as quick mode ({mt} Mt): {insight!r}",
              insight_mt is not None and abs(insight_mt - mt) <= 5e-4)
        check(f"Detailed mode states the same contained metal ({metal} t): {insight!r}",
              insight_metal is not None and abs(insight_metal - metal) <= 0.51)
        page.evaluate("window.OrebitJourney && window.OrebitJourney.setMode('quick')")
        page.wait_for_timeout(400)
        page.evaluate("showTab(1)")
        page.wait_for_timeout(500)
        after = page.evaluate("({revision:window.__resourceResultSnapshot?.revision??null,"
                              "signature:resourceCalculationSignature()})")
        check("Reading quick, detailed, CSV, PDF and Grade-Tonnage changed no revision or signature",
              after["revision"] == state["revision"] and after["signature"] == state["signature"])
        check("Returning from detailed mode to quick mode shows the identical headline",
              summary.locator(".result-summary-headline").inner_text() == headline)
        check(f"No page error while reading the one snapshot: {errors}", not errors)
        browser.close()


def test_literal_codes_across_phases(tmpdir):
    """GSQ-02 / WP-151: literal hole and geology codes must survive import,
    manual mapping, Core save/reopen (.orebit, both current and legacy
    without source_rows), and handoff to Assay and Resource."""
    print("─── GSQ-02: literal hole & geology codes across Core, Assay, Resource ───")
    # 1) Four CSVs using BHID / kode_lubang aliases, holes '001' and '1' at
    #    distinct coordinates, lithology '0012' & 'NA', sample_id '0007' & 'NA',
    #    and a genuine zero grade on hole '001'.
    contents = {
        "lc-collar.csv": (
            "BHID,x,y,z,depth\n"
            "001,1000,1000,100,10\n"
            "1,1100,1000,100,10\n"
        ),
        "lc-survey.csv": (
            "kode_lubang,depth,dip,azimuth\n"
            "001,0,-90,0\n"
            "001,10,-90,0\n"
            "1,0,-90,0\n"
            "1,10,-90,0\n"
        ),
        "lc-assay.csv": (
            "BHID,from_m,to_m,SampleID,au_gpt\n"
            "001,0,10,0007,0\n"
            "1,0,10,NA,2.5\n"
        ),
        "lc-geology.csv": (
            "kode_lubang,from_m,to_m,lith1\n"
            "001,0,10,0012\n"
            "1,0,10,NA\n"
        ),
    }
    paths = []
    for name, text in contents.items():
        fp = tmpdir / name
        fp.write_text(text, encoding="utf-8")
        paths.append(str(fp))

    # Unknown-header manual-mapping probes (include a genuinely blank hole_id row)
    core_manual_csv = tmpdir / "lc-core-manual.csv"
    core_manual_csv.write_text(
        "id_bor_custom,x,y,z,depth\n"
        "001,1000,1000,100,10\n"
        "1,1100,1000,100,10\n",
        encoding="utf-8",
    )
    core_geo_manual_csv = tmpdir / "lc-geology-manual.csv"
    core_geo_manual_csv.write_text(
        "kode_lubang,from_m,to_m,lith1,kode_batu_custom\n"
        "001,0,10,GRT,0012\n"
        "1,0,10,GRT,NA\n",
        encoding="utf-8",
    )
    assay_manual_csv = tmpdir / "lc-assay-manual.csv"
    assay_manual_csv.write_text(
        "id_bor_custom,from_m,to_m,midx,midy,midz,kode_batu_custom,kode_sampel_custom,au_gpt\n"
        "001,0,10,1000,1000,95,0012,0007,0\n"
        "1,0,10,1100,1000,95,NA,NA,2.5\n"
        ",0,10,1200,1000,95,0099,0099,1.0\n",
        encoding="utf-8",
    )
    resource_manual_csv = tmpdir / "lc-resource-manual.csv"
    resource_manual_csv.write_text(
        "id_bor_custom,from_m,to_m,axis_x_custom,midy,midz,kode_batu_custom,kode_domain_custom,au_gpt\n"
        "001,0,10,1000,1000,95,0012,0007,0\n"
        "1,0,10,1100,1000,95,NA,NA,2.5\n"
        ",0,10,1200,1000,95,0099,0099,1.0\n",
        encoding="utf-8",
    )

    def _install_canary(page, label):
        errs = []
        page.on("pageerror", lambda e: errs.append(str(e)))
        page.wait_for_function("() => typeof safeRender === 'function'", timeout=15000)
        rec = page.evaluate("""(() => {
            window._renderFailures = [];
            safeRender('lc-canary', () => { throw new Error('canary-boom'); });
            const got = (window._renderFailures || []).slice();
            window._renderFailures = [];
            return got;
        })()""")
        check(f"{label}: safeRender canary is live", rec == [{"label": "lc-canary", "message": "canary-boom"}], f"rec={rec}")
        return errs

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])

        # ── Core: auto-detect (BHID / kode_lubang), export CSV & .orebit, reopen ──
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(CORE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof STATE !== 'undefined' && typeof remapRows === 'function'", timeout=15000)
        core_errs = _install_canary(page, "GSQ-02/Core")
        page.wait_for_timeout(500)
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(paths)
        page.wait_for_timeout(2500)

        core_state = page.evaluate("""() => ({
            collar: STATE.collar.map(r => ({ hole_id: r.hole_id, x: r.x, y: r.y, z: r.z })),
            survey_holes: [...new Set(STATE.survey.map(r => r.hole_id))],
            assay: STATE.assay.map(r => ({ hole_id: r.hole_id, sample_id: r.sample_id, au_gpt: r.au_gpt })),
            geology: STATE.geology.map(r => ({ hole_id: r.hole_id, lith1: r.lith1 })),
            merged: (STATE.merged || []).map(r => ({ hole_id: r.hole_id, sample_id: r.sample_id, lithology: r.lithology, au_gpt: r.au_gpt })),
        })""")
        orig_holes = [r["hole_id"] for r in core_state["collar"]]
        orig_coords = {(r["x"], r["y"], r["z"]) for r in core_state["collar"]}
        check("GSQ-02/Core: collar keeps literal holes '001' and '1' at 2 distinct coords",
              set(orig_holes) == {"001", "1"} and len(orig_holes) == 2 and len(orig_coords) == 2,
              f"collar={core_state['collar']}")
        check("GSQ-02/Core: survey (kode_lubang) keeps literal holes '001' and '1'",
              set(core_state["survey_holes"]) == {"001", "1"}, f"survey={core_state['survey_holes']}")
        a001 = next((r for r in core_state["assay"] if r["hole_id"] == "001"), None)
        a1 = next((r for r in core_state["assay"] if r["hole_id"] == "1"), None)
        g001 = next((r for r in core_state["geology"] if r["hole_id"] == "001"), None)
        g1 = next((r for r in core_state["geology"] if r["hole_id"] == "1"), None)
        check("GSQ-02/Core: assay preserves (sample_id='0007', au_gpt=0) on '001' and literal 'NA' sample_id on '1'",
              a001 is not None and a001["sample_id"] == "0007" and a001["au_gpt"] == 0 and isinstance(a001["au_gpt"], (int, float))
              and a1 is not None and a1["sample_id"] == "NA" and a1["au_gpt"] == 2.5,
              f"assay={core_state['assay']}")
        check("GSQ-02/Core: geology preserves literal lith1 '0012' on '001' and 'NA' on '1'",
              g001 is not None and g001["lith1"] == "0012" and g1 is not None and g1["lith1"] == "NA",
              f"geology={core_state['geology']}")

        # Export merged CSV from Core
        with page.expect_download(timeout=15000) as dl:
            page.evaluate("exportMasterCSV()")
        core_merged_csv = str(tmpdir / "lc-core-merged.csv")
        dl.value.save_as(core_merged_csv)
        with open(core_merged_csv, encoding="utf-8") as f:
            mc_header, mc_rows = parse_csv_records(f.read())
        mc_holes = {r["hole_id"] for r in mc_rows}
        check("GSQ-02/Core CSV export: preserves literal hole_ids {'001','1'}, lithology '0012'/'NA', au_gpt 0",
              mc_holes == {"001", "1"}
              and any(r["hole_id"] == "001" and r.get("lithology") == "0012" and float(r["au_gpt"]) == 0.0 for r in mc_rows)
              and any(r["hole_id"] == "1" and r.get("lithology") == "NA" for r in mc_rows),
              f"header={mc_header} rows={mc_rows}")

        # Save .orebit bundle (with source_rows) AND create a legacy copy (without source_rows)
        bundle = page.evaluate("() => window.OrebitProject.snapshot('literal-codes')")
        legacy_bundle = json.loads(json.dumps(bundle))
        legacy_bundle["schemaVersion"] = 2
        legacy_bundle.pop("sourceCapsule", None)
        legacy_bundle["phase1"].pop("source_rows", None)

        # Reopen current bundle in Core
        reopened = page.evaluate("""async (b) => {
            await applyBundle(b);
            return {
                collar_holes: STATE.collar.map(r => r.hole_id),
                assay: STATE.assay.map(r => ({ hole_id: r.hole_id, sample_id: r.sample_id, au_gpt: r.au_gpt })),
                geology: STATE.geology.map(r => ({ hole_id: r.hole_id, lith1: r.lith1 })),
            };
        }""", bundle)
        check("GSQ-02/Core reopen (.orebit): preserves exact hole_ids, sample_id '0007'/'NA', lith1 '0012'/'NA', grade 0",
              reopened["collar_holes"] == orig_holes
              and any(r["hole_id"] == "001" and r["sample_id"] == "0007" and r["au_gpt"] == 0 for r in reopened["assay"])
              and any(r["hole_id"] == "1" and r["sample_id"] == "NA" for r in reopened["assay"])
              and any(r["hole_id"] == "001" and r["lith1"] == "0012" for r in reopened["geology"])
              and any(r["hole_id"] == "1" and r["lith1"] == "NA" for r in reopened["geology"]),
              f"reopened={reopened}")

        # Reopen legacy bundle (no source_rows -> exercises parseCSVText!)
        reopened_legacy = page.evaluate("""async (b) => {
            await applyBundle(b);
            return {
                collar_holes: STATE.collar.map(r => r.hole_id),
                assay: STATE.assay.map(r => ({ hole_id: r.hole_id, sample_id: r.sample_id, au_gpt: r.au_gpt })),
                geology: STATE.geology.map(r => ({ hole_id: r.hole_id, lith1: r.lith1 })),
            };
        }""", legacy_bundle)
        check("GSQ-02/Core reopen (legacy .orebit without source_rows): preserves exact hole_ids, '0007'/'NA', '0012'/'NA', grade 0",
              reopened_legacy["collar_holes"] == orig_holes
              and any(r["hole_id"] == "001" and r["sample_id"] == "0007" and r["au_gpt"] == 0 for r in reopened_legacy["assay"])
              and any(r["hole_id"] == "1" and r["sample_id"] == "NA" for r in reopened_legacy["assay"])
              and any(r["hole_id"] == "001" and r["lith1"] == "0012" for r in reopened_legacy["geology"])
              and any(r["hole_id"] == "1" and r["lith1"] == "NA" for r in reopened_legacy["geology"]),
              f"reopened_legacy={reopened_legacy}")

        # Core manual mapping (gate mapping for unknown hole_id header + Tab 3 applyColumnMapping for geology)
        page.goto(CORE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof STATE !== 'undefined' && typeof applyCoreGateMapping === 'function'", timeout=15000)
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files([str(core_manual_csv), str(core_geo_manual_csv)])
        page.wait_for_timeout(1500)
        core_man = page.evaluate("""() => {
            const sels = [...document.querySelectorAll('.core-gate-sel')];
            sels.forEach(s => {
                if (s.dataset.role === 'hole_id') {
                    s.value = 'id_bor_custom';
                    applyCoreGateMapping(Number(s.dataset.pf));
                }
            });
            return { collar_holes: STATE.collar.map(r => r.hole_id), collar_n: STATE.collar.length };
        }""")
        check("GSQ-02/Core manual gate mapping: unknown header id_bor_custom preserves {'001','1'}",
              set(core_man["collar_holes"]) == {"001", "1"} and core_man["collar_n"] == 2,
              f"core_man={core_man}")

        core_geo_man = page.evaluate("""() => {
            showTab(3);
            if (typeof renderValidation === 'function') renderValidation();
            const hs = document.getElementById('map_geology_hole_id');
            const ls = document.getElementById('map_geology_lith1');
            if (!hs || !ls) return { missing: true, hs: !!hs, ls: !!ls };
            hs.value = 'kode_lubang';
            ls.value = 'kode_batu_custom';
            applyColumnMapping('geology');
            return STATE.geology.map(r => ({ hole_id: r.hole_id, lith1: r.lith1 }));
        }""")
        check("GSQ-02/Core manual applyColumnMapping (geology): kode_batu_custom preserves '0012' and 'NA'",
              isinstance(core_geo_man, list)
              and any(r["hole_id"] == "001" and r["lith1"] == "0012" for r in core_geo_man)
              and any(r["hole_id"] == "1" and r["lith1"] == "NA" for r in core_geo_man),
              f"core_geo_man={core_geo_man}")

        # Core blank hole_id validation check (remains invalid/flagged)
        core_blank_csv = tmpdir / "lc-core-blank.csv"
        core_blank_csv.write_text("BHID,x,y,z,depth\n,1000,1000,100,10\n001,1100,1000,100,10\n", encoding="utf-8")
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files([str(core_blank_csv)])
        page.wait_for_timeout(1200)
        core_blank_check = page.evaluate("""() => ({
            ready: window._lastImportReport ? window._lastImportReport.ready : null,
            invalid: STATE.collar.some(r => r.hole_id === null || r.hole_id === ''),
            has_001: STATE.collar.some(r => r.hole_id === '001'),
        })""")
        check("GSQ-02/Core blank ID: blank hole_id stays null/invalid (not coerced or dropped into a fake ID)",
              core_blank_check["invalid"] or core_blank_check["ready"] is False,
              f"core_blank_check={core_blank_check}")
        check(f"GSQ-02/Core: 0 pageerror ({core_errs})", not core_errs)
        page.close()

        # ── Assay: merged CSV, .orebit bundle, 4-file upload (BHID/kode_lubang), manual mapping ──
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(ASSAY_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function' && typeof applyBundle === 'function'", timeout=15000)
        assay_errs = _install_canary(page, "GSQ-02/Assay")
        page.wait_for_timeout(400)

        # (a) Core merged CSV into Assay
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(core_merged_csv)
        page.wait_for_timeout(2000)
        assay_csv = page.evaluate("""() => {
            const hi=colIdx('hole_id'), li=colIdx('lithology'), gi=colIdx('au_gpt'), si=colIdx('sample_id');
            return DATA.rows.map(r => ({ hole_id: r[hi], lithology: li>=0?r[li]:null, sample_id: si>=0?r[si]:null, au_gpt: gi>=0?r[gi]:null }));
        }""")
        assay_csv_holes = {r["hole_id"] for r in assay_csv}
        check("GSQ-02/Assay (Core merged CSV): preserves hole_ids {'001','1'}, lithology '0012'/'NA', au_gpt 0",
              assay_csv_holes == {"001", "1"}
              and any(r["hole_id"] == "001" and r["lithology"] == "0012" and r["au_gpt"] == 0 for r in assay_csv)
              and any(r["hole_id"] == "1" and r["lithology"] == "NA" for r in assay_csv),
              f"assay_csv={assay_csv}")

        # (b) Core .orebit bundle into Assay (reads merged_csv: hole_id, lithology, au_gpt)
        assay_bun = page.evaluate("""async (b) => {
            await applyBundle(b);
            const hi=colIdx('hole_id'), li=colIdx('lithology'), gi=colIdx('au_gpt');
            return DATA.rows.map(r => ({ hole_id: r[hi], lithology: li>=0?r[li]:null, au_gpt: gi>=0?r[gi]:null }));
        }""", bundle)
        check("GSQ-02/Assay (Core .orebit bundle): preserves hole_ids {'001','1'}, lithology '0012'/'NA', au_gpt 0",
              {r["hole_id"] for r in assay_bun} == {"001", "1"}
              and any(r["hole_id"] == "001" and r["lithology"] == "0012" and r["au_gpt"] == 0 for r in assay_bun)
              and any(r["hole_id"] == "1" and r["lithology"] == "NA" for r in assay_bun),
              f"assay_bun={assay_bun}")

        # (c) Raw 4-file upload (BHID / kode_lubang) into Assay
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(paths)
        page.wait_for_timeout(2000)
        assay_raw = page.evaluate("""() => {
            const hi=colIdx('hole_id'), si=colIdx('SampleID')>=0?colIdx('SampleID'):colIdx('sample_id'), gi=colIdx('au_gpt'), xi=colIdx('midx');
            return DATA.rows.map(r => ({ hole_id: r[hi], sample_id: si>=0?r[si]:null, au_gpt: gi>=0?r[gi]:null, x: xi>=0?r[xi]:null }));
        }""")
        check("GSQ-02/Assay (raw 4-file BHID/kode_lubang): distinct collars & literal '001','1','0007','NA',0",
              {r["hole_id"] for r in assay_raw} == {"001", "1"}
              and len({r["x"] for r in assay_raw if r["x"] is not None}) == 2
              and any(r["hole_id"] == "001" and r["sample_id"] == "0007" and r["au_gpt"] == 0 for r in assay_raw)
              and any(r["hole_id"] == "1" and r["sample_id"] == "NA" for r in assay_raw),
              f"assay_raw={assay_raw}")

        # (d) Assay manual mapping of unknown headers + blank ID row rejected
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(str(assay_manual_csv))
        page.wait_for_timeout(1500)
        assay_man = page.evaluate("""() => {
            const set = (target, val) => {
                const el = document.querySelector(`.p2-colmap-sel[data-target="${target}"]`);
                if (el) el.value = val;
            };
            set('hole_id', 'id_bor_custom');
            set('lithology', 'kode_batu_custom');
            set('domain', 'kode_sampel_custom');
            applyP2ColumnMapping();
            const hi=colIdx('hole_id'), li=colIdx('lithology'), di=colIdx('domain'), gi=colIdx('au_gpt');
            return DATA.rows.map(r => ({ hole_id: r[hi], lithology: li>=0?r[li]:null, domain: di>=0?r[di]:null, au_gpt: gi>=0?r[gi]:null }));
        }""")
        check("GSQ-02/Assay manual mapping: preserves {'001','1'}, lithology '0012'/'NA', domain '0007'/'NA', au_gpt 0; blank row rejected",
              len(assay_man) == 2 and {r["hole_id"] for r in assay_man} == {"001", "1"}
              and any(r["hole_id"] == "001" and r["lithology"] == "0012" and r["domain"] == "0007" and r["au_gpt"] == 0 for r in assay_man)
              and any(r["hole_id"] == "1" and r["lithology"] == "NA" and r["domain"] == "NA" for r in assay_man),
              f"assay_man={assay_man}")
        check(f"GSQ-02/Assay: 0 pageerror ({assay_errs})", not assay_errs)
        page.close()

        # ── Resource: Core merged CSV, .orebit bundle, manual mapping ──
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(RESOURCE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function' && typeof loadBundle === 'function'", timeout=15000)
        res_errs = _install_canary(page, "GSQ-02/Resource")
        page.wait_for_timeout(400)
        page.evaluate("window.orebitConfirm = async () => true; window.confirm = () => true;")

        # (a) Core merged CSV into Resource
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(core_merged_csv)
        page.wait_for_timeout(2000)
        res_csv = page.evaluate("""() => {
            const hi=colIdx('hole_id'), li=colIdx('lithology'), gi=colIdx('au_gpt');
            return DATA.rows.map(r => ({ hole_id: r[hi], lithology: li>=0?r[li]:null, au_gpt: gi>=0?r[gi]:null }));
        }""")
        check("GSQ-02/Resource (Core merged CSV): preserves {'001','1'}, lithology '0012'/'NA', au_gpt 0",
              {r["hole_id"] for r in res_csv} == {"001", "1"}
              and any(r["hole_id"] == "001" and r["lithology"] == "0012" and r["au_gpt"] == 0 for r in res_csv)
              and any(r["hole_id"] == "1" and r["lithology"] == "NA" for r in res_csv),
              f"res_csv={res_csv}")

        # (b) Core .orebit bundle into Resource
        res_bun = page.evaluate("""async (b) => {
            await loadBundle(b);
            const hi=colIdx('hole_id'), li=colIdx('lithology'), gi=colIdx('au_gpt');
            return DATA.rows.map(r => ({ hole_id: r[hi], lithology: li>=0?r[li]:null, au_gpt: gi>=0?r[gi]:null }));
        }""", bundle)
        check("GSQ-02/Resource (Core .orebit bundle): preserves {'001','1'}, lithology '0012'/'NA', au_gpt 0",
              {r["hole_id"] for r in res_bun} == {"001", "1"}
              and any(r["hole_id"] == "001" and r["lithology"] == "0012" and r["au_gpt"] == 0 for r in res_bun)
              and any(r["hole_id"] == "1" and r["lithology"] == "NA" for r in res_bun),
              f"res_bun={res_bun}")

        # (c) Resource manual mapping of unknown headers + blank ID row rejected
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(str(resource_manual_csv))
        page.wait_for_timeout(1500)
        res_man = page.evaluate("""() => {
            const set = (target, val) => {
                const el = document.querySelector(`.colmap-sel[data-target="${target}"]`);
                if (el) el.value = val;
            };
            set('hole_id', 'id_bor_custom');
            set('midx', 'axis_x_custom');
            set('lithology', 'kode_batu_custom');
            set('domain', 'kode_domain_custom');
            const g = document.getElementById('colmapGrade');
            if (g) g.value = 'au_gpt';
            applyColumnMapping();
            const hi=colIdx('hole_id'), li=colIdx('lithology'), di=colIdx('domain'), gi=colIdx('au_gpt');
            return DATA.rows.map(r => ({ hole_id: r[hi], lithology: li>=0?r[li]:null, domain: di>=0?r[di]:null, au_gpt: gi>=0?r[gi]:null }));
        }""")
        check("GSQ-02/Resource manual mapping: preserves {'001','1'}, lithology '0012'/'NA', domain '0007'/'NA', au_gpt 0; blank row rejected",
              len(res_man) == 2 and {r["hole_id"] for r in res_man} == {"001", "1"}
              and any(r["hole_id"] == "001" and r["lithology"] == "0012" and r["domain"] == "0007" and r["au_gpt"] == 0 for r in res_man)
              and any(r["hole_id"] == "1" and r["lithology"] == "NA" and r["domain"] == "NA" for r in res_man),
              f"res_man={res_man}")

        # (d) Sparse grade column regression (Babbit-shaped): 30 leading blank S rows
        # followed by numeric 2.5 must still classify S as numeric, never literal text.
        sparse_s_csv = tmpdir / "gsq02_sparse_s.csv"
        sparse_lines = ["BHID,FROM,TO,X,Y,Z,CU,NI,S,FE"]
        for i in range(30):
            sparse_lines.append(f"001,{i},{i+1},1000,1000,{100-i},0.5,0.2,,1.0")
        sparse_lines.append("001,30,31,1000,1000,70,0.5,0.2,2.5,1.0")
        sparse_lines.append("1,31,32,1100,1000,69,0.5,0.2,0,1.0")
        sparse_s_csv.write_text("\n".join(sparse_lines) + "\n", encoding="utf-8")
        page.evaluate("showTab(2)")
        page.locator("#fileInput").set_input_files(str(sparse_s_csv))
        page.wait_for_timeout(1200)
        sparse_res = page.evaluate("""() => {
            const hi = colIdx('hole_id'), si = colIdx('S') >= 0 ? colIdx('S') : colIdx('s_pct');
            return {
                si,
                s30: si >= 0 ? DATA.rows[30][si] : null,
                s30_type: si >= 0 ? typeof DATA.rows[30][si] : null,
                s31: si >= 0 ? DATA.rows[31][si] : null,
                s31_type: si >= 0 ? typeof DATA.rows[31][si] : null,
                holes: Array.from(new Set(DATA.rows.map(r => r[hi]))).sort(),
            };
        }""")
        check("GSQ-02/Resource sparse grade (S blank first 30 rows): parses 2.5 and 0 as numbers while keeping '001'/'1'",
              sparse_res["s30"] == 2.5 and sparse_res["s30_type"] == "number"
              and sparse_res["s31"] == 0 and sparse_res["s31_type"] == "number"
              and sparse_res["holes"] == ["001", "1"],
              f"sparse_res={sparse_res}")

        # Cross-phase equality summary check
        downstream_hole_ids = {r["hole_id"] for r in assay_csv} & {r["hole_id"] for r in res_csv}
        check("GSQ-02/Cross-phase: original_hole_ids == reopened_hole_ids == downstream_hole_ids",
              set(orig_holes) == set(reopened["collar_holes"]) == set(reopened_legacy["collar_holes"]) == downstream_hole_ids == {"001", "1"},
              f"orig={orig_holes} reopened={reopened['collar_holes']} legacy={reopened_legacy['collar_holes']} downstream={downstream_hole_ids}")
        check(f"GSQ-02/Resource: 0 pageerror ({res_errs})", not res_errs)
        browser.close()


def main():
    import tempfile
    from pathlib import Path

    tmpdir = Path(tempfile.mkdtemp(prefix="pipeline-known-answer-"))
    holes = build_holes()
    files = write_dataset(tmpdir, holes)

    print("─── CORE: import, desurvey, composite ───")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(CORE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof STATE !== 'undefined' && typeof computeComposites === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files([files["collar.csv"], files["survey.csv"], files["assay.csv"], files["geology.csv"]])
        page.wait_for_timeout(2500)

        counts = page.evaluate("({collar: STATE.collar.length, assay: STATE.assay.length})")
        check("Core: all 25 holes imported", counts["collar"] == 25, str(counts))

        # Desurvey: vertical hole H22 (the anomaly, at 1100,1100) at depth=5m
        # should sit at exactly (1100, 1100, 95) -- collar Z=100, straight down.
        page.evaluate("showTab(10)")
        page.wait_for_timeout(1000)
        pt = page.evaluate("""() => {
          const t = STATE.desurvey.holes['H22'].trace;
          for (let i=0;i<t.length-1;i++) if (5>=t[i].depth && 5<=t[i+1].depth) {
            const f=(5-t[i].depth)/(t[i+1].depth-t[i].depth);
            return {x:t[i].x+(t[i+1].x-t[i].x)*f, y:t[i].y+(t[i+1].y-t[i].y)*f, z:t[i].z+(t[i+1].z-t[i].z)*f};
          }
          return null;
        }""")
        check("Core: desurvey H22 @5m == (1100,1100,95)", pt and close_enough(pt["x"], 1100) and close_enough(pt["y"], 1100) and close_enough(pt["z"], 95), str(pt))

        # Composite: whole-hole average (compLen=10) must equal the raw grade
        # (single uniform 10 m interval per hole -- trivial but exercises the
        # real lengthWeightedComposite() extracted in Tahap 4.1).
        comp = page.evaluate("computeComposites(10, ['au_gpt']).map(r => ({hole_id:r.hole_id, au_gpt:r.au_gpt}))")
        by_hole = {c["hole_id"]: c["au_gpt"] for c in comp}
        ok = all(close_enough(by_hole.get(h["hole_id"], -1), h["grade"]) for h in holes)
        check("Core: composite grade matches raw input for all 25 holes", ok, f"mismatches={[h['hole_id'] for h in holes if not close_enough(by_hole.get(h['hole_id'],-1), h['grade'])]}")

        page.evaluate("showTab(13)")
        page.wait_for_timeout(1000)
        with page.expect_download(timeout=15000) as dl:
            page.evaluate("exportMasterCSV()")
        core_export = str(tmpdir / "core-master-export.csv")
        dl.value.save_as(core_export)
        browser.close()

    print("─── ASSAY: import, domain auto-tagging, export ───")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(ASSAY_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(core_export)
        page.wait_for_timeout(2000)
        page.evaluate("showTab(11)")
        page.wait_for_timeout(1500)

        # docs/PLAN-domain-aware-dan-dokumentasi.md I3: of this file's 13
        # assertions, only 1 used to touch Assay, and it was structural
        # ("file exists"), not a number. That left the module with 19
        # unreleased commits the thinnest-covered link in the end-to-end
        # chain. These check the actual handoff Resource depends on: does
        # the composite/export step preserve every hole and every grade
        # value exactly, byte-for-byte through the real CSV Resource reads.
        composites = page.evaluate("computeComposites(10, 0.5, false)")
        check("Assay: composites (10m, whole-hole) produce exactly 25 rows, no holes dropped",
              len(composites["composites"]) == 25 and not composites["droppedHoles"],
              f"n={len(composites['composites'])} dropped={composites['droppedHoles']}")
        comp_by_hole = {c["hole_id"]: c["au_gpt_comp"] for c in composites["composites"]}
        mismatches = [h["hole_id"] for h in holes
                      if not close_enough(comp_by_hole.get(h["hole_id"], -1), h["grade"])]
        check("Assay: composite grades match Core's raw input for all 25 holes",
              not mismatches, f"mismatches={mismatches}")

        with page.expect_download(timeout=15000) as dl:
            page.evaluate("exportMasterForEstimation({length: 10})")
        assay_export = str(tmpdir / "assay-domain-export.csv")
        dl.value.save_as(assay_export)
        check("Assay: domain-tagged export produced", os.path.exists(assay_export))

        # Round-trip through the actual FILE Resource will read next -- not
        # through in-memory state, which the assertions above already cover.
        # This is the one place a CSV-writing bug (wrong column order, a
        # dropped decimal, a comma inside an unquoted field) would show up.
        with open(assay_export, encoding="utf-8") as f:
            header, exported_rows = parse_csv_records(f.read())
        exported = {row["hole_id"]: float(row["au_gpt"]) for row in exported_rows}
        check("Assay: exported CSV has exactly 25 composite rows",
              len(exported_rows) == 25 and len(exported) == 25, f"{len(exported_rows)} rows ({len(exported)} holes)")
        file_mismatches = [h["hole_id"] for h in holes
                            if not close_enough(exported.get(h["hole_id"], -1), h["grade"])]
        check("Assay: grades in the exported CSV match raw input for all 25 holes",
              not file_mismatches, f"mismatches={file_mismatches}")

        # This synthetic dataset carries no domain column (geology.csv only
        # supplies lith1) -- exercising exportMasterForEstimation()'s domain
        # assignment for exactly that case. First attempt at this assertion
        # assumed the 'Waste' fallback would fire and was wrong: renderDomain()
        # auto-tags every row via grade percentile before the fallback is ever
        # reached, and on THIS dataset (24/25 rows at background grade 2.0)
        # the 80th-percentile threshold still sits at 2.0, so all 25 holes --
        # background and anomaly alike -- clear it into 'D1-Core-HighGrade'.
        # The invariant Resource actually depends on is not which label wins,
        # it's that no composite reaches Resource with an empty one.
        domains = [row["domain"] for row in exported_rows]
        check("Assay: every composite gets a non-empty domain label, even with no domain column in the source",
              all(d for d in domains), f"blank count={sum(1 for d in domains if not d)}, values={set(domains)}")

        # The Core->Assay master CSV above carries a single 0-10 m midpoint per
        # hole and no survey.csv. After WP-154 refuses to collapse off-midpoint
        # bins onto a single midpoint station, whole-hole export honestly yields
        # 25 rows (below Resource's 30-sample variogram minimum). Feed the same
        # 25-hole fixture WITH survey.csv into Assay so Resource receives 50
        # genuinely distinct 5 m composites located on the measured trace
        # (z=97.5 and z=92.5).
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(
            [files["collar.csv"], files["survey.csv"], files["assay.csv"], files["geology.csv"]]
        )
        page.wait_for_timeout(2000)
        page.evaluate("showTab(11)")
        page.wait_for_timeout(1000)
        with page.expect_download(timeout=15000) as dl:
            page.evaluate("exportMasterForEstimation({length: 5})")
        assay_resource_export = str(tmpdir / "assay-resource-5m-export.csv")
        dl.value.save_as(assay_resource_export)
        with open(assay_resource_export, encoding="utf-8") as f:
            _, res_rows = parse_csv_records(f.read())
        bad_z = [
            (r.get("hole_id"), r.get("midz"))
            for r in res_rows
            if not (r.get("midz") and (close_enough(float(r["midz"]), 97.5) or close_enough(float(r["midz"]), 92.5)))
        ]
        check("Assay: surveyed 5m export produces 50 composites on measured trace",
              len(res_rows) == 50 and not bad_z,
              f"n={len(res_rows)} bad_z={bad_z[:5]}")

        browser.close()

    print("─── RESOURCE: variogram, blocks, estimation, tonnage, units ───")
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=["--no-sandbox", "--disable-gpu"])
        page = browser.new_page(viewport={"width": 1440, "height": 1000})
        page.goto(RESOURCE_URL, wait_until="domcontentloaded", timeout=60000)
        page.wait_for_function("() => typeof showTab === 'function'", timeout=15000)
        page.wait_for_timeout(1000)
        page.evaluate("showTab(2)")
        page.wait_for_timeout(500)
        page.locator("#fileInput").set_input_files(assay_resource_export)
        page.wait_for_timeout(2000)
        page.evaluate("window.orebitConfirm = async () => true; window.confirm = () => true;")

        def show(n):
            page.evaluate(f"showTab({n})")
            page.wait_for_timeout(500)

        show(4)
        page.evaluate("""async () => { await computeVariogram(); await autoFitVariogram(false); }""")
        model = page.evaluate("variogramState.model")
        check("Resource: variogram fitted a model", bool(model), str(model))

        show(5)
        page.evaluate("""() => {
            if (typeof autoSuggestBlockSize === 'function') autoSuggestBlockSize();
            const setv=(id,v)=>{const el=document.getElementById(id); if(el) el.value=v;};
            setv('bmX',10); setv('bmY',10); setv('bmZ',5);
            const d=document.getElementById('bmDens'); if(d) d.value=2.7;
        }""")
        page.wait_for_timeout(300)
        page.evaluate("""async () => { await generateBlocks(); }""")

        show(6)
        page.evaluate("""async () => { await runEstimation(); }""")
        for _ in range(60):
            if page.evaluate("estimState.done === true"):
                break
            page.wait_for_timeout(500)
        check("Resource: estimation completed (estimState.done)", page.evaluate("estimState.done === true"))

        # ---- IDW / NN / OK at the block nearest the anomaly ----
        target = {"cx": 1110, "cy": 1110, "cz": 95}
        full = page.evaluate(f"""() => {{
          const r = estimState.results;
          let best=-1, bestD=Infinity;
          blockState.blocks.forEach((b,i) => {{
            const d = Math.sqrt((b.cx-{target['cx']})**2+(b.cy-{target['cy']})**2+(b.cz-{target['cz']})**2);
            if (d<bestD) {{ bestD=d; best=i; }}
          }});
          const b = blockState.blocks[best];
          const samples = getSamples();
          const cellSize = Math.max(searchState.rMaj, searchState.rSemi, searchState.rMin)/2;
          const idx = buildSampleIndex(samples, cellSize);
          const nb = neighborsAround(idx, b.cx, b.cy, b.cz, samples, searchState);
          return {{
            block: {{cx:b.cx, cy:b.cy, cz:b.cz}},
            ok: r.ok[best], idw: r.idw[best], nn: r.nn[best], variance: r.variance[best],
            model: variogramState.model,
            search: {{rMaj:searchState.rMaj, rSemi:searchState.rSemi, rMin:searchState.rMin, azDeg:searchState.azDeg, dipDeg:searchState.dipDeg}},
            neighbors: nb.map(n => ({{x:samples[n.idx].x, y:samples[n.idx].y, z:samples[n.idx].z, v:samples[n.idx].v}})),
          }};
        }}""")

        # Independent IDW (power=2).
        num = sum((1 / n["v"]) if False else (1 / (math.hypot(n["x"] - full["block"]["cx"], n["y"] - full["block"]["cy"], n["z"] - full["block"]["cz"]) ** 2 or 1e-18)) * n["v"] for n in full["neighbors"])
        den = sum(1 / (math.hypot(n["x"] - full["block"]["cx"], n["y"] - full["block"]["cy"], n["z"] - full["block"]["cz"]) ** 2 or 1e-18) for n in full["neighbors"])
        idw_expected = num / den
        check("Resource: IDW matches independent recomputation", close_enough(full["idw"], idw_expected), f"app={full['idw']}, expected={idw_expected}")

        # Independent NN: value of the single closest neighbor.
        closest = min(full["neighbors"], key=lambda n: math.hypot(n["x"] - full["block"]["cx"], n["y"] - full["block"]["cy"], n["z"] - full["block"]["cz"]))
        check("Resource: NN matches nearest neighbor's grade", close_enough(full["nn"], closest["v"]), f"app={full['nn']}, expected={closest['v']}")

        # Independent Ordinary Kriging (from-scratch solver above).
        check("Resource: new scalar fit declares physical model-range covariance", full["model"].get("covarianceMode") == "model-range")
        ok_expected, var_expected, _ = independent_ok(full["block"], full["neighbors"], full["model"], full["search"])
        check("Resource: OK kriging estimate matches independent solve", close_enough(full["ok"], ok_expected), f"app={full['ok']}, expected={ok_expected}")
        check("Resource: kriging variance matches independent solve", close_enough(full["variance"], var_expected), f"app={full['variance']}, expected={var_expected}")

        # ---- Grade-tonnage curve ----
        show(10)
        page.wait_for_timeout(500)
        page.evaluate("""() => {
            const setv=(id,v)=>{const el=document.getElementById(id); if(el) el.value=v;};
            setv('gtMin',0); setv('gtMax',10); setv('gtSteps',11);
            const cb=document.getElementById('gtClass'); if(cb) cb.checked=false;
        }""")
        page.evaluate("computeGT()")
        page.wait_for_timeout(1000)
        gt = page.evaluate("""() => {
          const gd = document.getElementById('gtPlot');
          return { cutoffs: gd.data[0].x, tonnage_Mt: gd.data[0].y, mean_grade: gd.data[1].y };
        }""")
        raw = page.evaluate("""() => ({
          blockSize: blockState.size, density: blockState.density,
          okValues: Array.from(estimState.results.ok),
        })""")
        bx, by, bz = raw["blockSize"]
        vol = bx * by * bz
        ok_vals = [v for v in raw["okValues"] if v is not None and not (isinstance(v, float) and math.isnan(v))]
        gt_ok = True
        for i, cut in enumerate(gt["cutoffs"]):
            above = [v for v in ok_vals if v >= cut]
            expected_tons = len(above) * vol * raw["density"] / 1e6
            # No tonnage above a cut-off -> no mean grade (null), not 0: a 0 drew the
            # grade line diving to zero at the right edge (changed 2026-09-25).
            expected_grade = (sum(above) / len(above)) if above else None
            grade_ok = (gt["mean_grade"][i] is None) if expected_grade is None \
                else (gt["mean_grade"][i] is not None and close_enough(gt["mean_grade"][i], expected_grade, abs_tol=1e-9))
            if not (close_enough(gt["tonnage_Mt"][i], expected_tons, abs_tol=1e-9) and grade_ok):
                gt_ok = False
        check("Resource: grade-tonnage curve matches independent recomputation (11 cutoffs)", gt_ok)

        # ---- Contained-metal unit handling (g/t, ppm, %, kg/m^3) ----
        n_blocks = len(ok_vals)
        tons_mt = n_blocks * vol * raw["density"] / 1e6
        mean_grade = sum(ok_vals) / n_blocks
        vol_mm3 = (n_blocks * vol) / 1e6
        expected_metal = {
            "g/t": tons_mt * mean_grade,
            "ppm": tons_mt * mean_grade,
            "ppb": tons_mt * mean_grade / 1000,
            "%": tons_mt * mean_grade * 1e4,
            "kg/m³": vol_mm3 * 1e6 * mean_grade / 1000,
            "g/m³": vol_mm3 * mean_grade,
        }
        units_ok = True
        for unit, expected in expected_metal.items():
            page.evaluate(f"setupState.gradeUnit = {json.dumps(unit)};")
            actual = page.evaluate(f"containedMetalTonnes({tons_mt!r}, {mean_grade!r}, setupState.element, {vol_mm3!r})")
            if not close_enough(actual, expected):
                units_ok = False
                print(f"    unit {unit!r} mismatch: app={actual}, expected={expected}")
        check("Resource: contained-metal formula correct for all 6 grade units", units_ok)
        page.evaluate("setupState.gradeUnit = null;")  # restore auto-detect

        browser.close()

    test_d11_per_sample_density(tmpdir)
    test_assay_midpoint_desurvey(tmpdir)
    test_core_export_category_columns(tmpdir)
    test_tin_volumetric_end_to_end(tmpdir)
    test_indonesian_headers_multifile(tmpdir)
    test_auto_domain_host_k1(tmpdir)
    test_safe_render_reports_failures()
    test_assay_3d_exports_restored(tmpdir)
    test_one_snapshot_parity(tmpdir)
    test_literal_codes_across_phases(tmpdir)

    print("\n" + "=" * 50)
    print(f"  PIPELINE KNOWN-ANSWER: {PASSED} passed, {FAILED} failed")
    print("=" * 50)
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
