/* WP-U4: Quick Auto-Run state machine over the unified shell.
   It walks the exact 12-step sequence on the same left tree, in-memory handoff
   only, and stops for exactly three reasons: blocking validation findings, an
   ambiguous Resource element/unit, or a failed compute. It never applies a
   top-cut, a 3D domain, a repair, a deletion or an export on its own: every
   engine owns its calculations, and the human-click approval boundary in
   docs/INVARIANTS.md §3 is untouched. */
(function () {
  "use strict";

  var SHELL = window.OrebitShell;
  if (!SHELL) return;

  var SEQ = SHELL.QUICK_SEQUENCE;
  var STEP_TIMEOUT_MS = 15 * 60 * 1000;

  var I18N = {
    en: {
      quickStart: "Quick Estimate",
      quickCancel: "Stop Quick",
      resume: "Resume Quick →",
      confirmResume: "Confirm & Resume Quick →",
      retry: "Retry",
      dismiss: "Dismiss",
      rerunStale: "Re-run Stale Steps →",
      runningTitle: function (i, n, label) { return "Quick Estimate · Step " + i + "/" + n + " · " + label; },
      runningSub: "Walking the same project tree · in-memory handoff (no tab switching)",
      pauseValidation: "Quick Estimate paused · Blocking errors in Core Validation",
      pauseValidationSub: "Fix the blocking findings in Core Validation, then resume. Quick never repairs data for you.",
      pauseElement: "Quick Estimate paused · Confirm grade element in Setup & Support",
      pauseElementSub: "Pick the target grade element (and confirm its unit) in Setup & Support, then resume.",
      pauseUnit: "Quick Estimate paused · Confirm grade unit in Setup & Support",
      failed: function (label) { return "Quick Estimate stopped · " + label + " could not complete"; },
      failedSub: function (message) { return message || "See the engine panel for the exact error, then retry."; },
      done: "Quick Estimate complete · All 12 steps synchronized",
      doneSub: "Live tonnage, grade, contained metal, and Grade–Tonnage summary are ready below.",
      viewSummary: "Executive Summary",
      open3d: "3D Block View →",
      stale: function (n) { return n + " downstream step" + (n === 1 ? "" : "s") + " marked ↻ stale"; },
      staleSub: "Upstream input changed. Re-run the stale steps to bring the estimate back in sync.",
      timeout: "The engine did not answer in time. Check the engine panel, then retry.",
      stopped: "Quick Estimate stopped."
    },
    id: {
      quickStart: "Estimasi Cepat",
      quickCancel: "Hentikan",
      resume: "Lanjutkan Cepat →",
      confirmResume: "Konfirmasi & Lanjutkan Cepat →",
      retry: "Coba Lagi",
      dismiss: "Tutup",
      rerunStale: "Hitung Ulang Langkah Basi →",
      runningTitle: function (i, n, label) { return "Estimasi Cepat · Langkah " + i + "/" + n + " · " + label; },
      runningSub: "Berjalan di pohon kiri yang sama · serah terima di memori (tanpa pindah tab)",
      pauseValidation: "Estimasi Cepat dijeda · Ada temuan blocking di Validasi Core",
      pauseValidationSub: "Perbaiki temuan blocking di Validasi Core, lalu lanjutkan. Estimasi Cepat tidak pernah memperbaiki data otomatis.",
      pauseElement: "Estimasi Cepat dijeda · Konfirmasi unsur kadar di Setup & Dukungan",
      pauseElementSub: "Pilih unsur kadar target (dan konfirmasi satuannya) di Setup & Dukungan, lalu lanjutkan.",
      pauseUnit: "Estimasi Cepat dijeda · Konfirmasi satuan kadar di Setup & Dukungan",
      failed: function (label) { return "Estimasi Cepat berhenti · " + label + " gagal diselesaikan"; },
      failedSub: function (message) { return message || "Lihat panel mesin untuk pesan galat, lalu coba lagi."; },
      done: "Estimasi Cepat selesai · 12 langkah sinkron",
      doneSub: "Ringkasan tonase, kadar, logam terkandung, dan kurva Kadar–Tonase siap di bawah.",
      viewSummary: "Ringkasan Eksekutif",
      open3d: "Tampilan Blok 3D →",
      stale: function (n) { return n + " langkah hilir ditandai ↻ basi"; },
      staleSub: "Data hulu berubah. Hitung ulang langkah basi agar estimasi sinkron kembali.",
      timeout: "Mesin tidak menjawab tepat waktu. Periksa panel mesin, lalu coba lagi.",
      stopped: "Estimasi Cepat dihentikan."
    }
  };

  function t(key) { return I18N[SHELL.lang() === "id" ? "id" : "en"][key]; }

  var $ = function (id) { return document.getElementById(id); };

  // "idle" | "running" | "paused" | "failed" | "stale" | "done"
  var run = {
    mode: "idle",
    index: 0,
    queue: null,        // explicit node list to walk (stale re-run); null = full sequence
    pausedOn: null,
    blockedReason: null,
    failedNode: null,
    failedMessage: "",
    staleCount: 0
  };
  var cancelToken = 0;

  function queueList() { return run.queue || SEQ; }

  function currentQueueIndex(nodeId) {
    var list = queueList();
    return list.indexOf(nodeId);
  }

  // ---------------------------------------------------------------- banner ----

  function actionButton(label, cls, onClick) {
    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn-sm" + (cls ? " " + cls : "");
    btn.textContent = label;
    btn.addEventListener("click", onClick);
    return btn;
  }

  function renderBanner() {
    var banner = $("quickBanner");
    if (!banner) return;
    banner.setAttribute("data-quick-mode", run.mode);

    var title = $("qbTitle");
    var sub = $("qbSub");
    var fill = $("qbFill");
    var actions = $("qbActions");
    if (!title || !sub || !fill || !actions) return;

    actions.textContent = "";

    // The sidebar CTA doubles as the run control.
    if (run.mode === "running") SHELL.setQuickCta("running", t("quickCancel"), "■", t("quickCancel"));
    else if (run.mode === "paused") SHELL.setQuickCta("idle", t("resume"), "▶", t("resume"));
    else if (run.mode === "failed") SHELL.setQuickCta("idle", t("retry"), "▶", t("retry"));
    else SHELL.setQuickCta("idle", t("quickStart"), "▶", t("quickStart"));

    if (run.mode === "idle") return;

    title.textContent = "";
    var total = SEQ.length;

    if (run.mode === "running") {
      var list = queueList();
      var nodeId = list[run.index] || list[list.length - 1];
      var stepNo = Math.min(run.index + 1, list.length);
      title.textContent = t("runningTitle")(stepNo, list.length, SHELL.nodeLabel(nodeId));
      sub.textContent = t("runningSub");
      var pct = Math.round((run.index / Math.max(1, total)) * 100);
      fill.style.width = Math.max(6, pct) + "%";
      actions.appendChild(actionButton(t("quickCancel"), "", stop));
      return;
    }

    if (run.mode === "paused") {
      var isValidation = run.pausedOn === "core.validation";
      title.textContent = isValidation ? t("pauseValidation") : (run.blockedReason === "missing_unit" ? t("pauseUnit") : t("pauseElement"));
      sub.textContent = isValidation ? t("pauseValidationSub") : t("pauseElementSub");
      fill.style.width = Math.max(8, Math.round((run.index / Math.max(1, total)) * 100)) + "%";
      actions.appendChild(actionButton(
        run.pausedOn === "res.setup" ? t("confirmResume") : t("resume"),
        "btn-primary",
        resume
      ));
      actions.appendChild(actionButton(t("quickCancel"), "", stop));
      return;
    }

    if (run.mode === "failed") {
      title.textContent = t("failed")(run.failedNode ? SHELL.nodeLabel(run.failedNode) : "");
      sub.textContent = t("failedSub")(run.failedMessage);
      fill.style.width = Math.max(8, Math.round((run.index / Math.max(1, total)) * 100)) + "%";
      actions.appendChild(actionButton(t("retry"), "btn-primary", retry));
      actions.appendChild(actionButton(t("quickCancel"), "", stop));
      return;
    }

    if (run.mode === "stale") {
      title.textContent = t("stale")(run.staleCount);
      sub.textContent = t("staleSub");
      fill.style.width = "100%";
      actions.appendChild(actionButton(t("rerunStale"), "btn-primary", rerunStale));
      actions.appendChild(actionButton(t("dismiss"), "", dismiss));
      return;
    }

    // done
    title.textContent = t("done");
    sub.textContent = t("doneSub");
    actions.appendChild(actionButton(t("viewSummary"), "btn-primary", function () {
      if (SHELL.openOverview) SHELL.openOverview(true);
    }));
    actions.appendChild(actionButton(t("open3d"), "", function () { SHELL.navigate("res.view3d"); }));
    actions.appendChild(actionButton(t("dismiss"), "", dismiss));
  }

  function setMode(mode) {
    run.mode = mode;
    renderBanner();
  }

  // ------------------------------------------------------------- the run -----

  function waitForReady(engine) {
    SHELL.ensureEngine(engine);
    if (SHELL.isReady(engine)) return Promise.resolve(true);
    return new Promise(function (resolve) {
      var off = SHELL.on("ready", function (detail) {
        if (detail && detail.engine === engine) { off(); resolve(true); }
      });
    });
  }

  function blockedResult(reason, message, extra) {
    return { blocked: reason, message: message || "", extra: extra || {} };
  }

  // Engine windows expose a few plain window-level values even though their
  // dataset state is declared with `let`. Reading those is the only way to
  // observe true completion without executing code inside the engine.
  function frameWindow(engine) {
    var frame = SHELL.ensureEngine(engine);
    try { return frame && frame.contentWindow; } catch (e) { return null; }
  }

  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  // runEstimation() is chunked over requestAnimationFrame and returns as soon as
  // it schedules the first slice, so `shell:runStep` answers before the estimate
  // exists. __resourceResultSnapshot is written exactly when the final slice
  // lands, and the estimator's own completion resets cross-validation — so the
  // following steps must not start before it appears.
  function waitForEstimate(engine, token, prevSnap) {
    var deadline = Date.now() + STEP_TIMEOUT_MS;
    return (function poll() {
      if (token !== cancelToken || run.mode !== "running") return Promise.resolve(false);
      var w = frameWindow(engine);
      var snap = null;
      try { snap = w ? w.__resourceResultSnapshot : null; } catch (e) { snap = null; }
      if (snap && snap !== prevSnap) return Promise.resolve(true);
      if (Date.now() > deadline) return Promise.resolve(false);
      return sleep(200).then(poll);
    })();
  }

  // runCrossVal() executes inside a 30ms setTimeout and writes
  // __resourceAcceptedBaseline.crossvalMetrics right before renderCVResults().
  // Waiting for it guarantees both Validation & Report and the Executive
  // Dashboard display populated cross-validation numbers on first paint.
  function waitForCrossVal(engine, token) {
    var deadline = Date.now() + 20000;
    return (function poll() {
      if (token !== cancelToken || run.mode !== "running") return Promise.resolve(false);
      var w = frameWindow(engine);
      var metrics = null;
      try { metrics = w && w.__resourceAcceptedBaseline ? w.__resourceAcceptedBaseline.crossvalMetrics : null; } catch (e) { metrics = null; }
      if (metrics) return Promise.resolve(true);
      if (Date.now() > deadline) return Promise.resolve(false);
      return sleep(120).then(poll);
    })();
  }

  // The Grade-Tonnage inputs (gtMin/gtMax/gtSteps) are built by renderGT(), which
  // the engine runs when tab 10 is shown, and computeGT() reads them. The report
  // step therefore renders that panel first — read-only, no new calculation.
  function prepareGradeTonnage(engine, token) {
    SHELL.showTab("res.more.gt");
    var deadline = Date.now() + 10000;
    return (function poll() {
      if (token !== cancelToken) return Promise.resolve(false);
      var doc = SHELL.frameDocument(engine);
      var ready = !!(doc && doc.getElementById("gtMin"));
      if (ready) return Promise.resolve(true);
      if (Date.now() > deadline) return Promise.resolve(false);
      return sleep(150).then(poll);
    })();
  }

  // Sends one step to its engine and maps the reply. It does not decide what
  // the sequence does next, so a step can be re-issued (res.report) without
  // recursing into the sequence handler.
  function executeStep(nodeId) {
    var engine = SHELL.engineOf(nodeId);
    if (!engine) return Promise.resolve(blockedResult("unknown_node", "No engine owns " + nodeId));
    return waitForReady(engine).then(function () {
      SHELL.navigate(nodeId);
      SHELL.setStatus(nodeId, "running");
      return SHELL.request(engine, "shell:runStep", { nodeId: nodeId }, STEP_TIMEOUT_MS);
    }).then(function (reply) {
      if (reply.type === "done") {
        SHELL.setStatus(nodeId, "ok");
        return { ok: true };
      }
      if (reply.type === "timeout") return blockedResult("compute_failed", t("timeout"));
      var payload = reply.payload || {};
      var reason = payload.reason || "compute_failed";
      return blockedResult(reason, payload.message || "", { count: payload.count || 0 });
    }, function (error) {
      return blockedResult("compute_failed", String((error && error.message) || error));
    });
  }

  // Wraps executeStep with the banner text for the step that is starting.
  function runStep(nodeId) {
    var list = queueList();
    var stepNo = list.indexOf(nodeId) + 1;
    var bar = $("qbTitle");
    if (bar && run.mode === "running") {
      bar.textContent = t("runningTitle")(Math.max(1, stepNo), list.length, SHELL.nodeLabel(nodeId));
    }
    return executeStep(nodeId);
  }

  // Core.desurvey hands its Master CSV to Assay; Assay.composite hands its
  // composites to Resource. The export reply reuses engine:stepDone with
  // summary.{kind, name, csvText} (WP-U3 contract). Nothing is written to disk.
  function handoff(engine, kind, targetEngine) {
    return waitForReady(targetEngine).then(function () {
      var frame = SHELL.ensureEngine(targetEngine);
      var win = frame && frame.contentWindow;
      var landed = new Promise(function (resolve) {
        if (!win) { resolve(false); return; }
        var done = false;
        var finish = function (ok) {
          if (done) return;
          done = true;
          clearTimeout(timer);
          try { win.removeEventListener("orebit-handoff-activated", onActivated); } catch (e) { /* ignore */ }
          resolve(ok);
        };
        var onActivated = function () { finish(true); };
        var timer = setTimeout(function () { finish(false); }, 15000);
        try { win.addEventListener("orebit-handoff-activated", onActivated); } catch (e) { finish(false); }
      });
      var exported = SHELL.request(engine, "shell:exportPayload", { kind: kind }, STEP_TIMEOUT_MS).then(function (reply) {
        var payload = reply.payload || {};
        var summary = payload.summary || {};
        if (reply.type !== "done" || !summary.csvText) {
          return blockedResult("export_failed", payload.message || "Export " + kind + " unavailable");
        }
        var srcWin = frameWindow(engine);
        var isSample = false;
        try { isSample = !!(srcWin && typeof srcWin.__isSampleData === "function" && srcWin.__isSampleData()); } catch (e) { isSample = false; }
        SHELL.post(targetEngine, "shell:ingestData", {
          name: summary.name || kind + ".csv",
          csvText: summary.csvText,
          source: engine,
          sample: isSample
        });
        return { ok: true };
      });
      return exported.then(function (result) {
        if (!result.ok) return result;
        // Computing the next engine on its old dataset would produce a
        // plausible-but-wrong estimate, so a handoff that never lands is a stop.
        return landed.then(function (ok) {
          return ok ? { ok: true } : blockedResult("ingest_failed", "The " + targetEngine + " engine did not accept the handoff data.");
        });
      });
    });
  }

  function advance() {
    if (run.mode !== "running") return;
    run.index += 1;
    step();
  }

  function pause(nodeId, reason, message) {
    run.pausedOn = nodeId;
    run.blockedReason = reason;
    run.failedMessage = message || "";
    SHELL.setStatus(nodeId, "needs_input");
    if (nodeId) { SHELL.navigate(nodeId); }
    setMode("paused");
  }

  function fail(nodeId, message) {
    run.failedNode = nodeId;
    run.failedMessage = message || "";
    SHELL.setStatus(nodeId, "needs_input");
    if (nodeId) { SHELL.navigate(nodeId); }
    setMode("failed");
  }

  function step() {
    if (run.mode !== "running") return;
    var token = cancelToken;
    var list = queueList();
    if (run.index >= list.length) { complete(); return; }
    var nodeId = list[run.index];
    renderBanner();

    var prevSnap = null;
    if (nodeId === "res.estimate") {
      var resWin = frameWindow("resource");
      try { prevSnap = resWin ? (resWin.__resourceResultSnapshot || null) : null; } catch (e) { prevSnap = null; }
    }

    // computeGT() reads the Grade-Tonnage inputs, which renderGT() only builds
    // when tab 10 is shown. Render that panel BEFORE the step so the report runs
    // against real inputs instead of failing on their absence.
    var prepared = nodeId === "res.report" ? prepareGradeTonnage("resource", token) : Promise.resolve(true);

    prepared.then(function () {
      if (token !== cancelToken || run.mode !== "running") return null;
      return runStep(nodeId);
    }).then(function (result) {
      if (!result || token !== cancelToken || run.mode !== "running") return;

      if (result.ok) {
        // Sequence-specific in-memory handoffs, all read-only exports.
        if (nodeId === "core.desurvey") {
          return handoff("core", "core_master", "assay").then(function (h) {
            if (!h.ok) { fail(nodeId, h.message); return; }
            advance();
          });
        }
        if (nodeId === "assay.composite") {
          return handoff("assay", "assay_composites", "resource").then(function (h) {
            if (!h.ok) { fail(nodeId, h.message); return; }
            advance();
          });
        }
        // The estimator answers before its chunks finish; wait for a fresh
        // snapshot so res.report never runs against an empty or previous estimate.
        if (nodeId === "res.estimate") {
          return waitForEstimate("resource", token, prevSnap).then(function (done) {
            if (token !== cancelToken || run.mode !== "running") return;
            if (!done) { fail(nodeId, t("timeout")); return; }
            advance();
          });
        }
        if (nodeId === "res.report") {
          return waitForCrossVal("resource", token).then(function () {
            if (token !== cancelToken || run.mode !== "running") return;
            advance();
          });
        }
        advance();
        return;
      }

      // Smart Pause: only these three conditions stop a Quick run.
      if (result.blocked === "blocking_findings") {
        pause(nodeId, "blocking_findings", result.message);
        return;
      }
      if (result.blocked === "choose_element" || result.blocked === "missing_unit") {
        pause(nodeId, result.blocked, result.message);
        return;
      }
      fail(nodeId, result.message);
    });
  }

  function complete() {
    // Keep the validated res.report tab populated underneath (without re-calling
    // navigate which would re-render & wipe #cvStatus) and immediately present
    // the Executive Project Dashboard so the user lands straight on real numbers.
    setMode("done");
    if (SHELL.openOverview) SHELL.openOverview(true);
    else SHELL.navigate("res.report");
    renderStaleBanner();
  }

  function startSequence(queue) {
    cancelToken += 1;
    run.queue = queue || null;
    run.index = 0;
    run.pausedOn = null;
    run.blockedReason = null;
    run.failedNode = null;
    run.failedMessage = "";
    // BUG-4: a fresh sequence must not inherit a stale count from the previous
    // upstream edit; otherwise the banner/dashboard keeps reporting stale steps.
    run.staleCount = 0;
    setMode("running");
    step();
  }

  function start() {
    if (run.mode === "running") { stop(); return; }
    startSequence(null);
  }

  function resume() {
    if (run.mode !== "paused" && run.mode !== "failed") return;
    // Re-run the paused node itself; a human may have repaired upstream state.
    cancelToken += 1;
    run.pausedOn = null;
    run.blockedReason = null;
    setMode("running");
    step();
  }

  function retry() { resume(); }

  function stop() {
    cancelToken += 1;
    // Cancelling a step must also cancel engine compute, never the data.
    ["core", "assay", "resource"].forEach(function (engine) {
      if (!SHELL.isMounted(engine)) return;
      SHELL.post(engine, "shell:cancelRun", {});
    });
    var statuses = SHELL.statuses();
    Object.keys(statuses).forEach(function (id) {
      if (statuses[id] === "running") SHELL.setStatus(id, "unrun");
    });
    run.pausedOn = null;
    run.failedNode = null;
    setMode("idle");
  }

  function dismiss() {
    run.staleCount = 0;
    setMode("idle");
  }

  // -------------------------------------------------- stale propagation -------

  function renderStaleBanner() {
    if (run.mode !== "idle" && run.mode !== "done") return;
    var n = SHELL.countStale();
    if (n > 0) {
      run.staleCount = n;
      setMode("stale");
    }
  }

  function rerunStale() {
    var stale = SEQ.filter(function (id) { return SHELL.statusOf(id) === "stale"; });
    if (!stale.length) { dismiss(); return; }
    startSequence(stale);
  }

  // --------------------------------------------------------------- wiring -----

  function bind() {
    var cta = $("btnQuickRun");
    if (cta) {
      cta.addEventListener("click", function () {
        if (run.mode === "running") stop();
        else if (run.mode === "paused") resume();
        else if (run.mode === "failed") retry();
        else start();
      });
    }

    // An upstream change during/after a run exposes the re-run action instead
    // of silently leaving completed steps showing ✓.
    SHELL.on("dirty", function () {
      if (run.mode === "running" || run.mode === "paused" || run.mode === "failed") return;
      renderStaleBanner();
    });

    // A manual run of any node keeps the banner honest about what is stale.
    SHELL.on("stepDone", function () {
      if (run.mode === "idle" || run.mode === "done") renderStaleBanner();
    });

    // Language switch must re-render the banner copy in place.
    document.addEventListener("orebit-shell-lang", function () { renderBanner(); });
  }

  function boot() {
    bind();
    renderBanner();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.OrebitQuickRunner = {
    start: start,
    stop: stop,
    resume: resume,
    retry: retry,
    dismiss: dismiss,
    rerunStale: rerunStale,
    state: function () { return { mode: run.mode, index: run.index, total: queueList().length, node: queueList()[run.index] || null, pausedOn: run.pausedOn, blockedReason: run.blockedReason, staleCount: run.staleCount }; }
  };
})();
