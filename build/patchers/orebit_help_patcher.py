#!/usr/bin/env python3
"""orebit_help_patcher.py — inject the in-app documentation panel.

WHAT IT DOES
    Embeds the product documentation into each phase HTML so a geologist can
    get an answer without leaving the tool — offline, in either language, and
    filtered to whichever tab they are standing on.

WHERE THE CONTENT COMES FROM
    sites/geosuite.orebit.id/docs/index.html is the single source. This patcher
    calls docs-tool.py's exporter to turn that content into a compact bundle and
    embeds it. Nothing here is authored by hand, so the app, the website and
    (later) the PDF cannot disagree.

RUN ORDER
    Run this AFTER orebit_v194_patcher.py. The v194 patcher renders the floating
    "?" bubble; this panel adds one item to that bubble's menu rather than
    introducing a second help affordance. (It polls for the menu at runtime, so
    it degrades to a header button if v194 has not run.)

    1. edit exe-wrapper/pywebview/phases/$Phase.html
    2. bump geosuite-changelog.json + version-sync-guard.sh --fix
    3. python3 build.py                      (copies into the vault)
    4. python3 ops/scripts/patchers/orebit_v194_patcher.py
    5. python3 ops/scripts/patchers/orebit_help_patcher.py   <-- this
    6. deploy

USAGE
    python3 orebit_help_patcher.py                     patch all vault phases
    python3 orebit_help_patcher.py <file.html>         patch one file
    python3 orebit_help_patcher.py --dry-run           report, change nothing
    python3 orebit_help_patcher.py --check-idempotent  verify re-runs are no-ops
    python3 orebit_help_patcher.py --restore           undo from .bak-help
"""

from __future__ import annotations

import argparse
import base64
import gzip
import hashlib
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

HELP_START = "<!-- OREBIT_HELP_PANEL_START -->"
HELP_END = "<!-- OREBIT_HELP_PANEL_END -->"

DOCS_URL = "https://geosuite.orebit.id/docs/"


def _repo_root() -> Path:
    here = Path(__file__).resolve()
    for parent in here.parents:
        # AGENTS.md marks orebit-ops; build/build.mjs also marks the public
        # GeoSuite tree (ops/opensource/export-public.py), which has no AGENTS.md.
        if (parent / "AGENTS.md").exists() or (parent / "build" / "build.mjs").exists():
            return parent
    return here.parents[3]


REPO = _repo_root()
# orebit-ops keeps the user manual with the website; the public tree keeps it at docs/manual/.
DOCS_TOOL = next(
    (
        p
        for p in (
            REPO / "sites/geosuite.orebit.id/docs/docs-tool.py",
            REPO / "docs/manual/docs-tool.py",
        )
        if p.exists()
    ),
    REPO / "sites/geosuite.orebit.id/docs/docs-tool.py",
)
TEMPLATES = Path(__file__).parent / "templates"


def _default_vault() -> Path:
    if os.environ.get("OREBIT_VAULT_PATH"):
        return Path(os.environ["OREBIT_VAULT_PATH"])
    return REPO / "obsidian-system/vault/Obsidian/1. Projects/GeoSuite"


# ── Tab → documentation mapping ─────────────────────────────────────────────
# Key is the 1-based tab index (matching the showTab(N) handler on each .tab
# button). Value is a list of "section/page" routes; a "#symptom-key" suffix
# deep-links straight into one troubleshooting entry.
#
# The mapping is the whole point of the feature: it turns "here is the manual"
# into "here is the answer to the question you are most likely asking right
# now". Keep it short per tab — three or four entries, most relevant first.
TAB_MAP: dict[str, dict[str, list[str]]] = {
    "Core": {
        "1": [
            "start/quick-5-minutes",
            "start/quick",
            "start/overview",
            "start/quickstart",
        ],
        "2": [
            "start/quick-5-minutes",
            "start/data",
            "trouble/index#columns-not-detected",
        ],
        "3": ["start/data", "ref/validation"],
        "4": ["start/data", "trouble/index#holes-point-up"],
        "5": ["start/data", "workflows/qaqc"],
        "6": ["start/data", "ref/domains"],
        "7": ["ref/validation", "workflows/qaqc"],
        "8": ["workflows/prepare", "start/data"],
        "9": ["workflows/prepare"],
        "10": [
            "concepts/desurvey",
            "trouble/index#holes-point-up",
            "workflows/prepare",
        ],
        "11": ["workflows/prepare"],
        "12": ["workflows/prepare", "workflows/blocksize"],
        "13": ["workflows/prepare", "workflows/reporting"],
        "14": ["ref/domain-workflow", "ref/domains", "ref/tabs"],
    },
    "Assay": {
        "1": ["start/quick-5-minutes", "start/quick", "start/overview"],
        "2": ["workflows/prepare", "start/data", "trouble/index#columns-not-detected"],
        "3": ["ref/params-assay", "start/data"],
        "4": ["concepts/correlation", "ref/params-assay"],
        "5": ["concepts/pca", "ref/domains"],
        "6": ["workflows/blocksize", "workflows/variogram"],
        "7": ["concepts/non-destructive", "workflows/prepare", "ref/params-assay"],
        "8": ["ref/params-assay", "concepts/declustering", "workflows/topcut"],
        "9": ["workflows/topcut"],
        "10": ["ref/tabs", "ref/domains"],
        "11": ["ref/domains", "concepts/declustering"],
        "12": ["workflows/qaqc"],
        "13": ["workflows/reporting"],
    },
    "Resource": {
        "1": [
            "start/quick-5-minutes",
            "start/quick",
            "start/overview",
            "workflows/estimate",
        ],
        "2": ["workflows/prepare", "start/data", "trouble/index#columns-not-detected"],
        "3": [
            "ref/params-resource",
            "concepts/declustering",
            "workflows/topcut",
            "ref/estimation",
        ],
        "4": ["ref/variography", "workflows/variogram", "trouble/index#flat-variogram"],
        "5": ["workflows/blocksize", "ref/estimation"],
        "6": [
            "ref/estimation",
            "workflows/estimate",
            "trouble/index#low-reach",
            "trouble/index#over-smooth",
        ],
        "7": ["workflows/estimate", "trouble/index#crossval-slope"],
        "8": ["concepts/swath", "workflows/estimate"],
        "9": ["ref/confidence", "concepts/not-classification"],
        "10": ["trouble/index#tonnage-wrong", "workflows/reporting"],
        "11": ["workflows/estimate"],
        "12": ["workflows/reporting", "concepts/not-classification"],
    },
}

PHASES = {
    "01-Core/Core.html": "Core",
    "02-Assay/Assay.html": "Assay",
    "03-Resource/Resource.html": "Resource",
}

_BUNDLE_CACHE: str | None = None
_JS_REGEX_WORDS = {
    "return",
    "typeof",
    "instanceof",
    "in",
    "of",
    "new",
    "delete",
    "void",
    "throw",
    "case",
    "do",
    "else",
    "yield",
    "await",
}
_JS_KEEP_COMMENT = (
    "licen",
    "copyright",
    "spdx",
    "(c)",
    "@preserve",
    "gpl",
    "attribution",
)


def _compact_css(css_block: str) -> str:
    """Safely compact CSS comments and redundant whitespace while preserving strings and /*! license comments."""
    out: list[str] = []
    i = 0
    n = len(css_block)
    quote = ""
    escaped = False
    space = False

    def flush(next_ch: str = "") -> None:
        nonlocal space
        if space and out:
            prev = out[-1]
            if prev not in ("{", "}", ";", ":", ",") and next_ch not in (
                "{",
                "}",
                ";",
                ",",
            ):
                out.append(" ")
        space = False

    while i < n:
        ch = css_block[i]
        if quote:
            out.append(ch)
            if escaped:
                escaped = False
            elif ch == "\\":
                escaped = True
            elif ch == quote:
                quote = ""
            i += 1
        elif css_block.startswith("/*", i):
            end = css_block.find("*/", i + 2)
            if end < 0:
                raise ValueError("unterminated CSS comment in help_panel.css")
            if css_block[i + 2 : i + 3] == "!":
                flush("/")
                out.append(css_block[i : end + 2])
            else:
                space = True
            i = end + 2
        elif ch in ("'", '"'):
            flush(ch)
            out.append(ch)
            quote = ch
            i += 1
        elif ch in (" ", "\t", "\r", "\n", "\f", "\v"):
            space = True
            i += 1
        elif ch in ("{", "}", ";", ","):
            space = False
            out.append(ch)
            i += 1
        elif ch == ":":
            flush(":")
            out.append(":")
            i += 1
        else:
            flush(ch)
            out.append(ch)
            i += 1
    if quote:
        raise ValueError("unterminated CSS string in help_panel.css")
    return "".join(out).strip()


def _compact_js(js_block: str) -> str:
    """Safely strip non-license comments and redundant line whitespace in help_panel.js."""
    n = len(js_block)
    out: list[str] = []
    braces: list[str] = []
    i = 0
    last = ""
    last_word = ""

    def keep_comment(text: str) -> bool:
        low = text.lower()
        return (
            text.startswith("//!")
            or text.startswith("/*!")
            or any(k in low for k in _JS_KEEP_COMMENT)
        )

    def scan_string(q: str, pos: int) -> int:
        while pos < n:
            c = js_block[pos]
            if c == "\\":
                pos += 2
            elif c == q:
                return pos + 1
            else:
                pos += 1
        raise ValueError("unterminated JS string in help_panel.js")

    def scan_template(pos: int) -> tuple[int, bool]:
        while pos < n:
            c = js_block[pos]
            if c == "\\":
                pos += 2
            elif c == "`":
                return pos + 1, False
            elif c == "$" and pos + 1 < n and js_block[pos + 1] == "{":
                return pos + 2, True
            else:
                pos += 1
        raise ValueError("unterminated JS template literal in help_panel.js")

    def regex_allowed() -> bool:
        if last == "":
            return True
        if last == "a":
            return last_word in _JS_REGEX_WORDS
        return last not in (")", "]", "s")

    def scan_regex(pos: int) -> int:
        j = pos + 1
        in_class = False
        while j < n:
            c = js_block[j]
            if c == "\n":
                return -1
            if c == "\\":
                j += 2
            elif c == "[":
                in_class = True
                j += 1
            elif c == "]":
                in_class = False
                j += 1
            elif c == "/" and not in_class:
                j += 1
                while j < n and js_block[j].isalpha():
                    j += 1
                return j
            else:
                j += 1
        return -1

    while i < n:
        c = js_block[i]
        d = js_block[i + 1] if i + 1 < n else ""
        if c == "/" and d == "/":
            e = js_block.find("\n", i)
            if e < 0:
                e = n
            comment = js_block[i:e]
            if keep_comment(comment):
                out.append(comment)
            i = e
            continue
        if c == "/" and d == "*":
            e = js_block.find("*/", i + 2)
            if e < 0:
                raise ValueError("unterminated JS block comment in help_panel.js")
            e += 2
            comment = js_block[i:e]
            if keep_comment(comment):
                out.append(comment)
            else:
                out.append(" ")
            i = e
            continue
        if c in ("'", '"'):
            e = scan_string(c, i + 1)
            out.append(js_block[i:e])
            i = e
            last = "s"
            continue
        if c == "`":
            e, entered_expr = scan_template(i + 1)
            out.append(js_block[i:e])
            if entered_expr:
                braces.append("t")
            i = e
            last = "s"
            continue
        if c == "{":
            braces.append("b")
            out.append(c)
            i += 1
            last = "{"
            continue
        if c == "}":
            kind = braces.pop() if braces else "b"
            out.append(c)
            if kind == "t":
                e, entered_expr = scan_template(i + 1)
                out.append(js_block[i + 1 : e])
                if entered_expr:
                    braces.append("t")
                i = e
                last = "s"
            else:
                i += 1
                last = "}"
            continue
        if c == "/":
            if regex_allowed():
                e = scan_regex(i)
                if e > 0:
                    out.append(js_block[i:e])
                    i = e
                    last = "s"
                    continue
            out.append(c)
            i += 1
            last = "/"
            continue
        if c.isalnum() or c in ("_", "$") or ord(c) > 127:
            e = i + 1
            while e < n and (
                js_block[e].isalnum()
                or js_block[e] in ("_", "$")
                or ord(js_block[e]) > 127
            ):
                e += 1
            word = js_block[i:e]
            out.append(word)
            last_word = word
            last = "a"
            i = e
            continue
        if (c == "+" or c == "-") and d == c:
            out.append(c + d)
            i += 2
            last = "a"
            last_word = ""
            continue
        out.append(c)
        if not c.isspace():
            last = c
        i += 1

    _SAFE_DELIMS = frozenset("{};,:")
    _OPEN_DELIMS = frozenset("([")
    _CLOSE_DELIMS = frozenset(")]")
    compacted_parts: list[str] = []
    pending_space = False
    prev_non_ws = ""
    prev_was_line_comment = False
    for tok in out:
        if not tok:
            continue
        if tok in (" ", "\t", "\r"):
            if compacted_parts and not prev_was_line_comment:
                pending_space = True
            continue
        if tok == "\n":
            pending_space = False
            compacted_parts.append("\n")
            prev_non_ws = "\n"
            prev_was_line_comment = False
            continue
        if pending_space:
            if not (
                prev_non_ws in _SAFE_DELIMS
                or tok in _SAFE_DELIMS
                or prev_non_ws in _OPEN_DELIMS
                or tok in _CLOSE_DELIMS
                or prev_non_ws == "\n"
                or (prev_non_ws == "=" and tok[0] not in ("=", ">"))
                or (tok == "=" and prev_non_ws not in "=!<>+-*/%&|^")
            ):
                compacted_parts.append(" ")
            pending_space = False
        compacted_parts.append(tok)
        prev_was_line_comment = tok.startswith("//")
        prev_non_ws = tok[-1] if tok else ""
    joined = "".join(compacted_parts)
    cleaned_lines: list[tuple[str, bool]] = []
    in_tmpl = False
    for line in joined.splitlines():
        was_tmpl = in_tmpl
        if not in_tmpl:
            s = line.strip()
            if s:
                cleaned_lines.append((s, False))
        else:
            cleaned_lines.append((line, True))
        idx = 0
        while idx < len(line):
            ch = line[idx]
            if ch == "\\":
                idx += 2
                continue
            if ch == "`":
                in_tmpl = not in_tmpl
            idx += 1
        if was_tmpl and not in_tmpl and cleaned_lines:
            cleaned_lines[-1] = (cleaned_lines[-1][0], True)
    merged: list[str] = []
    for s, is_tmpl in cleaned_lines:
        if (
            merged
            and not is_tmpl
            and not merged[-1].startswith("//")
            and not s.startswith("//")
            and "innerHTML" not in merged[-1]
            and "outerHTML" not in merged[-1]
            and "innerHTML" not in s
            and "outerHTML" not in s
            and merged[-1].endswith((";", ",", "{", "(", "["))
            and s[0] not in ("/", "+", "-")
        ):
            merged[-1] = merged[-1] + s
        else:
            merged.append(s)
    return "\n".join(merged)


def help_bundle() -> str:
    """Export the documentation bundle via docs-tool.py (the one source)."""
    global _BUNDLE_CACHE
    if _BUNDLE_CACHE is not None:
        return _BUNDLE_CACHE
    if not DOCS_TOOL.is_file():
        raise SystemExit(f"docs-tool.py not found at {DOCS_TOOL}")
    env = {**os.environ, "PYTHONIOENCODING": "utf-8"}
    r = subprocess.run(
        [sys.executable, str(DOCS_TOOL), "export-help"],
        capture_output=True,
        env=env,
    )
    if r.returncode != 0 or not r.stdout.strip():
        raise SystemExit(
            "docs-tool.py export-help failed:\n" + r.stderr.decode("utf-8", "replace")
        )
    # Guard the embedding context: a literal "</script>" inside any string
    # would terminate the host <script> element early.
    raw = json.loads(r.stdout.decode("utf-8"))
    gz_bytes = gzip.compress(
        json.dumps(raw["d"], ensure_ascii=False, separators=(",", ":")).encode("utf-8"),
        compresslevel=9,
        mtime=0,
    )
    packed = json.dumps(
        {"v": raw["v"], "gz": base64.b64encode(gz_bytes).decode("ascii")},
        ensure_ascii=False,
        separators=(",", ":"),
    )
    _BUNDLE_CACHE = packed.replace("</", "<\\/")
    return _BUNDLE_CACHE


def build_block(phase: str) -> str:
    raw_css = (TEMPLATES / "help_panel.css").read_text(encoding="utf-8").strip()
    if raw_css.startswith('<style id="obh-style">') and raw_css.endswith("</style>"):
        inner_css = raw_css[len('<style id="obh-style">') : -len("</style>")]
        css = f'<style id="obh-style">{_compact_css(inner_css)}</style>'
    else:
        css = raw_css

    raw_js = (TEMPLATES / "help_panel.js").read_text(encoding="utf-8").strip()
    if raw_js.startswith('<script id="obh-script">') and raw_js.endswith("</script>"):
        inner_js = raw_js[len('<script id="obh-script">') : -len("</script>")]
        js = f'<script id="obh-script">{_compact_js(inner_js)}</script>'
    else:
        js = raw_js

    js = (
        js.replace("__OB_HELP_DATA__", help_bundle())
        .replace("__OB_TAB_MAP__", json.dumps(TAB_MAP[phase], separators=(",", ":")))
        .replace("__OB_PHASE__", phase)
        .replace("__OB_DOCS_URL__", DOCS_URL)
    )
    return f"\n{HELP_START}\n{css}\n\n{js}\n{HELP_END}\n"


def strip_old(html: str) -> str:
    """Exact inverse of the insertion in compute().

    build_block() emits the block with exactly ONE leading newline and one
    trailing newline, so removal must take back exactly those two and nothing
    else. An earlier version greedily ate every newline before the marker,
    which also swallowed the blank line separating the preceding v194 block —
    making strip+reinject lossy and the idempotency check report false drift.
    """
    s = html.find(HELP_START)
    e = html.find(HELP_END)
    if s == -1 or e == -1:
        return html
    e += len(HELP_END)
    if e < len(html) and html[e] == "\n":
        e += 1
    if s > 0 and html[s - 1] == "\n":
        s -= 1
    return html[:s] + html[e:]


def compute(html: str, phase: str) -> tuple[bool, str]:
    """Return (changed, new_html). Injects before the LAST </body>."""
    stripped = strip_old(html)
    block = build_block(phase)
    idx = stripped.rfind("</body>")
    if idx == -1:
        return False, html
    out = stripped[:idx] + block + stripped[idx:]
    return out != html, out


def detect_phase(path: Path) -> str | None:
    for rel, name in PHASES.items():
        if Path(rel).name == path.name:
            return name
    stem = path.name.replace("-test", "").replace("-pilot", "")
    for rel, name in PHASES.items():
        if Path(rel).name == stem:
            return name
    return None


def _md5(s: str) -> str:
    return hashlib.md5(s.encode("utf-8")).hexdigest()


def patch_file(path: Path, dry_run: bool = False) -> tuple[bool, str]:
    if not path.is_file():
        return False, f"SKIP  {path} (not found)"
    phase = detect_phase(path)
    if not phase:
        return False, f"SKIP  {path.name} (unknown phase)"
    html = path.read_text(encoding="utf-8")
    changed, new = compute(html, phase)
    if not changed:
        return False, f"OK    {path.name} — already current"
    if dry_run:
        d = (len(new) - len(html)) / 1024
        return True, f"WOULD {path.name} — {phase}, {d:+.0f} KB"
    bak = path.with_suffix(path.suffix + ".bak-help")
    if not bak.exists():
        shutil.copy2(path, bak)
    # newline="" preserves the file's LF endings on Windows (default text
    # mode would CRLF-ify it and break the byte-identity baseline).
    path.write_text(new, encoding="utf-8", newline="")
    d = (len(new) - len(html)) / 1024
    return True, f"PATCH {path.name} — {phase}, {d:+.0f} KB, md5 {_md5(new)[:8]}"


def restore(path: Path) -> str:
    bak = path.with_suffix(path.suffix + ".bak-help")
    if not bak.exists():
        return f"SKIP  {path.name} (no backup)"
    shutil.copy2(bak, path)
    return f"REST  {path.name}"


def check_idempotent(targets: list[Path]) -> int:
    """Patch twice in memory; the second pass must be a no-op."""
    bad = 0
    for p in targets:
        if not p.is_file():
            print(f"  SKIP {p.name} (not found)")
            continue
        phase = detect_phase(p)
        if not phase:
            continue
        html = p.read_text(encoding="utf-8")
        _, once = compute(html, phase)
        changed_again, twice = compute(once, phase)
        if changed_again or once != twice:
            print(f"  FAIL {p.name}: second pass changed the file")
            bad += 1
        else:
            print(f"  OK   {p.name}: idempotent")
        # Drift: does what is in the file already match today's templates?
        if p.read_text(encoding="utf-8") != once:
            print(
                f"       {p.name}: file differs from current templates "
                f"(re-run the patcher to refresh)"
            )
    return 1 if bad else 0


def main() -> int:
    ap = argparse.ArgumentParser(description="Inject the Orebit in-app help panel.")
    ap.add_argument(
        "target", nargs="?", help="single HTML file (default: all vault phases)"
    )
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--check-idempotent", action="store_true")
    ap.add_argument("--restore", action="store_true")
    ap.add_argument("--vault", default=str(_default_vault()))
    a = ap.parse_args()

    if a.target:
        targets = [Path(a.target)]
    else:
        base = Path(a.vault)
        targets = [base / rel for rel in PHASES]

    if a.check_idempotent:
        print("=== help panel idempotency ===")
        return check_idempotent(targets)

    if a.restore:
        for p in targets:
            print("  " + restore(p))
        return 0

    print("=== Orebit help panel patcher ===")
    print(f"  bundle: {len(help_bundle())/1024:.0f} KB")
    rc = 0
    for p in targets:
        try:
            _, msg = patch_file(p, dry_run=a.dry_run)
        except Exception as exc:  # never leave a half-written file
            msg, rc = f"ERROR {p.name}: {exc}", 1
        print("  " + msg)
    return rc


if __name__ == "__main__":
    sys.exit(main())
