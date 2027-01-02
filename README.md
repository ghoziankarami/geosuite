# Orebit GeoSuite

[![CI](https://github.com/ghoziankarami/geosuite/actions/workflows/ci.yml/badge.svg)](https://github.com/ghoziankarami/geosuite/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/ghoziankarami/geosuite)](https://github.com/ghoziankarami/geosuite/releases/latest)
[![AGPL-3.0-only](https://img.shields.io/badge/license-AGPL--3.0--only-blue)](LICENSE)

Drillhole data to a screening block model, in one browser window, on Windows or on macOS.
Free and open source. No account, licence key or paid tier. English and Bahasa Indonesia.

**v3.6.1** fixes density aliases, approved-domain selection in Quick Estimate and CRS export. Recheck earlier models if you relied on these fields. Compare the exported block densities, selected samples and coordinate system with the original observations before using the results.

GeoSuite includes the Unified Workspace, **Quick Estimate**, **5-Layer 3D Studio**, practice datasets (epithermal gold, nickel laterite, alluvial tin in `kg/m³`), and local Desktop MCP (PNG charts & confirmed PDF export). Open **`GeoSuite.html`** and you get one window: a searchable project tree, a **Project Dashboard**, one-click **Quick Estimate**, and the **Unified 5-Layer 3D Studio**. Core, Assay and Resource still exist as standalone pages, but the unified shell is the main door.

| Entry | What it does |
| --- | --- |
| **GeoSuite (Unified Workspace)** | `GeoSuite.html`: Project Dashboard, searchable tree for every stage, one-click Quick Estimate, and 3D Studio. Projects open here first. |
| **Core** | Import collar/survey/assay/geology CSVs, validate and correct them, desurvey, merge. **Domain** builds a closed geological solid from two contact surfaces or from rings drawn on parallel sections, checks it and exports DXF/OBJ. |
| **Assay** | Statistics, top-cut, domain populations, composites that stop at domain boundaries. |
| **Resource** | 3D variograms, block model clipped to the domain solid, ordinary kriging / IDW / NN, cross-validation, grade-tonnage, PDF report. |

**Bahasa Indonesia:** GeoSuite mengolah data bor sampai model blok screening:
validasi dan desurvey (Core), solid domain geologi, statistik dan komposit (Assay),
variogram dan estimasi (Resource). Di v3.6.1, periksa ulang hasil lama yang memakai alias densitas, domain yang disetujui atau CRS dari CSV. Semua modul terbuka dari satu jendela
`GeoSuite.html`: Project Dashboard, pohon proyek yang bisa dicari, Quick Estimate
satu klik, 3D Studio lima lapis, dataset latihan (emas, nikel, timah `kg/m³`),
serta Desktop MCP lokal. Gratis, tanpa akun, bisa offline.

**Optional AI Chat & Local MCP:** Connect 1-click free OpenRouter or local Ollama inside any module, or connect Claude, Cursor, or Codex to GeoSuite Desktop over local loopback MCP. Open a completed Resource estimate, enable Local MCP and ask “Use estimate_result to summarize block count and grade.” Check tools/list for plot_capture (PNG) and report_sharePdf (Resource PDF with confirmation). Client previews vary. [Try Lamonto](https://orebit.id/mcp.html#lamonto). Setup guide: [orebit.id/mcp.html](https://orebit.id/mcp.html).

### Compare the same chart across Orebit clients

Select a server listing `plot_custom`. Use this example with the three largest Lamonto candidate counts from GeoAtlas.

```json
{"title":"Lamonto","type":"bar","x":["siliciclastic","carbonate","unconsolidated"],"y":[15,3,3]}
```

The result is PNG image content. Use equal-length arrays of up to 500 values. Other chart types are `line` and `scatter`. Optional fields are `xLabel`, `yLabel`, `y2` and `y2Label`. The optional second series must have the same length as `x`.


![Orebit GeoSuite Unified Workspace — Quick Estimate](docs/assets/geosuite-quick-estimate.webp)

## Install / Pasang

| Platform | How |
| --- | --- |
| **Any browser** | Open [geosuite.orebit.id/GeoSuite.html](https://geosuite.orebit.id/GeoSuite.html). Nothing to install. The standalone `Core.html`, `Assay.html` and `Resource.html` pages stay available. |
| **Windows 10/11** | Choose `Orebit-GeoSuite-Setup.exe` (install) or `Orebit-GeoSuite.exe` (portable) from the [latest release](https://github.com/ghoziankarami/geosuite/releases/latest); the unified window and all three modules share it. See [Windows executables](docs/INSTALLATION.md#windows-executables). |
| **macOS desktop** | Download `Orebit-GeoSuite-macos.dmg` from the [latest release](https://github.com/ghoziankarami/geosuite/releases/latest), then drag GeoSuite to Applications. See [macOS](docs/INSTALLATION.md#macos-desktop). |
| **Installed web app — macOS, Linux, ChromeOS** | Open GeoSuite in Chrome/Edge and choose **Install app**; in Safari use **File → Add to Dock**. Runs offline after the shell and its modules are opened once. |
| **From source** | Node.js 18+ and Python 3.9+, then [run from source](#run-from-source). |

Stop if macOS reports damage or cannot verify the developer. Check for a newer verified release. Compare each file with its SHA-256 digest under **Assets** on the same GitHub release. See [installation instructions](docs/INSTALLATION.md).

[GeoSuite manual](https://geosuite.orebit.id/docs/) · [Quick Estimate tutorial](https://geosuite.orebit.id/tutorials/en/00-quickstart.html) · [Panduan Bahasa Indonesia](https://geosuite.orebit.id/tutorials/id/00-quickstart.html) · [Practice datasets](https://github.com/ghoziankarami/orebit-datasets) · [FAQ](https://orebit.id/docs.html#faq) · [Orebit Explain](https://orebit.id/explain/) · [Wiki](https://blog.orebit.id/)
**Code → Download ZIP** is the source code, not the executables.

## 60-second geologist quickstart

Nothing to install, nothing to configure:

1. Open **`GeoSuite.html`** (or the desktop app). The built-in synthetic nickel laterite
   sample (350 collars, CC BY 4.0) is already loaded and valid.
2. Click **Quick Estimate** once. It runs the 12 primary Core → Assay → Resource steps in
   order with a small inline progress bar and a **Stop Quick** button, no new tabs.
3. Read the Project Dashboard: tonnage, average grade, contained metal, grade-tonnage
   table and the cross-validation verdict. **Export PDF** and **Save project (.orebit)**
   are on the same screen.
4. Open **3D Studio** to look at the same project in 3D before touching any setting.

Want a real dataset instead of the sample? The
[Thalanga VMS tutorial](docs/vignettes/en/01-thalanga-vms.md) works a Queensland
volcanogenic massive sulphide deposit from raw compilation to grade-tonnage
reconciliation, and the **Tin Placer** pack in Import is a one-click alluvial Sn case
(kg/m3). The [Bahasa Indonesia quickstart](docs/vignettes/00-quickstart.md) and
[English quickstart](docs/vignettes/en/00-quickstart.md) walk through the practice packs.

## Unified 5-Layer 3D Studio

![Orebit GeoSuite — Unified 5-Layer 3D Studio](docs/assets/geosuite-3d-studio.webp)

`3D Studio` is the single 3D view in the unified shell. `14 3D Block View` in the Resource
tree opens the same panel, focused on the block model, so there is never a second viewer.
It reads live from Core and Resource and never writes back to the estimate.

| Layer | What you see |
| --- | --- |
| 1 | **Drillholes**: desurveyed traces, collar discs, end-of-hole caps, assay bar graph, optional "drillholes on top" so they stay visible through translucent blocks. |
| 2 | **Topography and contact surfaces**: Core TINs, including the terrain surface. |
| 3 | **3D domain solids**: the interpreted geological solids from Core. |
| 4 | **Block model**: the Resource estimate, coloured by grade, variance or class. Shows "Not estimated yet" until Quick Estimate or a Resource run finishes. |
| 5 | **Variogram and search ellipsoid**: the fitted continuity model and the kriging search volume, with a neighbourhood check on a picked block. |

Layers 1 to 3 render straight after a Core import, before any estimate exists. Vertical
exaggeration runs from 1x to 5x without stretching collar discs or ellipsoids. Three.js is
bundled in `vendor/`, so the studio works fully offline and calls no CDN. Arrow keys,
`Escape` and the mobile layout are covered by the browser suite.

## First run with your own data

1. **Import** the four CSVs (Collar, Survey, Assay, Geology/Litho). Headers such as
   `Au (g/t)` and lab codes such as `-0.005` (below detection) are detected automatically.
2. Resolve **Validation** findings: missing collars, overlaps and mismatched hole IDs block
   the next stage until fixed in the source CSV.
3. Continue in **Assay** (distributions, top-cut, composites) and **Resource** (variogram,
   block model, estimate, PDF).
4. Save the project as a `.orebit` file so it survives clearing browser storage.

Before importing your own files, read
[input format and units](docs/DATA-FORMAT.md). A missing value is never treated as zero.
More: [workflow guide](docs/WORKFLOW.md) · [methodology and limitations](docs/METHODOLOGY.md) ·
[installation and troubleshooting](docs/INSTALLATION.md)

## Dataset size in the browser

- The repository test suite imports and composites **150,000 rows across 5,000 holes**,
  builds the block-model grid and cancels an estimate in progress in a normal desktop
  browser. A finished estimate at that size is not part of the suite; that is the tested
  scale, not a hard ceiling.
- Everything runs in browser memory, so very large imports get slower to open and to
  re-estimate before they fail. The packaged desktop build is the better choice for
  multi-hundred-thousand-row projects.
- Variogram Map, directional scan and sensitivity runs automatically subsample large
  composites and say so in the status line, so a big dataset does not freeze the tab.

## Run from source

```bash
git clone https://github.com/ghoziankarami/geosuite.git
cd geosuite
npm run dev
```

Open <http://127.0.0.1:8767/GeoSuite.html>. The standalone pages are `/Core.html`,
`/Assay.html` and `/Resource.html` on the same address. There is no `npm install` step:
libraries are bundled in `vendor/`. `npm run doctor` checks prerequisites;
`npm run dev -- --port 8768` picks another port. The same commands work in Windows
PowerShell.

Serve the generated `dist/`. Files in `phases/` contain build markers and do not run directly.

## Releases

- Each version is a [GitHub release](https://github.com/ghoziankarami/geosuite/releases)
  with a Windows installer and portable `Orebit-GeoSuite.exe`, macOS `Orebit-GeoSuite-macos.dmg`, checksums and notes on what changed. A local web ZIP can be built from source; inspect each release for its actual assets.
- Versions follow `MAJOR.MINOR.PATCH`. The web app at geosuite.orebit.id runs the latest release.
- Check your version on the Project Dashboard or in the About box. Updating the web app
  does not update an executable or a source checkout; download the new release or pull
  and rebuild.

## Contribute

```bash
npm run build
npm test
```

`npm test` does not open a browser. Changes to calculations or the UI also need the
browser checks in [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md), with independently calculated
expected values. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.
Use synthetic or public data only. Pull requests run an authorship check, so commits must
carry a human author and no assistant co-author trailer.

| Path | Contents |
| --- | --- |
| `phases/` | Module markup and logic (Core, Assay, Resource) |
| `src/shared/` | Shared calculation, geometry, import, report and UI code |
| `src/ui/shell/` | The unified workspace: `GeoSuite.html`, shell, quick runner, 3D Studio |
| `src/locales/`, `src/assets/`, `src/pwa/` | Translations, samples, fonts, offline support |
| `build/`, `desktop/` | Web build and Windows/macOS packaging |
| `tests/` | Numerical, import, browser and offline tests |
| `docs/` | Tutorials, input format, methodology, contributor guide |
| `vendor/` | Bundled libraries with their own licences |

This repository receives exports from the maintainer's development repository.
Accepted public pull requests are carried back before the next export, so you can
clone, build, test and contribute here without any other access.

[Report a bug](https://github.com/ghoziankarami/geosuite/issues/new?template=bug-report.md) ·
[Report wrong numbers](https://github.com/ghoziankarami/geosuite/issues/new?template=wrong-numbers.md) ·
[Tester feedback](https://github.com/ghoziankarami/geosuite/issues/new?template=tester-feedback.md) ·
[Browse issues](https://github.com/ghoziankarami/geosuite/issues) ·
[Security](SECURITY.md)

## Limits

Results are **screening estimates only**. They are **not Mineral Resources or Mineral
Reserves** under KCMI, JORC (2012) or NI 43-101, and GeoSuite issues no Competent Person
or Qualified Person sign-off. A reportable Resource or Reserve still needs a responsible
Competent Person to review geology, QA/QC, density, metallurgy, economics and legal
title, and to sign the public statement. Do not paste GeoSuite output into a public
report as an estimate without that review.

A domain solid is an interpretation: check it against logs and sections. Density in the
sample is an assumption. Quick Estimate uses fixed defaults and is meant for a first look,
not for a Resource statement. Optional Google Drive, basemaps and update checks contact
external services. Optional AI chat can send prompts, history, module summaries,
CSV names, row counts, column names, selected images and tool results to your
chosen endpoint. Desktop MCP listens on loopback. Authorized clients can forward
results to an external provider. See the [privacy policy](https://geosuite.orebit.id/privacy/).

## Licence and attribution

Orebit GeoSuite is licensed under the [GNU Affero General Public License v3.0](LICENSE)
(`AGPL-3.0-only`): you may use, study, modify and share it, and if you distribute a
modified version or let users interact with one over a network, you must offer the
complete corresponding source under the same licence. Keep the copyright notice,
`LICENSE` and [NOTICE](NOTICE) in every copy. Releases up to and including `v3.5.0`
were published under `GPL-3.0-only` and remain available under it.

The names **"Orebit"** and **"GeoSuite"** and the Orebit logo are not licensed for
forks, hosted rebrands or competing products — see [TRADEMARKS.md](TRADEMARKS.md).
Sample data and bundled libraries keep their own licences; see
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). Cite with [CITATION.cff](CITATION.cff).
Contact: <contact@orebit.id>.
