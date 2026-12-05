# Quickstart: GeoSuite v3.3.0 in 5 minutes

This guide is for **GeoSuite v3.3.0**. All calculations run locally in your browser or desktop app without uploading your data to any server.

When you first open GeoSuite, it starts in **Quick Mode** with a built-in synthetic nickel laterite project (CC BY 4.0, from [orebit-datasets](https://github.com/ghoziankarami/orebit-datasets)). The sample is for practice, not field data.

## 1. Fast path: sample to first estimate (under 5 minutes)

Quick Mode keeps the workflow to 4 clear steps: **Add data → Check → Estimate → Review**.

1. [Open Orebit Core](https://geosuite.orebit.id/Core.html?mode=quick).
2. On the start screen, click **Estimate with the sample** to use the ready-to-estimate synthetic nickel laterite dataset.
3. GeoSuite prepares 1 m composites automatically and opens the **Review settings** screen in Orebit Resource. Check the 6 core settings: data source, element (`ni_pct`), unit (`%`), density, composite length, and cut-off.
4. Click **Estimate with these settings**. In a few seconds you get tonnage, average grade, contained metal, a grade-tonnage table, cross-validation verdict, plus **Export PDF** and **Save project (.orebit)**.

Quick Mode produces a **screening estimate**, not a reportable Mineral Resource (JORC/KCMI/NI 43-101).

## 2. Try 4 practice packs from orebit-datasets (1 click)

In Core, open **Import** and pick any CC BY 4.0 practice pack under **Practice datasets (orebit-datasets)**:

- **Nickel Laterite (Ni/Co):** 350 holes across limonite and saprolite horizons (`02-nikel-laterit`).
- **Epithermal Gold (Au/Ag):** gold veins reported in `g/t` (`01-emas-epitermal`).
- **Tin Placer (Sn kg/m3):** alluvial volume-based deposit (`03-timah-placer`).
- **Known-Answer Benchmark:** small analytical verification dataset (`known-answer`).

You can also download the raw CSV files anytime from [github.com/ghoziankarami/orebit-datasets](https://github.com/ghoziankarami/orebit-datasets).

## 3. Your own drillhole data

1. In Core, click **Import your data** and select your 4 CSV files (`Collar`, `Survey`, `Assay`, `Geology`/`Litho`).
2. Column headers like `Au (g/t)` or `Cu (%)` and lab codes like `-0.005` (below detection) or `-999` (missing) are detected automatically.
3. Review the **Validation** summary. If any blocking findings appear (missing collars, overlaps, or mismatched hole IDs), fix them in your source CSVs and reload before continuing.
4. Save your work from the **Project** menu at the top right as a `.orebit` file so your project stays safe outside browser storage.

## 4. Detailed Mode for full geological control

Use the **Quick | Detailed** switch in the header whenever you want to inspect or tune individual stages:

- **Core:** raw tables, Strip Log, Section view, Desurvey, Merge, and **3D Domains** (contact surfaces or digitized section rings, DXF/OBJ export). See the [Domain → Assay → Resource guide](https://geosuite.orebit.id/docs/#/ref/domain-workflow).
- **Assay:** element statistics, **Top-Cut** inspection, **Domain Statistics**, QA/QC, and custom **Composite** length.
- **Resource:** experimental & fitted **Variography** (including 3D direction), **Block Model** cell size, **IDW + OK + NN** estimation, **Cross-Val**, **Swath**, **3D View**, and **Handoff Report**.

## 5. Optional AI Assistant (1-click free or local Ollama)

AI Assistant is **off by default** and makes zero network requests on boot. When you want to use it:

- **1-click free (OpenRouter):** open **AI assistant** in the header and click **Connect Free AI (OpenRouter)**. Create a free account, click once, and GeoSuite connects a free model automatically with the key kept in memory only (no manual API key copy needed).
- **Local or bring your own key:** choose **Ollama**, **LM Studio**, or **OpenAI** in the same drawer.
- Before sending your first message, GeoSuite requires explicit consent, locks network access to that single host, and never sends raw CSV rows unless you tick the per-message opt-in.

## 6. Desktop App and offline use

- **Web / PWA:** open `Core`, `Assay`, and `Resource` once while online, then choose **Install app** in Chrome/Edge or **File → Add to Dock** in Safari on macOS 14+.
- **Desktop (1 unified app):** download `Orebit-GeoSuite.exe` (Windows) or `Orebit-GeoSuite-macos.dmg` (macOS) together with `SHA256SUMS.txt` from [GitHub Releases](https://github.com/ghoziankarami/geosuite/releases/latest).

## Next steps

- **Advanced real-production case study:** work through the [Thalanga VMS tutorial](01-thalanga-vms.md), which uses a public Queensland dataset from raw compilation through grade-tonnage reconciliation against 1989–1998 mine production.
- **Full reference:** open the [GeoSuite Manual](https://geosuite.orebit.id/docs/) for every screen, parameter, and numerical verification check.
