(function () {
  "use strict";

  var PROTO = "orebit-shell-v1";

  var I18N = {
    en: {
      help: "Help",
      filterPlaceholder: "Filter 39 tools… (swath, export)",
      noMatch: "No matching tools. Clear the filter to show all 39.",
      groups: { core: "1. Core · Drillhole", assay: "2. Assay · EDA & Composite", resource: "3. Resource · Estimation" },
      folders: { inspect: "Inspect & Tables", more: "More Analysis", report_tools: "Report & Tools" },
      nodes: {
        "core.import": "Import & Tables", "core.validation": "Validation", "core.desurvey": "Desurvey & Merge",
        "core.domain": "3D Domain (optional)", "core.inspect.dashboard": "Core Dashboard", "core.inspect.striplog": "Strip Log",
        "core.inspect.section": "Cross-Section", "core.inspect.merge": "Merge Table", "core.inspect.composite": "Core Composite",
        "core.inspect.export": "Export Hub (CSV/PDF/DXF)", "core.inspect.collar": "Collar Table", "core.inspect.survey": "Survey Table",
        "core.inspect.assay": "Assay Table", "core.inspect.geology": "Geology Table",
        "assay.qaqc": "Data & QAQC", "assay.stats": "Statistics", "assay.domain_stats": "Domain Statistics",
        "assay.composite": "Composite", "assay.more.dashboard": "Assay Dashboard", "assay.more.upload": "Direct CSV Upload",
        "assay.more.data": "Assay Data Table", "assay.more.bivariate": "Bivariate Scatter", "assay.more.multivariate": "Multivariate / PCA",
        "assay.more.spacing": "Drillhole Spacing", "assay.more.topcut": "Top-Cut Review", "assay.more.litho": "Lithology Matrix",
        "assay.more.report": "Assay Report",
        "res.setup": "Setup & Support", "res.variogram": "Variogram", "res.block": "Block Model", "res.estimate": "Estimation",
        "res.report": "Validation & Report", "res.view3d": "3D Block View", "res.more.dashboard": "Resource Dashboard",
        "res.more.upload": "Direct Composite Upload", "res.more.swath": "Swath Plots", "res.more.classification": "Preliminary Confidence",
        "res.more.gt": "Grade-Tonnage Curve", "res.more.handoff": "Handoff Report / PDF"
      },
      back: "Back",
      cont: "Continue",
      ready: "Ready",
      loading: "Mounting engine…",
      footLegend: "✓ Ready · ↻ Stale · ⚠ Input",
      chipEmpty: "Workspace · Ready",
      overviewBtn: "Project Dashboard",
      studioBtn: "3D Studio",
      studioBadge: "layers",
      ovTitle: "GeoSuite Project Dashboard",
      ovSub: "Click Quick Estimate to run Core → Assay → Resource and generate live tonnage, grade, contained metal, and Grade–Tonnage numbers in one step.",
      ovRunQuick: "▶ Run Quick Estimate",
      ovOpenReport: "Validation & Report →",
      ovOpen3d: "Open 3D Block View →",
      ovOpenGt: "Grade–Tonnage Curve →",
      ovOpenPdf: "Export PDF / Handoff →",
      ovOpenAi: "AI Chat",
      ovNotEst: "Not estimated yet",
      ovNotEstSub: "Run Quick Estimate or step through Core → Assay → Resource.",
      ovOpenModDash: "Module Dashboard →",
      ovDisclaimerHead: "Preliminary Screening Output:",
      ovDisclaimerBody: "Not a certified JORC/KCMI Mineral Resource. Competent Person review is required before public reporting.",
      status: { ok: "✓ Up to date", stale: "↻ Stale", needs_input: "⚠ Input required", running: "● Computing…", unrun: "○ Not yet run", optional: "Optional · skipped in Quick Estimate" }
    },
    id: {
      help: "Bantuan",
      filterPlaceholder: "Cari 39 alat… (swath, ekspor)",
      noMatch: "Tidak ada alat yang cocok. Hapus pencarian untuk melihat semua 39.",
      groups: { core: "1. Core · Data Bor", assay: "2. Assay · EDA & Komposit", resource: "3. Resource · Estimasi" },
      folders: { inspect: "Inspeksi & Tabel", more: "Analisis Lanjutan", report_tools: "Laporan & Alat" },
      nodes: {
        "core.import": "Impor & Tabel", "core.validation": "Validasi", "core.desurvey": "Desurvey & Gabung",
        "core.domain": "Domain 3D (opsional)", "core.inspect.dashboard": "Dasbor Core", "core.inspect.striplog": "Log Bor",
        "core.inspect.section": "Penampang", "core.inspect.merge": "Tabel Gabung", "core.inspect.composite": "Komposit Core",
        "core.inspect.export": "Pusat Ekspor (CSV/PDF/DXF)", "core.inspect.collar": "Tabel Collar", "core.inspect.survey": "Tabel Survey",
        "core.inspect.assay": "Tabel Assay", "core.inspect.geology": "Tabel Geologi",
        "assay.qaqc": "Data & QAQC", "assay.stats": "Statistik", "assay.domain_stats": "Statistik Domain",
        "assay.composite": "Komposit", "assay.more.dashboard": "Dasbor Assay", "assay.more.upload": "Unggah CSV Langsung",
        "assay.more.data": "Tabel Data Assay", "assay.more.bivariate": "Sebaran Bivariat", "assay.more.multivariate": "Multivariat / PCA",
        "assay.more.spacing": "Spasi Lubang Bor", "assay.more.topcut": "Tinjauan Top-Cut", "assay.more.litho": "Matriks Litologi",
        "assay.more.report": "Laporan Assay",
        "res.setup": "Setup & Dukungan", "res.variogram": "Variogram", "res.block": "Model Blok", "res.estimate": "Estimasi",
        "res.report": "Validasi & Laporan", "res.view3d": "Tampilan Blok 3D", "res.more.dashboard": "Dasbor Resource",
        "res.more.upload": "Unggah Komposit Langsung", "res.more.swath": "Plot Swath", "res.more.classification": "Klasifikasi Awal",
        "res.more.gt": "Kurva Kadar–Tonase", "res.more.handoff": "Laporan Handoff / PDF"
      },
      back: "Kembali",
      cont: "Lanjut",
      ready: "Siap",
      loading: "Memuat mesin…",
      footLegend: "✓ Siap · ↻ Basi · ⚠ Cek",
      chipEmpty: "Ruang Kerja · Siap",
      overviewBtn: "Dasbor Proyek",
      studioBtn: "Studio 3D",
      studioBadge: "lapisan",
      ovTitle: "Dasbor Proyek GeoSuite",
      ovSub: "Klik Estimasi Cepat untuk menjalankan Core → Assay → Resource dan langsung menghasilkan tonase, kadar, logam terkandung, serta kurva Kadar–Tonase.",
      ovRunQuick: "▶ Jalankan Estimasi Cepat",
      ovOpenReport: "Validasi & Laporan →",
      ovOpen3d: "Buka Tampilan Blok 3D →",
      ovOpenGt: "Kurva Kadar–Tonase →",
      ovOpenPdf: "Ekspor PDF / Handoff →",
      ovOpenAi: "AI Chat",
      ovNotEst: "Belum diestimasi",
      ovNotEstSub: "Jalankan Estimasi Cepat atau telusuri Core → Assay → Resource.",
      ovOpenModDash: "Dasbor Modul →",
      ovDisclaimerHead: "Output Skrining Awal:",
      ovDisclaimerBody: "Bukan Sumber Daya Mineral tersertifikasi JORC/KCMI. Diperlukan tinjauan Competent Person sebelum pelaporan publik.",
      status: { ok: "✓ Sinkron", stale: "↻ Basi", needs_input: "⚠ Perlu tindakan", running: "● Menghitung…", unrun: "○ Belum dijalankan", optional: "Opsional · dilewati di Estimasi Cepat" }
    }
  };

  // 39/39 engine tabs: single source of truth for NODES, PRIMARY_ORDER, and TREE.
  var NODES = {}, PRIMARY_ORDER = [], TREE = [];
  [
    ["core", "inspect", [["core.import", 2], ["core.validation", 7], ["core.desurvey", 10], ["core.domain", 14, 1]],
      [["core.inspect.dashboard", 1], ["core.inspect.striplog", 8], ["core.inspect.section", 9], ["core.inspect.merge", 11], ["core.inspect.composite", 12], ["core.inspect.export", 13], ["core.inspect.collar", 3], ["core.inspect.survey", 4], ["core.inspect.assay", 5], ["core.inspect.geology", 6]]],
    ["assay", "more", [["assay.qaqc", 12], ["assay.stats", 8], ["assay.domain_stats", 11], ["assay.composite", 7]],
      [["assay.more.dashboard", 1], ["assay.more.upload", 2], ["assay.more.data", 3], ["assay.more.bivariate", 4], ["assay.more.multivariate", 5], ["assay.more.spacing", 6], ["assay.more.topcut", 9], ["assay.more.litho", 10], ["assay.more.report", 13]]],
    ["resource", "report_tools", [["res.setup", 3], ["res.variogram", 4], ["res.block", 5], ["res.estimate", 6], ["res.report", 7], ["res.view3d", 11]],
      [["res.more.dashboard", 1], ["res.more.upload", 2], ["res.more.swath", 8], ["res.more.classification", 9], ["res.more.gt", 10], ["res.more.handoff", 12]]]
  ].forEach(function (g) {
    var pIds = g[2].map(function (x) { NODES[x[0]] = x[2] ? { engine: g[0], tab: x[1], primary: true, optional: true } : { engine: g[0], tab: x[1], primary: true }; PRIMARY_ORDER.push(x[0]); return x[0]; });
    var fIds = g[3].map(function (x) { NODES[x[0]] = { engine: g[0], tab: x[1], optional: true }; return x[0]; });
    TREE.push({ id: g[0], items: pIds, folder: { id: g[1], items: fIds } });
  });

  var ENGINES = ["core", "assay", "resource"];
  var FILES = { core: "Core.html", assay: "Assay.html", resource: "Resource.html" };

  // §2.3 stale-propagation graph: nodes whose `ok` result depends on `source`.
  var R = ["res.setup", "res.variogram", "res.block", "res.estimate", "res.report", "res.view3d", "res.more.swath", "res.more.classification", "res.more.gt", "res.more.handoff"];
  var A = ["assay.qaqc", "assay.stats", "assay.domain_stats", "assay.composite"].concat(R);
  var DOWNSTREAM = {
    "core.import": ["core.validation", "core.desurvey", "core.domain"].concat(A),
    "core.validation": ["core.desurvey", "core.domain"].concat(A),
    "core.desurvey": A.slice(),
    "core.domain": A.slice(2),
    "assay.composite": R.slice(),
    "assay.more.topcut": R.slice(),
    "res.setup": R.slice(1),
    "res.variogram": R.slice(2),
    "res.block": R.slice(3),
    "assay.import": A.slice(),
    "resource.import": R.slice()
  };

  var state = {
    lang: "en",
    theme: "light",
    activeNode: "core.import",
    filterText: "",
    collapsedGroups: { core: false, assay: false, resource: false },
    collapsedFolders: { inspect: true, more: true, report_tools: true },
    statuses: {},
    frames: { core: null, assay: null, resource: null },
    ready: { core: false, assay: false, resource: false },
    pendingTab: { core: 1, assay: 1, resource: 1 },
    pendingHandoff: { core: null, assay: null, resource: null },
    summary: { holes: 0, rows: 0, element: "", hasDomainSolid: false },
    summaries: { core: null, assay: null, resource: null },
    overviewOpen: false,
    fullscreen: false
  };

  ENGINES.forEach(function (engine) {
    Object.keys(NODES).forEach(function (id) {
      if (NODES[id].engine !== engine) return;
      state.statuses[id] = NODES[id].optional ? "optional" : "unrun";
    });
  });

  var $ = function (id) { return document.getElementById(id); };
  // BUG-5: the pristine header badge (an inline SVG) captured before any
  // initials overwrite it, so clearing the profile can restore the icon.
  var defaultProfileIcon = null;
  function t(key) { return I18N[state.lang][key]; }
  function nodeLabel(id) { return I18N[state.lang].nodes[id] || id; }
  function isMobile() { return window.innerWidth <= 960; }

  // Android hardware/gesture Back: an open transient shell layer (popover ->
  // drawer -> dashboard) keeps one synthetic history entry, so popstate closes
  // that layer instead of exiting GeoSuite.html. Mobile only; desktop Back is
  // untouched. The entry is reused across opens and never popped on a normal
  // close, which keeps the back/forward stack race-free.
  var openLayers = [];
  var guardPushed = false;

  function trackLayerOpen(name) {
    if (!isMobile() || openLayers.indexOf(name) !== -1) return;
    openLayers.push(name);
    pushGuard();
  }
  function pushGuard() {
    if (guardPushed) return;
    guardPushed = true;
    try { window.history.pushState({ orebitLayer: openLayers.length }, "", window.location.href); }
    catch (e) { guardPushed = false; }
  }
  function trackLayerClose(name) {
    var at = openLayers.indexOf(name);
    if (at !== -1) openLayers.splice(at, 1);
  }
  function topLayerName() {
    var order = ["helpPopover", "profilePopover", "drawer", "overview"];
    for (var i = 0; i < order.length; i++) {
      if (openLayers.indexOf(order[i]) !== -1) return order[i];
    }
    return null;
  }
  function closeTopLayer() {
    var name = topLayerName();
    if (name === "helpPopover" || name === "profilePopover") closeMenus();
    else if (name === "drawer") closeDrawer();
    else if (name === "overview") setOverview(false);
  }

  function persist(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* storage blocked */ }
  }
  function restore(key, fallback) {
    try { return localStorage.getItem(key) || fallback; } catch (e) { return fallback; }
  }

  function validEvent(event) {
    if (event.origin !== window.location.origin || !event.data || event.data.proto !== PROTO) return false;
    return ENGINES.some(function (e) { return state.frames[e] && state.frames[e].contentWindow === event.source; });
  }

  function postTo(engine, type, payload) {
    var frame = state.frames[engine];
    if (!frame || !frame.contentWindow) return;
    try {
      frame.contentWindow.postMessage({ proto: PROTO, id: engine + "-" + Date.now(), type: type, payload: payload || {} }, window.location.origin);
    } catch (e) { /* frame not ready */ }
  }

  // Request/reply over the same protocol. The bridge echoes payload.requestId
  // on engine:stepDone/engine:stepBlocked, so a step reply is correlated by
  // that id rather than by loosely matching message types.
  var reqSeq = 0;
  var pendingReq = Object.create(null);
  function request(engine, type, payload, timeoutMs) {
    return new Promise(function (resolve) {
      var requestId = type + "-" + (++reqSeq) + "-" + Date.now();
      var settled = false;
      var timer = setTimeout(function () {
        if (settled) return;
        settled = true;
        delete pendingReq[requestId];
        resolve({ type: "timeout", payload: {} });
      }, timeoutMs || 120000);
      pendingReq[requestId] = function (msg) {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        delete pendingReq[requestId];
        resolve(msg);
      };
      postTo(engine, type, Object.assign({ requestId: requestId }, payload || {}));
    });
  }

  // Engine events are forwarded to whoever subscribed (quick-runner) after the
  // shell's own state bookkeeping has run.
  var listeners = Object.create(null);
  function on(type, fn) {
    (listeners[type] || (listeners[type] = [])).push(fn);
    return function off() {
      var arr = listeners[type] || [];
      var at = arr.indexOf(fn);
      if (at >= 0) arr.splice(at, 1);
    };
  }
  function emit(type, detail) {
    (listeners[type] || []).slice().forEach(function (fn) {
      try { fn(detail); } catch (e) { /* a listener must not break the shell */ }
    });
  }

  function broadcast(type, payload) {
    ENGINES.forEach(function (engine) { postTo(engine, type, payload); });
  }

  function postResize() {
    broadcast("shell:resize", {});
  }

  function mountEngine(engine) {
    if (state.frames[engine]) return state.frames[engine];
    var frame = document.createElement("iframe");
    frame.className = "engine-frame";
    frame.id = "engine-" + engine;
    frame.title = "GeoSuite " + engine + " engine";
    frame.setAttribute("data-engine", engine);
    frame.src = FILES[engine] + "?embed=1";
    // shell:init is sent in response to engine:ready, not on iframe load: the
    // bridge is only listening once its own boot has run.
    $("engineStage").appendChild(frame);
    state.frames[engine] = frame;
    return frame;
  }

  function activateFrame(engine) {
    ENGINES.forEach(function (name) {
      var frame = state.frames[name];
      if (frame) {
        frame.classList.toggle("active", name === engine);
        if (state.ready[name]) postTo(name, "shell:frameActive", { active: name === engine });
      }
    });
    renderStageState(engine);
  }

  // A lazily-mounted engine can take several seconds; keep an explicit loading
  // state up instead of a blank white stage until it reports engine:ready.
  function renderStageState(engine) {
    var placeholder = $("stagePlaceholder");
    if (state.frames[engine] && state.ready[engine]) {
      placeholder.hidden = true;
      return;
    }
    placeholder.hidden = false;
    $("stageTitle").textContent = t("loading");
    $("stageBody").textContent = nodeLabel(state.activeNode);
  }

  function navigate(nodeId, options) {
    var node = NODES[nodeId];
    if (!node) return;
    setOverview(false);
    state.activeNode = nodeId;
    $("shell").classList.toggle("on-view3d", nodeId === "res.view3d");
    mountEngine(node.engine);
    activateFrame(node.engine);
    state.pendingTab[node.engine] = node.tab;
    hideEngineChrome(node.engine);
    // WP-87: res.view3d prefers the shell's Three.js studio. When WebGL is
    // available we skip posting tab 11 so Plotly does not render underneath the
    // full-stage canvas; the studio itself falls back to showClassic3D().
    var studio = window.OrebitStudio3D;
    var studioView = nodeId === "res.view3d" && !!studio;
    if (studioView && (!studio.canOpen || studio.canOpen())) {
      studio.open();
    } else {
      postTo(node.engine, "shell:navigate", { tab: node.tab });
      assertPendingTab(node.engine);
      if (studioView) studio.open();
      else if (studio) studio.close();
    }
    if (!options || !options.silent) closeDrawer();
    refreshNodes();
    renderBottomBar();
    emit("navigate", { nodeId: nodeId });
  }

  function activeTabOf(engine) {
    var frame = state.frames[engine];
    try {
      var panel = frame && frame.contentDocument && frame.contentDocument.querySelector(".panel.active");
      var match = panel && /^tab(\d+)$/.exec(panel.id);
      return match ? Number(match[1]) : null;
    } catch (e) { return null; }
  }

  // The ?embed=1 hide list in src/shared/ui/workflow.css targets
  // `header.orebit-header`, but the header also carries `.workflow-header` and a
  // later `html body header.orebit-header.workflow-header{display:flex}` rule
  // out-specifies it, so the engine's own chrome still shows inside the shell.
  // Same-origin frames let the shell close that gap without editing engine CSS.
  var HIDE_ENGINE_CHROME = [
    "html.orebit-embed body header.orebit-header.workflow-header{display:none !important}",
    "html.orebit-embed body header.orebit-header{display:none !important}",
    "html.orebit-embed body .orebit-orient{display:none !important}",
    "html.orebit-embed body .workflow-stage-bar{display:none !important}"
  ].join("\n");

  function hideEngineChrome(engine) {
    var frame = state.frames[engine];
    try {
      var doc = frame && frame.contentDocument;
      if (!doc || doc.getElementById("orebitShellChromeStyle")) return;
      doc.documentElement.classList.add("orebit-embed");
      var style = doc.createElement("style");
      style.id = "orebitShellChromeStyle";
      style.textContent = HIDE_ENGINE_CHROME;
      (doc.head || doc.documentElement).appendChild(style);
    } catch (e) { /* cross-origin or not ready */ }
  }

  // WP-U3 emits engine:dirty for a replaced dataset. An edited upstream
  // parameter invalidates the same downstream chain, and the engine does not
  // announce it, so the shell watches the specific inputs whose change makes a
  // completed downstream result stale. This only reads the DOM; the engine
  // still owns the value and the recompute.
  // BUG-2: a click inside an engine iframe or a keypress while it has focus
  // never reaches the shell's own document listeners. Attach once per frame.
  function bindFrameMenuDismiss(engine) {
    var frame = state.frames[engine];
    if (!frame) return;
    var doc;
    try { doc = frame.contentDocument; } catch (e) { return; }
    if (!doc || doc.documentElement.getAttribute("data-orebit-menu-dismiss") === "1") return;
    doc.documentElement.setAttribute("data-orebit-menu-dismiss", "1");
    doc.addEventListener("pointerdown", function () { closeMenus(); }, true);
    doc.addEventListener("keydown", function (event) {
      if (event.key !== "Escape") return;
      // In Fullscreen the studio canvas can sit behind an engine frame that
      // still holds focus, so Escape from inside the frame must exit too.
      if (isFullscreen()) { event.preventDefault(); setFullscreen(false); return; }
      closeMenus();
    }, true);
  }

  var UPSTREAM_INPUTS = { assay: { compLength: "assay.composite" } };
  function watchUpstreamInputs(engine) {
    var frame = state.frames[engine];
    var watched = UPSTREAM_INPUTS[engine];
    if (!frame || !watched) return;
    var doc;
    try { doc = frame.contentDocument; } catch (e) { return; }
    if (!doc || doc.documentElement.getAttribute("data-orebit-watching") === "1") return;
    doc.documentElement.setAttribute("data-orebit-watching", "1");
    doc.addEventListener("change", function (event) {
      var target = event.target;
      var nodeId = target && target.id ? watched[target.id] : null;
      if (!nodeId) return;
      if (state.statuses[nodeId] === "ok") state.statuses[nodeId] = "stale";
      markDownstreamStale(nodeId);
      refreshNodes();
      renderBottomBar();
      emit("dirty", { engine: engine, nodeId: nodeId, reason: "param-changed" });
    }, true);
  }

  // A freshly-mounted engine finishes booting after our first shell:navigate and
  // can re-assert its own default tab (Resource calls showTab(1) late in boot),
  // which would silently discard the requested tab. In ?embed=1 the engine hides
  // its own tab rail, so the shell is the only navigator: every engine:state that
  // reports a different active tab is re-corrected (see onEngineMessage). The
  // bounded timer below covers the window before the engine reports state at all.
  function assertPendingTab(engine) {
    var expected = state.pendingTab[engine];
    var attempts = 0;
    (function retry() {
      // A newer navigation owns the frame now; this loop must not fight it.
      if (state.pendingTab[engine] !== expected) return;
      if (!state.frames[engine] || activeTabOf(engine) === expected) return;
      if (attempts++ >= 40) return;
      postTo(engine, "shell:navigate", { tab: expected });
      setTimeout(retry, 500);
    })();
  }

  function pillInfo(status) {
    switch (status) {
      case "ok": return { text: "✓", cls: "pill-ok" };
      case "stale": return { text: "↻", cls: "pill-stale" };
      case "needs_input": return { text: "⚠", cls: "pill-warn" };
      case "running": return { text: "●", cls: "pill-running" };
      case "optional": return { text: "opt", cls: "pill-optional" };
      default: return { text: "○", cls: "pill-unrun" };
    }
  }

  function matchesFilter(id, q) {
    if (!q) return true;
    var en = (I18N.en.nodes[id] || "").toLowerCase();
    var idn = (I18N.id.nodes[id] || "").toLowerCase();
    return en.indexOf(q) !== -1 || idn.indexOf(q) !== -1 || id.toLowerCase().indexOf(q) !== -1;
  }

  function createNodeButton(id, isSub) {
    var active = state.activeNode === id, idx = PRIMARY_ORDER.indexOf(id), pi = pillInfo(state.statuses[id]);
    var btn = mk("button", "tree-node" + (isSub ? " sub" : "") + (active ? " active" : ""), null, [
      mk("span", "node-left", null, [!isSub && idx >= 0 ? mk("span", "step-num mono", String(idx + 1).padStart(2, "0")) : null, mk("span", "node-label", nodeLabel(id))]),
      mk("span", "pill " + pi.cls, pi.text)
    ]);
    btn.type = "button";
    btn.setAttribute("data-node", id);
    btn.setAttribute("aria-current", active ? "page" : "false");
    btn.addEventListener("click", function () { navigate(id); });
    return btn;
  }

  // Update pills + active state in place: a full tree rebuild on every engine
  // message would detach the node the user is clicking.
  function refreshNodes() {
    Array.prototype.forEach.call(document.querySelectorAll("#treeNav .tree-node[data-node]"), function (btn) {
      var id = btn.getAttribute("data-node"), active = id === state.activeNode, pi = pillInfo(state.statuses[id]);
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-current", active ? "page" : "false");
      var badge = btn.querySelector(".pill");
      if (badge) { badge.className = "pill " + pi.cls; badge.textContent = pi.text; }
    });
    var studio = $("navStudio3d");
    if (studio) {
      var on = state.activeNode === "res.view3d";
      studio.classList.toggle("active", on);
      studio.setAttribute("aria-pressed", String(on));
    }
  }

  function renderTree() {
    var nav = $("treeNav");
    nav.textContent = "";
    var q = state.filterText.trim().toLowerCase(), rendered = 0;
    TREE.forEach(function (g) {
      var prim = g.items.filter(function (id) { return matchesFilter(id, q); });
      var fItems = g.folder ? g.folder.items.filter(function (id) { return matchesFilter(id, q); }) : [];
      if (q && !prim.length && !fItems.length) return;
      var col = q ? false : state.collapsedGroups[g.id];
      var hdr = mk("button", "group-hdr", null, [mk("span", "group-hdr-left", null, [mk("span", "chev", "▾"), mk("span", "", I18N[state.lang].groups[g.id])])]);
      hdr.type = "button"; hdr.setAttribute("aria-expanded", String(!col));
      hdr.addEventListener("click", function () { state.collapsedGroups[g.id] = !state.collapsedGroups[g.id]; renderTree(); });
      var items = mk("div", "group-items", null, prim.map(function (id) { rendered++; return createNodeButton(id, false); }));
      if (g.folder && fItems.length) {
        var fc = q ? false : state.collapsedFolders[g.folder.id];
        var fb = mk("button", "subfolder-btn", null, [mk("span", "sub-chev", "▾"), mk("span", "", I18N[state.lang].folders[g.folder.id] + " (" + fItems.length + ")")]);
        fb.type = "button"; fb.setAttribute("aria-expanded", String(!fc));
        fb.addEventListener("click", function () { state.collapsedFolders[g.folder.id] = !state.collapsedFolders[g.folder.id]; renderTree(); });
        items.appendChild(mk("div", "subfolder" + (fc ? " collapsed" : ""), null, [fb, mk("div", "subfolder-items", null, fItems.map(function (id) { rendered++; return createNodeButton(id, true); }))]));
      }
      nav.appendChild(mk("div", "tree-group" + (col ? " collapsed" : ""), null, [hdr, items]));
    });
    if (!rendered) nav.appendChild(mk("div", "tree-empty", t("noMatch")));
  }

  function renderBottomBar() {
    var index = PRIMARY_ORDER.indexOf(state.activeNode), back = $("btnBack"), next = $("btnNext"), status = $("bbStatus");
    var bind = function (el, lbl, id) { el.disabled = false; el.textContent = lbl; el.onclick = function () { navigate(id); }; };
    back.onclick = null; next.onclick = null;
    if (index === 0) { back.disabled = true; back.textContent = "← " + t("back"); }
    else { var pId = index < 0 ? "res.report" : PRIMARY_ORDER[index - 1]; bind(back, "← " + nodeLabel(pId), pId); }
    if (index < 0) {
      var fb = state.activeNode.indexOf("core.") === 0 ? "assay.qaqc" : state.activeNode.indexOf("assay.") === 0 ? "res.setup" : "res.view3d";
      bind(next, t("cont") + ": " + nodeLabel(fb) + " →", fb);
    } else if (index >= PRIMARY_ORDER.length - 1) {
      bind(next, "← " + nodeLabel("res.report"), "res.report");
    } else {
      var nId = PRIMARY_ORDER[index + 1];
      bind(next, t("cont") + ": " + nodeLabel(nId) + " →", nId);
    }
    status.textContent = I18N[state.lang].status[state.statuses[state.activeNode]] || t("ready");
  }

  function renderDatasetChip() {
    var el = $("datasetChipText"), s = state.summary, parts = [];
    if (!el) return;
    if (s.holes > 0) parts.push(s.holes + tx(" lubang bor", " holes"));
    if (s.rows > 0) parts.push(s.rows.toLocaleString() + tx(" baris", " rows"));
    if (s.element) parts.push(s.element);
    if (s.holes > 0 || s.rows > 0) parts.push(s.hasDomainSolid ? "3D Solid" : "Screening");
    el.textContent = parts.length ? parts.join(" · ") : t("chipEmpty");
  }

  function flushHandoff(engine) {
    var handoff = state.pendingHandoff[engine];
    if (!handoff || !state.ready[engine]) return;
    state.pendingHandoff[engine] = null;
    postTo(engine, "shell:ingestData", handoff);
  }

  function setOverview(open) {
    state.overviewOpen = !!open;
    var panel = $("overviewPanel");
    var btn = $("btnOverview");
    if (panel) panel.hidden = !state.overviewOpen;
    if (btn) btn.setAttribute("aria-pressed", String(state.overviewOpen));
    if (state.overviewOpen) {
      if (window.OrebitStudio3D) window.OrebitStudio3D.close();
      trackLayerOpen("overview");
      closeDrawer();
      renderOverview();
    } else {
      trackLayerClose("overview");
    }
  }

  function setFullscreen(on) {
    state.fullscreen = !!on;
    var shell = $("shell");
    shell.classList.toggle("stage-fullscreen", state.fullscreen);
    var exit = $("btnExitFullscreen");
    if (exit) exit.hidden = !state.fullscreen;
    if (state.fullscreen) { closeDrawer(); closeMenus(); }
    postResize();
    document.dispatchEvent(new CustomEvent("orebit-shell-fullscreen", { detail: { on: state.fullscreen } }));
  }

  function isFullscreen() { return !!state.fullscreen; }

  var threePromise = null;
  function loadThree() {
    if (threePromise) return threePromise;
    threePromise = new Promise(function (resolve, reject) {
      if (window.THREE) { resolve(window.THREE); return; }
      var script = document.createElement("script");
      script.src = "vendor/three.min.js";
      script.async = true;
      script.onload = function () {
        if (window.THREE) resolve(window.THREE);
        else { threePromise = null; reject(new Error("vendor/three.min.js did not expose THREE")); }
      };
      script.onerror = function () {
        threePromise = null;
        reject(new Error("failed to load vendor/three.min.js"));
      };
      document.head.appendChild(script);
    });
    return threePromise;
  }

  function studioContainer() { return $("studio3dPanel"); }

  function showClassic3D() {
    var panel = $("studio3dPanel");
    if (panel) panel.hidden = true;
    mountEngine("resource");
    activateFrame("resource");
    state.pendingTab.resource = 11;
    postTo("resource", "shell:navigate", { tab: 11 });
    assertPendingTab("resource");
  }

  function groupRollup(groupId) {
    var grp = TREE.filter(function (g) { return g.id === groupId; })[0];
    if (!grp) return "unrun";
    var sts = grp.items.map(function (id) { return state.statuses[id]; });
    if (sts.indexOf("running") !== -1) return "running";
    if (sts.indexOf("needs_input") !== -1) return "needs_input";
    if (sts.indexOf("stale") !== -1) return "stale";
    var req = grp.items.filter(function (id) { return id !== "core.domain" && id !== "res.view3d"; });
    if (req.every(function (id) { return state.statuses[id] === "ok"; })) return "ok";
    return "unrun";
  }

  function fmtNum(v, dec) {
    if (v == null || !isFinite(v)) return "—";
    var d = dec != null ? dec : 2;
    return Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  function fmtMetal(tVal) {
    if (tVal == null || !isFinite(tVal)) return { val: "—", unit: "" };
    if (tVal >= 1e6) return { val: fmtNum(tVal / 1e6, 2), unit: "Mt" };
    if (tVal >= 1e3) return { val: fmtNum(tVal / 1e3, 1), unit: "kt" };
    return { val: fmtNum(tVal, 1), unit: "t" };
  }

  function mk(tag, cls, txt, kids) {
    var el = document.createElement(tag);
    if (cls) el.className = cls;
    if (txt != null) el.textContent = txt;
    (kids || []).forEach(function (c) { if (c) el.appendChild(c); });
    return el;
  }

  function makeBtn(label, cls, fn) {
    var b = mk("button", "btn-sm" + (cls ? " " + cls : ""), label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }

  function mkTable(cols, rows, hlIdx) {
    var head = mk("thead", "", null, [mk("tr", "", null, cols.map(function (c) { return mk("th", "", c); }))]);
    var body = mk("tbody", "", null, rows.map(function (r, i) {
      return mk("tr", i === hlIdx ? "ov-row-hl" : "", null, r.map(function (v) { return mk("td", "", v); }));
    }));
    // Phones: a wide table scrolls inside its own wrapper instead of pushing
    // the whole Executive Dashboard into horizontal overflow.
    return mk("div", "ov-table-wrap", null, [mk("table", "ov-table mono", null, [head, body])]);
  }

  function readEstimateSummary() {
    var rw = null;
    try { rw = state.frames.resource && state.frames.resource.contentWindow; } catch (e) { rw = null; }
    if (!rw) return null;
    var snap = null, hl = null, curve = null, cutRows = [], cv = null, sup = "";
    try { snap = rw.__resourceResultSnapshot || null; } catch (e) {}
    try { hl = typeof rw.resourceEstimateHeadline === "function" ? rw.resourceEstimateHeadline() : null; } catch (e) {}
    if (!hl || hl.stale) return null;
    try { curve = typeof rw.resourceSummaryCurveSnapshot === "function" ? rw.resourceSummaryCurveSnapshot() : (rw._gtCurveSnapshot || null); } catch (e) {}
    try { cutRows = typeof rw.resourceSummaryCutoffRows === "function" ? rw.resourceSummaryCutoffRows(hl.unit) : []; } catch (e) {}
    try { cv = rw.__resourceAcceptedBaseline ? rw.__resourceAcceptedBaseline.crossvalMetrics : null; } catch (e) {}
    try { sup = typeof rw.resourceSupportDescription === "function" ? String(rw.resourceSupportDescription() || "") : ""; } catch (e) {}
    return { snap: snap, headline: hl, curve: curve, cutRows: cutRows, cv: cv, supportText: sup };
  }

  function svgEl(tag, attrs, txt) {
    var el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    Object.keys(attrs || {}).forEach(function (k) { el.setAttribute(k, String(attrs[k])); });
    if (txt != null) el.textContent = txt;
    return el;
  }

  function buildGtSvg(curve, unit, isId) {
    var cut = curve.cutoffs || [], tons = curve.tons || [], mg = curve.meanG || [];
    if (cut.length < 2) return null;
    var maxT = tons[0] || 0, end = cut.length - 1;
    for (var i = 0; i < tons.length; i++) { if (tons[i] < maxT * 0.05) { end = Math.max(2, Math.min(cut.length - 1, i + 1)); break; } }
    var c0 = cut[0], c1 = cut[end] > c0 ? cut[end] : cut[cut.length - 1];
    var tMax = Math.max.apply(null, tons.slice(0, end + 1).filter(isFinite)) || 1;
    var gv = mg.slice(0, end + 1).filter(function (v) { return v != null && isFinite(v); });
    var g0 = gv.length ? Math.min.apply(null, gv) : 0, g1 = gv.length ? Math.max.apply(null, gv) : 1;
    if (g1 <= g0) g1 = g0 + 1;
    var W = 520, H = 172, L = 42, R = 42, T = 12, B = 22, pw = W - L - R, ph = H - T - B;
    var sx = function (c) { return L + ((c - c0) / (c1 - c0 || 1)) * pw; };
    var syT = function (v) { return T + ph - (Math.max(0, v) / tMax) * ph; };
    var syG = function (v) { return T + ph - ((v - g0) / (g1 - g0)) * ph; };
    var svg = svgEl("svg", { class: "ov-svg", viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": isId ? "Kurva Kadar-Tonase" : "Grade-Tonnage Curve" });
    [0, 0.5, 1].forEach(function (f) {
      var y = T + ph * (1 - f);
      svg.appendChild(svgEl("line", { x1: L, y1: y, x2: W - R, y2: y, stroke: "var(--border)", "stroke-dasharray": f ? "3,3" : "" }));
      svg.appendChild(svgEl("text", { x: L - 5, y: y + 3, "text-anchor": "end", fill: "var(--fg-mute)", "font-size": 10 }, fmtNum(tMax * f, tMax >= 100 ? 0 : 1)));
      svg.appendChild(svgEl("text", { x: W - R + 5, y: y + 3, "text-anchor": "start", fill: "var(--warn)", "font-size": 10 }, fmtNum(g0 + (g1 - g0) * f, 2)));
    });
    var tp = [], gp = [];
    for (var j = 0; j <= end; j++) {
      var x = sx(cut[j]);
      if (isFinite(tons[j])) tp.push(x.toFixed(1) + "," + syT(tons[j]).toFixed(1));
      if (mg[j] != null && isFinite(mg[j])) gp.push(x.toFixed(1) + "," + syG(mg[j]).toFixed(1));
    }
    if (tp.length > 1) {
      svg.appendChild(svgEl("polygon", { points: sx(c0).toFixed(1) + "," + (T + ph) + " " + tp.join(" ") + " " + sx(cut[end]).toFixed(1) + "," + (T + ph), fill: "var(--accent)", opacity: "0.14" }));
      svg.appendChild(svgEl("polyline", { points: tp.join(" "), fill: "none", stroke: "var(--accent)", "stroke-width": 2.5, "stroke-linejoin": "round" }));
    }
    if (gp.length > 1) svg.appendChild(svgEl("polyline", { points: gp.join(" "), fill: "none", stroke: "var(--warn)", "stroke-width": 2.3, "stroke-dasharray": "5,3" }));
    [c0, (c0 + c1) / 2, c1].forEach(function (c, i) {
      svg.appendChild(svgEl("text", { x: sx(c), y: H - 4, "text-anchor": i === 0 ? "start" : i === 2 ? "end" : "middle", fill: "var(--fg-mute)", "font-size": 10 }, fmtNum(c, 2) + (unit ? " " + unit : "")));
    });
    var sw1 = mk("span", "ov-swatch"), sw2 = mk("span", "ov-swatch");
    sw1.style.background = "var(--accent)"; sw2.style.background = "var(--warn)";
    var leg = mk("div", "ov-legend", null, [
      mk("span", "ov-legend-item", null, [sw1, document.createTextNode((isId ? "Tonase" : "Tonnage") + " (" + (curve.quantityUnit || "Mt") + ")")]),
      mk("span", "ov-legend-item", null, [sw2, document.createTextNode((isId ? "Kadar Rata-Rata" : "Mean Grade") + (unit ? " (" + unit + ")" : ""))])
    ]);
    return mk("div", "ov-svg-wrap", null, [svg, leg]);
  }

  function renderOverview() {
    var panel = $("overviewPanel");
    if (!panel || panel.hidden) return;
    panel.textContent = "";
    var isId = state.lang === "id";
    var est = readEstimateSummary(), h = est && est.headline;
    var okN = Object.keys(state.statuses).filter(function (k) { return PRIMARY_ORDER.indexOf(k) !== -1 && state.statuses[k] === "ok"; }).length;
    var stN = Object.keys(state.statuses).filter(function (k) { return state.statuses[k] === "stale"; }).length;
    var inner = mk("div", "ov-inner");

    var badgeCls = stN ? "ov-tag ov-tag-warn" : h ? "ov-tag ov-tag-ok" : "ov-tag ov-tag-accent";
    var badgeTxt = stN ? ("↻ " + stN + tx(" tahap basi", " stale steps")) : h ? ("✓ " + okN + "/12 " + tx("Alur Sinkron", "Pipeline Synchronized")) : tx("Ruang Kerja Terpadu · 39 Alat", "Unified Workspace · 39 Tools");
    var badges = mk("div", "ov-badges", null, [
      mk("span", badgeCls, badgeTxt),
      h ? mk("span", "ov-tag", h.solid ? tx("Solid Domain 3D", "3D Domain Solid") : tx("Amplop Skrining 3D", "3D Screening Envelope")) : null
    ]);
    var subTxt = t("ovSub");
    if (h) {
      var sp = [];
      if (state.summary.holes) sp.push(state.summary.holes + tx(" lubang bor", " drillholes"));
      if (state.summary.rows) sp.push(state.summary.rows.toLocaleString() + tx(" komposit/baris", " composites/rows"));
      sp.push(h.estimatedBlocks.toLocaleString() + "/" + h.blocks.toLocaleString() + tx(" blok", " blocks"));
      if (est.snap && Array.isArray(est.snap.gridSize)) sp.push(est.snap.gridSize.join("×") + " m");
      subTxt = sp.join(" · ");
    }
    var navBtn = function (lbl, id, cls) { return makeBtn(lbl, cls || "", function () { navigate(id); }); };
    var heroActs = h ? [
      navBtn(t("ovOpen3d"), "res.view3d", "btn-primary"),
      navBtn(t("ovOpenGt"), "res.more.gt"),
      navBtn(t("ovOpenPdf"), "res.more.handoff"),
      navBtn(t("ovOpenReport"), "res.report")
    ] : [
      makeBtn(t("ovRunQuick"), "btn-primary", function () { setOverview(false); if (window.OrebitQuickRunner) window.OrebitQuickRunner.start(); }),
      makeBtn(t("ovOpenAi"), "", toggleAiChat)
    ];
    if (stN > 0) {
      heroActs.unshift(makeBtn(tx("Hitung Ulang Langkah Basi →", "Re-run Stale Steps →"), "btn-primary", function () {
        setOverview(false);
        if (window.OrebitQuickRunner) window.OrebitQuickRunner.rerunStale();
      }));
    }
    inner.appendChild(mk("div", "ov-hero" + (h ? " ov-hero-done" : ""), null, [
      mk("div", "ov-hero-copy", null, [badges, mk("h1", "", h ? (h.elementLabel || h.element) + tx(" — Ringkasan Estimasi Sumber Daya", " — Resource Estimate Summary") : t("ovTitle")), mk("p", "", subTxt)]),
      mk("div", "ov-actions", null, heroActs)
    ]));

    var kpis;
    if (h) {
      var mt = fmtMetal(h.metalTonnes), cvOk = est.cv && est.cv.ok;
      kpis = [
        { hero: true, l: h.quantityUnit === "Mm3" ? tx("Volume Terestimasi", "Estimated Volume") : tx("Tonase Terestimasi", "Estimated Tonnage"), v: fmtNum(h.quantity, 2), u: h.quantityUnit || "Mt", s: h.estimatedBlocks.toLocaleString() + "/" + h.blocks.toLocaleString() + tx(" blok (", " blocks (") + fmtNum(h.coveragePct, 1) + "%)" },
        { hero: true, l: tx("Kadar Rata-Rata (OK)", "Mean OK Grade") + " · " + (h.elementLabel || h.element), v: fmtNum(h.grade, 2), u: h.unit || "", s: tx("Semua blok terestimasi (cutoff 0)", "All estimated blocks (zero cutoff)") },
        { l: tx("Logam Terkandung", "Contained Metal"), v: mt.val, u: mt.unit, s: h.densitySource === "sample" ? tx("Densitas: sampel bor", "Density: sample-assigned") : tx("Densitas: ", "Uniform density: ") + fmtNum(est.snap && est.snap.uniformDensity, 2) + " t/m³" },
        { l: tx("Validasi Silang (LOO)", "Cross-Validation (LOO)"), v: cvOk ? "R² " + fmtNum(cvOk.r2, 2) : "—", u: cvOk ? "OK" : "", s: cvOk ? "RMSE " + fmtNum(cvOk.rmse, 2) + " · IDW " + fmtNum(est.cv.idw && est.cv.idw.r2, 2) + " · NN " + fmtNum(est.cv.nn && est.cv.nn.r2, 2) + " (n=" + cvOk.n + ")" : t("ovOpenReport") }
      ];
    } else {
      kpis = [
        { l: tx("Lubang Bor (Core)", "Drillholes (Core)"), v: state.summary.holes ? String(state.summary.holes) : "—", s: state.summary.rows ? state.summary.rows.toLocaleString() + tx(" interval", " rows") : tx("Buka Core untuk impor", "Open Core to load") },
        { l: tx("Unsur Target", "Target Element"), v: state.summary.element || "—", s: state.summary.hasDomainSolid ? "Core 3D Solid" : "Screening Envelope" },
        { l: tx("Blok Terestimasi", "Estimated Blocks"), v: t("ovNotEst"), s: t("ovNotEstSub") },
        { l: tx("Kemajuan Alur", "Workflow Progress"), v: okN + " / 12", s: tx("langkah utama selesai", "primary steps complete") }
      ];
    }
    inner.appendChild(mk("div", "ov-grid-4", null, kpis.map(function (k) {
      var valEl = mk("div", "ov-kpi-val mono", k.v);
      if (k.u) valEl.appendChild(mk("span", "ov-kpi-unit", k.u));
      return mk("div", "ov-card" + (k.hero ? " ov-card-hero" : ""), null, [mk("div", "ov-kpi-label", k.l), valEl, mk("div", "ov-kpi-sub", k.s)]);
    })));

    if (h) {
      var gtKids = [
        mk("div", "ov-card-top", null, [mk("span", "ov-card-title", tx("Kurva Kadar–Tonase & Sensitivitas Cutoff", "Grade–Tonnage Curve & Cutoff Sensitivity")), navBtn(tx("Plot Interaktif →", "Interactive Plot →"), "res.more.gt")]),
        est.curve ? buildGtSvg(est.curve, h.unit, isId) : null
      ];
      if (est.cutRows && est.cutRows.length) {
        gtKids.push(mkTable(
          ["Cutoff" + (h.unit ? " (" + h.unit + ")" : ""), (h.quantityUnit === "Mm3" ? "Volume" : tx("Tonase", "Tonnage")) + " (" + (h.quantityUnit || "Mt") + ")", tx("Kadar", "Grade") + (h.unit ? " (" + h.unit + ")" : ""), tx("Blok", "Blocks")],
          est.cutRows.map(function (r) { return ["≥ " + fmtNum(r.cutoff, 2), fmtNum(r.tons, 2), r.meanG != null ? fmtNum(r.meanG, 2) : "—", r.blocks != null ? r.blocks.toLocaleString() : "—"]; }),
          1
        ));
      }
      var diagKids = [
        mk("div", "ov-card-top", null, [mk("span", "ov-card-title", tx("Diagnostik Model & Validasi Silang", "Model & Cross-Validation Diagnostics")), navBtn(t("ovOpenReport"), "res.report")])
      ];
      if (est.cv) {
        var cvRows = [["OK (Primary)", est.cv.ok], ["IDW", est.cv.idw], ["NN", est.cv.nn]].filter(function (x) { return x[1]; }).map(function (x) {
          var m = x[1], b = isFinite(m.bias) ? (m.bias >= 0 ? "+" : "") + fmtNum(m.bias, 2) : "—";
          return [x[0], fmtNum(m.r2, 3), fmtNum(m.rmse, 2), fmtNum(m.slope, 2), b];
        });
        diagKids.push(mkTable([tx("Metode", "Method"), "R²", "RMSE", "Slope", "Bias"], cvRows, 0));
      }
      var mod = est.snap && est.snap.model;
      var kvPairs = [
        [tx("Data Bor & Komposit", "Drillholes & Composites"), (state.summary.holes || "—") + tx(" lubang · ", " holes · ") + (state.summary.rows ? state.summary.rows.toLocaleString() : "—")],
        [tx("Model Variogram", "Variogram Model"), mod ? (mod.type + " · Range " + fmtNum(mod.range, 0) + " m · C0 " + fmtNum(mod.nugget, 3) + " / Sill " + fmtNum(mod.sill, 3)) : "—"],
        [tx("Grid Blok", "Block Grid"), (est.snap && Array.isArray(est.snap.gridSize) ? est.snap.gridSize.join("×") + " m" : "—") + " · " + h.blocks.toLocaleString() + tx(" blok", " blocks")],
        [tx("Dukungan Volume", "Volume Support"), h.solid ? tx("Solid Domain 3D", "Accepted Core 3D Solid") : tx("Amplop Skrining 3D", "3D Screening Envelope")]
      ];
      diagKids.push(mk("div", "ov-kv", null, kvPairs.map(function (p) {
        return mk("div", "ov-kv-row", null, [mk("span", "ov-kv-k", p[0]), mk("span", "ov-kv-v mono", p[1])]);
      })));
      diagKids.push(mk("div", "ov-actions", null, [
        navBtn(nodeLabel("res.variogram") + " →", "res.variogram"),
        navBtn(nodeLabel("res.more.swath") + " →", "res.more.swath"),
        navBtn(nodeLabel("res.more.classification") + " →", "res.more.classification"),
        makeBtn(t("ovOpenAi"), "", toggleAiChat)
      ]));
      inner.appendChild(mk("div", "ov-grid-2", null, [mk("div", "ov-card", null, gtKids), mk("div", "ov-card", null, diagKids)]));
      inner.appendChild(mk("div", "ov-disclaimer", null, [mk("strong", "", t("ovDisclaimerHead") + " "), document.createTextNode(t("ovDisclaimerBody") + (est.supportText ? " " + est.supportText : ""))]));
    }

    var mods = [
      { grp: "core", title: I18N[state.lang].groups.core, dash: "core.inspect.dashboard", ent: "core.import", desc: tx("Impor, validasi, desurvey 3D, domain 3D, log bor & ekspor.", "Import, validation, 3D desurvey, 3D domain, strip logs & export.") },
      { grp: "assay", title: I18N[state.lang].groups.assay, dash: "assay.more.dashboard", ent: "assay.qaqc", desc: tx("QAQC, statistik univariat, statistik domain, top-cut & komposit.", "QAQC, univariate stats, domain stats, top-cut & compositing.") },
      { grp: "resource", title: I18N[state.lang].groups.resource, dash: "res.more.dashboard", ent: "res.report", desc: tx("Variografi, model blok, kriging, swath, kadar-tonase & 3D.", "Variography, block model, kriging, swath, grade-tonnage & 3D.") }
    ];
    inner.appendChild(mk("div", "ov-grid-3", null, mods.map(function (m) {
      var pi = pillInfo(groupRollup(m.grp));
      return mk("div", "ov-card", null, [
        mk("div", "ov-card-top", null, [mk("strong", "", m.title), mk("span", "pill " + pi.cls, pi.text)]),
        mk("div", "ov-kpi-sub", m.desc),
        mk("div", "ov-actions", null, [navBtn(t("ovOpenModDash"), m.dash), navBtn(nodeLabel(m.ent) + " →", m.ent)])
      ]);
    })));
    panel.appendChild(inner);
  }

  function toggleAiChat() {
    var activeEngine = NODES[state.activeNode] ? NODES[state.activeNode].engine : "core";
    if (state.overviewOpen) setOverview(false);
    mountEngine(activeEngine);
    activateFrame(activeEngine);
    if (state.ready[activeEngine]) {
      postTo(activeEngine, "shell:toggleAi", {});
    } else {
      var off = on("ready", function (d) {
        if (d && d.engine === activeEngine) {
          off();
          postTo(activeEngine, "shell:toggleAi", {});
        }
      });
    }
  }

  function closeMenus() {
    ["helpPopover", "profilePopover"].forEach(function (id) {
      var p = $(id); if (p) p.classList.remove("visible");
      trackLayerClose(id);
    });
    if ($("btnHelp")) $("btnHelp").setAttribute("aria-expanded", "false");
    if ($("btnProfile")) $("btnProfile").setAttribute("aria-expanded", "false");
  }

  function runInEngine(fn) {
    closeMenus();
    var eng = NODES[state.activeNode] ? NODES[state.activeNode].engine : "core";
    if (state.overviewOpen) setOverview(false);
    mountEngine(eng);
    activateFrame(eng);
    var exec = function () {
      try { var w = state.frames[eng] && state.frames[eng].contentWindow; if (w) fn(w); } catch (e) {}
    };
    if (state.ready[eng]) exec();
    else { var off = on("ready", function (d) { if (d && d.engine === eng) { off(); exec(); } }); }
  }

  function menuAction(txt, fn) {
    var b = mk("button", "menu-item", txt);
    b.type = "button"; b.setAttribute("role", "menuitem");
    b.addEventListener("click", fn);
    return b;
  }

  function menuLink(txt, href) {
    var a = mk("a", "menu-item", txt);
    a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; a.setAttribute("role", "menuitem");
    a.addEventListener("click", closeMenus);
    return a;
  }

  // Mobile Display toggles: EN/ID and Light/Dark left the crowded header at
  // <=600 px, so the Project menu is their two-tap home on a phone.
  function menuToggle(txt, active, attr, value, fn) {
    var b = mk("button", "menu-item" + (active ? " active" : ""), txt);
    b.type = "button";
    b.setAttribute("role", "menuitem");
    b.setAttribute(attr, value);
    b.addEventListener("click", fn);
    return b;
  }

  function readProfile() {
    try {
      var p = JSON.parse(localStorage.getItem("orebit_profile") || "{}");
      return { name: String(p.name || "").trim(), company: String(p.company || "").trim(), role: String(p.role || "").trim(), initials: String(p.initials || "").trim() };
    } catch (e) { return { name: "", company: "", role: "", initials: "" }; }
  }

  function syncProfileHeader() {
    var p = readProfile(), isId = state.lang === "id";
    if ($("profileLabel")) $("profileLabel").textContent = p.name || (isId ? "Proyek" : "Project");
    var badge = $("profileBadge");
    if (!badge) return;
    if (p.initials) {
      badge.textContent = p.initials;
    } else {
      badge.textContent = "";
      if (defaultProfileIcon) badge.appendChild(defaultProfileIcon.cloneNode(true));
    }
  }

  function tx(id, en) { return state.lang === "id" ? id : en; }
  function renderHelpMenu() {
    var pop = $("helpPopover");
    if (!pop) return;
    pop.textContent = "";
    pop.appendChild(mk("div", "menu-sec", null, [
      mk("div", "menu-lbl", tx("Dokumentasi & Panduan", "Docs & Learning")),
      menuAction(tx("Dokumentasi & Referensi (Offline)", "Docs & Reference (Offline)"), function () {
        runInEngine(function (w) { if (w.OrebitHelp && w.OrebitHelp.open) w.OrebitHelp.open("ref/tabs"); else if (w.openHelp) w.openHelp(); });
      }),
      menuLink(tx("Dokumentasi Online ↗", "Online Docs ↗"), "https://geosuite.orebit.id/docs/"),
      menuLink(tx("Tutorial Langkah-demi-Langkah ↗", "Step-by-Step Tutorials ↗"), "https://geosuite.orebit.id/tutorials/"),
      menuAction(tx("Mulai Tur Panduan", "Start Guided Tour"), function () {
        runInEngine(function (w) { if (typeof w.startTour === "function") w.startTour(); });
      }),
      menuAction(tx("Glosarium Geostatistik", "Geostatistics Glossary"), function () {
        runInEngine(function (w) { if (typeof w.openGlossary === "function") w.openGlossary(); });
      })
    ]));
    var legItems = [["pill-ok", "✓", tx("Sinkron", "Ready")], ["pill-stale", "↻", tx("Basi", "Stale")], ["pill-warn", "⚠", tx("Cek", "Input")], ["pill-running", "●", tx("Hitung", "Run")], ["pill-optional", "opt", tx("Opsional", "Opt")]];
    pop.appendChild(mk("div", "menu-sec", null, [
      mk("div", "menu-lbl", tx("Legenda Status", "Status Legend")),
      mk("div", "legend-mini", null, legItems.map(function (x) { return mk("span", "", null, [mk("span", "pill " + x[0], x[1]), document.createTextNode(x[2])]); }))
    ]));
    pop.appendChild(mk("div", "menu-sec", null, [
      menuLink(tx("Kirim Masukan / Laporkan Masalah ↗", "Send Feedback / Report Issue ↗"), "https://orebit.id/?feedback=1&from=geosuite-help#feedback")
    ]));
    var footLinks = [["orebit.id", "https://orebit.id"], ["GitHub", "https://github.com/ghoziankarami/geosuite"], [tx("Dukung", "Support"), "https://saweria.co/orebitindonesia"], [tx("Privasi", "Privacy"), "https://orebit.id/privacy-policy.html"]];
    pop.appendChild(mk("div", "menu-foot", null, footLinks.map(function (x) {
      var a = mk("a", "", x[0]); a.href = x[1]; a.target = "_blank"; a.rel = "noopener noreferrer"; return a;
    })));
  }

  function renderProfileMenu(editing) {
    var pop = $("profilePopover");
    if (!pop) return;
    pop.textContent = "";
    var p = readProfile();
    if (editing) {
      var fName = mk("input"), fCo = mk("input"), fRole = mk("input");
      fName.value = p.name; fCo.value = p.company; fRole.value = p.role;
      var form = mk("div", "prof-form", null, [
        mk("label", "", tx("Nama", "Name"), [fName]),
        mk("label", "", tx("Perusahaan", "Company"), [fCo]),
        mk("label", "", tx("Peran", "Role"), [fRole]),
        mk("div", "ov-actions", null, [
          makeBtn(tx("Simpan", "Save"), "btn-primary", function () {
            var nm = fName.value.trim(), ini = nm ? nm.split(/\s+/).map(function (s) { return s[0] || ""; }).join("").slice(0, 2).toUpperCase() : "";
            try { localStorage.setItem("orebit_profile", JSON.stringify({ name: nm, company: fCo.value.trim(), role: fRole.value.trim(), initials: ini })); } catch (e) {}
            syncProfileHeader(); renderProfileMenu(false);
          }),
          makeBtn(tx("Batal", "Cancel"), "", function () { renderProfileMenu(false); })
        ])
      ]);
      pop.appendChild(form);
      fName.focus();
      return;
    }
    var subTxt = p.name ? ([p.role, p.company].filter(Boolean).join(" · ") || tx("Profil lokal", "Local profile")) : tx("Tanpa akun · tersimpan di perangkat ini", "No account · stored on this device");
    pop.appendChild(mk("div", "prof-head", null, [
      mk("div", "prof-av", p.initials || "OS"),
      mk("div", "prof-meta", null, [mk("div", "prof-name", p.name || tx("Proyek Lokal", "Local Project")), mk("div", "prof-sub", subTxt)]),
      makeBtn(tx("Ubah", "Edit"), "", function () { renderProfileMenu(true); })
    ]));
    pop.appendChild(mk("div", "menu-sec", null, [
      mk("div", "menu-lbl", tx("Tampilan", "Display")),
      mk("div", "menu-row", null, [
        menuToggle("EN", state.lang === "en", "data-set-lang", "en", function () { setLang("en"); }),
        menuToggle("ID", state.lang === "id", "data-set-lang", "id", function () { setLang("id"); })
      ]),
      mk("div", "menu-row", null, [
        menuToggle(tx("Terang", "Light"), state.theme === "light", "data-set-theme", "light", function () { setTheme("light"); }),
        menuToggle(tx("Gelap", "Dark"), state.theme === "dark", "data-set-theme", "dark", function () { setTheme("dark"); })
      ])
    ]));
    pop.appendChild(mk("div", "menu-sec", null, [
      mk("div", "menu-lbl", tx("Proyek (.orebit)", "Project (.orebit)")),
      menuAction(tx("Buka / Kelola Proyek", "Open / Manage Projects"), function () {
        runInEngine(function (w) { if (w.openProjectManager) w.openProjectManager(); else if (w.openProject) w.openProject(); });
      }),
      menuAction(tx("Simpan Proyek (.orebit)", "Save Project (.orebit)"), function () {
        runInEngine(function (w) {
          // BUG-3: only Core exposes OrebitProject.save; Assay/Resource expose
          // exportBundle/openProjectManager. Never leave Save as a silent no-op.
          if (w.OrebitProject && typeof w.OrebitProject.save === "function") w.OrebitProject.save();
          else if (typeof w.exportBundle === "function") w.exportBundle();
          else if (typeof w.openProjectManager === "function") w.openProjectManager();
        });
      }),
      menuAction(tx("Impor Bundle (.orebit)", "Import Bundle (.orebit)"), function () {
        runInEngine(function (w) { if (w.importBundle) w.importBundle(); else if (w.openProjectManager) w.openProjectManager(); });
      }),
      menuAction(tx("Ekspor Bundle (.orebit)", "Export Bundle (.orebit)"), function () {
        runInEngine(function (w) { if (w.exportBundle) w.exportBundle(); else if (w.exportProject) w.exportProject(); });
      })
    ]));
    pop.appendChild(mk("div", "menu-sec", null, [
      mk("div", "menu-lbl", tx("Alat & Offline", "Tools & Offline")),
      menuAction(tx("Buka AI Chat", "Open AI Chat"), function () { closeMenus(); toggleAiChat(); }),
      menuLink(tx("Aplikasi Desktop (Offline) ↗", "Desktop App (Offline) ↗"), "https://geosuite.orebit.id/?desktop=1"),
      mk("div", "menu-note", tx("Privasi utama: data diproses hanya di perangkat Anda.", "Privacy-first: data is processed only on your device."))
    ]));
  }

  function renderChrome() {
    var tr = I18N[state.lang], setTxt = function (id, v) { if ($(id)) $(id).textContent = v; };
    document.documentElement.lang = state.lang;
    $("treeFilter").placeholder = tr.filterPlaceholder;
    setTxt("overviewBtnLabel", tr.overviewBtn);
    setTxt("navStudio3dLabel", tr.studioBtn);
    setTxt("footLegend", tr.footLegend);
    document.querySelector('[data-i18n="help"]').textContent = tr.help;
    $("btnLangEn").setAttribute("aria-pressed", String(state.lang === "en"));
    $("btnLangId").setAttribute("aria-pressed", String(state.lang === "id"));
    syncProfileHeader();
    if ($("helpPopover") && $("helpPopover").classList.contains("visible")) renderHelpMenu();
    if ($("profilePopover") && $("profilePopover").classList.contains("visible")) renderProfileMenu(false);
    renderDatasetChip();
    renderStageState(NODES[state.activeNode].engine);
    if (state.overviewOpen) renderOverview();
  }

  function setLang(lang) {
    state.lang = lang === "id" ? "id" : "en";
    persist("orebit-lang", state.lang);
    renderChrome();
    renderTree();
    renderBottomBar();
    broadcast("shell:lang", { lang: state.lang });
    document.dispatchEvent(new CustomEvent("orebit-shell-lang"));
  }

  function setTheme(theme) {
    state.theme = theme === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    persist("orebit-theme", state.theme);
    broadcast("shell:theme", { theme: state.theme });
  }

  function openDrawer() {
    trackLayerOpen("drawer");
    $("shell").classList.add("drawer-open");
    $("backdrop").classList.add("visible");
    $("btnSidebar").setAttribute("aria-expanded", "true");
  }
  function closeDrawer() {
    $("shell").classList.remove("drawer-open");
    $("backdrop").classList.remove("visible");
    if (isMobile()) $("btnSidebar").setAttribute("aria-expanded", "false");
    trackLayerClose("drawer");
  }
  function toggleSidebar() {
    if (isMobile()) {
      if ($("shell").classList.contains("drawer-open")) closeDrawer();
      else openDrawer();
    } else {
      var collapsed = $("shell").classList.toggle("sidebar-collapsed");
      $("btnSidebar").setAttribute("aria-expanded", String(!collapsed));
    }
    postResize();
  }

  // §2.3: an upstream change makes every completed downstream node stale.
  function markDownstreamStale(sourceNode) {
    var downstream = DOWNSTREAM[sourceNode] || [];
    var changed = false;
    downstream.forEach(function (id) {
      if (state.statuses[id] === "ok") { state.statuses[id] = "stale"; changed = true; }
    });
    return changed;
  }

  function setStatus(nodeId, status) {
    if (!NODES[nodeId] || !status) return;
    if (state.statuses[nodeId] === status) return;
    state.statuses[nodeId] = status;
    refreshNodes();
    renderBottomBar();
  }

  function onEngineMessage(event) {
    if (!validEvent(event)) return;
    var data = event.data;
    var payload = data.payload || {};
    switch (data.type) {
      case "engine:ready":
        if (!payload.engine || !state.frames[payload.engine]) break;
        if (!state.ready[payload.engine]) {
          // First ready from this engine's own boot. Feed it the current chrome
          // and target tab exactly once: the bridge answers shell:init with a
          // second engine:ready, which must not trigger another shell:init.
          state.ready[payload.engine] = true;
          hideEngineChrome(payload.engine);
          watchUpstreamInputs(payload.engine);
          bindFrameMenuDismiss(payload.engine);
          postTo(payload.engine, "shell:init", { lang: state.lang, theme: state.theme, initialTab: state.pendingTab[payload.engine] || 1 });
          flushHandoff(payload.engine);
          renderStageState(payload.engine);
          postResize();
          emit("ready", { engine: payload.engine });
        }
        break;
      case "engine:state":
        if (payload.engine && state.frames[payload.engine]) {
          if (payload.summary && typeof payload.summary === "object") {
            state.summaries[payload.engine] = payload.summary;
            if (typeof payload.summary.holes === "number") state.summary.holes = payload.summary.holes;
            if (typeof payload.summary.rows === "number") state.summary.rows = payload.summary.rows;
            if (payload.summary.element) state.summary.element = String(payload.summary.element);
            if (typeof payload.summary.hasDomainSolid === "boolean") state.summary.hasDomainSolid = payload.summary.hasDomainSolid;
            renderDatasetChip();
          }
          // The engine booted into a different tab than the shell asked for
          // (it re-runs its own showTab on load); re-assert the shell's choice.
          if (payload.activeTab != null && Number(payload.activeTab) !== state.pendingTab[payload.engine]) {
            postTo(payload.engine, "shell:navigate", { tab: state.pendingTab[payload.engine] });
          }
          if (payload.nodeStatuses && typeof payload.nodeStatuses === "object") {
            Object.keys(payload.nodeStatuses).forEach(function (id) {
              if (NODES[id]) state.statuses[id] = payload.nodeStatuses[id];
            });
            refreshNodes();
            renderBottomBar();
          }
        }
        break;
      case "engine:dirty":
        if (payload.nodeId) {
          if (NODES[payload.nodeId]) state.statuses[payload.nodeId] = "stale";
          // An ingest reports `<engine>.import`, which has no tree node of its
          // own, but still invalidates everything that engine feeds.
          markDownstreamStale(payload.nodeId);
        }
        refreshNodes();
        renderBottomBar();
        emit("dirty", payload);
        break;
      case "engine:stepDone":
        if (payload.requestId && pendingReq[payload.requestId]) {
          pendingReq[payload.requestId]({ type: "done", payload: payload });
          break;
        }
        if (payload.nodeId && NODES[payload.nodeId]) setStatus(payload.nodeId, "ok");
        emit("stepDone", payload);
        break;
      case "engine:stepBlocked":
        if (payload.requestId && pendingReq[payload.requestId]) {
          pendingReq[payload.requestId]({ type: "blocked", payload: payload });
          break;
        }
        if (payload.nodeId && NODES[payload.nodeId] && payload.reason !== "export_failed") {
          setStatus(payload.nodeId, "needs_input");
        }
        emit("stepBlocked", payload);
        break;
      case "engine:requestNav":
        if (payload.targetNodeId && NODES[payload.targetNodeId]) {
          var targetEngine = NODES[payload.targetNodeId].engine;
          if (payload.handoff && payload.handoff.csvText) {
            state.pendingHandoff[targetEngine] = payload.handoff;
          }
          navigate(payload.targetNodeId);
          flushHandoff(targetEngine);
        }
        break;
      case "engine:openStudio3d":
        navigate("res.view3d");
        if (payload.focus === "anisotropy") {
          var st = window.OrebitStudio3D;
          if (st && st.focusAnisotropy) st.focusAnisotropy();
        }
        break;
      default:
        break;
    }
  }

  function bindEvents() {
    $("btnSidebar").addEventListener("click", toggleSidebar);
    $("backdrop").addEventListener("click", function () { closeDrawer(); postResize(); });
    $("btnLangEn").addEventListener("click", function () { setLang("en"); });
    $("btnLangId").addEventListener("click", function () { setLang("id"); });
    $("btnTheme").addEventListener("click", function () { setTheme(state.theme === "dark" ? "light" : "dark"); });
    if ($("btnAiChat")) $("btnAiChat").addEventListener("click", toggleAiChat);
    if ($("btnOverview")) $("btnOverview").addEventListener("click", function () { setOverview(!state.overviewOpen); });
    if ($("navStudio3d")) $("navStudio3d").addEventListener("click", function () { navigate("res.view3d"); });
    if ($("btnMobileQuick")) {
      $("btnMobileQuick").addEventListener("click", function () {
        var runner = window.OrebitQuickRunner;
        if (!runner) return;
        var mode = runner.state().mode;
        if (mode === "running") runner.stop();
        else if (mode === "paused") runner.resume();
        else if (mode === "failed") runner.retry();
        else runner.start();
      });
    }
    if ($("btnExitFullscreen")) $("btnExitFullscreen").addEventListener("click", function () { setFullscreen(false); });

    $("btnHelp").addEventListener("click", function (ev) {
      ev.stopPropagation();
      var wasOpen = $("helpPopover").classList.contains("visible");
      closeMenus();
      if (!wasOpen) {
        renderHelpMenu();
        $("helpPopover").classList.add("visible");
        $("btnHelp").setAttribute("aria-expanded", "true");
        trackLayerOpen("helpPopover");
      }
    });
    if ($("btnProfile")) {
      $("btnProfile").addEventListener("click", function (ev) {
        ev.stopPropagation();
        var wasOpen = $("profilePopover").classList.contains("visible");
        closeMenus();
        if (!wasOpen) {
          renderProfileMenu(false);
          $("profilePopover").classList.add("visible");
          $("btnProfile").setAttribute("aria-expanded", "true");
          trackLayerOpen("profilePopover");
        }
      });
    }
    // BUG-1: Edit/Save/Cancel re-render the popover (detaching ev.target before
    // the click bubbles), so the outside-click closer must never see clicks
    // that originated inside a popover.
    ["helpPopover", "profilePopover"].forEach(function (id) {
      var pop = $(id);
      if (pop) pop.addEventListener("click", function (ev) { ev.stopPropagation(); });
    });
    document.addEventListener("click", function (ev) {
      if (!ev.target.closest("#helpPopover,#profilePopover,#btnHelp,#btnProfile")) closeMenus();
    });
    // BUG-2: moving focus into an iframe blurs the shell window; treat that as
    // an outside click so open popovers do not stay stuck.
    window.addEventListener("blur", closeMenus);

    var filter = $("treeFilter");
    var clear = $("btnClearFilter");
    filter.addEventListener("input", function () {
      state.filterText = filter.value;
      clear.classList.toggle("visible", Boolean(state.filterText));
      renderTree();
    });
    clear.addEventListener("click", function () {
      state.filterText = "";
      filter.value = "";
      clear.classList.remove("visible");
      renderTree();
      filter.focus();
    });

    document.addEventListener("keydown", function (event) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        filter.focus();
        filter.select();
      } else if (event.key === "Escape") {
        if (isFullscreen()) {
          event.preventDefault();
          setFullscreen(false);
          return;
        }
        closeDrawer();
        closeMenus();
      }
    });

    $("treeNav").addEventListener("keydown", function (event) {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      var nodes = Array.prototype.slice.call(document.querySelectorAll("#treeNav .tree-node")).filter(function (el) { return el.offsetParent !== null; });
      var at = nodes.indexOf(document.activeElement);
      if (at === -1) return;
      event.preventDefault();
      var target = nodes[(at + (event.key === "ArrowDown" ? 1 : -1) + nodes.length) % nodes.length];
      target.focus();
    });

    window.addEventListener("resize", debounce(function () {
      if (!isMobile()) {
        $("shell").classList.remove("drawer-open");
        $("backdrop").classList.remove("visible");
        $("btnSidebar").setAttribute("aria-expanded", String(!$("shell").classList.contains("sidebar-collapsed")));
      }
      postResize();
    }, 150));

    window.addEventListener("popstate", function () {
      guardPushed = false;
      closeTopLayer();
      // Another layer is still open underneath: guard it too.
      if (openLayers.length) pushGuard();
    });

    window.addEventListener("message", onEngineMessage);
  }

  function debounce(fn, wait) {
    var timer = null;
    return function () {
      clearTimeout(timer);
      timer = setTimeout(fn, wait);
    };
  }

  // Read-only surface for the Quick runner: it owns the run state machine while
  // the shell stays the only owner of tree pills, navigation and postMessage.
  window.OrebitShell = {
    PROTO: PROTO,
    NODES: NODES,
    PRIMARY_ORDER: PRIMARY_ORDER,
    QUICK_SEQUENCE: [
      "core.import", "core.validation", "core.desurvey",
      "assay.qaqc", "assay.stats", "assay.domain_stats", "assay.composite",
      "res.setup", "res.variogram", "res.block", "res.estimate", "res.report"
    ],
    DOWNSTREAM: DOWNSTREAM,
    lang: function () { return state.lang; },
    nodeLabel: nodeLabel,
    engineOf: function (nodeId) { return NODES[nodeId] ? NODES[nodeId].engine : null; },
    isReady: function (engine) { return !!state.ready[engine]; },
    isMounted: function (engine) { return !!state.frames[engine]; },
    statusOf: function (nodeId) { return state.statuses[nodeId]; },
    statuses: function () { return Object.assign({}, state.statuses); },
    summaryOf: function (engine) { return state.summaries[engine] || null; },
    setStatus: setStatus,
    resetStatuses: function () {
      Object.keys(state.statuses).forEach(function (id) {
        state.statuses[id] = NODES[id] && NODES[id].optional ? "optional" : "unrun";
      });
      refreshNodes();
      renderBottomBar();
    },
    navigate: navigate,
    openOverview: setOverview,
    setFullscreen: setFullscreen,
    isFullscreen: isFullscreen,
    loadThree: loadThree,
    studioContainer: studioContainer,
    showClassic3D: showClassic3D,
    // Mounts an engine (and activates it) without switching the visible node;
    // used to warm Assay/Resource before a Quick step needs them.
    ensureEngine: function (engine) {
      mountEngine(engine);
      if (!state.frames[engine]) return null;
      return state.frames[engine];
    },
    focusEngine: function (engine) { if (state.frames[engine]) activateFrame(engine); },
    // Shows an engine tab without moving the tree's active node. The Quick
    // runner uses it to render a report panel the next step depends on.
    showTab: function (nodeId) {
      var node = NODES[nodeId];
      if (!node) return;
      mountEngine(node.engine);
      activateFrame(node.engine);
      state.pendingTab[node.engine] = node.tab;
      postTo(node.engine, "shell:navigate", { tab: node.tab });
      assertPendingTab(node.engine);
    },
    frameDocument: function (engine) {
      try {
        var frame = state.frames[engine];
        return frame ? frame.contentDocument : null;
      } catch (e) { return null; }
    },
    request: request,
    post: postTo,
    on: on,
    markDownstreamStale: markDownstreamStale,
    countStale: function () {
      return Object.keys(state.statuses).filter(function (id) { return state.statuses[id] === "stale"; }).length;
    },
    setQuickCta: function (mode, label, icon, title) {
      var btn = $("btnQuickRun");
      if (!btn) return;
      btn.classList.toggle("running", mode === "running");
      var l = $("qrLabel");
      var i = $("qrIcon");
      if (l) l.textContent = label;
      if (i) i.textContent = icon;
      if (title) btn.title = title;
      var mobile = $("btnMobileQuick");
      if (mobile) mobile.hidden = mode === "running";
    }
  };
  // quick-runner.js inlines after this file, so it subscribes to the events it
  // needs during its own boot rather than being called from here.

  function detectInitialLang() {
    var q, s, r;
    try { q = new URLSearchParams(location.search); s = q.get("lang"); if (s === "id" || s === "en") { persist("orebit-lang", s); return s; } } catch (e) {}
    s = restore("orebit-lang", "");
    if (s === "id" || s === "en") return s;
    try {
      r = document.referrer ? new URL(document.referrer).hostname : "";
      if (/(^|\.)instagram\.com$/i.test(r) || /Instagram/i.test(navigator.userAgent || "") || /^(instagram|ig)$/i.test(q && q.get("utm_source") || "") || /^id(-|$)/i.test(navigator.language || "")) return "id";
      if (/(^|\.)orebit\.id$/i.test(location.hostname || "") && /^Asia\/(Jakarta|Pontianak|Makassar|Jayapura)$/.test(Intl.DateTimeFormat().resolvedOptions().timeZone || "")) return "id";
    } catch (e) {}
    return "en";
  }

  function boot() {
    var pristineBadge = $("profileBadge");
    if (pristineBadge && pristineBadge.firstChild) defaultProfileIcon = pristineBadge.firstChild.cloneNode(true);
    state.lang = detectInitialLang();
    state.theme = restore("orebit-theme", "light") === "dark" ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", state.theme);
    bindEvents();
    renderChrome();
    renderTree();
    renderBottomBar();
    // Mount only the first engine; Assay and Resource mount when first visited.
    mountEngine("core");
    activateFrame("core");
    postTo("core", "shell:navigate", { tab: NODES[state.activeNode].tab });
    document.dispatchEvent(new CustomEvent("orebit-shell-ready"));
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
