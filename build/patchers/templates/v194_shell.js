<script id="orebit-v194-shell-js">
/* ═══════════════════════════════════════════════════════════════════════════
 * OREBIT v1.9.4 — runtime DOM mutations.
 * Replaces v1.9.3. Adds:
 *   - Phase pill, lang toggle, i18n
 *   - Floating Help bubble (bottom-right) with menu: Tour / Glossary / Help / Theme
 *   - Quick Start card pinned to Tutorial panel (auto-hides if user has tour-seen)
 *   - Tour auto-trigger CHAINED after lang-picker pick (no race)
 *   - Footer grid-column fix already in CSS
 * ═══════════════════════════════════════════════════════════════════════════ */
(function () {{
  'use strict';

  const RAIL_KEY = 'orebit.rail.collapsed';
  try {{ if (localStorage.getItem(RAIL_KEY) === '1') document.documentElement.classList.add('orebit-rail-collapsed'); }} catch (e) {{}}
  const _mcpBridge = (window.__OREBIT_MCP_BRIDGE__ && typeof window.__OREBIT_MCP_BRIDGE__.bridgeId === 'string')
    ? window.__OREBIT_MCP_BRIDGE__ : null;
  try {{ delete window.__OREBIT_MCP_BRIDGE__; }} catch (e) {{}}
  function isDesktopRuntime() {{ return !!(window.__OREBIT_RT__ || window.__OREBIT_DESKTOP__); }}

  const PHASE_PILL = window.__OREBIT_RT__ ? 'Desktop Edition' : 'Web';
  const LABEL_EN = {label_en!r};
  const TOUR_KEY = {tour_key!r};
  const QS_TITLE_EN = {qs_title_en!r};
  const QS_TITLE_ID = {qs_title_id!r};
  const QS_BODY_EN = {qs_body_en!r};
  const QS_BODY_ID = {qs_body_id!r};
  const QS_CTA_EN = {qs_cta_en!r};
  const QS_CTA_ID = {qs_cta_id!r};

  const STRINGS = {{
    en: {{
      'nav.tour': 'Tour', 'nav.glossary': 'Glossary', 'nav.help': 'Help', 'nav.profile': 'Project & profile',
      'nav.ai': 'AI', 'nav.aiTitle': 'AI Chat & Connect Claude',
      'nav.theme': 'Theme', 'nav.lang': 'Language', 'nav.visit': 'orebit.id ↗', 'nav.analysis': 'Analysis', 'nav.results': 'Results', 'nav.workflow': 'Steps', 'nav.advanced': 'Advanced', 'nav.close': 'Close navigation',
      'help.tour': 'Take the tour', 'help.glossary': 'Browse glossary',
      'help.help': 'Help & FAQ', 'help.theme': 'Toggle theme',
      'help.contactUs': 'Contact us',
      'shell.offlineBanner': 'Working offline — local calculations still work. Map and update checks are paused.',
      'lang.picker.title': 'Choose your language',
      'lang.picker.subtitle': 'You can change this anytime in the navbar.',
      'lang.picker.aria': 'Language picker',
      'lang.picker.en.name': 'English', 'lang.picker.en.sub': 'Default',
      'lang.picker.id.name': 'Bahasa Indonesia', 'lang.picker.id.sub': 'Indonesian',
      'lang.picker.skip': 'Continue with browser default',
      'qs.title': QS_TITLE_EN, 'qs.body': QS_BODY_EN, 'qs.cta': QS_CTA_EN,
      'help.bubble.title': 'Need help?',
      'nav.hideSide': 'Hide sidebar', 'nav.showSide': 'Show sidebar',
      'help.links': 'Orebit', 'help.source': 'Source code (AGPL-3.0)', 'help.support': 'Support Orebit',
      'help.privacy': 'Privacy-first: data is processed only on your device.',
      'tab.dashboard': 'Dashboard', 'tab.import': 'Import', 'tab.collar': 'Collar',
      'tab.survey': 'Survey', 'tab.assay': 'Assay', 'tab.geology': 'Geology',
      'tab.validation': 'Validation', 'tab.striplog': 'Strip Log', 'tab.section': 'Section',
      'tab.desurvey': 'Desurvey', 'tab.merge': 'Merge', 'tab.composite': 'Composite', 'tab.export': 'Export',
      'shell.tabgroup.data': 'DATA', 'shell.tabgroup.processing': 'PROCESSING',
      'shell.tabgroup.visualization': 'VISUALIZATION', 'shell.tabgroup.output': 'OUTPUT',
      'shell.tabgroup.tables': 'TABLES',
      'btn.assayTemplate': 'Download Assay Template',
      'btn.collarTemplate': 'Download Collar Template',
      'btn.downloadPdf': 'Download PDF',
      'btn.exportBundleFile': 'Export Bundle (.orebit)',
      'btn.geologyTemplate': 'Download Geology Template',
      'btn.importBundleFile': 'Import Bundle (.orebit)',
      'btn.importOrebit': 'Import .orebit bundle',
      'btn.openGdrive': 'Open from Google Drive',
      'btn.recompute': 'Recompute',
      'btn.recomputeMerge': 'Recompute Merge',
      'btn.resetSample': 'Reset to Sample Data',
      'btn.saveToProject': 'Save to Project',
      'btn.surveyTemplate': 'Download Survey Template',
      'dash.exportBundle': 'Export Bundle',
      'dash.importBundle': 'Import Bundle',
      'dash.openProject': 'Open Project',
      'desc.assay': 'Assay data: grade intervals per drillhole.',
      'desc.collar': 'Collar data: hole ID, coordinates, depth.',
      'desc.desurvey': 'Minimum Curvature desurvey — industry standard.',
      'desc.striplog': 'Visual strip log per drillhole.',
      'desc.validation': 'Verify linkage across all 4 tables.',
      'estimation.globalMean': 'Global Mean',
      'estimation.maxLocalBias': 'Max Local Bias',
      'footer.brand': 'Orebit — Mining Intelligence',
      'glossary.title': 'Glossary',
      'h3.11stepWorkflow': '11-Step Workflow',
      'h3.autopilot': 'Autopilot Mode',
      'h3.decisionCriteria': 'Decision Criteria',
      'h3.exportOptions': 'Export Options',
      'h3.notSuitableFor': 'Not Suitable For',
      'h3.suitableFor': 'Suitable For',
      'h3.techGlossary': 'Technical Glossary',
      'header.subtitle': 'Exploration · From raw collar/survey/assay/geology → clean desurveyed drillhole',
      'help.title': 'Help & Technical Reference',
      'hint.getStarted': 'Get Started',
      'hint.goal': 'Goal',
      'hint.privacy': 'Privacy-first: all data stays in your browser.',
      'hint.standards': 'Standards',
      'hint.uploadFormat': 'Upload Format',
      'info.quickStart': 'Quick Start',
      'kcmi.section1': 'KCMI Section 1',
      'loading.message': 'Loading Orebit...',
      'nextstep.recommended': 'Recommended Next Step',
      'panel.bivariate.title': 'Bivariate Analysis',
      'panel.composite.title': 'Compositing',
      'panel.compositing.title': 'Compositing',
      'panel.data.title': 'Data Overview',
      'panel.domain.title': 'Domain Modeling',
      'panel.litho.title': 'Lithology',
      'panel.multivariate.title': 'Multivariate Analysis',
      'panel.report.title': 'Report',
      'panel.spacing.title': 'Spacing Analysis',
      'panel.stats.title': 'Statistics',
      'panel.topcut.title': 'Top Cut Analysis',
      'panel.tutorial.title': 'Tutorial',
      'panel.upload.title': 'Upload Data',
      'quickaction.help': 'Help',
      'quickaction.projectMgr': 'Project Manager',
      'quickaction.upload': 'Upload Data',
      'section.autofit': 'Auto Fit',
      'section.next': 'Next',
      'section.prev': 'Previous',
      'section.reset': 'Reset',
      'status.dataNotLoaded': 'data not loaded',
      'step.bivariate': 'Bivariate',
      'step.compositing': 'Compositing',
      'step.domain': 'Domain',
      'step.import': 'Import',
      'step.inspection': 'Inspection',
      'step.litho': 'Lithology',
      'step.multivariate': 'Multivariate',
      'step.report': 'Report',
      'step.spacing': 'Spacing',
      'step.statistics': 'Statistics',
      'step.topcut': 'Top Cut',
      'shell.tabgroup.analysis': 'ANALYSIS',
      'shell.tabgroup.results': 'RESULTS',
      'table.addRow': '+ Add Row',
      'table.applyBdl': 'Apply BDL to all',
      'table.discard': 'Discard Changes',
      'table.next': 'Next ›',
      'table.prev': '‹ Prev',
      'validation.goFix': 'Go fix',
      'welcome.title': '👋 Welcome! Quick guided tour?',
      'welcome.body': 'Explore key features in 6 steps — no setup needed.',
      'welcome.cta': 'Start Tour →'
    }},
    id: {{
      'nav.tour': 'Tour', 'nav.glossary': 'Glosarium', 'nav.help': 'Bantuan', 'nav.profile': 'Proyek & profil',
      'nav.ai': 'AI', 'nav.aiTitle': 'Obrolan AI & Konek Claude',
      'nav.theme': 'Tema', 'nav.lang': 'Bahasa', 'nav.visit': 'orebit.id ↗', 'nav.analysis': 'Analisis', 'nav.results': 'Hasil', 'nav.workflow': 'Alur', 'nav.advanced': 'Lanjutan', 'nav.close': 'Tutup navigasi',
      'help.tour': 'Ikuti tour', 'help.glossary': 'Buka glosarium',
      'help.help': 'Bantuan & FAQ', 'help.theme': 'Ganti tema',
      'help.contactUs': 'Hubungi kami',
      'shell.offlineBanner': 'Mode offline — perhitungan lokal tetap jalan. Peta dan cek pembaruan dijeda.',
      'lang.picker.title': 'Pilih bahasa Anda',
      'lang.picker.subtitle': 'Bisa diubah kapan saja dari navbar.',
      'lang.picker.aria': 'Pemilih bahasa',
      'lang.picker.en.name': 'English', 'lang.picker.en.sub': 'Default',
      'lang.picker.id.name': 'Bahasa Indonesia', 'lang.picker.id.sub': 'Indonesia',
      'lang.picker.skip': 'Lanjut pakai bahasa browser',
      'qs.title': QS_TITLE_ID, 'qs.body': QS_BODY_ID, 'qs.cta': QS_CTA_ID,
      'help.bubble.title': 'Butuh bantuan?',
      'nav.hideSide': 'Sembunyikan sidebar', 'nav.showSide': 'Tampilkan sidebar',
      'help.links': 'Orebit', 'help.source': 'Kode sumber (AGPL-3.0)', 'help.support': 'Dukung Orebit',
      'help.privacy': 'Mengutamakan privasi: data diproses hanya di perangkat Anda.',
      'tab.dashboard': 'Dasbor', 'tab.import': 'Impor', 'tab.collar': 'Collar',
      'tab.survey': 'Survei', 'tab.assay': 'Assay', 'tab.geology': 'Geologi',
      'tab.validation': 'Validasi', 'tab.striplog': 'Strip Log', 'tab.section': 'Penampang',
      'tab.desurvey': 'Desurvey', 'tab.merge': 'Gabung', 'tab.composite': 'Komposit', 'tab.export': 'Ekspor',
      'shell.tabgroup.data': 'DATA', 'shell.tabgroup.processing': 'PROSES',
      'shell.tabgroup.visualization': 'VISUALISASI', 'shell.tabgroup.output': 'KELUARAN',
      'shell.tabgroup.tables': 'TABEL',
      'btn.assayTemplate': 'Unduh Template Assay',
      'btn.collarTemplate': 'Unduh Template Collar',
      'btn.downloadPdf': 'Unduh PDF',
      'btn.exportBundleFile': 'Ekspor Bundle (.orebit)',
      'btn.geologyTemplate': 'Unduh Template Geologi',
      'btn.importBundleFile': 'Impor Bundle (.orebit)',
      'btn.importOrebit': 'Impor bundle .orebit',
      'btn.openGdrive': 'Buka dari Google Drive',
      'btn.recompute': 'Hitung Ulang',
      'btn.recomputeMerge': 'Hitung Ulang Gabungan',
      'btn.resetSample': 'Reset ke Data Contoh',
      'btn.saveToProject': 'Simpan ke Proyek',
      'btn.surveyTemplate': 'Unduh Template Survei',
      'dash.exportBundle': 'Ekspor Bundle',
      'dash.importBundle': 'Impor Bundle',
      'dash.openProject': 'Buka Proyek',
      'desc.assay': 'Data assay: interval kadar per lubang bor.',
      'desc.collar': 'Data collar: ID lubang, koordinat, kedalaman.',
      'desc.desurvey': 'Desurvey Minimum Curvature — standar industri.',
      'desc.striplog': 'Strip log visual per lubang bor.',
      'desc.validation': 'Verifikasi koneksi di semua 4 tabel.',
      'estimation.globalMean': 'Rata-rata Global',
      'estimation.maxLocalBias': 'Bias Lokal Maks',
      'footer.brand': 'Orebit — Inteligensi Pertambangan',
      'glossary.title': 'Glosarium',
      'h3.11stepWorkflow': 'Alur Kerja 11 Langkah',
      'h3.autopilot': 'Mode Autopilot',
      'h3.decisionCriteria': 'Kriteria Keputusan',
      'h3.exportOptions': 'Opsi Ekspor',
      'h3.notSuitableFor': 'Tidak Cocok Untuk',
      'h3.suitableFor': 'Cocok Untuk',
      'h3.techGlossary': 'Glosarium Teknis',
      'header.subtitle': 'Eksplorasi · Dari collar/survei/assay/geologi mentah → lubang bor desurvey bersih',
      'help.title': 'Bantuan & Referensi Teknis',
      'hint.getStarted': 'Mulai',
      'hint.goal': 'Tujuan',
      'hint.privacy': 'Privasi: semua data tetap di browser.',
      'hint.standards': 'Standar',
      'hint.uploadFormat': 'Format Upload',
      'info.quickStart': 'Mulai Cepat',
      'kcmi.section1': 'KCMI Bagian 1',
      'loading.message': 'Memuat Orebit...',
      'nextstep.recommended': 'Langkah Selanjutnya',
      'panel.bivariate.title': 'Analisis Bivariat',
      'panel.composite.title': 'Komposit',
      'panel.compositing.title': 'Komposit',
      'panel.data.title': 'Ringkasan Data',
      'panel.domain.title': 'Pemodelan Domain',
      'panel.litho.title': 'Litologi',
      'panel.multivariate.title': 'Analisis Multivariat',
      'panel.report.title': 'Laporan',
      'panel.spacing.title': 'Analisis Spasi',
      'panel.stats.title': 'Statistik',
      'panel.topcut.title': 'Analisis Top Cut',
      'panel.tutorial.title': 'Tutorial',
      'panel.upload.title': 'Unggah Data',
      'quickaction.help': 'Bantuan',
      'quickaction.projectMgr': 'Manajer Proyek',
      'quickaction.upload': 'Unggah Data',
      'section.autofit': 'Sesuaikan Otomatis',
      'section.next': 'Berikutnya',
      'section.prev': 'Sebelumnya',
      'section.reset': 'Reset',
      'status.dataNotLoaded': 'data belum dimuat',
      'step.bivariate': 'Bivariat',
      'step.compositing': 'Komposit',
      'step.domain': 'Domain',
      'step.import': 'Impor',
      'step.inspection': 'Inspeksi',
      'step.litho': 'Litologi',
      'step.multivariate': 'Multivariat',
      'step.report': 'Laporan',
      'step.spacing': 'Spasi',
      'step.statistics': 'Statistik',
      'step.topcut': 'Top Cut',
      'shell.tabgroup.analysis': 'ANALISIS',
      'shell.tabgroup.results': 'HASIL',
      'table.addRow': '+ Tambah Baris',
      'table.applyBdl': 'Terapkan BDL ke semua',
      'table.discard': 'Buang Perubahan',
      'table.next': 'Berikutnya ›',
      'table.prev': '‹ Sebelumnya',
      'validation.goFix': 'Perbaiki',
      'welcome.title': '👋 Selamat datang! Ikuti tur singkat?',
      'welcome.body': 'Jelajahi fitur utama dalam 6 langkah — tanpa setup.',
      'welcome.cta': 'Mulai Tur →'
    }}
  }};
  const STORAGE_KEY = 'orebit.lang';
  const PICKER_SHOWN_KEY = 'orebit.lang.picker.shown';

  function detectDefault() {{
    // Runs while this script is evaluated, so an unguarded read aborted the whole shell
    // module under a blocked store; the page then never hid its loader.
    let saved = null;
    try {{ saved = localStorage.getItem(STORAGE_KEY); }} catch (e) {{}}
    if (saved && STRINGS[saved]) return saved;
    const nav = (navigator.language || 'en').toLowerCase();
    return nav.startsWith('id') ? 'id' : 'en';
  }}

  let currentLang = detectDefault();

  function t(key) {{
    const lang = typeof window.__lang === 'function' ? window.__lang() : currentLang;
    return (STRINGS[lang] && STRINGS[lang][key]) || STRINGS.en[key] || key;
  }}

  function applyI18n() {{
    const activeLang = typeof window.__lang === 'function' ? window.__lang() : (document.documentElement.getAttribute('lang') || currentLang);
    if (STRINGS[activeLang]) currentLang = activeLang;
    document.querySelectorAll('[data-orebit-i18n]').forEach(el => {{
      const key = el.getAttribute('data-orebit-i18n');
      el.textContent = t(key);
    }});
    document.querySelectorAll('[data-orebit-i18n-title]').forEach(el => {{
      const key = el.getAttribute('data-orebit-i18n-title');
      el.setAttribute('title', t(key));
    }});
    document.querySelectorAll('[data-orebit-i18n-aria]').forEach(el => {{
      const key = el.getAttribute('data-orebit-i18n-aria');
      el.setAttribute('aria-label', t(key));
    }});
    const railToggle = document.querySelector('.orebit-rail-toggle');
    if (railToggle && railToggle.__sync) railToggle.__sync();
    document.documentElement.setAttribute('lang', currentLang);
    updateLangToggle();
    if (typeof window.__orebitRefreshProfileMenu === 'function') {{
      try {{ window.__orebitRefreshProfileMenu(); }} catch (e) {{}}
    }}
    if (window.OrebitChat && typeof window.OrebitChat.refreshI18n === 'function') {{
      try {{ window.OrebitChat.refreshI18n(); }} catch (e) {{}}
    }}
  }}

  function updateLangToggle() {{
    const btn = document.getElementById('langToggle');
    if (!btn) return;
    btn.innerHTML = currentLang === 'en'
      ? '<span class="lang-active">EN</span><span class="lang-sep">·</span><span>ID</span>'
      : '<span>EN</span><span class="lang-sep">·</span><span class="lang-active">ID</span>';
    btn.setAttribute('title', currentLang === 'en'
      ? 'Switch to Bahasa Indonesia' : 'Switch to English');
  }}

  function setLang(lang) {{
    if (!STRINGS[lang]) return;
    currentLang = lang;
    localStorage.setItem(STORAGE_KEY, lang);
    applyI18n();
    // Bridge: call app-level i18n if it exists
    if (typeof window.applyLanguage === 'function') {{ try {{ window.applyLanguage(lang); }} catch(e){{}} }}
    else if (typeof window.__appSetLang === 'function') {{ try {{ window.__appSetLang(lang); }} catch(e){{}} }}
    // Bottom nav labels are created at init from the then-current language;
    // re-render them so toggling re-translates without a reload.
    if (typeof window.__updateMobileNavLabels === 'function') {{ try {{ window.__updateMobileNavLabels(); }} catch(e){{}} }}
    // Re-sync desktop breadcrumb (tab-active name) after app-level i18n
    const crumb = document.getElementById('orebitCrumb');
    if (crumb) {{
      const act = document.querySelector('nav.tabs .tab.active');
      crumb.textContent = act ? act.textContent.trim() : '';
    }}
    // Also sync app-level storage keys
    try {{ localStorage.setItem('lang', lang); localStorage.setItem('orebit_lang', lang); }} catch(e){{}}
  }}

  function toggleLang() {{
    setLang(currentLang === 'en' ? 'id' : 'en');
  }}

  /* ─── Lang picker modal ─── */
  function showLangPicker(onPick) {{
    if (document.querySelector('.lang-picker-overlay')) return;
    const overlay = document.createElement('div');
    overlay.className = 'lang-picker-overlay';
    overlay.innerHTML =
      '<div class="lang-picker" role="dialog" aria-label="' + t('lang.picker.aria') + '">' +
        '<h3>' + t('lang.picker.title') + '</h3>' +
        '<p>' + t('lang.picker.subtitle') + '</p>' +
        '<div class="lang-picker-options">' +
          '<button data-pick="en">' +
            '<span class="flag">🇬🇧</span>' +
            '<span class="name">' + STRINGS.en['lang.picker.en.name'] + '</span>' +
            '<span class="sub">' + STRINGS.en['lang.picker.en.sub'] + '</span>' +
          '</button>' +
          '<button data-pick="id">' +
            '<span class="flag">🇮🇩</span>' +
            '<span class="name">' + STRINGS.en['lang.picker.id.name'] + '</span>' +
            '<span class="sub">' + STRINGS.en['lang.picker.id.sub'] + '</span>' +
          '</button>' +
        '</div>' +
        '<button class="lang-picker-skip" data-pick="skip">' + t('lang.picker.skip') + '</button>' +
      '</div>';
    document.body.appendChild(overlay);
    if (typeof openModalDialog === 'function') {{
      openModalDialog(overlay.querySelector('.lang-picker'), {{
        overlay: overlay,
        label: t('lang.picker.aria'),
        close: function () {{ localStorage.setItem(PICKER_SHOWN_KEY, '1'); overlay.remove(); }}
      }});
    }}
    overlay.addEventListener('click', (e) => {{
      const pick = e.target.closest('[data-pick]');
      if (!pick) return;
      const v = pick.getAttribute('data-pick');
      if (v === 'en' || v === 'id') setLang(v);
      localStorage.setItem(PICKER_SHOWN_KEY, '1');
      overlay.remove();
      if (typeof onPick === 'function') {{
        try {{ onPick(v); }} catch (e) {{ console.warn('[orebit-v194] onPick:', e); }}
      }}
    }});
  }}

  function maybeShowPickerOnFirstVisit(onDone) {{
    // Storage can be blocked (privacy mode, partitioned context). An unguarded read here threw
    // out of init() before the page loader was hidden, leaving the whole app under the spinner.
    let shown = null, hasSaved = null;
    try {{
      shown = localStorage.getItem(PICKER_SHOWN_KEY);
      hasSaved = localStorage.getItem(STORAGE_KEY);
    }} catch (e) {{ return false; }}
    if (!shown && !hasSaved) {{
      setTimeout(() => showLangPicker(onDone), 700);
      return true;  // picker will show
    }}
    return false; // no picker
  }}

  /* ─── Header transformation ─── */
  function transformHeader() {{
    const header = document.querySelector('header.orebit-header');
    if (!header) return;
    const h1 = header.querySelector('h1');
    if (h1 && window.__OREBIT_RT__ && !h1.querySelector('.orebit-phase-pill')) {{
      h1.textContent = LABEL_EN + ' ';
      const pill = document.createElement('span');
      pill.className = 'orebit-phase-pill';
      pill.textContent = PHASE_PILL;
      h1.appendChild(pill);
    }}
    const toolbar = header.querySelector('.toolbar');
    // NOTE: language toggle is the template's #lang-switch button (wired by orebit-shared.js
    // applyLanguage, which translates BOTH data-i18n and data-orebit-i18n incl. section labels).
    // We deliberately do NOT inject a second #langToggle here — having two language controls
    // confused users and overflowed the mobile navbar. Single source: #lang-switch.
    // Mark Tour/Glossary/Help in toolbar with collapse-mobile attr (hidden on small screens)
    if (toolbar) {{
      Array.from(toolbar.querySelectorAll('button, .glossary-trigger')).forEach(b => {{
        const txt = (b.textContent || '').toLowerCase();
        if (/tour|glossary|glosarium|help|bantuan/i.test(txt)) {{
          b.setAttribute('data-orebit-collapse-mobile', '');
        }}
      }});
    }}

    // ── Move Undo + Glossary from header toolbar to sidebar footer (preview parity) ──
    relocateToolbarToRail(header);

    // ── Header search affordance (Ctrl+K hook; opens glossary/help search if present) ──
    injectHeaderSearch(header);

    // injectDocsLink(header) removed 2026-09-04: Tuan pointed out the header
    // "Documentation" link and the help menu's "Cari dokumentasi" show the
    // same thing. Verified: the embedded panel renders the identical content
    // geosuite.orebit.id/docs is built from (help_panel.js's own docstring
    // says so), has its own search box and 28 nav entries -- a full browser,
    // not a stub -- and works without internet, which the external link
    // does not. The embedded version is a strict superset, so the external
    // link added a second door to the same room with none of its own value.

    // ── Profile / project avatar (user profile + active project summary) ──
    injectProfileAvatar(header);

    // ── Breadcrumb: reflect the active tab name beside the pill ──
    injectBreadcrumb(header);

    // ── Pointer click on brand / crumb returns cleanly to Dashboard without changing Tab order ──
    var brandEl = header.querySelector('.brand');
    if (brandEl && !brandEl.dataset.orebitDashBound) {{
      brandEl.dataset.orebitDashBound = '1';
      brandEl.addEventListener('click', function(e) {{
        if (e.target.closest('button, a, input, select, #journeyMode')) return;
        if (typeof window.__resourceQuickView !== 'undefined') window.__resourceQuickView = 'result';
        if (typeof window.showTab === 'function') window.showTab(1);
        if (typeof window.renderResultSummary === 'function' && typeof window.safeRender === 'function') {{
          window.safeRender('result summary', window.renderResultSummary);
        }}
      }});
    }}

    // Section labels are now defined directly in each app's template.html nav
    // (single source of truth, 4 clean groups). The old addTabSections() injector
    // created DUPLICATE labels + an empty "Processing" group, so it is disabled.
    // addTabSections();
  }}

  function relocateToolbarToRail(header) {{
    const rail = document.querySelector('nav.tabs');
    const toolbar = header && header.querySelector('.toolbar');
    if (!rail || !toolbar) return;
    if (rail.querySelector('.orebit-rail-foot')) return; // idempotent
    const foot = document.createElement('div');
    foot.className = 'orebit-rail-foot';
    // Find the Undo + Glossary buttons by id / text, move them down
    const undoBtn = toolbar.querySelector('#undoBtn');
    const glossBtn = Array.from(toolbar.querySelectorAll('button, .glossary-trigger'))
      .find(b => /glossary|glosarium/i.test(b.textContent || ''));
    [undoBtn, glossBtn].forEach(b => {{ if (b) foot.appendChild(b); }});
    if (foot.children.length) rail.appendChild(foot);
  }}

  function injectHeaderSearch(header) {{
    // The magnifier button is gone (2026-09-04); only the Ctrl+K shortcut
    // remains. It read "Search · Ctrl+K" behind a magnifier icon but opened
    // a modal titled "Glossary" -- a terminology list, not a search over the
    // user's data. A geologist reasonably reads a magnifier in an app header
    // as "find my holes/columns", so the control promised one thing and did
    // another. The same action now lives in the help menu, named for what it
    // actually is ("Browse glossary"), which is also where someone looks for
    // terminology help.
    //
    // The keyboard shortcut is kept: it costs no screen space, it is what
    // power users already have in their fingers, and unlike an icon a
    // shortcut makes no visual promise about what it opens.
    if (window.innerWidth <= 768) return;
    if (window.__orebitSearchKeyBound) return;
    window.__orebitSearchKeyBound = true;
    document.addEventListener('keydown', function(e) {{
      if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) {{ e.preventDefault(); openSearch(); }}
    }});
  }}
  function openSearch() {{
    // Reuse glossary search if available, else help; both are existing surfaces.
    if (typeof openGlossary === 'function') {{ openGlossary(); return; }}
    if (typeof openHelp === 'function') {{ openHelp(); return; }}
  }}

  function injectDocsLink(header) {{
    const toolbar = header.querySelector('.toolbar');
    if (!toolbar) return;
    // Already present (either injected by us or present in the source HTML).
    if (toolbar.querySelector('a.orebit-docs-link') || toolbar.querySelector('a[href*="geosuite.orebit.id/docs"]')) return;
    const themeToggle = toolbar.querySelector('#themeToggle');
    const link = document.createElement('a');
    link.href = 'https://geosuite.orebit.id/docs';
    link.target = '_blank';
    link.rel = 'noopener';
    link.className = 'orebit-link orebit-docs-link';
    link.title = document.documentElement.lang === 'id' ? 'Dokumentasi' : 'Documentation';
    link.innerHTML = '<svg class="lucide-icon" viewBox="0 0 24 24" aria-hidden="true" style="width:14px;height:14px;"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg> <span>' + (document.documentElement.lang === 'id' ? 'Dokumentasi' : 'Documentation') + '</span>';
    // Icon-only on mobile so ID toggle + profile avatar stay on-screen
    if (!document.getElementById('orebit-docs-link-css')) {{
      const st = document.createElement('style');
      st.id = 'orebit-docs-link-css';
      st.textContent = '@media (max-width: 768px){{header.orebit-header .toolbar a[href*="geosuite.orebit.id/docs"] span{{display:none !important}}header.orebit-header .toolbar a[href*="geosuite.orebit.id/docs"]{{width:44px !important;min-width:44px !important;justify-content:center !important;padding:8px 0 !important}}}}';
      document.head.appendChild(st);
    }}
    if (themeToggle) {{
      themeToggle.insertAdjacentElement('afterend', link);
    }} else {{
      toolbar.appendChild(link);
    }}
    // Keep visible on mobile (no data-orebit-collapse-mobile attribute).
  }}

  function injectProfileAvatar(header) {{
    const toolbar = header.querySelector('.toolbar');
    if (!toolbar || toolbar.querySelector('.orebit-avatar')) return;
    var prof = getOrebitProfile();
    var initials = (prof.initials || 'GK');
    const av = document.createElement('button');
    var VERSION = document.querySelector('meta[name="product-version"]')?.getAttribute('content') || "1.9.4";
    window.OREBBIT_VERSION = VERSION;

    // ── Update check (2026-09-06) ───────────────────────────────────────
    // A Desktop Edition EXE is frozen at whatever version was downloaded and
    // had no way to learn a newer one exists: the profile menu showed the
    // running version and a "Check for Updates" link the user had to click,
    // visit, and compare by eye. If they never clicked, they never knew.
    //
    // One request, on open, for the version-discovery file the repo already
    // maintains. It sends nothing about the user or their data -- it is a GET
    // for a 4-line JSON file -- but it IS a network call in a product sold as
    // offline, so it is deliberately the only one, it is never retried, and
    // every failure path is silent: no connection, blocked, malformed answer
    // or an older/equal version all leave the menu exactly as it looks today.
    //
    // Silence on failure matters more than it sounds. The alternative — an
    // error or "couldn't check" line — would punish the offline case, which
    // for this product is normal use rather than a fault.
    function _cmpVer(a, b) {{
      var pa = String(a).replace(/^v/, '').split('.').map(Number);
      var pb = String(b).replace(/^v/, '').split('.').map(Number);
      for (var i = 0; i < Math.max(pa.length, pb.length); i++) {{
        var x = pa[i] || 0, y = pb[i] || 0;
        if (x !== y) return x > y ? 1 : -1;
      }}
      return 0;
    }}
    window.__orebitLatest = null;
    (function checkForUpdate() {{
      try {{
        // Desktop uses loopback HTTP; local source builds often use localhost.
        var local = location.protocol === 'file:' ||
          /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ||
          !!window.__OREBIT_RT__;
        var base = local ? '{PRODUCT_BASE_URL}' : '';
        fetch(base + '/03-latest.json', {{ cache: 'no-store' }})
          .then(function (r) {{ return r.ok ? r.json() : null; }})
          .then(function (j) {{
            if (!j || !j.version) return;
            if (_cmpVer(j.version, VERSION) > 0) {{
              window.__orebitLatest = j.version;
              var dot = document.querySelector('.orebit-avatar');
              if (dot) dot.classList.add('orebit-has-update');
            }}
          }})
          .catch(function () {{}});
      }} catch (e) {{}}
    }})();
    var projectSvg = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>';
    function makeProjectIcon() {{
      var ns = 'http://www.w3.org/2000/svg', el = document.createElementNS(ns, 'svg'), p = document.createElementNS(ns, 'path');
      el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('width', '18'); el.setAttribute('height', '18');
      el.setAttribute('fill', 'none'); el.setAttribute('stroke', 'currentColor'); el.setAttribute('stroke-width', '1.8');
      el.setAttribute('stroke-linecap', 'round'); el.setAttribute('stroke-linejoin', 'round'); el.setAttribute('aria-hidden', 'true');
      p.setAttribute('d', 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z');
      el.appendChild(p);
      return el;
    }}
    av.type = 'button';
    av.id = 'orebitProfileBtn';
    av.className = 'orebit-avatar';
    av.setAttribute('data-orebit-i18n-aria', 'nav.profile');
    av.setAttribute('aria-label', t('nav.profile'));
    av.setAttribute('aria-haspopup', 'menu');
    av.setAttribute('aria-expanded', 'false');
    av.setAttribute('aria-controls', 'orebitProfileMenu');
    av.title = (prof.custom ? prof.name : (document.documentElement.lang === 'id' ? 'Proyek lokal' : 'Local project')) + ' · ' + LABEL_EN;
    // The app has no accounts; use a clean project icon unless custom user initials exist.
    if (prof.custom) av.textContent = initials;
    else av.replaceChildren(makeProjectIcon());

    const aiBtn = document.createElement('button');
    aiBtn.type = 'button';
    aiBtn.id = 'orebitAiHeaderBtn';
    aiBtn.className = 'orebit-ai-header-btn';
    aiBtn.setAttribute('data-orebit-i18n-aria', 'nav.aiTitle');
    aiBtn.setAttribute('data-orebit-i18n-title', 'nav.aiTitle');
    aiBtn.setAttribute('aria-label', t('nav.aiTitle'));
    aiBtn.title = t('nav.aiTitle');
    const aiLbl = document.createElement('span');
    aiLbl.className = 'orebit-ai-lbl';
    aiLbl.setAttribute('data-orebit-i18n', 'nav.ai');
    aiLbl.textContent = t('nav.ai');
    const aiDot = document.createElement('span');
    aiDot.className = 'orebit-ai-dot';
    aiDot.setAttribute('aria-hidden', 'true');
    aiBtn.append(aiLbl, aiDot);
    toolbar.appendChild(aiBtn);
    toolbar.appendChild(av);

    const backdrop = document.createElement('div');
    backdrop.className = 'orebit-profile-backdrop';
    const menu = document.createElement('div');
    menu.id = 'orebitProfileMenu';
    menu.className = 'orebit-profile-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('data-orebit-i18n-aria', 'nav.profile');
    menu.setAttribute('aria-label', t('nav.profile'));
    document.body.appendChild(backdrop);
    document.body.appendChild(menu);

    let mcpState = {{ enabled: false, url: null, token: null, bridgePath: null, claudeDesktopConfig: null, busy: false, error: '', copied: '' }};
    let profileView = 'menu';
    let menuOpener = av;

    function syncAiHeaderBtn() {{
      var chatOn = !!(window.OrebitChat && typeof window.OrebitChat.isActive === 'function' && window.OrebitChat.isActive());
      aiBtn.classList.toggle('is-active', !!(mcpState.enabled || chatOn));
    }}
    window.__orebitSyncAiHeaderBtn = syncAiHeaderBtn;
    syncAiHeaderBtn();

    function mcpTr(key, enFb, idFb) {{
      if (typeof window.__t === 'function') {{
        var v = window.__t('mcp.' + key);
        if (v && v !== 'mcp.' + key) return v;
      }}
      var lang = typeof window.__lang === 'function' ? window.__lang() : (document.documentElement.lang || currentLang);
      return lang === 'id' ? (idFb || enFb) : enFb;
    }}

    async function mcpCall(action) {{
      if (!_mcpBridge || !_mcpBridge.bridgeId) {{
        var api = window.pywebview && window.pywebview.api;
        var fnMap = {{ status: 'mcp_status', enable: 'mcp_enable', disable: 'mcp_disable', rotate: 'mcp_rotate_token' }};
        if (api && typeof api[fnMap[action]] === 'function') return await api[fnMap[action]]();
        throw new Error(mcpTr('error', 'Could not update local MCP server.', 'Gagal memperbarui server MCP lokal.'));
      }}
      var res = await fetch('/__mcp/control', {{
        method: 'POST',
        headers: {{ 'Content-Type': 'application/json', 'X-Orebit-Bridge': _mcpBridge.bridgeId }},
        body: JSON.stringify({{ action: action }})
      }});
      if (!res.ok) throw new Error(mcpTr('error', 'Could not update local MCP server.', 'Gagal memperbarui server MCP lokal.'));
      return await res.json();
    }}

    function syncMcpState(data) {{
      mcpState.enabled = !!(data && data.enabled);
      mcpState.url = (data && data.url) || null;
      mcpState.token = (data && data.token) || null;
      mcpState.bridgePath = (data && data.bridgePath) || null;
      mcpState.claudeDesktopConfig = (data && data.claudeDesktopConfig) || null;
      mcpState.error = (data && data.error) || '';
      if (mcpState.enabled) startMcpBridge(); else stopMcpBridge();
      syncAiHeaderBtn();
    }}

    function close(restoreFocus) {{
      var wasOpen = menu.classList.contains('open');
      profileView = 'menu';
      menu.classList.remove('open'); backdrop.classList.remove('open'); av.setAttribute('aria-expanded', 'false');
      if (wasOpen && restoreFocus && menuOpener && menuOpener.isConnected) menuOpener.focus({{ preventScroll: true }});
      menuOpener = av;
    }}
    function render(focusTarget) {{
      profileView = 'menu';
      var st = getProjectStats();
      var isId = (document.documentElement.lang === 'id');
      var L = isId
        ? {{ projectGroup:'Proyek', displayGroup:'Tampilan & alat', aboutGroup:'Tentang', localTitle:'Proyek lokal', localSub:'Tanpa akun · hanya di perangkat ini', openProject:'Buka project', importBundle:'Import bundle', exportBundle:'Export bundle', theme:'Ganti tema', edit:'Edit profil', save:'Simpan', cancel:'Batal', name:'Nama', company:'Perusahaan', role:'Peran' }}
        : {{ projectGroup:'Project', displayGroup:'Display & tools', aboutGroup:'About', localTitle:'Local project', localSub:'No account · stored on this device', openProject:'Open project', importBundle:'Import bundle', exportBundle:'Export bundle', theme:'Toggle theme', edit:'Edit profile', save:'Save', cancel:'Cancel', name:'Name', company:'Company', role:'Role' }};
      var headBadge = prof.custom ? esc(initials) : projectSvg;
      var headTitle = prof.custom ? esc(prof.name) : esc(L.localTitle);
      var headSub = prof.custom ? (esc(prof.role) + (prof.company ? ' · ' + esc(prof.company) : '')) : esc(L.localSub);
      menu.innerHTML =
        '<div class="orebit-profile-head">'
          + '<div class="pa" aria-hidden="true">' + headBadge + '</div>'
          + '<div style="flex:1;min-width:0;"><div class="pn">' + headTitle + '</div><div class="pr">' + headSub + '</div></div>'
          + '<button type="button" role="menuitem" class="orebit-profile-edit" data-act="edit" title="' + esc(L.edit) + '" aria-label="' + esc(L.edit) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg></button>'
        + '</div>'
        + '<div class="orebit-profile-sec" data-profile-group="project">'
          + '<div class="lbl">' + esc(L.projectGroup) + '</div>'
          + '<div class="orebit-profile-row"><span class="k">' + esc(st.nameLabel) + '</span><span class="v">' + esc(st.projectName) + '</span></div>'
          + '<div class="orebit-profile-row"><span class="k">' + esc(st.rowsLabel) + '</span><span class="v num">' + st.rows + '</span></div>'
          + '<div class="orebit-profile-row"><span class="k">' + esc(st.stageLabel) + '</span><span class="v">' + PHASE_PILL + '</span></div>'
          + '<button type="button" role="menuitem" class="orebit-profile-act" data-act="open"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg><span>' + esc(L.openProject) + '</span></button>'
          + '<button type="button" role="menuitem" class="orebit-profile-act" data-act="import"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg><span>' + esc(L.importBundle) + '</span></button>'
          + '<button type="button" role="menuitem" class="orebit-profile-act" data-act="export"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg><span>' + esc(L.exportBundle) + '</span></button>'
        + '</div>'
        + '<div class="orebit-profile-sec" data-profile-group="display" style="padding:6px 0;border-top:1px solid var(--border,#e2e8f0);">'
          + '<div class="lbl">' + esc(L.displayGroup) + '</div>'
          + '<button type="button" role="menuitem" class="orebit-profile-act" data-act="theme"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg><span>' + esc(L.theme) + '</span></button>'
        + '</div>'
        + '<div class="orebit-profile-sec" data-profile-group="about" style="padding:2px 0;border-top:1px solid var(--border,#e2e8f0);margin-top:2px;">'
          + '<div class="lbl">' + esc(L.aboutGroup) + '</div>'
          + '<div style="padding:4px 16px 2px;font-size:11px;color:var(--fg-mute,#94a3b8);"><span style="font-weight:600;color:var(--accent,#0d9488);">GeoSuite</span> ' + (VERSION.indexOf('v') === 0 ? VERSION : 'v' + VERSION)
            + (window.__orebitLatest
                ? ' <span style="color:var(--accent,#0d9488);font-weight:600;">&#9679; ' + esc(window.__orebitLatest)
                  + (isId ? ' tersedia' : ' available') + '</span>'
                : '')
            + '</div>'
          + '<a role="menuitem" href="{GITHUB_RELEASES_URL}" target="_blank" class="orebit-profile-act" style="text-decoration:none;color:inherit;" rel="noopener"><span><span aria-hidden="true">⟳</span> ' + (isId ? 'Cek Pembaruan' : 'Check for Updates') + '</span></a>'
          + '<a role="menuitem" href="https://orebit.id" target="_blank" class="orebit-profile-act" style="text-decoration:none;color:inherit;" rel="noopener"><span><span aria-hidden="true">↗</span> orebit.id</span></a>'
          + '<a role="menuitem" href="https://github.com/ghoziankarami/geosuite" target="_blank" class="orebit-profile-act" style="text-decoration:none;color:inherit;" rel="noopener"><span><span aria-hidden="true">⌘</span> ' + (isId ? 'Kode Sumber (AGPL-3.0)' : 'Source Code (AGPL-3.0)') + '</span></a>'
          + '<div class="orebit-profile-upgrade" style="margin:6px 12px 4px;padding:0;text-align:left;"><a role="menuitem" href="{SUPPORT_URL}" target="_blank" rel="noopener" style="display:inline-block;padding:6px 12px;border-radius:6px;background:#087e82;color:#fff;font-size:12px;font-weight:600;text-decoration:none;"><span aria-hidden="true">💚</span> ' + (isId ? 'Dukung Orebit' : 'Support Orebit') + '</a></div>'
          + '<div style="padding:4px 16px 8px;font-size:11px;color:var(--fg-mute,#64748b);">' + (isId ? 'Mengutamakan privasi: data diproses hanya di perangkat Anda.' : 'Privacy-first: data is processed only on your device.') + '</div>'
        + '</div>';
      var actSecs = menu.querySelectorAll('.orebit-profile-sec');
      var chatSec = actSecs[1];
      if (chatSec) {{
        var chatActive = !!(window.OrebitChat && typeof window.OrebitChat.isActive === 'function' && window.OrebitChat.isActive());
        var chatBtn = document.createElement('button');
        chatBtn.type = 'button';
        chatBtn.id = 'orebitChatMenuBtn';
        chatBtn.className = 'orebit-profile-act';
        chatBtn.setAttribute('role', 'menuitem');
        chatBtn.setAttribute('data-act', 'ai-chat');
        var chatLbl = document.createElement('span');
        chatLbl.textContent = mcpTr('chatMenu', 'AI Chat', 'Obrolan AI');
        if (typeof window.__t === 'function') {{
          var ct = window.__t('chat.menuItem');
          if (ct && ct !== 'chat.menuItem') chatLbl.textContent = ct;
        }}
        var chatBadge = document.createElement('span');
        chatBadge.className = 'orebit-mcp-badge orebit-chat-badge' + (chatActive ? ' on' : '');
        chatBadge.textContent = chatActive ? mcpTr('statusOn', 'Active', 'Aktif') : mcpTr('statusOff', 'Off', 'Mati');
        chatBtn.append(chatLbl, chatBadge);
        chatSec.appendChild(chatBtn);
      }}
      if (isDesktopRuntime()) {{
        var acts = menu.querySelectorAll('.orebit-profile-sec');
        var actSec = acts[1];
        if (actSec) {{
          var mcpBtn = document.createElement('button');
          mcpBtn.type = 'button';
          mcpBtn.id = 'orebitMcpMenuBtn';
          mcpBtn.className = 'orebit-profile-act';
          mcpBtn.setAttribute('role', 'menuitem');
          mcpBtn.setAttribute('data-act', 'mcp');
          var lblSpan = document.createElement('span');
          lblSpan.textContent = mcpTr('menuItem', 'Local MCP server', 'Server MCP lokal');
          var badge = document.createElement('span');
          badge.className = 'orebit-mcp-badge' + (mcpState.enabled ? ' on' : '');
          badge.textContent = mcpState.enabled ? mcpTr('statusOn', 'Active', 'Aktif') : mcpTr('statusOff', 'Off', 'Mati');
          mcpBtn.append(lblSpan, badge);
          actSec.appendChild(mcpBtn);
        }}
      }}
      menu.querySelectorAll('.orebit-profile-act, .orebit-profile-edit').forEach(function(b) {{
        b.addEventListener('click', function() {{
          var a = b.getAttribute('data-act');
          if (a === 'edit') {{ renderEdit(L); return; }}
          if (a === 'mcp') {{
            renderMcp();
            mcpCall('status').then(function(d) {{ syncMcpState(d); if (profileView === 'mcp') renderMcp(); }}).catch(function() {{}});
            return;
          }}
          if (a === 'ai-chat') {{
            close(false);
            if (window.OrebitChat && typeof window.OrebitChat.open === 'function') window.OrebitChat.open(av);
            return;
          }}
          close(false);
          if (a === 'theme' && typeof toggleTheme === 'function') toggleTheme();
          else if (a === 'open') {{ if (typeof openProjectManager === 'function') openProjectManager(av); else if (typeof openProject === 'function') openProject(); }}
          else if (a === 'import') {{ if (typeof importBundle === 'function') importBundle(); else if (typeof openProjectManager === 'function') openProjectManager(av); }}
          else if (a === 'export') {{ if (typeof exportBundle === 'function') exportBundle(); else if (typeof exportProject === 'function') exportProject(); }}
        }});
      }});
      if (focusTarget === 'first') menu.querySelector('[role="menuitem"]')?.focus({{ preventScroll: true }});
      else if (focusTarget === 'last') {{ var items = menu.querySelectorAll('[role="menuitem"]'); items[items.length - 1]?.focus({{ preventScroll: true }}); }}
      else if (focusTarget === 'edit') menu.querySelector('.orebit-profile-edit')?.focus({{ preventScroll: true }});
    }}
    function renderMcp() {{
      if (!isDesktopRuntime()) {{ render(); return; }}
      profileView = 'mcp';
      var sec = document.createElement('div');
      sec.className = 'orebit-profile-sec orebit-mcp-panel';
      var head = document.createElement('div');
      head.className = 'orebit-mcp-head';
      var backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'orebit-mcp-back';
      backBtn.textContent = '← ' + mcpTr('back', 'Back', 'Kembali');
      backBtn.addEventListener('click', function() {{ render('first'); }});
      var titleEl = document.createElement('strong');
      titleEl.style.fontSize = '13px';
      titleEl.textContent = mcpTr('title', 'Local MCP Server', 'Server MCP Lokal');
      var badge = document.createElement('span');
      badge.id = 'orebitMcpStatus';
      badge.className = 'orebit-mcp-badge' + (mcpState.enabled ? ' on' : '');
      badge.textContent = mcpState.enabled ? mcpTr('statusOn', 'Active', 'Aktif') : mcpTr('statusOff', 'Off', 'Mati');
      head.append(backBtn, titleEl, badge);
      sec.appendChild(head);

      var toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.id = 'orebitMcpToggle';
      toggleBtn.className = 'orebit-mcp-toggle' + (mcpState.enabled ? ' on' : '');
      toggleBtn.disabled = mcpState.busy;
      toggleBtn.textContent = mcpState.enabled
        ? mcpTr('disable', 'Disable MCP server', 'Nonaktifkan server MCP')
        : mcpTr('enable', 'Enable MCP server', 'Aktifkan server MCP');
      toggleBtn.addEventListener('click', async function() {{
        mcpState.busy = true; mcpState.error = ''; mcpState.copied = ''; renderMcp();
        try {{
          var res = await mcpCall(mcpState.enabled ? 'disable' : 'enable');
          syncMcpState(res);
        }} catch (e) {{
          mcpState.error = (e && e.message) || mcpTr('error', 'Could not update local MCP server.', 'Gagal memperbarui server MCP lokal.');
        }}
        mcpState.busy = false;
        if (profileView === 'mcp') renderMcp();
      }});
      sec.appendChild(toggleBtn);

      if (mcpState.enabled && mcpState.url) {{
        var copyText = function(val, tag) {{
          if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {{
            navigator.clipboard.writeText(val).catch(function() {{}});
          }}
          mcpState.copied = tag;
          if (profileView === 'mcp') renderMcp();
        }};
        var mkField = function(id, labelText, value, tag, withRotate) {{
          var wrap = document.createElement('div');
          wrap.className = 'orebit-mcp-field';
          var lbl = document.createElement('label');
          lbl.setAttribute('for', id);
          lbl.textContent = labelText;
          var row = document.createElement('div');
          row.className = 'orebit-mcp-row';
          var inp = document.createElement('input');
          inp.id = id; inp.type = 'text'; inp.readOnly = true; inp.value = value || '';
          var copyBtn = document.createElement('button');
          copyBtn.type = 'button'; copyBtn.className = 'orebit-mcp-btn';
          copyBtn.setAttribute('data-mcp-copy', tag);
          copyBtn.textContent = mcpState.copied === tag ? mcpTr('copied', 'Copied', 'Tersalin') : mcpTr('copy', 'Copy', 'Salin');
          copyBtn.addEventListener('click', function() {{ copyText(inp.value, tag); }});
          row.append(inp, copyBtn);
          wrap.append(lbl, row);
          if (withRotate) {{
            var rotBtn = document.createElement('button');
            rotBtn.type = 'button'; rotBtn.id = 'orebitMcpRotate'; rotBtn.className = 'orebit-mcp-btn';
            rotBtn.disabled = mcpState.busy;
            rotBtn.textContent = mcpTr('rotate', 'Rotate token', 'Putar token');
            rotBtn.addEventListener('click', async function() {{
              mcpState.busy = true; mcpState.error = ''; mcpState.copied = ''; renderMcp();
              try {{ syncMcpState(await mcpCall('rotate')); }}
              catch (e) {{ mcpState.error = (e && e.message) || mcpTr('error', 'Could not update local MCP server.', 'Gagal memperbarui server MCP lokal.'); }}
              mcpState.busy = false;
              if (profileView === 'mcp') renderMcp();
            }});
            wrap.appendChild(rotBtn);
          }}
          return wrap;
        }};
        sec.appendChild(mkField('orebitMcpUrl', mcpTr('urlLabel', 'Endpoint (127.0.0.1 only)', 'Endpoint (hanya 127.0.0.1)'), mcpState.url, 'url', false));
        sec.appendChild(mkField('orebitMcpToken', mcpTr('tokenLabel', 'One-time Bearer token', 'Token Bearer sekali pakai'), mcpState.token || '', 'token', true));
        if (mcpState.token) {{
          var toolCount = (window.__orebitDesktopCommands || window.OrebitCommands)?.list().length || 0;
          var readyEl = document.createElement('p');
          readyEl.id = 'orebitMcpToolsReady';
          readyEl.className = 'orebit-mcp-tools-ready';
          readyEl.textContent = mcpTr(
            'toolsReady',
            '{{count}} GeoSuite tools ready. Paste the command in Terminal.',
            '{{count}} alat GeoSuite siap. Tempel perintah di Terminal.'
          ).replace('{{count}}', String(toolCount));
          sec.appendChild(readyEl);

          var connectWrap = document.createElement('div');
          connectWrap.className = 'orebit-mcp-connect-acts';
          var bridgeArgs = ' -- uv run --no-project --quiet "$HOME/.orebit/geosuite-mcp-bridge.py"';
          var cliCmd = 'claude mcp add --scope user orebit-geosuite' + bridgeArgs;
          var jsonCfg = JSON.stringify({{ mcpServers: {{ 'orebit-geosuite': {{ url: mcpState.url, headers: {{ Authorization: 'Bearer ' + mcpState.token }} }} }} }});
          var cdCfg = JSON.stringify(mcpState.claudeDesktopConfig || {{ mcpServers: {{ 'orebit-geosuite': {{ command: 'uv', args: ['run', '--no-project', '--quiet', mcpState.bridgePath || '$HOME/.orebit/geosuite-mcp-bridge.py'] }} }} }}, null, 2);
          var mkCopyAction = function(id, tag, key, enLabel, idLabel, val) {{
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.id = id;
            btn.className = 'orebit-mcp-btn';
            btn.textContent = mcpState.copied === tag ? mcpTr('copied', 'Copied', 'Tersalin') : mcpTr(key, enLabel, idLabel);
            btn.addEventListener('click', function() {{ copyText(val, tag); }});
            return btn;
          }};
          connectWrap.appendChild(mkCopyAction('orebitMcpCopyClaudeCode', 'claude-code', 'copyClaudeCode', 'Copy Claude Code CLI', 'Salin CLI Claude Code', cliCmd));
          connectWrap.appendChild(mkCopyAction('orebitMcpCopyClaudeDesktop', 'claude-desktop', 'copyClaudeDesktop', 'Copy Claude Desktop JSON', 'Salin JSON Claude Desktop', cdCfg));
          connectWrap.appendChild(mkCopyAction('orebitMcpCopyCodex', 'codex', 'copyCodex', 'Copy Codex CLI', 'Salin CLI Codex', 'codex mcp add orebit-geosuite' + bridgeArgs));
          connectWrap.appendChild(mkCopyAction('orebitMcpCopyClaudeJson', 'claude-json', 'copyClaudeJson', 'Copy Cursor JSON', 'Salin JSON Cursor', jsonCfg));
          sec.appendChild(connectWrap);
        }}
      }}

      if (mcpState.error) {{
        var errEl = document.createElement('p');
        errEl.className = 'orebit-mcp-err';
        errEl.textContent = mcpState.error;
        sec.appendChild(errEl);
      }}
      var hint = document.createElement('p');
      hint.className = 'orebit-mcp-hint';
      hint.textContent = mcpState.enabled
        ? mcpTr('onHint', 'Local only. Confirm data access and PDF sharing in the app.', 'Hanya lokal. Konfirmasi akses data dan berbagi PDF di aplikasi.')
        : mcpTr('offHint', 'Off by default. Lets local desktop AI clients on this machine list and run OrebitCommands.', 'Mati secara default. Klien AI desktop lokal di perangkat ini dapat melihat dan menjalankan OrebitCommands.');
      sec.appendChild(hint);
      var chatSwitchBtn = document.createElement('button');
      chatSwitchBtn.type = 'button';
      chatSwitchBtn.id = 'orebitMcpOpenChatBtn';
      chatSwitchBtn.className = 'orebit-mcp-btn';
      chatSwitchBtn.textContent = mcpTr('openChat', 'Open AI Chat', 'Buka Obrolan AI');
      chatSwitchBtn.addEventListener('click', function() {{
        close(false);
        if (window.OrebitChat && typeof window.OrebitChat.open === 'function') window.OrebitChat.open(aiBtn);
      }});
      sec.appendChild(chatSwitchBtn);
      menu.replaceChildren(sec);
      var focusId = mcpState.copied === 'claude-code' ? 'orebitMcpCopyClaudeCode'
        : mcpState.copied === 'claude-desktop' ? 'orebitMcpCopyClaudeDesktop'
        : mcpState.copied === 'codex' ? 'orebitMcpCopyCodex'
        : mcpState.copied === 'claude-json' ? 'orebitMcpCopyClaudeJson' : null;
      var focusNode = focusId ? sec.querySelector('#' + focusId) : null;
      (focusNode || toggleBtn).focus({{ preventScroll: true }});
    }}
    window.__orebitRefreshProfileMenu = function() {{
      syncAiHeaderBtn();
      if (!menu.classList.contains('open')) return;
      if (profileView === 'mcp') renderMcp();
      else if (profileView === 'menu') render();
    }};
    window.__orebitSyncMcp = function() {{
      if (isDesktopRuntime() && _mcpBridge && _mcpBridge.bridgeId) {{
        mcpCall('status').then(function(d) {{ syncMcpState(d); }}).catch(function() {{}});
      }}
    }};
    window.__orebitStopMcp = function() {{ stopMcpBridge(); }};
    window.__orebitToggleDesktopAi = function() {{
      if (!isDesktopRuntime()) return;
      if (menu.classList.contains('open') && profileView === 'mcp') {{ close(true); return; }}
      menuOpener = aiBtn;
      renderMcp();
      menu.classList.add('open'); backdrop.classList.add('open'); av.setAttribute('aria-expanded', 'true');
      positionProfileMenu(aiBtn);
      mcpCall('status').then(function(d) {{ syncMcpState(d); if (profileView === 'mcp') renderMcp(); }}).catch(function() {{}});
    }};
    if (isDesktopRuntime() && _mcpBridge && _mcpBridge.bridgeId) {{
      mcpCall('status').then(function(d) {{ syncMcpState(d); }}).catch(function() {{}});
    }}
    function renderEdit(L) {{
      profileView = 'edit';
      var p = getOrebitProfile();
      menu.innerHTML =
        '<div class="orebit-profile-head"><div class="pa" aria-hidden="true">' + (p.custom ? esc(p.initials) : projectSvg) + '</div>'
          + '<div><div class="pn">' + esc(L.edit) + '</div><div class="pr">Local · Privacy-first</div></div></div>'
        + '<div class="orebit-profile-sec orebit-edit-form">'
          + '<label class="orebit-edit-lbl" for="opfName">' + esc(L.name) + '</label>'
          + '<input class="orebit-edit-inp" id="opfName" type="text" maxlength="40" value="' + esc(p.name) + '">'
          + '<label class="orebit-edit-lbl" for="opfCompany">' + esc(L.company) + '</label>'
          + '<input class="orebit-edit-inp" id="opfCompany" type="text" maxlength="50" value="' + esc(p.company || '') + '">'
          + '<label class="orebit-edit-lbl" for="opfRole">' + esc(L.role) + '</label>'
          + '<input class="orebit-edit-inp" id="opfRole" type="text" maxlength="40" value="' + esc(p.role) + '">'
          + '<div class="orebit-edit-btns">'
            + '<button type="button" class="orebit-edit-cancel" data-edit="cancel">' + esc(L.cancel) + '</button>'
            + '<button type="button" class="orebit-edit-save" data-edit="save">' + esc(L.save) + '</button>'
          + '</div>'
        + '</div>';
      var nameInp = menu.querySelector('#opfName');
      if (nameInp) nameInp.focus();
      menu.querySelector('[data-edit="cancel"]').addEventListener('click', function() {{ render('edit'); }});
      menu.querySelector('[data-edit="save"]').addEventListener('click', function() {{
        var nm = (menu.querySelector('#opfName').value || '').trim() || 'Geologist';
        var co = (menu.querySelector('#opfCompany').value || '').trim();
        var rl = (menu.querySelector('#opfRole').value || '').trim() || 'Local user · Privacy-first';
        var ini = nm.split(/\s+/).map(function(w){{return w[0];}}).join('').slice(0,2).toUpperCase() || 'GK';
        try {{ localStorage.setItem('orebit_profile', JSON.stringify({{ name:nm, company:co, role:rl, initials:ini }})); }} catch(e) {{}}
        prof = getOrebitProfile(); initials = prof.initials;
        av.textContent = initials; av.title = prof.name + ' · ' + LABEL_EN;
        render('edit');
      }});
    }}
    function positionProfileMenu(anchor) {{
      var r = (anchor && anchor.getBoundingClientRect) ? anchor.getBoundingClientRect() : {{ bottom: 0, right: 0, width: 0, height: 0 }};
      var mw = menu.offsetWidth || Math.min(300, innerWidth - 24);
      if (!r.width && !r.height) {{
        menu.style.top = '10px';
        menu.style.right = '12px';
        menu.style.maxHeight = Math.max(180, innerHeight - 24) + 'px';
        return;
      }}
      menu.style.top = Math.min(r.bottom + 6, Math.max(8, innerHeight - 140)) + 'px';
      menu.style.right = Math.max(8, Math.min(innerWidth - r.right, innerWidth - mw - 8)) + 'px';
      menu.style.maxHeight = Math.max(140, innerHeight - r.bottom - 16) + 'px';
    }}
    function openProfile(focusWhich) {{
      menuOpener = av;
      render(focusWhich);
      menu.classList.add('open'); backdrop.classList.add('open'); av.setAttribute('aria-expanded', 'true');
      positionProfileMenu(av);
      if (focusWhich === 'first') menu.querySelector('[role="menuitem"]')?.focus({{ preventScroll: true }});
      else if (focusWhich === 'last') {{ var items = menu.querySelectorAll('[role="menuitem"]'); items[items.length - 1]?.focus({{ preventScroll: true }}); }}
    }}
    aiBtn.addEventListener('click', function(e) {{
      e.stopPropagation();
      if (isDesktopRuntime()) {{
        if (menu.classList.contains('open') && profileView === 'mcp') {{ close(true); return; }}
        menuOpener = aiBtn;
        renderMcp();
        menu.classList.add('open'); backdrop.classList.add('open'); av.setAttribute('aria-expanded', 'true');
        positionProfileMenu(aiBtn);
        mcpCall('status').then(function(d) {{ syncMcpState(d); if (profileView === 'mcp') renderMcp(); }}).catch(function() {{}});
        return;
      }}
      close(false);
      if (window.OrebitChat && typeof window.OrebitChat.open === 'function') window.OrebitChat.open(aiBtn);
    }});
    av.addEventListener('click', function(e) {{
      e.stopPropagation();
      if (menu.classList.contains('open')) {{ close(false); return; }}
      openProfile('first');
    }});
    backdrop.addEventListener('click', function() {{ close(false); }});
    _bindMenuKeyboard(av, menu, function() {{ return menu.classList.contains('open'); }}, function(open, restore) {{
      if (open) openProfile(restore === 'last' ? 'last' : 'first');
      else close(!!restore);
    }});
  }}

  function getOrebitProfile() {{
    var name = 'Geologist', role = 'Local user · Privacy-first', initials = 'GK', company = '';
    var custom = false;
    try {{
      var raw = localStorage.getItem('orebit_profile');
      if (raw) {{ var p = JSON.parse(raw); custom = true; name = p.name || name; role = p.role || role; company = p.company || '';
        initials = (p.initials || (name.split(/\s+/).map(function(w){{return w[0];}}).join('').slice(0,2)) || 'GK').toUpperCase(); }}
    }} catch(e) {{}}
    return {{ name: name, role: role, initials: initials, company: company, custom: custom }};
  }}

  function getProjectStats() {{
    var lang = (document.documentElement.lang === 'id');
    var labels = lang
      ? {{ nameLabel:'Nama', rowsLabel:'Baris data', stageLabel:'Tahap', none:'Belum ada data' }}
      : {{ nameLabel:'Name', rowsLabel:'Data rows', stageLabel:'Stage', none:'No data loaded' }};
    var projectName = labels.none, rows = 0;
    try {{
      // Best-effort: read whatever global data model the app exposes.
      var d = (typeof STATE !== 'undefined' && STATE) ? STATE : (typeof DATA !== 'undefined' ? DATA : null);
      if (d) {{
        if (d.projectName) projectName = d.projectName;
        var tally = 0;
        ['collar','survey','assay','geology','composites','samples','rows'].forEach(function(k) {{
          if (d[k] && d[k].length) tally += d[k].length;
        }});
        if (tally) {{ rows = tally; if (projectName === labels.none) projectName = (lang ? 'Project aktif' : 'Active dataset'); }}
      }}
    }} catch(e) {{}}
    return {{ projectName: projectName, rows: rows.toLocaleString(),
      nameLabel: labels.nameLabel, rowsLabel: labels.rowsLabel, stageLabel: labels.stageLabel }};
  }}

  function injectBreadcrumb(header) {{
    var tb = header.querySelector('.title-block');
    if (!tb || tb.querySelector('.orebit-crumb')) return;
    var crumb = document.createElement('span');
    crumb.className = 'orebit-crumb';
    crumb.id = 'orebitCrumb';
    tb.appendChild(crumb);
    function update() {{
      var active = document.querySelector('nav.tabs .tab.active');
      var name = active ? (active.textContent || '').trim() : '';
      crumb.textContent = name;
      crumb.style.display = name ? 'inline-flex' : 'none';
    }}
    update();
    // Re-sync on tab clicks
    document.querySelectorAll('nav.tabs .tab').forEach(function(tab) {{
      tab.addEventListener('click', function() {{ setTimeout(update, 60); }});
    }});
  }}

  function esc(s) {{ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c) {{
    return {{ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }}[c]; }}); }}

  function addTabSections() {{
    const sidebar = document.querySelector('nav.tabs');
    if (!sidebar) return;
    const tabs = sidebar.querySelectorAll('.tab');
    if (tabs.length < 12) return;
    // Section labels: idx -> label+key mapping (key drives i18n via data-orebit-i18n)
    const sections = [
      {{ idx: 0, label: 'DATA', key: 'shell.tabgroup.data' }},      // Before Tutorial
      {{ idx: 2, label: 'TABLES', key: 'shell.tabgroup.tables' }},  // Before Collar
      {{ idx: 6, label: 'ANALYSIS', key: 'shell.tabgroup.analysis' }},  // Before Validation
      {{ idx: 10, label: 'OUTPUT', key: 'shell.tabgroup.output' }},  // Before Merge
    ];
    // Insert labels in reverse order to preserve indices
    sections.reverse().forEach(s => {{
      if (tabs[s.idx]) {{
        const label = document.createElement('div');
        label.className = 'sidebar-section-label';
        label.setAttribute('data-orebit-i18n', s.key);
        label.textContent = (typeof t === 'function' ? t(s.key) : s.label) || s.label;
        label.style.cssText = 'font-family:ui-monospace,"JetBrains Mono",monospace;font-size:11px;font-weight:700;color:var(--fg-mute);letter-spacing:0.1em;padding:16px 12px 6px;margin-top:4px;';
        tabs[s.idx].parentNode.insertBefore(label, tabs[s.idx]);
      }}
    }});
  }}

  /* ─── Guided-tour target resolution ───
     Added 2026-09-04. Each phase's _tourRender() used to do
     `document.querySelector(step.target)` and treat any hit as highlightable.
     A hidden element still returns an element, and its bounding rect is
     0x0 at the origin, so on mobile -- where `nav.tabs` is display:none and
     the tabs live behind the bottom-nav groups -- every tab-targeted step
     drew its spotlight as an invisible dot in the top-left corner. Measured
     before this: all targeted steps in all three phases "found" their
     element and none were visible at 375px.

     Resolution order: the element itself if genuinely visible; else, for a
     tab target, the bottom-nav group button that leads to it; else null,
     which _tourRender already handles by centring the card with no
     spotlight -- an honest "no highlight" instead of a false one. */
  window.__orebitTourTarget = function (sel) {{
    if (!sel) return null;
    function visible(el) {{
      if (!el) return false;
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    }}
    var el = null;
    try {{
      el = (sel.charAt(0) === '.' || sel.indexOf(' ') >= 0 || sel.indexOf('[') >= 0)
        ? document.querySelector(sel)
        : document.getElementById(sel);
    }} catch (e) {{ return null; }}
    if (visible(el)) return el;

    // Hidden tab -> stand in with its bottom-nav group button.
    // Single backslashes: this template is only run through str.format(),
    // which leaves backslashes alone, so whatever is written here reaches
    // the browser verbatim. `\\(` would be a literal backslash in the emitted
    // regex and never match.
    var m = /showTab\((\d+)\)/.exec(sel);
    var groups = window.__orebitNavGroups;
    if (m && groups) {{
      var idx = parseInt(m[1], 10);
      for (var i = 0; i < groups.length; i++) {{
        var g = groups[i];
        for (var j = 0; j < g.tabs.length; j++) {{
          if (g.tabs[j].idx === idx) {{
            var btn = document.querySelector(
              '.mobile-bottom-nav .nav-item[data-group="' + g.key + '"]');
            return visible(btn) ? btn : null;
          }}
        }}
      }}
    }}
    return null;
  }};

  // Footer links moved here (2026-10-11): the owner rejected a page footer
  // inside the apps, so orebit.id, source, socials, support and the privacy
  // note live in the Help menu (desktop) and the Steps drawer (phone, where
  // the Help bubble is hidden behind the bottom nav).
  /* Desktop rail collapses to its icons. The state persists per browser, and
     plots are resized once the grid column has finished changing width. */
  function injectRailToggle() {{
    const rail = document.querySelector('nav.tabs');
    if (!rail || rail.querySelector('.orebit-rail-toggle')) return;
    const root = document.documentElement;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'orebit-rail-toggle';
    btn.style.order = '-1';
    function sync() {{
      const mini = root.classList.contains('orebit-rail-collapsed'), label = t(mini ? 'nav.showSide' : 'nav.hideSide');
      btn.setAttribute('aria-expanded', String(!mini));
      btn.setAttribute('aria-label', label);
      btn.title = label;
      btn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="' + (mini ? '9 18 15 12 9 6' : '15 18 9 12 15 6') + '"/></svg>';
    }}
    btn.__sync = sync;
    // Collapsed tabs show icons only; their accessible names become the tooltip.
    rail.addEventListener('mouseover', function (e) {{
      const tab = e.target.closest && e.target.closest('.tab');
      if (tab) tab.title = root.classList.contains('orebit-rail-collapsed') ? (tab.getAttribute('aria-label') || tab.textContent.trim()) : '';
    }});
    btn.addEventListener('click', function () {{
      // Animate only a user toggle, never the layout settling on page load.
      root.classList.add('orebit-rail-animating');
      const on = root.classList.toggle('orebit-rail-collapsed');
      try {{ localStorage.setItem(RAIL_KEY, on ? '1' : '0'); }} catch (e) {{}}
      sync();
      setTimeout(function () {{
        root.classList.remove('orebit-rail-animating');
        window.dispatchEvent(new Event('resize'));
        if (window.Plotly && window.Plotly.Plots) document.querySelectorAll('.panel.active .js-plotly-plot').forEach(function (p) {{
          if (p.offsetParent) try {{ window.Plotly.Plots.resize(p); }} catch (e) {{}}
        }});
      }}, 220);
    }});
    sync();
    rail.prepend(btn);
  }}

  function _bindMenuKeyboard(trigger, menu, isOpen, setOpen) {{
    function items() {{
      return Array.from(menu.querySelectorAll('[role="menuitem"]')).filter(function(el) {{
        return el.isConnected && !el.disabled && el.getClientRects().length > 0;
      }});
    }}
    trigger.addEventListener('keydown', function(e) {{
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {{
        e.preventDefault(); e.stopPropagation();
        if (!isOpen()) setOpen(true, e.key === 'ArrowUp' ? 'last' : 'first');
        else {{
          var list = items();
          (e.key === 'ArrowUp' ? list[list.length - 1] : list[0])?.focus({{ preventScroll: true }});
        }}
      }}
    }});
    menu.addEventListener('keydown', function(e) {{
      if (!isOpen()) return;
      if (e.key === 'Escape') {{
        e.preventDefault(); e.stopPropagation();
        setOpen(false, true);
        return;
      }}
      if (e.key === 'Tab') {{
        if (!menu.querySelector('.orebit-mcp-panel, .orebit-edit-form')) setOpen(false, false);
        return;
      }}
      if (e.target.matches('input,textarea,select')) return;
      var list = items();
      if (!list.length) return;
      var idx = list.indexOf(document.activeElement);
      if (e.key === 'ArrowDown') {{
        e.preventDefault();
        list[(idx + 1) % list.length].focus({{ preventScroll: true }});
      }} else if (e.key === 'ArrowUp') {{
        e.preventDefault();
        list[(idx <= 0 ? list.length - 1 : idx - 1)].focus({{ preventScroll: true }});
      }} else if (e.key === 'Home') {{
        e.preventDefault();
        list[0].focus({{ preventScroll: true }});
      }} else if (e.key === 'End') {{
        e.preventDefault();
        list[list.length - 1].focus({{ preventScroll: true }});
      }}
    }});
    document.addEventListener('keydown', function(e) {{
      if (e.key === 'Escape' && isOpen()) {{
        e.preventDefault(); e.stopPropagation();
        setOpen(false, true);
      }}
    }});
  }}

  /* ─── Floating Help bubble ─── */
  function injectHelpBubble() {{
    // `button.` is load-bearing, not decoration. Fixed 2026-09-04: this
    // guard used to be `.orebit-help-bubble`, and all three phase files
    // contain a decorative inline <span class="orebit-help-bubble">?</span>
    // in their Guide prose (the sentence describing "the ? button"). That
    // span matched, so this function returned early and the real floating
    // button was NEVER created -- which silently removed the only entry
    // point to Tour, Glossary and the in-app documentation panel on desktop.
    // Matching on the tag as well as the class keeps the idempotency intent
    // while ignoring prose that merely mentions the control.
    if (document.querySelector('button.orebit-help-bubble')) return;
    const btn = document.createElement('button');
    btn.id = 'orebitHelpBtn';
    btn.className = 'orebit-help-bubble';
    btn.type = 'button';
    btn.setAttribute('aria-label', t('help.bubble.title'));
    btn.title = t('help.bubble.title');
    btn.textContent = '?';
    // Header-mounted since 2026-10-11 (mock v2): Help sits beside language and
    // profile instead of floating over content. Phones keep the drawer copy.
    const toolbar = document.querySelector('header.orebit-header .toolbar');
    if (toolbar) {{
      btn.classList.add('orebit-help-header');
      btn.setAttribute('aria-haspopup', 'menu');
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-controls', 'orebitHelpMenu');
      btn.innerHTML = '<svg class="lucide-icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/></svg> <span data-orebit-i18n="nav.help">' + t('nav.help') + '</span>';
    }}

    const menu = document.createElement('div');
    menu.id = 'orebitHelpMenu';
    menu.className = 'orebit-help-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('data-orebit-i18n-aria', 'nav.help');
    menu.setAttribute('aria-label', t('nav.help'));
    menu.innerHTML =
      '<button type="button" role="menuitem" data-action="tour">' +
        '<span class="icon" aria-hidden="true"></span><span class="label" data-orebit-i18n="help.tour">Take the tour</span>' +
      '</button>' +
      '<button type="button" role="menuitem" data-action="glossary">' +
        '<span class="icon" aria-hidden="true"></span><span class="label" data-orebit-i18n="help.glossary">Browse glossary</span>' +
      '</button>' +
      '<button type="button" role="menuitem" data-action="help">' +
        '<span class="icon" aria-hidden="true"></span><span class="label" data-orebit-i18n="help.help">Help & FAQ</span>' +
      '</button>' +
      '<a role="menuitem" data-action="contact-us" href="mailto:contact@orebit.id?subject=Orebit%20GeoSuite">' +
        '<span class="icon" aria-hidden="true">✉</span><span class="label" data-orebit-i18n="help.contactUs">' + t('help.contactUs') + '</span></a>';
    // Orebit links, source and support are "about the app", not help: their one desktop home is the profile menu.

    document.body.appendChild(menu);
    if (toolbar) toolbar.insertBefore(btn, toolbar.querySelector('#lang-switch')); else document.body.appendChild(btn);
    const setOpen = (open, focusOrRestore) => {{
      const wasOpen = menu.classList.contains('open');
      menu.classList.toggle('open', open);
      if (open && toolbar) {{
        const r = btn.getBoundingClientRect();
        const mw = menu.offsetWidth || Math.min(280, innerWidth - 24);
        menu.style.top = Math.min(r.bottom + 8, Math.max(8, innerHeight - 140)) + 'px';
        menu.style.right = Math.max(8, Math.min(innerWidth - r.right, innerWidth - mw - 8)) + 'px';
        menu.style.left = 'auto';
        menu.style.bottom = 'auto';
        menu.style.maxHeight = Math.max(140, innerHeight - r.bottom - 16) + 'px';
      }}
      if (toolbar) btn.setAttribute('aria-expanded', String(open));
      if (open) {{
        var items = Array.from(menu.querySelectorAll('[role="menuitem"]')).filter(function(el) {{ return el.getClientRects().length > 0; }});
        (focusOrRestore === 'last' ? items[items.length - 1] : items[0])?.focus({{ preventScroll: true }});
      }} else if (wasOpen && focusOrRestore && btn.isConnected) {{
        btn.focus({{ preventScroll: true }});
      }}
    }};
    menu.__closeMenu = () => setOpen(false, false);

    btn.addEventListener('click', (e) => {{
      e.stopPropagation();
      setOpen(!menu.classList.contains('open'), 'first');
    }});

    document.addEventListener('click', (e) => {{
      if (!menu.contains(e.target) && !btn.contains(e.target)) setOpen(false, false);
    }});

    _bindMenuKeyboard(btn, menu, () => menu.classList.contains('open'), setOpen);

    menu.addEventListener('click', (e) => {{
      const action = e.target.closest('[data-action]');
      if (!action) return;
      const a = action.getAttribute('data-action');
      setOpen(false, false);
      try {{
        if (a === 'tour' && typeof window.startTour === 'function') {{ window.startTour({{ fromActive: true }}); }}
        else if (a === 'glossary' && typeof window.openGlossary === 'function') {{ window.openGlossary(); }}
        else if (a === 'help' && typeof window.openHelp === 'function') {{ window.openHelp(); }}
        else if (a === 'theme' && typeof window.toggleTheme === 'function') {{ window.toggleTheme(); }}
      }} catch (err) {{ console.warn('[orebit-v194] help action:', err); }}
    }});
  }}

  function injectOfflineBanner() {{
    if (document.getElementById('offlineBanner')) return;
    const banner = document.createElement('div');
    banner.id = 'offlineBanner';
    banner.className = 'orebit-offline-banner';
    banner.setAttribute('role', 'status');
    banner.setAttribute('aria-live', 'polite');
    banner.innerHTML = '<span class="offline-dot" aria-hidden="true"></span><span data-orebit-i18n="shell.offlineBanner">' + t('shell.offlineBanner') + '</span>';
    const sync = () => {{ banner.hidden = navigator.onLine !== false; }};
    sync();
    const anchor = document.getElementById('dataSourceBar') || document.querySelector('header.orebit-header');
    if (anchor && anchor.parentNode) anchor.insertAdjacentElement('afterend', banner);
    else document.body.prepend(banner);
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
  }}

  /* ─── Quick Start card ─── */
  function injectQuickStart() {{
    // Opt-in only: a phase must place <div id="orebitQuickStartSlot"></div> where it
    // wants the card. Dashboards stay clean (no auto-inject into .panel.active, which
    // previously leaked raw qs.* keys onto the Dashboard landing).
    const slot = document.getElementById('orebitQuickStartSlot');
    if (!slot) return;
    if (slot.querySelector('.orebit-quickstart')) return;

    const card = document.createElement('div');
    card.className = 'orebit-quickstart';
    card.innerHTML =
      '<div class="orebit-quickstart-content">' +
        '<h3 data-orebit-i18n="qs.title">' + t('qs.title') + '</h3>' +
        '<p data-orebit-i18n="qs.body">' + t('qs.body') + '</p>' +
      '</div>' +
      '<button class="orebit-quickstart-cta" type="button" data-orebit-i18n="qs.cta">' + t('qs.cta') + '</button>';

    card.querySelector('.orebit-quickstart-cta').addEventListener('click', () => {{
      if (typeof window.startTour === 'function') {{
        try {{ window.startTour(); }} catch (e) {{ console.warn(e); }}
      }}
    }});

    // Hide if tour already seen
    if (localStorage.getItem(TOUR_KEY)) {{
      card.style.display = 'none';
    }}

    slot.appendChild(card);
  }}

  /* ─── Welcome card (dashboard greeting, replaces auto-popup tour) ─── */
/* ─── Tour orchestration: chain after lang-picker pick ─── */
  function maybeStartTour() {{
    if (localStorage.getItem(TOUR_KEY)) return;
    if (typeof window.startTour !== 'function') return;
    setTimeout(() => {{
      try {{
        // Re-check overlay is gone
        if (!document.querySelector('.lang-picker-overlay')) {{
          window.startTour();
        }}
      }} catch (e) {{ console.warn('[orebit-v194] startTour:', e); }}
    }}, 400);
  }}

  /* ─── Mobile Bottom Nav ─── */
  function injectMobileNav() {{
    if (document.getElementById('mobileBottomNav')) return;
    var nav = document.createElement('nav');
    nav.className = 'mobile-bottom-nav'; nav.id = 'mobileBottomNav';
    nav.setAttribute('aria-label', t('nav.workflow'));
    var drawer = document.createElement('div');
    drawer.className = 'mobile-nav-drawer'; drawer.id = 'mobileNavDrawer';
    drawer.setAttribute('role','dialog'); drawer.setAttribute('aria-modal','true');
    drawer.setAttribute('aria-labelledby','mobileDrawerTitle'); drawer.inert = true;
    var backdrop = document.createElement('div');
    backdrop.className = 'mobile-nav-drawer-backdrop';
    backdrop.id = 'mobileNavDrawerBackdrop';
    var opener = null, drawerKey = 'analysis';
    function svg(d) {{ return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">'+d+'</svg>'; }}
    function inventory() {{
      var tabs = Array.from(document.querySelectorAll('nav.tabs .tab')).map(function(btn,i) {{
        return {{idx:i+1,label:btn.textContent.trim(),advanced:btn.dataset.workflowAdvanced==='true',auxiliary:btn.dataset.workflowAuxiliary==='true',order:Number(btn.style.order)||0,
          icon:btn.querySelector('svg')?.innerHTML || (i===0 ? '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>' : '<circle cx="12" cy="12" r="3"/>')}};
      }});
      if(tabs.length<2) return [];
      // Export is the last main-workflow tab; Advanced tools may follow it in the DOM.
      var main=tabs.filter(tb=>!tb.advanced&&!tb.auxiliary).sort((a,b)=>a.order-b.order), end=main[main.length-1]||tabs[tabs.length-1];
      return [
        {{key:'home',label:tabs[0].label,tabs:[tabs[0]]}},
        {{key:'analysis',label:t('nav.workflow'),tabs:tabs.filter(tb=>tb.idx!==1&&tb!==end&&!tb.advanced).sort((a,b)=>a.order-b.order)}},
        {{key:'results',label:t('nav.advanced'),tabs:tabs.filter(tb=>tb.advanced)}},
        {{key:'export',label:end.label,tabs:[end]}}
      ];
    }}
    function closeDrawer() {{
      if(!drawer.classList.contains('show')) return;
      drawer.classList.remove('show'); backdrop.classList.remove('show'); drawer.inert=true;
      if(typeof releaseFocus==='function') releaseFocus();
      opener?.setAttribute('aria-expanded','false');
      if(opener?.isConnected) opener.focus({{preventScroll:true}});
    }}
    function renderDrawer(key) {{
      var groups=inventory();
      var group=groups.find(g=>g.key===key); if(!group) return;
      drawerKey=key; drawer.replaceChildren();
      var heading=document.createElement('div'); heading.className='drawer-heading';
      var title=document.createElement('strong');title.id='mobileDrawerTitle';title.textContent=group.label;
      var close=document.createElement('button');close.type='button';close.className='drawer-close';close.textContent='×';close.setAttribute('aria-label',t('nav.close'));close.onclick=closeDrawer;
      heading.append(title,close);drawer.append(heading);
      var active=Array.from(document.querySelectorAll('nav.tabs .tab')).findIndex(tb=>tb.classList.contains('active'))+1;
      if(key==='analysis' && document.body.classList.contains('journey-quick')) {{
        var quickNodes=Array.from(document.querySelectorAll('#journeyBar.is-quick [data-journey-stage]'));
        if(quickNodes.length) {{
          quickNodes.forEach(function(node) {{
            var stepNum=node.dataset.journeyStage||'';
            var stepName=node.querySelector('.journey-name')?.textContent?.trim()||node.textContent.trim();
            var button=document.createElement('button');button.type='button';button.className='sub-tab';
            button.dataset.journeyStage=stepNum;
            if(stepNum==='1'&&document.getElementById('coreCheckSummary'))button.dataset.tab='2';
            var numEl=document.createElement('span');numEl.className='drawer-step-num';numEl.setAttribute('aria-hidden','true');numEl.textContent=stepNum;
            var text=document.createElement('span');text.textContent=stepName;
            button.append(numEl,text);
            var isCurrent=node.getAttribute('aria-current')==='step';
            button.classList.toggle('active',isCurrent);
            if(isCurrent)button.setAttribute('aria-current','page');
            var canAct=node.tagName==='BUTTON' && !node.disabled;
            button.disabled=!canAct;
            if(node.title)button.title=node.title;
            button.onclick=function(){{closeDrawer();if(canAct)node.click();window.scrollTo(0,0);}};
            drawer.append(button);
          }});
          return;
        }}
      }}
      function appendTabButton(tb) {{
        var button=document.createElement('button');button.type='button';button.className='sub-tab';button.dataset.tab=String(tb.idx);
        button.innerHTML=svg(tb.icon);var text=document.createElement('span');text.textContent=tb.label;button.append(text);
        button.classList.toggle('active',tb.idx===active);if(tb.idx===active)button.setAttribute('aria-current','page');
        button.onclick=function(){{closeDrawer();if(typeof showTab==='function')showTab(tb.idx);window.scrollTo(0,0);}};
        drawer.append(button);
      }}
      if(key==='analysis') {{
        var exportTabs=groups.find(g=>g.key==='export')?.tabs||[];
        var allTabs=group.tabs.concat(exportTabs.filter(e=>!group.tabs.some(g=>g.idx===e.idx)));
        var stageOf=window.OrebitJourney?.stageOf;
        if(typeof stageOf==='function') {{
          var lastStage=null;
          allTabs.forEach(function(tb) {{
            var st=stageOf(tb.idx);
            if(st!==lastStage) {{
              lastStage=st;
              var lbl=document.createElement('div');lbl.className='drawer-group-label';
              var stripEl=document.querySelector('#journeyBar [data-journey-stage="'+st+'"] .journey-name');
              var stageKey='journey.s'+st;
              var stageName=(stripEl&&stripEl.textContent.trim())||(typeof window.__t==='function'&&window.__t(stageKey)!==stageKey?window.__t(stageKey):'');
              lbl.textContent=stageName?(st+'. '+stageName):String(st);
              drawer.append(lbl);
            }}
            appendTabButton(tb);
          }});
        }} else {{
          allTabs.forEach(appendTabButton);
        }}
        return;
      }}
      group.tabs.forEach(appendTabButton);
    }}
    function openDrawer(key,button) {{
      renderDrawer(key); opener=button; opener?.setAttribute('aria-expanded','true');
      drawer.inert=false; drawer.classList.add('show');backdrop.classList.add('show');
      if(typeof trapFocus==='function')trapFocus(drawer);
    }}
    window.__updateMobileNavigation=function() {{
      var groups=inventory();window.__orebitNavGroups=groups;
      var active=Array.from(document.querySelectorAll('nav.tabs .tab')).findIndex(tb=>tb.classList.contains('active'))+1;
      groups.forEach(function(g){{var button=nav.querySelector('[data-group="'+g.key+'"]');if(!button)return;
        button.querySelector('span').textContent=g.label;
        button.setAttribute('aria-label',g.label);
        var current=g.tabs.some(tb=>tb.idx===active);button.classList.toggle('active',current);
        if(current)button.setAttribute('aria-current','page');else button.removeAttribute('aria-current');
      }});
      nav.setAttribute('aria-label',t('nav.workflow'));
      document.querySelector('.mobile-nav-hamburger')?.setAttribute('aria-label',t('nav.workflow'));
      if(drawer.classList.contains('show')){{renderDrawer(drawerKey);if(typeof trapFocus==='function')trapFocus(drawer);}}
    }};
    window.__updateMobileNavLabels=window.__updateMobileNavigation;
    var items=document.createElement('div');items.className='nav-items';
    inventory().forEach(function(g) {{
      var button=document.createElement('button');button.type='button';button.className='nav-item';button.dataset.group=g.key;
      var icon=g.tabs[0]?.icon || '<path d="M4 7h16M4 12h16M4 17h16"/>';
      // Group icons name the group, not its first tab: Advanced is not a map pin and
      // Steps is not an upload. (audit 17 Nov F-05)
      var groupIcons={{analysis:'<path d="M12 2L2 7l10 5 10-5-10-5zM2 17l10 5 10-5M2 12l10 5 10-5"/>',results:'<path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6"/>'}};
      if(groupIcons[g.key])icon=groupIcons[g.key];
      button.innerHTML=svg(icon)+'<span></span>';
      if(g.key==='analysis'||g.key==='results'){{button.setAttribute('aria-controls',drawer.id);button.setAttribute('aria-expanded','false');}}
      button.onclick=function(){{
        if(g.key==='analysis'||g.key==='results')openDrawer(g.key,button);
        else {{
          closeDrawer();
          var target=inventory().find(group=>group.key===g.key)?.tabs[0];
          if(g.key==='home'&&typeof window.resourceEstimateHeadline==='function'){{
            var h=window.resourceEstimateHeadline();
            window.__resourceQuickView=(h&&h.ready&&!h.stale)?'result':'settings';
          }}
          if(target&&typeof showTab==='function')showTab(target.idx);
          window.scrollTo({{top:0,behavior:'smooth'}});
          if(g.key==='home')requestAnimationFrame(function(){{var dash=document.querySelector('#tab1 .workflow-dashboard h2, #tab1 #resultSummary h3, #tab1 h2');if(dash){{if(!dash.hasAttribute('tabindex'))dash.setAttribute('tabindex','-1');dash.focus({{preventScroll:true}});}}}});
        }}
      }};
      items.append(button);
    }});
    var tour=document.createElement('button');tour.type='button';tour.className='nav-item';tour.id='mobileTourBtn';
    tour.innerHTML=svg('<path d="M2 10l10-5 10 5-10 5zM6 12v5c3 3 9 3 12 0v-5"/>')+'<span data-i18n="nav.tour">'+t('nav.tour')+'</span>';
    tour.onclick=function(){{closeDrawer();if(typeof startTour==='function')startTour();}};items.append(tour);nav.append(items);
    document.body.append(nav,backdrop,drawer);
    var brand=document.querySelector('header.orebit-header .brand');
    if(brand){{var hamburger=document.createElement('button');hamburger.type='button';hamburger.className='mobile-nav-hamburger show';hamburger.setAttribute('aria-label',t('nav.workflow'));hamburger.setAttribute('aria-controls',drawer.id);hamburger.setAttribute('aria-expanded','false');hamburger.innerHTML=svg('<path d="M4 7h16M4 12h16M4 17h16"/>');hamburger.onclick=function(){{openDrawer('analysis',hamburger);}};brand.append(hamburger);}}
    backdrop.onclick=closeDrawer;
    document.addEventListener('keydown',function(e){{if(e.key==='Escape')closeDrawer();}});
    window.addEventListener('resize',function(){{if(innerWidth>1079)closeDrawer();}});
    window.__updateMobileNavigation();
  }}

  /* ─── Desktop MCP Page Bridge (off unless enabled in desktop) ─── */
  var _mcpRunning = false, _mcpAbort = null, _mcpClientId = null;
  function stopMcpBridge() {{
    _mcpRunning = false;
    if (_mcpAbort) {{ try {{ _mcpAbort.abort(); }} catch (e) {{}} _mcpAbort = null; }}
  }}
  function startMcpBridge() {{
    if (_mcpRunning || !isDesktopRuntime() || !_mcpBridge || !_mcpBridge.bridgeId || typeof window.OrebitCommands !== 'object') return;
    _mcpRunning = true;
    const commands = window.__orebitDesktopCommands || window.OrebitCommands;
    if (!_mcpClientId) {{
      _mcpClientId = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : (Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
    }}
    var sendReply = function(id, ok, result, error) {{
      fetch('/__mcp/bridge/reply', {{
        method: 'POST',
        headers: {{ 'Content-Type': 'application/json', 'X-Orebit-Bridge': _mcpBridge.bridgeId }},
        body: JSON.stringify({{ id: id, ok: !!ok, result: result, error: error || null }})
      }}).catch(function() {{}});
    }};
    (async function loop() {{
      while (_mcpRunning) {{
        try {{
          _mcpAbort = typeof AbortController === 'function' ? new AbortController() : null;
          var res = await fetch('/__mcp/bridge/poll', {{
            method: 'POST',
            headers: {{ 'Content-Type': 'application/json', 'X-Orebit-Bridge': _mcpBridge.bridgeId }},
            body: JSON.stringify({{ clientId: _mcpClientId }}),
            signal: _mcpAbort ? _mcpAbort.signal : undefined
          }});
          if (!res.ok) {{ await new Promise(function(r) {{ setTimeout(r, 400); }}); continue; }}
          var data = await res.json();
          if (!data || !data.enabled) {{ _mcpRunning = false; break; }}
          var job = data.job;
          if (job && job.id) {{
            if (job.type === 'list') {{
              try {{ sendReply(job.id, true, commands.list()); }}
              catch (err) {{ sendReply(job.id, false, null, (err && err.message) || 'list failed'); }}
            }} else if (job.type === 'call') {{
              Promise.resolve(commands.run(job.name, job.arguments || {{}}))
                .then(function(out) {{ sendReply(job.id, true, out); }})
                .catch(function(err) {{ sendReply(job.id, false, null, (err && err.message) || 'run failed'); }});
            }} else {{
              sendReply(job.id, false, null, 'Unknown bridge job');
            }}
          }}
        }} catch (e) {{
          if (!_mcpRunning) break;
          await new Promise(function(r) {{ setTimeout(r, 300); }});
        }}
      }}
    }})();
  }}
  window.addEventListener('pagehide', function() {{
    stopMcpBridge();
    if (_mcpBridge && _mcpBridge.bridgeId && _mcpClientId) {{
      try {{
        fetch('/__mcp/bridge/unregister', {{
          method: 'POST', keepalive: true,
          headers: {{ 'Content-Type': 'application/json', 'X-Orebit-Bridge': _mcpBridge.bridgeId }},
          body: JSON.stringify({{ clientId: _mcpClientId }})
        }}).catch(function() {{}});
      }} catch (e) {{}}
    }}
  }});

  /* ─── Init ─── */
  function init() {{
    try {{ transformHeader(); }} catch (e) {{ console.warn('[orebit-v194] header:', e); }}
    try {{ injectHelpBubble(); }} catch (e) {{ console.warn('[orebit-v194] help bubble:', e); }}
    try {{ injectOfflineBanner(); }} catch (e) {{ console.warn('[orebit-v194] offline banner:', e); }}
    try {{ injectRailToggle(); }} catch (e) {{ console.warn('[orebit-v194] rail toggle:', e); }}
    try {{ injectQuickStart(); }} catch (e) {{ console.warn('[orebit-v194] quickstart:', e); }}

    try {{ applyI18n(); }} catch (e) {{ console.warn('[orebit-v194] i18n:', e); }}
    try {{ injectMobileNav(); }} catch (e) {{ console.warn('[orebit-v194] mobile nav:', e); }}

    // Show lang-picker first (tour is now opt-in via header button only)
    maybeShowPickerOnFirstVisit(() => {{}});

    // Hide page loader after all init completes
    const _loader = document.getElementById('pageLoader');
    if (_loader) {{ _loader.classList.add('fade-out'); setTimeout(() => _loader.remove(), 400); }}
  }}

  // Public API
  window.OrebitI18n = {{
    t, setLang, toggleLang, applyI18n, showLangPicker,
    get current() {{ return currentLang; }}
  }};

  if (document.readyState === 'loading') {{
    document.addEventListener('DOMContentLoaded', init);
  }} else {{
    init();
  }}
}})();

</script>
