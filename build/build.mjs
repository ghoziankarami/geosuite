#!/usr/bin/env node
// Tahap 2 of docs/architecture-migration-plan.md.
//
// Reads exe-wrapper/pywebview/phases/$PHASE.html, resolves any
// `/* @orebit-inline: <path relative to repo root> */` markers by
// substituting the exact bytes of the referenced asset file, writes the
// result to dist/$PHASE.html, then runs the v194 and help patchers against
// that OUTPUT (Tahap 2.4) until they reach their joint fixed point. src/
// never contains a generated block; everything generated happens here.
//
// Known Windows pitfall (see the plan doc): reading/writing through a text
// layer can normalize line endings on a Windows checkout even when nothing
// "changed". Everything here works on Buffers, not strings -- readFileSync
// without an encoding argument returns a Buffer, and the marker
// substitution below does byte-offset slicing on that Buffer rather than
// decoding to a JS string first -- so there is no text layer for CRLF/LF or
// encoding assumptions to enter. The marker syntax itself is plain ASCII,
// so finding it with a byte-level search is safe regardless of the
// surrounding file's actual encoding.
//
// Usage: node build/build.mjs [Core] [Assay] [Resource]   (default: all three)

import { stripScriptComments, generatedRanges } from "./strip-comments.mjs";
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, readdirSync, cpSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolvePython } from "./python-launcher.mjs";
import { verifyVendorAssets } from "./vendor-integrity.mjs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
// Two layouts share this file: orebit-ops (phases under exe-wrapper/, patchers
// under ops/scripts/) and the public GeoSuite tree produced by
// ops/opensource/export-public.py (phases/ and build/patchers/ at the root).
const firstDirWith = (file, ...dirs) => dirs.find(d => existsSync(path.join(d, file))) || dirs[dirs.length - 1];
const SRC_DIR = firstDirWith("Core.html", path.join(ROOT, "phases"), path.join(ROOT, "exe-wrapper", "pywebview", "phases"));
const DIST_DIR = path.join(ROOT, "dist");
// @orebit-inline marker paths are relative to src/, matching where the
// extracted assets actually live (src/assets/fonts/...).
const ASSETS_ROOT = path.join(ROOT, "src");
const VENDOR_DIR = firstDirWith("plotly.min.js", path.join(ROOT, "vendor"), path.join(ROOT, "exe-wrapper", "pywebview", "vendor"));
verifyVendorAssets(VENDOR_DIR, path.join(HERE, "vendor-lock.json"));

const ALL_PHASES = ["Core", "Assay", "Resource"];
// The public tag, desktop resources, installed modules and CSV exports must agree.
const privateTree = SRC_DIR === path.join(ROOT, "exe-wrapper", "pywebview", "phases");
const packageRoot = privateTree ? path.join(ROOT, "ops/opensource/public") : ROOT;
const release = "v" + JSON.parse(readFileSync(path.join(packageRoot, "package.json"), "utf8")).version;
const latest = JSON.parse(readFileSync(path.join(SRC_DIR, "03-latest.json"), "utf8"));
if (!/^v\d+\.\d+\.\d+$/.test(release) || latest.version !== release)
  throw new Error(`Release mismatch: package ${release}, 03-latest.json ${latest.version}`);
if (privateTree) {
  const log = JSON.parse(readFileSync(path.join(ROOT, "ops/scripts/orebit/geosuite-changelog.json"), "utf8"));
  const first = log.releases[0];
  if (log.current !== release || first.version !== release || first.date !== latest.date || first.highlights_en !== latest.notes)
    throw new Error(`Release mismatch: changelog and 03-latest.json must describe ${release}`);
}
for (const name of ALL_PHASES) {
  const head = readFileSync(path.join(SRC_DIR, name + ".html"), "utf8").slice(0, 2500);
  if (!head.includes(`<meta name="product-version" content="${release}">`) ||
      !head.includes(`window.OREBIT_BUILD_ID="${name.toLowerCase()}-${release}-`))
    throw new Error(`Release mismatch: ${name}.html must declare ${release}`);
}
const requested = process.argv.slice(2);
const phases = (requested.length ? requested : ALL_PHASES).filter((name) => name !== "GeoSuite");

for (const name of requested) {
  if (name !== "GeoSuite" && !ALL_PHASES.includes(name)) {
    console.error(`FATAL: unknown phase "${name}" (expected one of ${ALL_PHASES.join(", ")}, GeoSuite)`);
    process.exit(2);
  }
}

mkdirSync(DIST_DIR, { recursive: true });

const MARKER_OPEN = Buffer.from("/* @orebit-inline: ");
const MARKER_CLOSE = Buffer.from(" */");

function compactCss(buf) {
  const source = buf.toString("utf8");
  let out = "", quote = "", escaped = false, space = false, newlines = 0;
  const flushSpace = (nextCh = "") => {
    if (newlines) {
      out = out.replace(/ +$/, "") + "\n".repeat(newlines);
      newlines = 0;
      space = false;
    } else if (space && out) {
      const prev = out[out.length - 1];
      // Keep space BEFORE ':' (descendant pseudo-selectors like `.a :is(...)`); drop around `{ } ; ,` and after `:`.
      if (prev !== "{" && prev !== "}" && prev !== ";" && prev !== ":" && prev !== "," &&
          nextCh !== "{" && nextCh !== "}" && nextCh !== ";" && nextCh !== ",") {
        out += " ";
      }
      space = false;
    }
  };
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quote) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === quote) quote = "";
    } else if (source.startsWith("/*", i)) {
      const end = source.indexOf("*/", i + 2);
      if (end < 0) throw new Error("unterminated CSS comment");
      if (source[i + 2] === "!") {
        flushSpace("/");
        out += source.slice(i, end + 2);
      } else {
        space = true;
        newlines += (source.slice(i, end + 2).match(/\n/g) || []).length;
      }
      i = end + 1;
    } else if (ch === "'" || ch === '"') {
      flushSpace(ch);
      out += ch; quote = ch; space = false;
    } else if (ch === "\n") newlines++;
    else if (/\s/.test(ch)) space = true;
    else {
      flushSpace(ch);
      // Omit only the final declaration separator, outside strings and comments.
      if (ch === "}" && out.endsWith(";") && !out.endsWith("\\;")) out = out.slice(0, -1);
      out += ch; space = false;
    }
  }
  if (quote) throw new Error("unterminated CSS string");
  flushSpace("");
  return Buffer.from(out.trim());
}

if (compactCss(Buffer.from(`/* note */ .x { content: "a  b;}"; color: red; } /*! license */`)).toString() !==
    `.x{content:"a  b;}";color:red}/*! license */`)
  throw new Error("CSS compaction self-check failed");
if (compactCss(Buffer.from(`.a :is(.b, .c) { color: red; }`)).toString() !==
    `.a :is(.b,.c){color:red}`)
  throw new Error("CSS compaction descendant pseudo-selector check failed");
if ((compactCss(Buffer.from(`.a {\n  --accent: #0d9488;\n  color: var(--accent, #0d9488);\n}`)).toString().match(/\n/g) || []).length !== 3)
  throw new Error("CSS compaction changed source line numbers");

// ─── Tahap 2.4: patchers run here, on build output ─────────────────────────
// The v194 shell and help panel are generated content. They used to be
// injected into the canonical source files by hand-run patchers, which is
// how generated blocks ended up committed inside hand-edited files. src/ is
// now block-free; this build owns the injection, in the documented order
// (v194, then help -- stamp stays a release-time step on the source).
//
// Convergence: v194 anchors its block ABOVE the help panel when one is
// present, while the help patcher inserts immediately before the last
// </body>, so a single v194->help pass over a block-free file can leave one
// newline of spacing that the next pass re-normalizes. Running the pair
// until the bytes stop changing lands on the same joint fixed point from
// any starting spacing; the cap only guards against a future anchor bug
// looping forever.
const { command: PY_EXE, args: PY_ARGS } = resolvePython();
const PATCHER_DIR = firstDirWith("orebit_v194_patcher.py", path.join(ROOT, "build", "patchers"), path.join(ROOT, "ops", "scripts", "patchers"));
const PATCHERS = [
  path.join(PATCHER_DIR, "orebit_v194_patcher.py"),
  path.join(PATCHER_DIR, "orebit_help_patcher.py"),
];
const MAX_PATCH_PASSES = 4;

function runPatcher(script, target) {
  const r = spawnSync(PY_EXE, [...PY_ARGS, script, target], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  if (r.status !== 0) {
    throw new Error(
      `patcher failed (exit ${r.status}): ${script} ${path.basename(target)}\n` +
        `${r.stdout?.toString()}${r.stderr?.toString()}`
    );
  }
}

function patchToFixedPoint(dstPath, phaseName) {
  let prev = readFileSync(dstPath);
  for (let pass = 1; pass <= MAX_PATCH_PASSES; pass++) {
    for (const script of PATCHERS) runPatcher(script, dstPath);
    const now = readFileSync(dstPath);
    if (now.equals(prev)) {
      console.log(`  ${phaseName}: patchers at fixed point (after ${pass - 1} normalization pass(es))`);
      return;
    }
    prev = now;
  }
  throw new Error(
    `${phaseName}: patchers did not converge after ${MAX_PATCH_PASSES} passes -- ` +
      `an anchor or template change has broken the fixed point; do not ship this output.`
  );
}

// Replace every `/* @orebit-inline: <path> */` marker in `buf` with the raw
// bytes of the file at ROOT/<path>. Pure Buffer slicing throughout -- never
// decodes the surrounding HTML to a string, so nothing about it can
// normalize whitespace/newlines/encoding in content this isn't touching.
// Inlined files may carry markers of their own (src/ui/<phase>/styles.css
// holds the font markers), so resolution recurses, bounded against cycles.
function resolveInlineMarkers(buf, phaseName, depth = 0) {
  if (depth > 4) throw new Error(`${phaseName}: @orebit-inline nesting deeper than 4 (cycle?)`);
  const chunks = [];
  let cursor = 0;
  while (true) {
    const openAt = buf.indexOf(MARKER_OPEN, cursor);
    if (openAt === -1) {
      chunks.push(buf.subarray(cursor));
      break;
    }
    const pathStart = openAt + MARKER_OPEN.length;
    const closeAt = buf.indexOf(MARKER_CLOSE, pathStart);
    if (closeAt === -1) {
      throw new Error(`${phaseName}: unterminated @orebit-inline marker at byte ${openAt}`);
    }
    const assetRelPath = buf.subarray(pathStart, closeAt).toString("utf-8").trim();
    const assetAbsPath = path.join(ASSETS_ROOT, assetRelPath);
    const assetBytes = readFileSync(assetAbsPath); // Buffer
    chunks.push(buf.subarray(cursor, openAt));
    const resolved = resolveInlineMarkers(assetBytes, phaseName, depth + 1);
    if (assetRelPath.endsWith(".css")) {
      chunks.push(compactCss(resolved));
    } else if (assetRelPath.endsWith(".json")) {
      chunks.push(Buffer.from(JSON.stringify(JSON.parse(resolved.toString("utf8")))));
    } else {
      chunks.push(resolved);
    }
    cursor = closeAt + MARKER_CLOSE.length;
  }
  return Buffer.concat(chunks);
}

// Build IDs describe the exact inlined source bytes, independent of Git
// availability (source ZIPs) and working-tree state. No stale "-dirty" stamp
// from a maintainer's checkout may appear in a user's exported CSV/JSON.
function replaceOnce(buf, from, to) {
  const needle = Buffer.from(from);
  const at = buf.indexOf(needle);
  if (at < 0 || buf.indexOf(needle, at + needle.length) >= 0)
    throw new Error(`expected exactly one build stamp: ${from}`);
  return Buffer.concat([buf.subarray(0, at), Buffer.from(to), buf.subarray(at + needle.length)]);
}

function stampSourceDigest(buf, name) {
  const head = buf.subarray(0, 2500).toString("utf8");
  const existing = head.match(/window\.OREBIT_BUILD_ID="([^"]+)";/)?.[1];
  if (!existing)
    throw new Error(`${name}: missing version or invalid source build stamp`);
  const digest = createHash("sha256").update(buf).digest("hex").slice(0, 12);
  const id = `${name.toLowerCase()}-${release}-${digest}`;
  return replaceOnce(replaceOnce(buf, `Build: ${existing}`, `Build: ${id}`),
    `window.OREBIT_BUILD_ID="${existing}";`, `window.OREBIT_BUILD_ID="${id}";`);
}

const STYLE_TAG = /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi;
const PROTECTED_HTML = /<(script|style|pre|textarea)\b[\s\S]*?<\/\1>/gi;

function compactInlineStyles(buf, name) {
  const html = buf.toString("utf8");
  if (!Buffer.from(html, "utf8").equals(buf)) throw new Error(`${name}: not valid UTF-8, refusing to compact styles`);
  const generated = generatedRanges(html);
  const out = html.replace(STYLE_TAG, (whole, open, body, close, offset) => {
    if (!body.trim() || generated.some(([from, to]) => offset >= from && offset < to)) return whole;
    const compacted = compactCss(Buffer.from(body, "utf8")).toString("utf8").replace(/\n+/g, "");
    return open + compacted + close;
  });
  return Buffer.from(out, "utf8");
}

function compactHtmlChunk(chunk) {
  return chunk
    .replace(/<!--(?![!\[])[\s\S]*?-->/g, "")
    .split("\n")
    .map((line) => line.replace(/^[ \t\r]+|[ \t\r]+$/g, ""))
    .filter((line) => line.length > 0)
    .join("\n");
}

function compactNonGeneratedHtml(buf, name) {
  const html = buf.toString("utf8");
  const generated = generatedRanges(html);
  const protectedRanges = [...generated];
  for (const m of html.matchAll(PROTECTED_HTML)) {
    protectedRanges.push([m.index, m.index + m[0].length]);
  }
  protectedRanges.sort((a, b) => a[0] - b[0]);
  // Merge overlapping protected intervals so non-protected slices are scanned once.
  const merged = [];
  for (const [s, e] of protectedRanges) {
    if (!merged.length || s > merged[merged.length - 1][1]) merged.push([s, e]);
    else if (e > merged[merged.length - 1][1]) merged[merged.length - 1][1] = e;
  }
  let out = "", cursor = 0;
  for (const [s, e] of merged) {
    if (s > cursor) out += compactHtmlChunk(html.slice(cursor, s));
    out += html.slice(s, e);
    cursor = e;
  }
  if (cursor < html.length) out += compactHtmlChunk(html.slice(cursor));
  return Buffer.from(out, "utf8");
}

for (const name of phases) {
  const srcPath = path.join(SRC_DIR, `${name}.html`);
  const dstPath = path.join(DIST_DIR, `${name}.html`);
  const srcBytes = readFileSync(srcPath); // Buffer, no text decoding
  // WP-95: Core's diagnostics catalog is a shared classic script. Inject its
  // inline marker immediately before the validation-repair consumer, without
  // touching the phase source or any other build rule.
  let injectedBytes = srcBytes;
  if (name === "Core") {
    const diagnosticsMarker = Buffer.from("/* @orebit-inline: shared/io/diagnostics.js */\n");
    if (srcBytes.indexOf("shared/io/diagnostics.js") < 0) {
      const anchor = Buffer.from("/* @orebit-inline: shared/ui/core-validation-repair.js */");
      const at = srcBytes.indexOf(anchor);
      if (at < 0) throw new Error("Core: cannot locate core-validation-repair.js inline marker");
      injectedBytes = Buffer.concat([srcBytes.subarray(0, at), diagnosticsMarker, srcBytes.subarray(at)]);
    }
  }
  const outBytes = stampSourceDigest(resolveInlineMarkers(injectedBytes, name), name);
  const prePatch = compactInlineStyles(compactNonGeneratedHtml(outBytes, name), name);
  writeFileSync(dstPath, prePatch); // Buffer, no text encoding
  patchToFixedPoint(dstPath, name);
  // Last step, after the patchers: non-generated <script> blocks are compacted losslessly.
  const stripped = stripScriptComments(readFileSync(dstPath), name);
  writeFileSync(dstPath, stripped.bytes);
  const finalBytes = readFileSync(dstPath);
  const totalSaved = (outBytes.length - prePatch.length) + stripped.saved;
  console.log(`  ${name}.html  ${srcBytes.length.toLocaleString("en-US")} bytes (src) -> ${finalBytes.length.toLocaleString("en-US")} bytes (dist, patched; ${stripped.removed.toLocaleString("en-US")} comments dropped, ${totalSaved.toLocaleString("en-US")} post-inline bytes saved)`);
}

// WP-U2: unified workspace shell. A separate document that lazily mounts the
// three canonical engines as ?embed=1 iframes; it never carries engine code,
// never runs a patcher, and never touches the content of Core/Assay/Resource.
const SHELL_SRC = path.join(ROOT, "src", "ui", "shell", "GeoSuite.html");
const SHELL_BUDGET = 200 * 1024;
if (existsSync(SHELL_SRC)) {
  const shellBytes = resolveInlineMarkers(Buffer.from(readFileSync(SHELL_SRC, "utf8").replaceAll("@orebit-version@", release)), "GeoSuite");
  const shellDst = path.join(DIST_DIR, "GeoSuite.html");
  writeFileSync(shellDst, compactInlineStyles(compactNonGeneratedHtml(shellBytes, "GeoSuite"), "GeoSuite"));
  const shellStripped = stripScriptComments(readFileSync(shellDst), "GeoSuite");
  const shellText = shellStripped.bytes.toString("utf8");
  const shellCompact = shellText.includes("`")
    ? shellStripped.bytes
    : Buffer.from(shellText.split("\n").map((l) => l.trim()).filter(Boolean).join("\n"), "utf8");
  writeFileSync(shellDst, shellCompact);
  const shellSize = readFileSync(shellDst).length;
  console.log(`  GeoSuite.html  ${shellBytes.length.toLocaleString("en-US")} bytes (src) -> ${shellSize.toLocaleString("en-US")} bytes (dist, shell)`);
  if (shellSize >= SHELL_BUDGET) {
    throw new Error(`GeoSuite.html is ${shellSize} bytes, over the ${SHELL_BUDGET}-byte (${SHELL_BUDGET / 1024} KiB) shell budget`);
  }
}

// The installable-app layer (src/pwa/: manifest, service worker, icons) so that
// dist/ plus vendor/ is a complete, installable, offline web app on its own --
// what the public repo's users self-host and what deploy-geosuite.py publishes.
const PWA_DIR = path.join(ROOT, "src", "pwa");
if (existsSync(PWA_DIR)) {
  copyFileSync(path.join(PWA_DIR, "manifest.webmanifest"), path.join(DIST_DIR, "manifest.webmanifest"));
  copyFileSync(path.join(PWA_DIR, "service-worker.js"), path.join(DIST_DIR, "service-worker.js"));
  mkdirSync(path.join(DIST_DIR, "pwa"), { recursive: true });
  for (const f of readdirSync(path.join(PWA_DIR, "icons"))) {
    copyFileSync(path.join(PWA_DIR, "icons", f), path.join(DIST_DIR, "pwa", f));
  }
}

if (!existsSync(VENDOR_DIR)) throw new Error(`Bundled vendor directory missing: ${VENDOR_DIR}`);
cpSync(VENDOR_DIR, path.join(DIST_DIR, "vendor"), { recursive: true, force: true });

console.log(`\nBuilt ${phases.length} phase(s) into ${path.relative(ROOT, DIST_DIR)}${path.sep}`);

const practice = path.join(ROOT, "sites/geosuite.orebit.id/datasets");
if (existsSync(practice)) cpSync(practice, path.join(DIST_DIR, "datasets"), {recursive:true});
