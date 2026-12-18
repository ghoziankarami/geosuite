# Quickstart: GeoSuite v3.5.0 in 60 seconds

This guide is for **GeoSuite v3.5.0**, with MCP chart sharing and mobile Quick Estimate. Estimates run locally. If you use cloud AI, review the context sent to your provider.

The main door is now **`GeoSuite.html`**: one window with a Project Dashboard, a searchable project tree, one-click Quick Estimate, and the 5-layer 3D Studio. The standalone `Core.html`, `Assay.html` and `Resource.html` pages still exist for a single stage at a time.

When you first open GeoSuite, the built-in synthetic nickel laterite project is already loaded (CC BY 4.0, from [orebit-datasets](https://github.com/ghoziankarami/orebit-datasets)). It is practice data, not field data.

## 1. Fast path: one click to a first estimate (about 60 seconds)

1. [Open GeoSuite](https://geosuite.orebit.id/GeoSuite.html), or start the desktop app.
2. Click **Quick Estimate** on the Project Dashboard. The same button exists on mobile as **Quick**.
3. GeoSuite runs the 12 primary Core → Assay → Resource steps in order: 1 m composites, validation, variogram, block model, estimation, cross-validation. A compact progress bar shows `Quick Estimate · Step X/12 · [stage]` and a **Stop Quick** button; no new tabs, no full-screen whiteout.
4. The Project Dashboard fills in with tonnage, average grade, contained metal, a grade-tonnage table, the cross-validation verdict, plus **Export PDF** and **Save project (.orebit)**.

Quick Estimate uses fixed, sensible defaults. It is a first look, not a Resource statement.

## 2. Look at the project in 3D (offline, no plugin)

Open **3D Studio** from the sidebar. It is one viewer with five layers, each one toggleable and reorderable:

1. **Drillholes**: traces, collar discs, end-of-hole caps and assay bars.
2. **Topography and contact surfaces** from Core.
3. **3D domain solids** from Core.
4. **Block model** from Resource, coloured by grade, variance or class.
5. **Variogram and search ellipsoid**, with a neighbourhood check on a picked block.

Layers 1 to 3 appear straight after a Core import, even before any estimate exists. Layer 4 says "Not estimated yet" until you run Quick Estimate or Resource. Vertical exaggeration from 1x to 5x does not stretch collar discs or ellipsoids. Three.js ships inside the app, so the studio needs no internet connection.

The old **14 3D Block View** in the Resource tree opens this exact same panel with the block model focused.

## 3. Try the public practice packs (about a minute each)

From **Import**, pick a CC BY 4.0 practice pack under **Practice datasets (orebit-datasets)**:

- **Nickel Laterite (Ni/Co):** 350 holes across limonite and saprolite horizons (`02-nikel-laterit`).
- **Epithermal Gold (Au/Ag):** gold veins reported in `g/t` (`01-emas-epitermal`).
- **Tin Placer (Sn kg/m3):** an alluvial, volume-based deposit that behaves differently from a hard-rock grade in `%`. Good for checking units and density (`03-timah-placer`).

**Known-Answer Benchmark:** small analytical verification dataset (`known-answer`). This check is built into GeoSuite. The public repository has three drillhole packs and two open-pit packs. [Use the open-pit examples](https://github.com/ghoziankarami/orebit-datasets/blob/main/docs/USE_WITH_OREBIT_APPS.md).

Thalanga VMS (Zn/Pb/Cu), public Queensland drillhole data, is not one of those one-click packs; the [Thalanga VMS tutorial](01-thalanga-vms.md) uses its data for the full path from raw compilation to grade-tonnage reconciliation with 1989–1998 mine production.

Raw CSVs are always available at [github.com/ghoziankarami/orebit-datasets](https://github.com/ghoziankarami/orebit-datasets).

## 4. Your own drillhole data

1. In Core, click **Import your data** and select your 4 CSV files (`Collar`, `Survey`, `Assay`, `Geology`/`Litho`).
2. Column headers like `Au (g/t)` or `Cu (%)` and lab codes like `-0.005` (below detection) or `-999` (missing) are detected automatically.
3. Review the **Validation** summary. If blocking findings appear (missing collars, overlaps, or mismatched hole IDs), fix them in your source CSVs and reload before continuing.
4. Save your work from the **Project** menu as a `.orebit` file so it survives clearing browser storage.

Then step through the detailed stages in the same tree: Desurvey, Merge, Domain, Assay statistics and composites, Variography, Block Model, Estimate, and the PDF report.

## 5. Dataset size to expect in a browser

- The test suite imports and composites **150,000 rows over 5,000 holes**, builds the block-model grid and cancels an estimate in progress in a normal desktop browser. A finished estimate at that size is not part of the suite; that is the tested scale, not a hard limit.
- Everything lives in browser memory, so very large projects get slower to open and re-estimate before anything fails. For very large datasets use the packaged desktop build.
- Variogram Map, directional scan and sensitivity runs subsample big composite sets and state it in the status line, so a large import does not freeze the tab.

## 6. Optional AI Assistant (1-click free or local Ollama)

AI Assistant is **off by default** and makes zero network requests on boot. When you want it:

- **1-click free (OpenRouter):** open **AI assistant** in the header and click **Connect Free AI (OpenRouter)**, with the key kept in memory only.
- **Local or bring your own key:** choose **Ollama**, **LM Studio**, or **OpenAI** in the same drawer.
- Before the first message GeoSuite requires explicit consent, locks network access to that single host, and never sends raw CSV rows unless you tick the per-message opt-in.

## 7. Desktop App and offline use

- **Web / PWA:** open GeoSuite once while online, then choose **Install app** in Chrome/Edge or **File → Add to Dock** in Safari on macOS 14+. Runs offline after the shell and its modules are opened once.
- **Desktop (1 unified app):** download `Orebit-GeoSuite.exe` (Windows) or `Orebit-GeoSuite-macos.dmg` (macOS) from [GitHub Releases](https://github.com/ghoziankarami/geosuite/releases/latest). Compare the SHA-256 digest with the one shown beside your file under **Assets**.

## 8. What the numbers are, and are not

- GeoSuite output is a **screening estimate**. It is **not a Mineral Resource or Mineral Reserve** under KCMI, JORC (2012) or NI 43-101.
- GeoSuite does not provide a **Competent Person** or Qualified Person. A reportable Resource or Reserve needs a responsible Competent Person to review geology, QA/QC, density, metallurgy, economics and legal title, and to sign the public statement.
- A domain solid is an interpretation, and the sample density is an assumption. Check both against logs and sections before relying on any tonnage.

## Next steps

- **Full reference:** open the [GeoSuite Manual](https://geosuite.orebit.id/docs/) for every screen, parameter, and numerical verification check.
- **Bahasa Indonesia:** [Mulai cepat](https://geosuite.orebit.id/docs/) and the [quickstart repo copy](../00-quickstart.md).
