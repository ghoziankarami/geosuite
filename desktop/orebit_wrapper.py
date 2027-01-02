"""
Orebit GeoSuite — Desktop Wrapper (v7)
Uses local HTTP server to serve HTML (avoids WebView2 2MB NavigateToString limit).
Window title is extracted from HTML <title> tag.
Includes WebView2 availability check with user-friendly error.
"""

import sys
import os
import re
import json
import base64
import collections
import errno
import hashlib
import hmac
import secrets
import shutil
import stat
import subprocess
import tempfile
import time
import threading
import urllib.parse
import webbrowser
import tkinter as tk
from tkinter import filedialog, messagebox
from http.server import (
    SimpleHTTPRequestHandler,
    BaseHTTPRequestHandler,
    ThreadingHTTPServer,
)

# Marker the page reads to know it runs inside the Desktop app (desktop-only
# buttons, the "web version" links hidden). It used to also carry a per-launch
# token for a copy-protection lock screen (inject-guard.py) and a licensee
# name; both were removed after v3.0.0, when GeoSuite became GPL-3.0.
DESKTOP_RUNTIME = {"ok": True, "desktop": True}

WINDOW_SIZE = (1400, 900)
MIN_SIZE = (800, 600)


class FileAPI:
    """Python-side API exposed to JavaScript via pywebview js_api."""

    def __init__(self, module, mcp_controller=None, single_origin=False):
        self.module = module
        self._mcp = mcp_controller
        self._single_origin = bool(single_origin)

    def mcp_status(self):
        if self._mcp is None:
            return {"enabled": False, "url": None, "port": None}
        return self._mcp.status(include_token=True)

    def mcp_enable(self):
        if self._mcp is None:
            return {"enabled": False, "error": "Desktop MCP controller unavailable"}
        return self._mcp.enable()

    def mcp_disable(self):
        if self._mcp is None:
            return {"enabled": False, "url": None, "port": None}
        return self._mcp.disable()

    def mcp_rotate_token(self):
        if self._mcp is None:
            return {"enabled": False, "error": "Desktop MCP controller unavailable"}
        return self._mcp.rotate_token()

    def send_handoff(self, target, filename, text, domain=None, source=None):
        """Store one CSV with optional parent source JSON for the next module."""
        next_module = {"Core": "Assay", "Assay": "Resource"}.get(self.module)
        if (
            target != next_module
            or not isinstance(filename, str)
            or not isinstance(text, str)
        ):
            return {"ok": False, "error": "Invalid module handoff"}
        if (
            not filename.lower().endswith(".csv")
            or len(text.encode("utf-8")) > 32 * 1024 * 1024
        ):
            return {"ok": False, "error": "CSV handoff must be at most 32 MB"}
        if domain is not None and (
            not isinstance(domain, str) or len(domain.encode("utf-8")) > 8 * 1024 * 1024
        ):
            return {
                "ok": False,
                "error": "Domain handoff must be JSON text of at most 8 MB",
            }
        if source is not None and (
            not isinstance(source, str)
            or len(source.encode("utf-8")) > 32 * 1024 * 1024
        ):
            return {
                "ok": False,
                "error": "Source context must be JSON text of at most 32 MB",
            }
        try:
            folder = _handoff_dir()
            safe_name = os.path.basename(filename.replace("\\", "/"))
            if not safe_name or not safe_name.lower().endswith(".csv"):
                return {"ok": False, "error": "Invalid module handoff"}
            path = os.path.join(folder, target + ".json")
            fd, temp = tempfile.mkstemp(dir=folder, prefix=target + "-", suffix=".tmp")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(
                        {
                            "name": safe_name,
                            "text": text,
                            "domain": domain,
                            "source": source,
                            "ts": time.time(),
                        },
                        f,
                        ensure_ascii=False,
                    )
                os.replace(temp, path)
            finally:
                if os.path.exists(temp):
                    os.unlink(temp)
            exe = os.path.join(
                os.path.dirname(sys.executable), "Orebit-" + target + ".exe"
            )
            launched = False
            if (
                sys.platform == "win32"
                and getattr(sys, "frozen", False)
                and os.path.isfile(exe)
            ):
                subprocess.Popen([exe], cwd=os.path.dirname(exe), close_fds=True)
                launched = True
            return {"ok": True, "launched": launched}
        except OSError as exc:
            return {"ok": False, "error": str(exc)}

    def take_handoff(self):
        """Only this EXE can consume its own fresh handoff, and only once."""
        if self.module not in ("Assay", "Resource"):
            return None
        try:
            path = os.path.join(_handoff_dir(), self.module + ".json")
            with open(path, "r", encoding="utf-8") as f:
                rec = json.load(f)
            os.unlink(path)
            if not isinstance(rec, dict):
                return None
            if (
                time.time() - rec.get("ts", 0) > 30 * 60
                or rec.get("ts", 0) > time.time() + 60
            ):
                return None
            if not isinstance(rec.get("text"), str) or not isinstance(
                rec.get("name"), str
            ):
                return None
            if len(rec["text"].encode("utf-8")) > 32 * 1024 * 1024:
                return None
            if (
                not isinstance(rec.get("domain"), str)
                or len(rec["domain"].encode("utf-8")) > 8 * 1024 * 1024
            ):
                rec["domain"] = None
            if rec.get("source") is not None and (
                not isinstance(rec["source"], str)
                or len(rec["source"].encode("utf-8")) > 32 * 1024 * 1024
            ):
                rec["source"] = None
            return rec
        except (OSError, ValueError, TypeError):
            return None

    def send_eda_reference(self, text):
        """Queue a bounded Assay EDA review reference for the Core EXE."""
        if self.module != "Assay" or not isinstance(text, str):
            return {"ok": False, "error": "Invalid EDA reference handoff"}
        if len(text.encode("utf-8")) > 4 * 1024 * 1024:
            return {"ok": False, "error": "EDA reference must be at most 4 MB"}
        try:
            folder = _handoff_dir()
            path = os.path.join(folder, "Core-eda.json")
            fd, temp = tempfile.mkstemp(dir=folder, prefix="Core-eda-", suffix=".tmp")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump({"text": text, "ts": time.time()}, f, ensure_ascii=False)
                os.replace(temp, path)
            finally:
                if os.path.exists(temp):
                    os.unlink(temp)
            exe = os.path.join(os.path.dirname(sys.executable), "Orebit-Core.exe")
            launched = False
            if (
                sys.platform == "win32"
                and getattr(sys, "frozen", False)
                and os.path.isfile(exe)
            ):
                subprocess.Popen([exe], cwd=os.path.dirname(exe), close_fds=True)
                launched = True
            return {"ok": True, "launched": launched}
        except OSError as exc:
            return {"ok": False, "error": str(exc)}

    def take_eda_reference(self):
        """Consume one recent Assay reference in Core; no source data is activated."""
        if self.module != "Core":
            return None
        try:
            path = os.path.join(_handoff_dir(), "Core-eda.json")
            with open(path, "r", encoding="utf-8") as f:
                record = json.load(f)
            os.unlink(path)
            if (
                not isinstance(record, dict)
                or time.time() - record.get("ts", 0) > 30 * 60
            ):
                return None
            text = record.get("text")
            return (
                text
                if isinstance(text, str)
                and len(text.encode("utf-8")) <= 4 * 1024 * 1024
                else None
            )
        except (OSError, ValueError, TypeError):
            return None

    def send_assay_checkpoint_return(self, text):
        """Queue a bounded Core→Assay return without a CSV payload."""
        if self.module != "Core" or not isinstance(text, str):
            return {"ok": False, "error": "Invalid Assay checkpoint return"}
        if len(text.encode("utf-8")) > 8 * 1024 * 1024:
            return {
                "ok": False,
                "error": "Assay checkpoint return must be at most 8 MB",
            }
        try:
            folder = _handoff_dir()
            path = os.path.join(folder, "Assay-return.json")
            fd, temp = tempfile.mkstemp(
                dir=folder, prefix="Assay-return-", suffix=".tmp"
            )
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump({"text": text, "ts": time.time()}, f, ensure_ascii=False)
                os.replace(temp, path)
            finally:
                if os.path.exists(temp):
                    os.unlink(temp)
            exe = os.path.join(os.path.dirname(sys.executable), "Orebit-Assay.exe")
            launched = False
            if (
                sys.platform == "win32"
                and getattr(sys, "frozen", False)
                and os.path.isfile(exe)
            ):
                subprocess.Popen([exe], cwd=os.path.dirname(exe), close_fds=True)
                launched = True
            return {"ok": True, "launched": launched}
        except OSError as exc:
            return {"ok": False, "error": str(exc)}

    def open_in_pitopt(self, csv_text):
        """Hand one Resource audit CSV directly to an installed PitOpt desktop app (protocol v1).

        Returns 'opened', 'unavailable', or 'failed'. Never accepts paths or commands from JS.
        """
        if self.module != "Resource" and not self._single_origin:
            return "unavailable"
        if not isinstance(csv_text, str) or not csv_text:
            return "failed"
        try:
            raw = csv_text.encode("utf-8")
        except UnicodeEncodeError:
            return "failed"
        if len(raw) <= 0 or len(raw) > _PITOPT_MAX_UPLOAD:
            return "failed"
        has_handoff_marker = False
        for line in csv_text.splitlines():
            if not line.startswith("#"):
                break
            body = line.lstrip("# ").strip()
            key, sep, value = body.partition(":")
            if (
                sep
                and key.strip().lower() == "pitopt handoff"
                and value.strip() == str(_PITOPT_HANDOFF_VERSION)
            ):
                has_handoff_marker = True
                break
        if not has_handoff_marker:
            return "failed"

        try:
            ws_root = _pitopt_handoff_root()
            handoff_parent = os.path.join(ws_root, ".handoff")
            hdir = os.path.join(handoff_parent, "v1")
            if (
                os.path.islink(ws_root)
                or os.path.islink(handoff_parent)
                or os.path.islink(hdir)
            ):
                return "unavailable"
            if not os.path.isdir(hdir):
                return "unavailable"
            cap_path = os.path.join(hdir, "capability.json")
            if os.path.islink(cap_path):
                return "unavailable"
            cap_flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
            cap_fd = os.open(cap_path, cap_flags)
            try:
                cap_st = os.fstat(cap_fd)
                if not stat.S_ISREG(cap_st.st_mode) or cap_st.st_size > 65536:
                    return "unavailable"
                if hasattr(os, "getuid") and cap_st.st_uid != os.getuid():
                    return "unavailable"
                with os.fdopen(cap_fd, "r", encoding="utf-8") as cf:
                    cap_fd = -1
                    cap = json.load(cf)
            finally:
                if cap_fd >= 0:
                    os.close(cap_fd)
            if (
                not isinstance(cap, dict)
                or type(cap.get("protocol")) is not int
                or cap.get("protocol") != _PITOPT_HANDOFF_VERSION
            ):
                return "unavailable"
        except (OSError, ValueError, TypeError):
            return "unavailable"

        exe = _find_pitopt_executable()
        if not exe:
            return "unavailable"

        _purge_expired_pitopt_handoffs(hdir)
        token = secrets.token_hex(16)
        dest_csv = os.path.join(hdir, f"{token}.csv")
        tmp_path = None
        try:
            if os.name == "posix":
                for d in (handoff_parent, hdir):
                    try:
                        os.chmod(d, 0o700)
                    except OSError:
                        pass
            fd, tmp_path = tempfile.mkstemp(
                dir=hdir, prefix=f".{token}-", suffix=".tmp"
            )
            try:
                if os.name == "posix":
                    os.fchmod(fd, 0o600)
                with os.fdopen(fd, "wb") as f:
                    fd = -1
                    f.write(raw)
                    f.flush()
                    os.fsync(f.fileno())
                os.replace(tmp_path, dest_csv)
                tmp_path = None
            finally:
                if fd >= 0:
                    os.close(fd)
                if tmp_path and os.path.exists(tmp_path):
                    os.unlink(tmp_path)
        except OSError:
            return "failed"

        try:
            _launch_pitopt(exe, dest_csv)
        except (OSError, ValueError):
            try:
                if not os.path.islink(dest_csv):
                    os.unlink(dest_csv)
            except OSError:
                pass
            return "failed"
        return "opened"

    def take_assay_checkpoint_return(self):
        """Consume a fresh Core checkpoint return once in Assay."""
        if self.module != "Assay":
            return None
        try:
            path = os.path.join(_handoff_dir(), "Assay-return.json")
            with open(path, "r", encoding="utf-8") as f:
                record = json.load(f)
            os.unlink(path)
            if (
                not isinstance(record, dict)
                or time.time() - record.get("ts", 0) > 30 * 60
            ):
                return None
            text = record.get("text")
            return (
                text
                if isinstance(text, str)
                and len(text.encode("utf-8")) <= 8 * 1024 * 1024
                else None
            )
        except (OSError, ValueError, TypeError):
            return None

    def save_file(self, filename, content_b64, mime="application/octet-stream"):
        """Save a file from base64-encoded content. Returns path or None."""
        try:
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)

            safe_name = (
                os.path.basename(str(filename or "download.txt").replace("\\", "/"))
                or "download.txt"
            )
            ext = os.path.splitext(safe_name)[1] if safe_name else ""
            filetypes = [("All files", "*.*")]
            if ext == ".csv":
                filetypes = [("CSV files", "*.csv")] + filetypes
            elif ext == ".pdf":
                filetypes = [("PDF files", "*.pdf")] + filetypes
            elif ext == ".orebit":
                filetypes = [("Orebit project", "*.orebit")] + filetypes

            try:
                path = filedialog.asksaveasfilename(
                    initialfile=safe_name,
                    initialdir=_project_directory()
                    if ext in (".orebit", ".pdf")
                    else None,
                    filetypes=filetypes,
                    defaultextension=ext,
                    title=f"Save {safe_name}",
                )
            finally:
                root.destroy()

            if not path:
                return None

            data = base64.b64decode(content_b64)
            with open(path, "wb") as f:
                f.write(data)
            return path
        except Exception as e:
            return f"ERROR: {e}"


def _project_directory():
    """Match the installer shortcut, including redirected Windows Documents."""
    if sys.platform != "win32":
        return None
    import ctypes

    try:
        documents = ctypes.create_unicode_buffer(260)
        if ctypes.windll.shell32.SHGetFolderPathW(None, 5, None, 0, documents) != 0:
            return None
        directory = os.path.join(documents.value, "Orebit", "GeoSuite")
        os.makedirs(directory, exist_ok=True)
        return directory
    except OSError:
        return None


def _webview_storage_path():
    """Where the webview keeps IndexedDB / localStorage between launches.

    One per-user root (<base>/Orebit/webview), so the folder holds everything
    Orebit stores on this machine: it can be named to a user, backed up,
    or deleted in one go. Deliberately not a temp dir — that is exactly the
    default this replaces.
    """
    if sys.platform == "win32":
        base = os.environ.get("APPDATA") or os.path.expanduser("~")
    elif sys.platform == "darwin":
        base = os.path.join(os.path.expanduser("~"), "Library", "Application Support")
    else:
        base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(
            os.path.expanduser("~"), ".config"
        )
    path = os.path.join(base, "Orebit", "webview")
    try:
        os.makedirs(path, exist_ok=True)
    except OSError:
        # Read-only or locked-down profile: fall back to pywebview's own
        # default rather than refusing to open. Data will not persist, which
        # is the old behaviour, not a new failure.
        return None
    return path


def get_base_dir():
    """Get base directory (bundled by PyInstaller or relative)."""
    if getattr(sys, "frozen", False):
        return sys._MEIPASS
    return os.path.dirname(os.path.abspath(__file__))


def get_html_path():
    """Get HTML file path."""
    return os.path.join(get_base_dir(), "index.html")


def extract_title(html_content):
    """Extract title from HTML <title> tag, fallback to default."""
    match = re.search(r"<title>([^<]+)</title>", html_content, re.IGNORECASE)
    if match:
        return match.group(1).strip()
    return "Orebit GeoSuite"


MODULE_PORTS = {"Core": 18767, "Assay": 18768, "Resource": 18769}


class _ExclusiveServer(ThreadingHTTPServer):
    # POSIX can reopen after TIME_WAIT without sharing a live listener.
    # On Windows SO_REUSEADDR can let two EXEs bind the same port.
    # ThreadingHTTPServer allows concurrent long-poll MCP bridge requests
    # without blocking normal page loads or confirmation replies.
    allow_reuse_address = os.name != "nt"
    allow_reuse_port = False
    daemon_threads = True


MCP_MAX_BODY_BYTES = 256 * 1024
MCP_DISK_IMPORT_MAX_FILE_BYTES = 64 * 1024 * 1024
MCP_DISK_IMPORT_MAX_TOTAL_BYTES = 128 * 1024 * 1024
MCP_DISK_IMPORT_MAX_FILES = 32
_MCP_FORBIDDEN_CMD_RE = re.compile(
    r"(?:^|[\s._-])(approve|review|top[-_]?cut|repair|delete|export)(?:$|[\s._-])",
    re.IGNORECASE,
)
_MCP_CSV_EXTS = (".csv", ".txt")
# Same ceiling as OREBIT_PROJECT_MAX_BYTES and the disk import: GeoSuite can reopen what it saves.
MCP_DISK_SAVE_MAX_BYTES = 64 * 1024 * 1024
_MCP_SAVE_EXTS = {
    "plot.save": ".png",
    "blockModel.save": ".csv",
    "project.save": ".orebit",
}
_MCP_SESSION_ACTIONS = ("import", "compute", "save")
MCP_RATE_LIMIT_MAX = 60
MCP_RATE_LIMIT_WINDOW = 10.0
MCP_BRIDGE_POLL_TIMEOUT = 20.0
MCP_BRIDGE_CALL_TIMEOUT = 180.0
MCP_BRIDGE_LIST_TIMEOUT = 10.0
MCP_PROTOCOL_VERSION = "2024-11-05"
MCP_SERVER_NAME = "orebit-geosuite-desktop"
MCP_SERVER_VERSION = "1.0.0"
MCP_INSTRUCTIONS = (
    "GeoSuite Desktop workflow (import to PitOpt): "
    "1) Core: call data_importPath with a local folder or CSV files (one in-app session approval), "
    "check validation_findings, run data_prepare (desurvey+merge), inspect domain_summary. "
    "For domaining, call domain_createDraft from lithology codes and domain_buildSolid (pass maxEdge matching drill-line spacing if needed), "
    "then stop for the human geologist to review and approve the solid in Core stage 14 (agents can never approve domains). "
    "2) Handoff: call module_handoff with target Assay or Resource. "
    "3) Assay (optional): inspect assay_summary, run data_prepare (composites), then module_handoff to Resource. "
    "4) Resource: configure setup_setElement / setup_setDomain / setup_setDensity / setup_setBlockSize if needed, "
    "run estimate_run, inspect estimate_result and estimate_cutoffs, capture white-background PNGs with plot_capture "
    "(section and variogram return all stage plots) or plot_custom, and optionally share the screening PDF with "
    "report_sharePdf (requires in-app confirmation; preserve the PDF attachment). "
    "5) Save: plot_save (PNG), blockModel_save (CSV) and project_save (.orebit) write new files into the approved "
    "session folder and return path, size and SHA-256. They never overwrite and never save a stale result. "
    "6) PitOpt: load the saved block model CSV in PitOpt for pit optimization. Approvals, reviews, top-cut, repair, "
    "delete and every other export always require a human click in GeoSuite. "
    "All module tools are listed up front; calling a tool from another module explains the missing step."
)

# stdio <-> HTTP bridge written next to the connection file on enable. Agents register this
# one static command, so the per-launch port and token never have to be pasted again.
MCP_BRIDGE_FILENAME = "geosuite-mcp-bridge.py"
MCP_CONNECTION_FILENAME = "geosuite-mcp.json"
MCP_BRIDGE_SOURCE = r'''#!/usr/bin/env python3
"""Orebit GeoSuite MCP stdio bridge. Reads port and token from geosuite-mcp.json beside it."""
import json, os, sys, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
CONN = os.environ.get("GS_MCP_JSON") or os.path.join(HERE, "geosuite-mcp.json")
OFF = ("GeoSuite Desktop is not reachable. Ask the user to open GeoSuite Desktop, open a project, "
       "then AI > Local MCP Server > Enable. Then retry.")
INSTRUCTIONS = (
    "GeoSuite Desktop workflow (import to PitOpt): "
    "1) Core: call data_importPath with a local folder or CSV files (one in-app session approval), "
    "check validation_findings, run data_prepare (desurvey+merge), inspect domain_summary. "
    "For domaining, call domain_createDraft from lithology codes and domain_buildSolid (pass maxEdge matching drill-line spacing if needed), "
    "then stop for the human geologist to review and approve the solid in Core stage 14 (agents can never approve domains). "
    "2) Handoff: call module_handoff with target Assay or Resource. "
    "3) Assay (optional): inspect assay_summary, run data_prepare (composites), then module_handoff to Resource. "
    "4) Resource: configure setup_setElement / setup_setDomain / setup_setDensity / setup_setBlockSize if needed, "
    "run estimate_run, inspect estimate_result and estimate_cutoffs, capture white-background PNGs with plot_capture "
    "(section and variogram return all stage plots) or plot_custom, and optionally share the screening PDF with "
    "report_sharePdf (requires in-app confirmation; preserve the PDF attachment). "
    "5) Save: plot_save (PNG), blockModel_save (CSV) and project_save (.orebit) write new files into the approved "
    "session folder and return path, size and SHA-256. They never overwrite and never save a stale result. "
    "6) PitOpt: load the saved block model CSV in PitOpt for pit optimization. Approvals, reviews, top-cut, repair, "
    "delete and every other export always require a human click in GeoSuite. "
    "All module tools are listed up front; calling a tool from another module explains the missing step."
)


def forward(msg):
    with open(CONN) as f:
        cfg = json.load(f)
    req = urllib.request.Request(cfg["url"], data=json.dumps(msg).encode(), method="POST", headers={
        "Authorization": "Bearer " + cfg["token"], "Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=300) as r:
        return json.loads(r.read())


def reply(msg):
    mid, method = msg["id"], msg.get("method")
    if method == "initialize":
        return {"jsonrpc": "2.0", "id": mid, "result": {
            "protocolVersion": (msg.get("params") or {}).get("protocolVersion", "2024-11-05"),
            "capabilities": {"tools": {"listChanged": False}},
            "instructions": INSTRUCTIONS,
            "serverInfo": {"name": "orebit-geosuite", "version": "1.0.0"}}}
    if method == "ping":
        return {"jsonrpc": "2.0", "id": mid, "result": {}}
    try:
        return forward(msg)
    except Exception as e:
        if method == "tools/call":
            return {"jsonrpc": "2.0", "id": mid, "result": {
                "content": [{"type": "text", "text": f"{OFF} ({e})"}], "isError": True}}
        return {"jsonrpc": "2.0", "id": mid, "error": {"code": -32000, "message": f"{OFF} ({e})"}}


for line in sys.stdin:
    try:
        msg = json.loads(line)
    except ValueError:
        continue
    if "id" not in msg:
        continue
    sys.stdout.write(json.dumps(reply(msg)) + "\n")
    sys.stdout.flush()
'''
_MCP_BRIDGE_MAX_BODY = 1024 * 1024


def _reject_json_constant(val):
    raise ValueError(f"Unsupported JSON constant: {val}")


class _SlidingWindowLimiter:
    """Bounded per-process sliding window rate limiter."""

    def __init__(
        self, max_requests=MCP_RATE_LIMIT_MAX, window_seconds=MCP_RATE_LIMIT_WINDOW
    ):
        self.max_requests = max(1, int(max_requests))
        self.window_seconds = max(0.01, float(window_seconds))
        self._lock = threading.Lock()
        self._hits = collections.deque()

    def allow(self):
        now = time.monotonic()
        cutoff = now - self.window_seconds
        with self._lock:
            while self._hits and self._hits[0] <= cutoff:
                self._hits.popleft()
            if len(self._hits) >= self.max_requests:
                retry_after = max(1, int(self._hits[0] + self.window_seconds - now) + 1)
                return False, retry_after
            self._hits.append(now)
            return True, 0

    def reset(self):
        with self._lock:
            self._hits.clear()


_MCP_TOOL_NAME_INVALID = re.compile(r"[^A-Za-z0-9_-]")


def _mcp_tool_name(command_name):
    """MCP-safe tool name for a page command (``project.summary`` -> ``project_summary``).

    Claude clients only accept tool names matching ``^[A-Za-z0-9_-]{1,64}$`` and reject the
    whole tool list otherwise, so dotted command names never reach the agent.
    """
    return _MCP_TOOL_NAME_INVALID.sub("_", command_name)[:64]


def _mcp_is_forbidden_command(command_name):
    return bool(
        isinstance(command_name, str) and _MCP_FORBIDDEN_CMD_RE.search(command_name)
    )


def _has_parent_traversal(raw_path):
    if not isinstance(raw_path, str) or not raw_path.strip() or "\x00" in raw_path:
        return True
    return ".." in re.split(r"[/\\]+", raw_path)


def _is_within_dir(target_real, root_real):
    try:
        return os.path.commonpath([root_real, target_real]) == root_real
    except ValueError:
        return False


def _is_filesystem_root(real_path):
    norm = os.path.normpath(real_path)
    parent = os.path.dirname(norm)
    return parent == norm


def _is_valid_csv_target(real_path):
    base = os.path.basename(real_path)
    return (
        bool(base)
        and not base.startswith(".")
        and os.path.isfile(real_path)
        and real_path.lower().endswith(_MCP_CSV_EXTS)
    )


def _apply_csv_column_renames(text, filename, columns_map):
    """Optionally rename CSV header cells in memory before passing to GeoSuite's parser."""
    if not isinstance(columns_map, dict) or not columns_map:
        return text
    raw_map = (
        columns_map[filename]
        if (filename in columns_map and isinstance(columns_map[filename], dict))
        else columns_map
    )
    lookup = {
        k.strip().lower(): v.strip()
        for k, v in raw_map.items()
        if isinstance(k, str) and isinstance(v, str) and k.strip() and v.strip()
    }
    if not lookup:
        return text
    lines = text.splitlines(keepends=True)
    header_idx = None
    for i, ln in enumerate(lines):
        stripped = ln.lstrip("\ufeff").strip()
        if not stripped or stripped.startswith("#"):
            continue
        header_idx = i
        break
    if header_idx is None:
        return text
    raw_line = lines[header_idx]
    eol = (
        "\r\n"
        if raw_line.endswith("\r\n")
        else (
            "\n"
            if raw_line.endswith("\n")
            else ("\r" if raw_line.endswith("\r") else "")
        )
    )
    body = raw_line[: -len(eol)] if eol else raw_line
    bom = "\ufeff" if body.startswith("\ufeff") else ""
    if bom:
        body = body[1:]
    # Detect delimiter (comma, semicolon, or tab) matching GeoSuite's parser
    delim = ","
    for cand in (";", "\t", ","):
        if body.count(cand) > body.count(delim):
            delim = cand
    import csv as _csv
    import io as _io

    parsed_headers = next(_csv.reader([body], delimiter=delim), None)
    if not parsed_headers:
        return text
    changed = False
    new_headers = []
    for h in parsed_headers:
        mapped = lookup.get(h.strip().lower())
        if mapped:
            new_headers.append(mapped)
            changed = True
        else:
            new_headers.append(h)
    if not changed:
        return text
    buf = _io.StringIO()
    _csv.writer(buf, delimiter=delim, lineterminator="").writerow(new_headers)
    lines[header_idx] = bom + buf.getvalue() + eol
    return "".join(lines)


def _mcp_save_name(raw_name, ext):
    """Plain new-file name with the tool's extension, or None. Never a path."""
    if not isinstance(raw_name, str):
        return None
    name = raw_name.strip()
    if not name.lower().endswith(ext):
        name += ext
    stem = name[: -len(ext)]
    if (
        not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9 ._()-]{0,119}", stem)
        or ".." in stem
        or stem[-1] in " ."
        or re.fullmatch(
            r"(con|prn|aux|nul|com[0-9]|lpt[0-9])", stem.split(".")[0].strip(), re.I
        )
    ):
        return None
    return stem + ext


def _command_to_mcp_tool(spec):
    """Map one OrebitCommands.list() descriptor to an MCP tool entry."""
    properties = {}
    required = []
    params = spec.get("params") or {}
    if isinstance(params, dict):
        for pname, pinfo in params.items():
            if not isinstance(pinfo, dict):
                continue
            prop = {}
            ptype = pinfo.get("type")
            if ptype in ("string", "integer", "number", "boolean", "array", "object"):
                prop["type"] = ptype
            if isinstance(pinfo.get("enum"), list):
                prop["enum"] = list(pinfo["enum"])
            if isinstance(pinfo.get("description"), str):
                prop["description"] = pinfo["description"]
            properties[pname] = prop
            if pinfo.get("required") is True:
                required.append(pname)
    kind = spec.get("kind") or ""
    title = spec.get("title") or spec.get("name") or ""
    desc = f"[{kind}] {title}".strip() if kind else title
    schema = {
        "type": "object",
        "properties": properties,
        "additionalProperties": False,
    }
    if required:
        schema["required"] = required
    return {
        "name": _mcp_tool_name(spec["name"]),
        "description": desc,
        "inputSchema": schema,
        "annotations": {
            "readOnlyHint": kind in ("read", "navigate"),
            "destructiveHint": False,
            "idempotentHint": kind in ("read", "navigate"),
            "openWorldHint": False,
        },
    }


def _make_mcp_handler(controller):
    """Build the HTTP handler for the local loopback-only MCP server."""

    class MCPHandler(BaseHTTPRequestHandler):
        def log_message(self, format, *args):
            # Never log requests, headers, or Bearer tokens.
            pass

        def _send_json(self, status, payload, extra_headers=None):
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            if self.command != "HEAD":
                self.wfile.write(body)

        def _send_empty(self, status, extra_headers=None):
            self.send_response(status)
            self.send_header("Content-Length", "0")
            self.send_header("Cache-Control", "no-store")
            self.send_header("X-Content-Type-Options", "nosniff")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()

        def _guard_request(self):
            expected_host = f"127.0.0.1:{self.server.server_port}"
            hosts = self.headers.get_all("Host") or []
            if len(hosts) != 1 or hosts[0].strip() != expected_host:
                self._send_json(403, {"error": "Forbidden"})
                return False
            if self.headers.get("Origin") is not None:
                self._send_json(403, {"error": "Forbidden"})
                return False
            sfs = self.headers.get("Sec-Fetch-Site")
            if sfs is not None and sfs.strip().lower() not in ("", "none"):
                self._send_json(403, {"error": "Forbidden"})
                return False
            auth_headers = self.headers.get_all("Authorization") or []
            if len(auth_headers) != 1:
                self._send_json(
                    401, {"error": "Unauthorized"}, {"WWW-Authenticate": "Bearer"}
                )
                return False
            parts = auth_headers[0].split(" ", 1)
            active_token = controller.get_token()
            if (
                len(parts) != 2
                or parts[0] != "Bearer"
                or not parts[1]
                or not active_token
                or not hmac.compare_digest(parts[1], active_token)
            ):
                self._send_json(
                    401, {"error": "Unauthorized"}, {"WWW-Authenticate": "Bearer"}
                )
                return False
            allowed, retry_after = controller.rate_limiter.allow()
            if not allowed:
                self._send_json(
                    429,
                    {"error": "Too Many Requests"},
                    {"Retry-After": str(retry_after)},
                )
                return False
            if self.path.split("?", 1)[0] != "/mcp":
                self._send_json(404, {"error": "Not Found"})
                return False
            return True

        def _handle_non_post(self):
            if not self._guard_request():
                return
            self._send_json(405, {"error": "Method Not Allowed"}, {"Allow": "POST"})

        do_GET = _handle_non_post
        do_HEAD = _handle_non_post
        do_OPTIONS = _handle_non_post
        do_PUT = _handle_non_post
        do_DELETE = _handle_non_post
        do_PATCH = _handle_non_post

        def do_POST(self):
            if not self._guard_request():
                return
            if self.headers.get("Transfer-Encoding"):
                self._send_json(400, {"error": "Bad Request"})
                return
            cl_raw = self.headers.get("Content-Length")
            if cl_raw is None:
                self._send_json(400, {"error": "Bad Request"})
                return
            try:
                length = int(cl_raw)
            except (ValueError, TypeError):
                self._send_json(400, {"error": "Bad Request"})
                return
            if length <= 0:
                self._send_json(400, {"error": "Bad Request"})
                return
            if length > controller.max_body_bytes:
                self._send_json(413, {"error": "Payload Too Large"})
                return
            if (
                self.headers.get("Content-Type") is not None
                and self.headers.get_content_type() != "application/json"
            ):
                self._send_json(400, {"error": "Bad Request"})
                return
            raw = self.rfile.read(length)
            if len(raw) != length:
                self._send_json(400, {"error": "Bad Request"})
                return
            try:
                payload = json.loads(
                    raw.decode("utf-8"), parse_constant=_reject_json_constant
                )
            except (UnicodeDecodeError, ValueError, TypeError):
                self._send_json(
                    400,
                    {
                        "jsonrpc": "2.0",
                        "id": None,
                        "error": {"code": -32700, "message": "Parse error"},
                    },
                )
                return
            if (
                not isinstance(payload, dict)
                or payload.get("jsonrpc") != "2.0"
                or not isinstance(payload.get("method"), str)
                or not payload["method"]
            ):
                self._send_json(
                    400,
                    {
                        "jsonrpc": "2.0",
                        "id": payload.get("id") if isinstance(payload, dict) else None,
                        "error": {"code": -32600, "message": "Invalid Request"},
                    },
                )
                return

            method = payload["method"]
            has_id = "id" in payload
            req_id = payload.get("id")
            params = payload.get("params")

            if method == "notifications/initialized":
                if not has_id or req_id is None:
                    self._send_empty(202)
                else:
                    self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": {}})
                return

            if not has_id:
                self._send_empty(202)
                return

            if method == "initialize":
                self._send_json(
                    200,
                    {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "protocolVersion": MCP_PROTOCOL_VERSION,
                            "capabilities": {"tools": {"listChanged": False}},
                            "instructions": MCP_INSTRUCTIONS,
                            "serverInfo": {
                                "name": MCP_SERVER_NAME,
                                "version": MCP_SERVER_VERSION,
                            },
                        },
                    },
                )
                return

            if method == "ping":
                self._send_json(200, {"jsonrpc": "2.0", "id": req_id, "result": {}})
                return

            if method == "tools/list":
                ok_res, cmds, err = controller.dispatch_bridge(
                    "list", timeout=controller.list_timeout
                )
                if not ok_res or not isinstance(cmds, list):
                    self._send_json(
                        200,
                        {
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": {
                                "code": -32002,
                                "message": err or "Active GeoSuite page unavailable",
                            },
                        },
                    )
                    return
                specs = [
                    c
                    for c in cmds
                    if isinstance(c, dict) and isinstance(c.get("name"), str)
                ]
                controller.tool_names = {
                    _mcp_tool_name(c["name"]): c["name"] for c in specs
                }
                tools = [_command_to_mcp_tool(c) for c in specs]
                self._send_json(
                    200, {"jsonrpc": "2.0", "id": req_id, "result": {"tools": tools}}
                )
                return

            if method == "tools/call":
                if not isinstance(params, dict):
                    self._send_json(
                        200,
                        {
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": {"code": -32602, "message": "Invalid params"},
                        },
                    )
                    return
                tool_name = params.get("name")
                tool_args = params.get("arguments")
                if tool_args is None:
                    tool_args = {}
                if (
                    not isinstance(tool_name, str)
                    or not tool_name.strip()
                    or len(tool_name) > 128
                    or not isinstance(tool_args, dict)
                ):
                    self._send_json(
                        200,
                        {
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": {
                                "code": -32602,
                                "message": "Invalid tool call params",
                            },
                        },
                    )
                    return
                raw_tool_name = tool_name.strip()
                if raw_tool_name.startswith("__"):
                    self._send_json(
                        200,
                        {
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "result": {
                                "content": [
                                    {
                                        "type": "text",
                                        "text": json.dumps(
                                            {
                                                "ok": False,
                                                "reason": f'Unknown command "{raw_tool_name}".',
                                            }
                                        ),
                                    }
                                ],
                                "structuredContent": {
                                    "ok": False,
                                    "reason": f'Unknown command "{raw_tool_name}".',
                                },
                                "isError": True,
                            },
                        },
                    )
                    return
                # Strip any reserved internal _mcp* keys so external MCP clients cannot forge session state.
                clean_args = {
                    k: v
                    for k, v in tool_args.items()
                    if not (isinstance(k, str) and k.startswith("_mcp"))
                }
                resolved_name = controller.resolve_tool_name(raw_tool_name)
                save_cmd = (
                    resolved_name
                    if resolved_name in _MCP_SAVE_EXTS
                    else {k.replace(".", "_"): k for k in _MCP_SAVE_EXTS}.get(
                        resolved_name
                    )
                )
                if resolved_name in ("data.importPath", "data_importPath"):
                    ok_res, cmd_result, err = controller.handle_disk_import(clean_args)
                elif save_cmd:
                    ok_res, cmd_result, err = controller.handle_disk_save(
                        save_cmd, clean_args
                    )
                else:
                    wants_raw = (
                        clean_args.get("raw") is True
                        or clean_args.get("includeRaw") is True
                    )
                    allow_session = (
                        controller.is_session_compute_approved()
                        and not _mcp_is_forbidden_command(resolved_name)
                        and resolved_name not in ("report.sharePdf", "report_sharePdf")
                        and not wants_raw
                    )
                    if allow_session:
                        clean_args = dict(clean_args)
                        clean_args["_mcpSessionApproved"] = True
                    ok_res, cmd_result, err = controller.dispatch_bridge(
                        "call",
                        name=resolved_name,
                        arguments=clean_args,
                        timeout=controller.call_timeout,
                    )
                if not ok_res or not isinstance(cmd_result, dict):
                    self._send_json(
                        200,
                        {
                            "jsonrpc": "2.0",
                            "id": req_id,
                            "error": {
                                "code": -32002,
                                "message": err or "Command bridge failed",
                            },
                        },
                    )
                    return
                attachment = cmd_result.pop("_mcp_attachment", None)
                attachments = cmd_result.pop("_mcp_attachments", None)
                content = [
                    {"type": "text", "text": json.dumps(cmd_result, ensure_ascii=False)}
                ]
                att_list = []
                if isinstance(attachments, list) and attachments:
                    att_list = [a for a in attachments if isinstance(a, dict)]
                elif isinstance(attachment, dict):
                    att_list = [attachment]
                if cmd_result.get("ok") and att_list:
                    images_added = []
                    resources_added = []
                    for att in att_list[:8]:
                        data, mime, name = (
                            att.get(k) for k in ("data", "mime", "name")
                        )
                        if (
                            mime in ("image/png", "application/pdf")
                            and isinstance(data, str)
                            and len(data) <= 6 * 1024 * 1024
                        ):
                            try:
                                raw = base64.b64decode(data, validate=True)
                            except ValueError:
                                raw = b""
                            if mime == "image/png" and raw.startswith(
                                b"\x89PNG\r\n\x1a\n"
                            ):
                                images_added.append(
                                    {"type": "image", "mimeType": mime, "data": data}
                                )
                            elif (
                                mime == "application/pdf"
                                and raw.startswith(b"%PDF-")
                                and isinstance(name, str)
                                and re.fullmatch(r"[A-Za-z0-9_.-]{1,120}\.pdf", name)
                            ):
                                resources_added.append(
                                    {
                                        "type": "resource",
                                        "resource": {
                                            "uri": "orebit://report/" + name,
                                            "mimeType": mime,
                                            "blob": data,
                                        },
                                    }
                                )
                    if images_added or resources_added:
                        content = images_added + content + resources_added
                    else:
                        cmd_result = {
                            "ok": False,
                            "reason": "Attachment is invalid or exceeds the MCP transfer limit. Save it from the app.",
                        }
                        content = [{"type": "text", "text": cmd_result["reason"]}]
                self._send_json(
                    200,
                    {
                        "jsonrpc": "2.0",
                        "id": req_id,
                        "result": {
                            "content": content,
                            "structuredContent": cmd_result,
                            "isError": not bool(cmd_result.get("ok")),
                        },
                    },
                )
                return

            self._send_json(
                200,
                {
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "error": {"code": -32601, "message": "Method not found"},
                },
            )

    return MCPHandler


class MCPController:
    """Lifecycle and page-bridge coordinator for the opt-in desktop MCP server."""

    def __init__(
        self,
        rate_limit_max=MCP_RATE_LIMIT_MAX,
        rate_limit_window=MCP_RATE_LIMIT_WINDOW,
        max_body_bytes=MCP_MAX_BODY_BYTES,
        list_timeout=MCP_BRIDGE_LIST_TIMEOUT,
        call_timeout=MCP_BRIDGE_CALL_TIMEOUT,
        poll_timeout=MCP_BRIDGE_POLL_TIMEOUT,
        connect_dir=None,
    ):
        self.connect_dir = connect_dir or os.path.join(
            os.path.expanduser("~"), ".orebit"
        )
        self._lock = threading.Lock()
        self._cond = threading.Condition(self._lock)
        self.enabled = False
        self._server = None
        self._thread = None
        self._port = None
        self._token = None
        self.bridge_secret = secrets.token_urlsafe(32)
        self.rate_limiter = _SlidingWindowLimiter(rate_limit_max, rate_limit_window)
        self.max_body_bytes = int(max_body_bytes)
        self.list_timeout = float(list_timeout)
        self.call_timeout = float(call_timeout)
        self.poll_timeout = float(poll_timeout)
        # MCP-safe tool name -> page command name, refreshed on every tools/list.
        self.tool_names = {}
        self._clients = {}
        self._active_client_id = None
        self._pending = {}
        # WP-122: once-per-session approved folder & compute permission (memory-only, cleared on disable/exit).
        self._session_permission = None
        self._staged_imports = {}
        # WP-124: save id -> files posted by the page (None while waiting).
        self._staged_saves = {}

    def _publish_connection(self):
        """Write url+token (0600) and the stdio bridge so agents keep one static config."""
        try:
            os.makedirs(self.connect_dir, exist_ok=True)
            for name, text in (
                (MCP_BRIDGE_FILENAME, MCP_BRIDGE_SOURCE),
                (
                    MCP_CONNECTION_FILENAME,
                    json.dumps(
                        {
                            "url": f"http://127.0.0.1:{self._port}/mcp",
                            "token": self._token,
                        }
                    ),
                ),
            ):
                path = os.path.join(self.connect_dir, name)
                tmp = path + ".tmp"
                fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                with os.fdopen(fd, "w", encoding="utf-8") as fh:
                    fh.write(text)
                os.replace(tmp, path)
        except OSError:
            pass  # the in-app copy buttons still work

    def _withdraw_connection(self):
        try:
            os.remove(os.path.join(self.connect_dir, MCP_CONNECTION_FILENAME))
        except OSError:
            pass

    def get_token(self):
        with self._lock:
            return self._token if self.enabled else None

    def _claude_desktop_config(self):
        bridge_path = os.path.abspath(
            os.path.join(self.connect_dir, MCP_BRIDGE_FILENAME)
        )
        uv_cmd = shutil.which("uv") or "uv"
        return bridge_path, {
            "mcpServers": {
                "orebit-geosuite": {
                    "command": uv_cmd,
                    "args": ["run", "--no-project", "--quiet", bridge_path],
                }
            }
        }

    def status(self, include_token=False):
        with self._lock:
            out = {
                "enabled": bool(self.enabled),
                "url": f"http://127.0.0.1:{self._port}/mcp"
                if self.enabled and self._port
                else None,
                "port": self._port if self.enabled else None,
            }
            if self.enabled:
                bridge_path, cd_cfg = self._claude_desktop_config()
                out["bridgePath"] = bridge_path
                out["claudeDesktopConfig"] = cd_cfg
            if include_token and self.enabled:
                out["token"] = self._token
            return out

    def enable(self, host="127.0.0.1", port=0):
        if host != "127.0.0.1":
            raise ValueError("MCP server may only bind to loopback 127.0.0.1")
        with self._lock:
            if self.enabled and self._server is not None:
                bridge_path, cd_cfg = self._claude_desktop_config()
                return {
                    "enabled": True,
                    "url": f"http://127.0.0.1:{self._port}/mcp",
                    "port": self._port,
                    "token": self._token,
                    "bridgePath": bridge_path,
                    "claudeDesktopConfig": cd_cfg,
                }
            handler = _make_mcp_handler(self)
            server = _ExclusiveServer((host, int(port)), handler)
            self._server = server
            self._port = server.server_port
            self._token = secrets.token_urlsafe(32)
            self.enabled = True
            self._session_permission = None
            self._staged_imports.clear()
            self._staged_saves.clear()
            self.rate_limiter.reset()
            thread = threading.Thread(target=server.serve_forever, daemon=True)
            self._thread = thread
            thread.start()
            self._publish_connection()
            bridge_path, cd_cfg = self._claude_desktop_config()
            return {
                "enabled": True,
                "url": f"http://127.0.0.1:{self._port}/mcp",
                "port": self._port,
                "token": self._token,
                "bridgePath": bridge_path,
                "claudeDesktopConfig": cd_cfg,
            }

    def rotate_token(self):
        with self._lock:
            if not self.enabled or not self._port:
                return {
                    "enabled": False,
                    "url": None,
                    "port": None,
                    "error": "MCP server is off",
                }
            self._token = secrets.token_urlsafe(32)
            self._publish_connection()
            bridge_path, cd_cfg = self._claude_desktop_config()
            return {
                "enabled": True,
                "url": f"http://127.0.0.1:{self._port}/mcp",
                "port": self._port,
                "token": self._token,
                "bridgePath": bridge_path,
                "claudeDesktopConfig": cd_cfg,
            }

    def disable(self):
        with self._cond:
            server = self._server
            self._server = None
            self._thread = None
            self._port = None
            self._token = None
            self.enabled = False
            self._session_permission = None
            self._staged_imports.clear()
            self._staged_saves.clear()
            self._withdraw_connection()
            for client in self._clients.values():
                client["queue"].clear()
            for job in self._pending.values():
                job["error"] = "MCP server disabled"
                job["done"] = True
                job["event"].set()
            self._cond.notify_all()
        if server is not None:
            try:
                server.shutdown()
            except Exception:
                pass
            try:
                server.server_close()
            except Exception:
                pass
        return {"enabled": False, "url": None, "port": None}

    def stop(self):
        return self.disable()

    def session_permission_status(self):
        with self._lock:
            perm = self._session_permission
            if not self.enabled or not perm:
                return {"approved": False, "folder": None, "actions": []}
            return {
                "approved": True,
                "folder": perm["folder"],
                "actions": list(perm["actions"]),
            }

    def clear_session_permission(self):
        with self._lock:
            self._session_permission = None
            self._staged_imports.clear()
            self._staged_saves.clear()

    def is_session_compute_approved(self):
        with self._lock:
            return bool(
                self.enabled
                and self._session_permission
                and "compute" in self._session_permission.get("actions", ())
            )

    def take_staged_import(self, stage_id):
        if not isinstance(stage_id, str) or not stage_id:
            return None
        with self._lock:
            return self._staged_imports.pop(stage_id, None)

    def stage_save(self, save_id, files):
        """Accept page content once, only for a save that is still waiting."""
        if (
            not isinstance(files, list)
            or not (1 <= len(files) <= 16)
            or not all(
                isinstance(item, tuple)
                and len(item) == 2
                and isinstance(item[0], str)
                and isinstance(item[1], (bytes, bytearray))
                and len(item[1]) > 0
                for item in files
            )
        ):
            return False
        if sum(len(raw) for _, raw in files) > MCP_DISK_SAVE_MAX_BYTES:
            return False
        with self._lock:
            if not self.enabled or self._staged_saves.get(save_id, True) is not None:
                return False
            self._staged_saves[save_id] = files
            return True

    def _approve_session(self, folder, files):
        """Ask once in GeoSuite for this folder. Returns None, or the failed tool result."""
        ok_dlg, dlg_res, dlg_err = self.dispatch_bridge(
            "call",
            name="__mcp.sessionApprove",
            arguments={
                "folder": folder,
                "files": files,
                "actions": list(_MCP_SESSION_ACTIONS),
            },
            timeout=self.call_timeout,
        )
        if not ok_dlg or not isinstance(dlg_res, dict):
            return False, None, dlg_err or "Session approval dialog failed"
        if not dlg_res.get("ok"):
            return True, dlg_res, None
        with self._lock:
            if not self.enabled:
                return False, None, "MCP server is off"
            self._session_permission = {
                "folder": folder,
                "actions": _MCP_SESSION_ACTIONS,
                "granted_at": time.time(),
            }
        return None

    def _resolve_save_folder(self, raw_folder):
        """Approved folder for a save, or a new candidate folder that still needs approval."""
        with self._lock:
            approved = (
                self._session_permission["folder"]
                if (
                    self.enabled
                    and self._session_permission
                    and "save" in self._session_permission["actions"]
                )
                else None
            )
        if raw_folder is None:
            if approved is None:
                return None, False, "No folder is approved for this session yet."
            folder = approved
        else:
            if _has_parent_traversal(raw_folder):
                return None, False, "Path traversal ('..') or NUL byte is not allowed."
            folder = os.path.realpath(os.path.expanduser(raw_folder.strip()))
            if approved and folder != approved:
                return (
                    None,
                    False,
                    "Folder is outside the approved session folder. Disable and re-enable MCP to approve a different folder.",
                )
        # A folder replaced by a symlink after approval no longer resolves to itself.
        if not os.path.isdir(folder) or os.path.realpath(folder) != folder:
            return None, False, "The folder does not exist or has been moved."
        if _is_filesystem_root(folder):
            return None, False, "Filesystem root folder cannot be approved."
        return folder, approved is not None, None

    def handle_disk_save(self, command, tool_args):
        """WP-124: write page output as new files in the approved session folder."""

        def refuse(reason, remedy):
            return True, {"ok": False, "reason": reason, "remedy": remedy}, None

        ext = _MCP_SAVE_EXTS[command]
        args = dict(tool_args)
        raw_folder, raw_name = args.pop("folder", None), args.pop("file", None)
        name = None
        if raw_name is not None:
            name = _mcp_save_name(raw_name, ext)
            if name is None:
                return refuse(
                    "Argument 'file' must be a plain file name, not a path.",
                    f"Pass a name such as result{ext} with letters, digits, space, dot, dash or underscore.",
                )
        folder, approved, err = self._resolve_save_folder(raw_folder)
        if err:
            return refuse(
                err,
                "Call data_importPath first, or pass 'folder' with an existing local folder to ask the user once.",
            )
        exists_remedy = "Files are never overwritten. Pass a new name in 'file'."
        if not approved:
            failed = self._approve_session(folder, [])
            if failed:
                return failed
        if (
            name
            and command != "plot.save"
            and os.path.lexists(os.path.join(folder, name))
        ):
            return refuse(f"File already exists: {name}", exists_remedy)

        save_id = secrets.token_urlsafe(16)
        with self._lock:
            self._staged_saves[save_id] = None
        try:
            ok_res, result, err = self.dispatch_bridge(
                "call",
                name=command,
                arguments=dict(args, _mcpSaveId=save_id, _mcpSessionApproved=True),
                timeout=self.call_timeout,
            )
        finally:
            with self._lock:
                files = self._staged_saves.pop(save_id, None)
        if not ok_res or not isinstance(result, dict) or not result.get("ok"):
            return ok_res, result, err
        if not files:
            return refuse("GeoSuite returned no file content.", "Retry the save.")
        if (
            len(files) > 16
            or sum(len(raw) for _, raw in files) > MCP_DISK_SAVE_MAX_BYTES
        ):
            return refuse(
                f"Save exceeds the {MCP_DISK_SAVE_MAX_BYTES // (1024 * 1024)} MiB or 16-file limit.",
                "Export a smaller selection or save files separately.",
            )

        # MCP may have been turned off, or the folder swapped, while the page was working.
        folder2, still_approved, err = self._resolve_save_folder(None)
        if err or not still_approved or folder2 != folder:
            return refuse(
                err or "The approved folder changed.", "Approve the folder again."
            )
        written = []
        dir_fd = None
        use_dir_fd = (
            hasattr(os, "O_DIRECTORY")
            and hasattr(os, "O_NOFOLLOW")
            and os.open in getattr(os, "supports_dir_fd", set())
            and os.unlink in getattr(os, "supports_dir_fd", set())
        )
        try:
            if use_dir_fd:
                dir_fd = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
                st_fd = os.fstat(dir_fd)
                st_path = os.lstat(folder)
                if (
                    os.path.realpath(folder) != folder
                    or st_fd.st_ino != st_path.st_ino
                    or st_fd.st_dev != st_path.st_dev
                ):
                    raise OSError("The approved folder was moved or replaced.")
            for index, (page_name, raw) in enumerate(files, 1):
                target = name or _mcp_save_name(
                    re.sub(r"[^A-Za-z0-9 ._()-]+|\.{2,}", "_", page_name).strip(" ."),
                    ext,
                )
                if target is None:
                    raise ValueError("the default name is unusable, pass 'file'.")
                if len(files) > 1:
                    stem = target[: -len(ext)][:116].rstrip(" .") or "file"
                    target = f"{stem}-{index}{ext}"
                path = os.path.join(folder, target)
                open_flags = (
                    os.O_WRONLY
                    | os.O_CREAT
                    | os.O_EXCL
                    | getattr(os, "O_NOFOLLOW", 0)
                    | getattr(os, "O_BINARY", 0)
                )
                fd = (
                    os.open(target, open_flags, 0o644, dir_fd=dir_fd)
                    if dir_fd is not None
                    else os.open(path, open_flags, 0o644)
                )
                written.append(
                    {
                        "path": path,
                        "file": target,
                        "bytes": len(raw),
                        "sha256": hashlib.sha256(raw).hexdigest(),
                    }
                )
                with os.fdopen(fd, "wb") as fh:
                    fh.write(raw)
                    fh.flush()
                    os.fsync(fh.fileno())
        except (OSError, ValueError) as exc:
            # Only files this call created: O_EXCL failed before anything else was listed.
            for item in written:
                try:
                    if dir_fd is not None:
                        os.unlink(item["file"], dir_fd=dir_fd)
                    else:
                        os.unlink(item["path"])
                except OSError:
                    pass
            if isinstance(exc, FileExistsError):
                return refuse(f"File already exists: {target}", exists_remedy)
            return refuse(
                f"Cannot save the file: {exc}", "Check the folder and free disk space."
            )
        finally:
            if dir_fd is not None:
                try:
                    os.close(dir_fd)
                except OSError:
                    pass
        result["data"] = dict(result.get("data") or {}, folder=folder, files=written)
        return True, result, None

    def _resolve_import_targets(self, args):
        """Strictly validate folder/file paths for WP-122 before any approval or disk read."""
        if not isinstance(args, dict):
            return None, None, "Arguments must be an object."
        raw_path = args.get("path")
        raw_files = args.get("files")
        if raw_path is None and raw_files is None:
            return (
                None,
                None,
                "Pass a local folder or file in 'path', or a list of file paths in 'files'.",
            )
        if raw_path is not None and not isinstance(raw_path, str):
            return None, None, "Argument 'path' must be a string."
        if raw_files is not None and (
            not isinstance(raw_files, list)
            or not raw_files
            or len(raw_files) > MCP_DISK_IMPORT_MAX_FILES
            or any(not isinstance(f, str) or not f.strip() for f in raw_files)
        ):
            return (
                None,
                None,
                f"Argument 'files' must be a non-empty list of 1..{MCP_DISK_IMPORT_MAX_FILES} file path strings.",
            )

        with self._lock:
            approved_folder = (
                self._session_permission["folder"]
                if (self.enabled and self._session_permission)
                else None
            )

        if raw_path is not None and _has_parent_traversal(raw_path):
            return None, None, "Path traversal ('..') or NUL byte is not allowed."
        if raw_files is not None:
            for rf in raw_files:
                if _has_parent_traversal(rf):
                    return (
                        None,
                        None,
                        "Path traversal ('..') or NUL byte is not allowed.",
                    )

        candidate_folder = None
        targets = []

        if raw_path is not None:
            expanded = os.path.expanduser(raw_path.strip())
            abs_p = os.path.abspath(expanded)
            if os.path.isdir(abs_p):
                real_dir = os.path.realpath(abs_p)
                if _is_filesystem_root(real_dir):
                    return (
                        None,
                        None,
                        "Filesystem root folder cannot be approved for import.",
                    )
                if approved_folder and not _is_within_dir(real_dir, approved_folder):
                    return (
                        None,
                        None,
                        "Folder is outside the approved session folder. Disable and re-enable MCP to approve a different folder.",
                    )
                candidate_folder = approved_folder or real_dir
                if raw_files is not None:
                    for rf in raw_files:
                        f_exp = os.path.expanduser(rf.strip())
                        f_abs = (
                            f_exp
                            if os.path.isabs(f_exp)
                            else os.path.abspath(os.path.join(abs_p, f_exp))
                        )
                        if not os.path.exists(f_abs):
                            return None, None, f"File not found: {rf}"
                        f_real = os.path.realpath(f_abs)
                        if not _is_within_dir(f_real, real_dir) or (
                            approved_folder
                            and not _is_within_dir(f_real, approved_folder)
                        ):
                            return (
                                None,
                                None,
                                f"Path or symlink escapes the approved folder: {rf}",
                            )
                        if not _is_valid_csv_target(f_real):
                            return (
                                None,
                                None,
                                f"Only regular non-hidden .csv/.txt files can be imported: {rf}",
                            )
                        targets.append((os.path.basename(f_abs), f_real))
                else:
                    try:
                        entries = sorted(os.listdir(real_dir))
                    except OSError as exc:
                        return None, None, f"Cannot read folder: {exc}"
                    for name in entries:
                        if name.startswith("."):
                            continue
                        entry_path = os.path.join(real_dir, name)
                        is_link = os.path.islink(entry_path)
                        real_entry = os.path.realpath(entry_path)
                        if is_link and not _is_within_dir(real_entry, real_dir):
                            return (
                                None,
                                None,
                                f"Symlink points outside the approved folder: {name}",
                            )
                        if not name.lower().endswith(_MCP_CSV_EXTS):
                            continue
                        if not _is_valid_csv_target(real_entry):
                            if is_link:
                                return (
                                    None,
                                    None,
                                    f"Symlink target is hidden or not a regular .csv/.txt file: {name}",
                                )
                            continue
                        if approved_folder and not _is_within_dir(
                            real_entry, approved_folder
                        ):
                            return (
                                None,
                                None,
                                f"File resolves outside the approved session folder: {name}",
                            )
                        targets.append((name, real_entry))
                    if not targets:
                        return (
                            None,
                            None,
                            "No .csv or .txt files found in the specified folder.",
                        )
                    if len(targets) > MCP_DISK_IMPORT_MAX_FILES:
                        return (
                            None,
                            None,
                            f"Folder contains more than {MCP_DISK_IMPORT_MAX_FILES} CSV/TXT files; pass an explicit 'files' list.",
                        )
            elif os.path.exists(abs_p) or os.path.islink(abs_p):
                if raw_files is not None:
                    return (
                        None,
                        None,
                        "When 'files' is provided, 'path' must be a folder or omitted.",
                    )
                parent_real = os.path.realpath(os.path.dirname(abs_p))
                file_real = os.path.realpath(abs_p)
                if _is_filesystem_root(parent_real):
                    return (
                        None,
                        None,
                        "Filesystem root folder cannot be approved for import.",
                    )
                if not _is_within_dir(file_real, parent_real):
                    return (
                        None,
                        None,
                        f"Symlink points outside its folder: {raw_path}",
                    )
                if approved_folder and not _is_within_dir(file_real, approved_folder):
                    return (
                        None,
                        None,
                        "File is outside the approved session folder. Disable and re-enable MCP to approve a different folder.",
                    )
                if not _is_valid_csv_target(file_real):
                    return (
                        None,
                        None,
                        "Only regular non-hidden .csv or .txt files can be imported.",
                    )
                candidate_folder = approved_folder or parent_real
                targets.append((os.path.basename(abs_p), file_real))
            else:
                return None, None, f"Path does not exist: {raw_path}"
        else:
            # files provided without path
            first_abs = os.path.abspath(os.path.expanduser(raw_files[0].strip()))
            first_parent = os.path.realpath(os.path.dirname(first_abs))
            if _is_filesystem_root(first_parent):
                return (
                    None,
                    None,
                    "Filesystem root folder cannot be approved for import.",
                )
            candidate_folder = approved_folder or first_parent
            for rf in raw_files:
                f_abs = os.path.abspath(os.path.expanduser(rf.strip()))
                if not os.path.exists(f_abs) and not os.path.islink(f_abs):
                    return None, None, f"File not found: {rf}"
                f_parent = os.path.realpath(os.path.dirname(f_abs))
                f_real = os.path.realpath(f_abs)
                if not _is_within_dir(f_real, f_parent) or not _is_within_dir(
                    f_real, candidate_folder
                ):
                    return (
                        None,
                        None,
                        f"File or symlink is outside the approved folder: {rf}",
                    )
                if not _is_valid_csv_target(f_real):
                    return (
                        None,
                        None,
                        f"Only regular non-hidden .csv or .txt files can be imported: {rf}",
                    )
                targets.append((os.path.basename(f_abs), f_real))

        return candidate_folder, targets, None

    def handle_disk_import(self, tool_args):
        """Validate path, obtain once-per-session approval, read disk CSVs, and dispatch import."""
        folder, targets, err = self._resolve_import_targets(tool_args)
        if err:
            return (
                True,
                {
                    "ok": False,
                    "reason": err,
                    "remedy": "Provide a valid CSV file or folder path inside the approved folder without '..' or external symlinks.",
                },
                None,
            )

        with self._lock:
            already_approved = bool(
                self.enabled
                and self._session_permission
                and self._session_permission.get("folder") == folder
            )

        if not already_approved:
            failed = self._approve_session(folder, [name for name, _ in targets])
            if failed:
                return failed

        # Re-check targets right before reading (guards against symlink swap during approval wait)
        folder2, targets2, err2 = self._resolve_import_targets(tool_args)
        if err2 or folder2 != folder:
            return (
                True,
                {
                    "ok": False,
                    "reason": err2
                    or "Target path changed outside the approved folder.",
                    "remedy": "Verify the folder contents and retry.",
                },
                None,
            )

        import stat as _stat

        columns_map = tool_args.get("columns")
        staged_files = []
        total_bytes = 0
        open_flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
        for name, real_path in targets2:
            try:
                fd = os.open(real_path, open_flags)
            except OSError as exc:
                return (
                    True,
                    {"ok": False, "reason": f"Cannot open file {name}: {exc}"},
                    None,
                )
            try:
                st = os.fstat(fd)
                if not _stat.S_ISREG(st.st_mode):
                    return (
                        True,
                        {"ok": False, "reason": f"Not a regular file: {name}"},
                        None,
                    )
                if st.st_size <= 0:
                    return (
                        True,
                        {"ok": False, "reason": f"File is empty: {name}"},
                        None,
                    )
                if st.st_size > MCP_DISK_IMPORT_MAX_FILE_BYTES:
                    return (
                        True,
                        {
                            "ok": False,
                            "reason": f"File {name} exceeds the 64 MiB safety limit.",
                        },
                        None,
                    )
                with os.fdopen(fd, "rb") as fh:
                    fd = None
                    raw = fh.read(MCP_DISK_IMPORT_MAX_FILE_BYTES + 1)
            except OSError as exc:
                return (
                    True,
                    {"ok": False, "reason": f"Cannot read file {name}: {exc}"},
                    None,
                )
            finally:
                if fd is not None:
                    try:
                        os.close(fd)
                    except OSError:
                        pass
            if not raw:
                return (
                    True,
                    {"ok": False, "reason": f"File is empty: {name}"},
                    None,
                )
            if len(raw) > MCP_DISK_IMPORT_MAX_FILE_BYTES:
                return (
                    True,
                    {
                        "ok": False,
                        "reason": f"File {name} exceeds the 64 MiB safety limit.",
                    },
                    None,
                )
            total_bytes += len(raw)
            if total_bytes > MCP_DISK_IMPORT_MAX_TOTAL_BYTES:
                return (
                    True,
                    {
                        "ok": False,
                        "reason": "Combined files exceed the 128 MiB safety limit.",
                    },
                    None,
                )
            try:
                text = raw.decode("utf-8-sig")
            except UnicodeDecodeError:
                text = raw.decode("latin-1")
            text = _apply_csv_column_renames(text, name, columns_map)
            staged_files.append({"name": name, "text": text, "bytes": len(raw)})

        stage_id = secrets.token_urlsafe(16)
        with self._lock:
            self._staged_imports[stage_id] = {
                "folder": folder,
                "files": staged_files,
                "ts": time.time(),
            }
        try:
            bridge_args = {
                "_mcpStageId": stage_id,
                "_mcpSessionApproved": True,
                "folder": folder,
            }
            if isinstance(tool_args.get("tables"), dict):
                bridge_args["tables"] = tool_args["tables"]
            if isinstance(tool_args.get("columns"), dict):
                bridge_args["columns"] = tool_args["columns"]
            if isinstance(tool_args.get("crs"), str) and tool_args["crs"].strip():
                bridge_args["crs"] = tool_args["crs"].strip()
            return self.dispatch_bridge(
                "call",
                name="data.importPath",
                arguments=bridge_args,
                timeout=self.call_timeout,
            )
        finally:
            with self._lock:
                self._staged_imports.pop(stage_id, None)

    def _select_client_locked(self):
        now = time.monotonic()
        stale = [
            cid
            for cid, info in self._clients.items()
            if now - info["last_seen"] > max(30.0, self.poll_timeout + 15.0)
        ]
        for cid in stale:
            self._clients.pop(cid, None)
        if self._active_client_id and self._active_client_id in self._clients:
            return self._active_client_id
        if not self._clients:
            self._active_client_id = None
            return None
        newest = max(self._clients.items(), key=lambda item: item[1]["last_seen"])[0]
        self._active_client_id = newest
        return newest

    def poll_bridge(self, client_id, timeout=None):
        wait_timeout = self.poll_timeout if timeout is None else float(timeout)
        with self._cond:
            if not self.enabled:
                return {"enabled": False, "job": None}
            client = self._clients.get(client_id)
            if client is None:
                client = {"last_seen": time.monotonic(), "queue": collections.deque()}
                self._clients[client_id] = client
            else:
                client["last_seen"] = time.monotonic()
            self._active_client_id = client_id
            self._cond.notify_all()
            deadline = time.monotonic() + wait_timeout
            while self.enabled and not client["queue"]:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    break
                self._cond.wait(timeout=remaining)
            if not self.enabled:
                return {"enabled": False, "job": None}
            client["last_seen"] = time.monotonic()
            if client["queue"]:
                return {"enabled": True, "job": client["queue"].popleft()}
            return {"enabled": True, "job": None}

    def reply_bridge(self, job_id, ok, result=None, error=None):
        with self._cond:
            job = self._pending.get(job_id)
            if job is None:
                return False
            job["ok"] = bool(ok)
            job["result"] = result
            job["error"] = error
            job["done"] = True
            job["event"].set()
            return True

    def unregister_bridge(self, client_id):
        with self._cond:
            self._clients.pop(client_id, None)
            if self._active_client_id == client_id:
                self._active_client_id = None
                self._select_client_locked()
            self._cond.notify_all()

    def resolve_tool_name(self, name):
        """Page command name for an MCP tool name.

        Dotted page names are still accepted as-is. An MCP-safe name the cache does not know
        (agent called before tools/list, or the page changed) refreshes the list once.
        """
        if name in self.tool_names:
            return self.tool_names[name]
        if not _MCP_TOOL_NAME_INVALID.search(name):
            ok_res, cmds, _err = self.dispatch_bridge("list", timeout=self.list_timeout)
            if ok_res and isinstance(cmds, list):
                self.tool_names = {
                    _mcp_tool_name(c["name"]): c["name"]
                    for c in cmds
                    if isinstance(c, dict) and isinstance(c.get("name"), str)
                }
        return self.tool_names.get(name, name)

    def dispatch_bridge(self, job_type, name=None, arguments=None, timeout=None):
        if job_type not in ("list", "call"):
            return False, None, "Unsupported bridge job"
        wait_timeout = float(
            timeout
            if timeout is not None
            else (self.list_timeout if job_type == "list" else self.call_timeout)
        )
        job_id = secrets.token_urlsafe(16)
        event = threading.Event()
        job_payload = {"id": job_id, "type": job_type}
        if job_type == "call":
            job_payload["name"] = str(name)
            job_payload["arguments"] = dict(arguments or {})
        with self._cond:
            if not self.enabled:
                return False, None, "MCP server is off"
            cid = self._select_client_locked()
            if cid is None:
                connect_deadline = time.monotonic() + min(2.5, wait_timeout)
                while self.enabled and cid is None:
                    rem = connect_deadline - time.monotonic()
                    if rem <= 0:
                        break
                    self._cond.wait(timeout=rem)
                    cid = self._select_client_locked()
            if not self.enabled:
                return False, None, "MCP server is off"
            if cid is None:
                return (
                    False,
                    None,
                    "No GeoSuite project page is open. Open a project in GeoSuite Desktop (any module), keep that window open, then retry.",
                )
            self._pending[job_id] = {
                "event": event,
                "done": False,
                "ok": False,
                "result": None,
                "error": None,
            }
            self._clients[cid]["queue"].append(job_payload)
            self._cond.notify_all()
        finished = event.wait(timeout=wait_timeout)
        with self._cond:
            rec = self._pending.pop(job_id, None)
        if not finished or rec is None:
            return False, None, "Timed out waiting for GeoSuite page response"
        if not rec["ok"]:
            return False, None, rec.get("error") or "GeoSuite page execution failed"
        return True, rec.get("result"), None


def _json_for_script(value):
    return (
        json.dumps(value, separators=(",", ":"))
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
    )


_DESKTOP_MCP_COMMANDS_JS = b"""
window.__orebitDesktopCommands = (function() {
  const _bid = window.__OREBIT_MCP_BRIDGE__ && window.__OREBIT_MCP_BRIDGE__.bridgeId;
  const _flavors = ["audit", "generic", "ijk", "minimal"];
  const _refuse = (reason, remedy) => ({ok: false, reason, remedy});
  // Stale = the source module moved on, or Resource settings changed after the estimate.
  // The headline reports stale only once, so ask the lasting Resource marker as well.
  const _stale = () => (typeof OrebitRevision !== "undefined" && OrebitRevision.isStale())
    || (typeof resourceEstimateHeadline === "function"
      && (resourceEstimateHeadline()?.stale === true || resourceHasStaleAcceptedResult()));
  // Run the page's own export and keep its file, so a saved file is the export button's file.
  async function _grab(run) {
    const save = window.orebitSaveFile, ask = window.promptBundleFilename;
    let got = null;
    window.orebitSaveFile = async (name, content) => { got = got || {name, content}; return true; };
    window.promptBundleFilename = async name => name;
    try { await run(); } finally { window.orebitSaveFile = save; window.promptBundleFilename = ask; }
    return got;
  }
  async function _save(name, args, saveId) {
    if (!saveId || !_bid) return _refuse("Saving needs the local MCP server.", "Use the MCP tool, or the export button in GeoSuite.");
    const refresh = _refuse("The result is stale.", "Run the calculation again (estimate_run), or hand off the current data, then save.");
    const module = typeof resourceEstimateHeadline === "function" ? "Resource" : document.title;
    let files = [], data = {};
    if (name === "plot.save") {
      if (typeof validateResourceCalculationContext === "function") validateResourceCalculationContext();
      const shot = await window.OrebitCommands.run("plot.capture", args);
      if (!shot.ok) return shot;
      // Setup/upload/variogram plots (stages 2-4) do not show estimated block grades.
      // Stage 5 (blocks) renders estimated block grades when estimState.done is true, so never exempt it when stale.
      const revStale = typeof OrebitRevision !== "undefined" && OrebitRevision.isStale();
      if (_stale() && !(module === "Resource" && shot.data.stage > 1 && shot.data.stage < 5 && !revStale)) return refresh;
      const day = new Date().toISOString().slice(0, 10);
      for (const key of shot.data.imageKeys || [shot.data.imageKey]) {
        const url = window.__orebitChatCapturedPlots?.[key];
        if (!url?.startsWith("data:image/png;base64,")) return _refuse("PNG is unavailable.", "Open the plot stage and retry.");
        files.push({name: shot.data.module + "-" + (shot.data.plot || "stage" + shot.data.stage) + "-" + day, data: url.split(",", 2)[1]});
      }
      data = {module: shot.data.module, stage: shot.data.stage, title: shot.data.title, width: shot.data.width, height: shot.data.height};
    } else {
      if (_stale()) return refresh;
      let got;
      if (name === "blockModel.save") {
        const flavor = args.flavor === undefined ? "audit" : args.flavor;
        if (!_flavors.includes(flavor)) return _refuse("Unknown flavor.", "Use one of: " + _flavors.join(", ") + ".");
        const head = typeof resourceEstimateHeadline === "function" ? resourceEstimateHeadline() : null;
        if (!head) return _refuse("No Resource estimate to save.", "Open Resource with module_handoff and run estimate_run first.");
        got = await _grab(() => exportBlockCSV(flavor));
        data = {flavor, element: head.element, gradeUnit: head.unit, blocks: head.blocks, estimatedBlocks: head.estimatedBlocks};
      } else {
        got = await _grab(() => window.exportBundle());
      }
      if (!got) return _refuse("GeoSuite produced no file.", "Check the message shown in GeoSuite and retry.");
      const url = await _blobToB64(new Blob([got.content]));
      files.push({name: got.name, data: url.slice(url.indexOf(",") + 1)});
    }
    const res = await fetch("/__mcp/save-content", {
      method: "POST",
      headers: {"Content-Type": "application/json", "X-Orebit-Bridge": _bid},
      body: JSON.stringify({saveId, files})
    });
    const reply = await res.json().catch(() => null);
    if (!res.ok || !reply?.ok) return _refuse(reply?.error || "The file could not be saved.", "Files over 64 MiB must be exported from GeoSuite.");
    return {ok: true, data};
  }
  return {
    list() {
      const commands = window.OrebitCommands.list({allModules: true});
      commands.push({
        name: "report.sharePdf", kind: "act", params: {},
        title: "After in-app confirmation, share the Resource screening PDF with this MCP client"
      });
      const file = {type: "string", description: "Optional new file name (not a path). Existing files are never overwritten."};
      const folder = {type: "string", description: "Only before a session folder is approved: local folder to ask the user for. Otherwise the approved folder is used."};
      const plot = commands.find(c => c.name === "plot.capture");
      commands.push(
        {name: "plot.save", kind: "act", params: {...(plot && plot.params), file, folder},
          title: "Capture a stage plot and save it as PNG in the approved session folder; returns path, size and SHA-256"},
        {name: "blockModel.save", kind: "act", params: {
          flavor: {type: "string", enum: _flavors, description: "CSV layout, same as the export buttons in Resource. Default audit (adds density, pass, holes and Domain support)."}, file, folder},
          title: "Save the current Resource block model as CSV in the approved session folder; returns path, size and SHA-256"},
        {name: "project.save", kind: "act", params: {file, folder},
          title: "Save the open module's project as .orebit in the approved session folder; returns path, size and SHA-256. A Resource project keeps data and settings, and recomputes the estimate after reopening"}
      );
      return commands;
    },
    async run(name, rawArgs) {
      const limit = 6 * 1024 * 1024;
      const args = Object.assign({}, rawArgs || {});
      const mcpSessionApproved = args._mcpSessionApproved === true;
      const mcpStageId = typeof args._mcpStageId === "string" ? args._mcpStageId : null;
      const mcpSaveId = typeof args._mcpSaveId === "string" ? args._mcpSaveId : null;
      delete args._mcpSessionApproved;
      delete args._mcpStageId;
      delete args._mcpSaveId;
      if (name === "__mcp.sessionApprove") {
        if (typeof window.orebitConfirm !== "function")
          return {ok: false, reason: "Confirmation dialog is unavailable."};
        const isId = document.documentElement.lang === "id";
        const folder = String(args.folder || "");
        const files = Array.isArray(args.files) ? args.files : [];
        const shown = files.slice(0, 6).join(", ") + (files.length > 6 ? " (+" + (files.length - 6) + ")" : "");
        const listed = files.length ? (isId ? "\\nBerkas (" : "\\nFiles (") + files.length + "): " + shown : "";
        const prompt = isId
          ? "Izinkan sesi MCP lokal untuk folder ini?\\n\\nFolder: " + folder + listed + "\\nTindakan sesi: impor CSV dari folder ini, jalankan perhitungan GeoSuite, dan simpan berkas baru (PNG, CSV, .orebit) ke folder ini tanpa klik ulang sampai MCP dimatikan atau aplikasi ditutup. Berkas yang sudah ada tidak pernah ditimpa.\\n\\nTetap ditolak/manual: approve, review, top-cut, repair, delete, dan ekspor lain."
          : "Allow this local MCP session for this folder?\\n\\nFolder: " + folder + listed + "\\nSession actions: import CSVs from this folder, run GeoSuite calculations, and save new files (PNG, CSV, .orebit) into this folder without repeated clicks until MCP is disabled or the app closes. Existing files are never overwritten.\\n\\nStill blocked/manual: approve, review, top-cut, repair, delete, and any other export.";
        const accepted = await window.orebitConfirm(prompt, {
          okText: isId ? "Izinkan sesi ini" : "Allow for this session",
          cancelText: isId ? "Batal" : "Cancel",
          initialFocus: "cancel"
        });
        return accepted === true
          ? {ok: true, data: {approved: true, folder}}
          : {ok: false, reason: "cancelled", remedy: "Confirm the session permission dialog in GeoSuite to import from this folder."};
      }
      if (name === "plot.save" || name === "blockModel.save" || name === "project.save")
        return _save(name, args, mcpSaveId);
      if (name === "report.sharePdf" || name === "report_sharePdf") {
        if (typeof resourceEstimateHeadline !== "function")
          return {
            ok: false,
            reason: "report.sharePdf requires the Resource module.",
            remedy: 'Prepare drillholes/composites, call module_handoff {"target":"Resource"}, run estimate_run, then call report_sharePdf.'
          };
        const head = resourceEstimateHeadline();
        if (!head || head.stale) return {ok: false, reason: "Finish or refresh the Resource estimate first."};
        if (Object.keys(args).length) return {ok: false, reason: "This command takes no arguments."};
        const prompt = document.documentElement.lang === "id"
          ? "Kirim PDF screening Resource ke chat MCP yang meminta?"
          : "Send the Resource screening PDF to the requesting MCP chat?";
        const id = document.documentElement.lang === "id";
        if (!(await window.orebitConfirm(prompt, {okText: id ? "Kirim PDF" : "Share PDF", cancelText: id ? "Batal" : "Cancel"})))
          return {ok: false, reason: "PDF sharing was cancelled."};
        const attachment = await exportPDF({share: true});
        if (!attachment || attachment.data.length > limit)
          return {ok: false, reason: "PDF unavailable or too large for MCP. Use Export PDF in Resource."};
        return {ok: true, data: {filename: attachment.name}, _mcp_attachment: attachment};
      }
      const opts = mcpSessionApproved ? {mcpSessionApproved: true} : {};
      if (name === "data.importPath" && mcpStageId) {
        if (!_bid) return {ok: false, reason: "Desktop MCP bridge unavailable."};
        const resp = await fetch("/__mcp/import-batch", {
          method: "POST",
          headers: {"Content-Type": "application/json", "X-Orebit-Bridge": _bid},
          body: JSON.stringify({stageId: mcpStageId})
        });
        if (!resp.ok) return {ok: false, reason: "Failed to read staged disk files from desktop wrapper."};
        const batch = await resp.json();
        if (!batch || !batch.ok || !Array.isArray(batch.files) || !batch.files.length)
          return {ok: false, reason: (batch && batch.error) || "No staged files available."};
        opts.diskFiles = batch.files.map(f => new File([f.text], f.name, {type: "text/csv"}));
        opts.diskFolder = batch.folder || args.folder || null;
        opts.diskBytes = batch.files.reduce((a, f) => a + (Number(f.bytes) || 0), 0);
      }
      const result = await window.OrebitCommands.run(name, args, opts);
      if (name === "estimate.result" && result.data?.headline?.cv) {
        const metrics = resourceEstimateHeadline()?.cv?.metrics;
        if (metrics) Object.assign(result.data.headline.cv, {rmse: metrics.rmse, mae: metrics.mae, r2: metrics.r2});
      }
      if (Array.isArray(result.data?.imageKeys) && result.data.imageKeys.length > 0) {
        const atts = [];
        let totalLen = 0;
        for (const k of result.data.imageKeys) {
          const plot = window.__orebitChatCapturedPlots?.[k];
          if (!plot?.startsWith("data:image/png;base64,") || plot.length > limit || totalLen + plot.length > 14 * 1024 * 1024) continue;
          totalLen += plot.length;
          atts.push({mime: "image/png", data: plot.split(",", 2)[1]});
        }
        if (!atts.length)
          return {ok: false, reason: "PNG unavailable or too large for MCP. Use the plot in GeoSuite."};
        return {...result, _mcp_attachments: atts};
      }
      if (!result.data?.imageKey) return result;
      const plot = window.__orebitChatCapturedPlots?.[result.data.imageKey];
      if (!plot?.startsWith("data:image/png;base64,") || plot.length > limit)
        return {ok: false, reason: "PNG unavailable or too large for MCP. Use the plot in GeoSuite."};
      return {...result, _mcp_attachment: {mime: "image/png", data: plot.split(",", 2)[1]}};
    }
  };
})();
"""


def inject_runtime(html, single=False, recovery=None, mcp_bridge=None):
    """Insert the desktop marker (and optional default profile) into a page.

    A single desktop origin serves Core, Assay and Resource, and every one of
    them reads window.__OREBIT_RT__ before its own scripts run, so the marker
    cannot be limited to index.html.
    """
    script = (
        b"<script>window.__OREBIT_RT__="
        + _json_for_script(
            dict(DESKTOP_RUNTIME, single=True) if single else DESKTOP_RUNTIME
        ).encode("utf-8")
        + b";window.__OREBIT_DESKTOP__=true;"
    )
    if mcp_bridge:
        script += (
            b"window.__OREBIT_MCP_BRIDGE__="
            + _json_for_script(mcp_bridge).encode("utf-8")
            + b";"
            + _DESKTOP_MCP_COMMANDS_JS
        )
    script += b"</script>"
    if recovery:
        script += (
            b"<script>window.__OREBIT_RECOVERY__="
            + _json_for_script(recovery).encode("utf-8")
            + b";</script>"
        )
    profile_env = os.environ.get("__OREBIT_DEFAULT_PROFILE__")
    if profile_env:
        try:
            profile_json = _json_for_script(json.loads(profile_env))
            script += (
                b"<script>try{var p=" + profile_json.encode("utf-8") + b";"
                b"if(!localStorage.getItem('orebit_profile'))"
                b"{localStorage.setItem('orebit_profile',JSON.stringify(p));}"
                b"}catch(e){}</script>"
            )
        except Exception:
            pass
    idx = html.find(b"<body>")
    if idx == -1:
        return html
    return html[: idx + 6] + script + MIGRATION_IMPORT_JS + html[idx + 6 :]


MIGRATION_IMPORT_JS = b"""<script>(()=>{
 const until=Date.now()+180000;let busy=false,last='';
 const rec=window.__OREBIT_RECOVERY__||null;
 const issues=(rec&&Array.isArray(rec.occupied))?rec.occupied.slice():[];
 const expectedOrigins=new Map();
 if(rec&&Array.isArray(rec.legacyUrls)){
  for(const item of rec.legacyUrls){
   try{expectedOrigins.set(new URL(item.url).origin,item);}catch(e){}
  }
 }
 function esc(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);}
 function renderRecovery(){
  if(!document.body)return;
  let el=document.getElementById('orebit-origin-recovery');
  if(!issues.length){if(el)el.remove();return;}
  if(!el){
   el=document.createElement('aside');
   el.id='orebit-origin-recovery';
   el.setAttribute('role','status');
   el.style.cssText='background:#fffbeb;color:#451a03;border:1px solid #f59e0b;border-radius:8px;padding:12px 16px;margin:12px auto;max-width:960px;font:14px/1.45 system-ui,-apple-system,sans-serif;box-shadow:0 2px 8px rgba(0,0,0,.08);position:relative;z-index:9999';
   document.body.insertBefore(el,document.body.firstChild);
  }
  const hasPrimary=issues.some(i=>i.role==='primary');
  const hasFailed=issues.some(i=>i.role==='failed');
  const details=issues.map(i=>i.role==='primary'
   ?(esc(i.module)+' port '+esc(i.port)+' is occupied (running on temporary origin; normal-origin projects are hidden, not deleted)')
   :i.role==='failed'
   ?(esc(i.module)+' automatic migration failed ('+esc(i.error||'unavailable')+')')
   :(esc(i.module)+' legacy port '+esc(i.port)+' is occupied by another running app')).join('; ');
  const canImport=typeof window.importBundle==='function';
  const canOpenPM=typeof window.openProjectManager==='function';
  const actionHtml=(canImport||canOpenPM)
   ?(canImport?'<button type="button" data-recovery-import style="padding:6px 12px;border-radius:6px;border:1px solid #0f766e;background:#0f766e;color:#fff;font:inherit;font-weight:600;cursor:pointer">Import .orebit file</button> ':'')
    +(canOpenPM?'<button type="button" data-recovery-pm style="padding:6px 12px;border-radius:6px;border:1px solid #0f766e;background:#fff;color:#0f766e;font:inherit;font-weight:600;cursor:pointer">Open Project Manager</button>':'')
   :'<a href="Core.html?recovery=import" data-recovery-import style="display:inline-block;padding:6px 12px;border-radius:6px;background:#0f766e;color:#fff;text-decoration:none;font-weight:600">Import .orebit in Core</a> <a href="Assay.html?recovery=import" style="margin-left:8px;color:#0f766e;font-weight:600">Assay</a> <a href="Resource.html?recovery=import" style="margin-left:8px;color:#0f766e;font-weight:600">Resource</a>';
  el.innerHTML='<div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start">'
   +'<div><strong>Origin recovery notice</strong>: '+details+'. <strong>Your saved projects were not deleted.</strong> '
   +(hasPrimary||hasFailed
     ?'Close the other GeoSuite window and reopen Orebit GeoSuite, or export your project (.orebit or CSV) from the other window and import it manually here.'
     :'Close the old module window and reopen Orebit GeoSuite to migrate automatically, or export your project (.orebit or CSV) from the old window and import it manually here.')
   +'<div style="margin-top:8px">'+actionHtml+'</div></div>'
   +'<button type="button" data-recovery-dismiss aria-label="Dismiss" style="background:none;border:1px solid #d97706;border-radius:6px;padding:4px 8px;color:#78350f;cursor:pointer">Dismiss</button></div>';
  const imp=el.querySelector('[data-recovery-import]');
  if(imp&&canImport){imp.addEventListener('click',()=>{try{window.importBundle();}catch(e){}});}
  const pm=el.querySelector('[data-recovery-pm]');
  if(pm&&canOpenPM){pm.addEventListener('click',()=>{try{window.openProjectManager();}catch(e){}});}
  const dis=el.querySelector('[data-recovery-dismiss]');
  if(dis){dis.addEventListener('click',()=>{issues.length=0;el.remove();});}
 }
 window.addEventListener('message',async ev=>{
  const item=expectedOrigins.get(ev.origin);
  if(item && ev.source===item.frame?.contentWindow && ev.data?.type==='orebit-legacy-snapshot'){
   // WebView2 can block cross-origin fetch. Keep the POST on the launcher's origin.
   try{
    const response=await fetch('/__migrate',{method:'POST',headers:{'Content-Type':'application/json'},body:ev.data.body});
    if(!response.ok)throw Error('HTTP '+response.status);
    const result=await response.json();
    if(!result.ok)throw Error(result.error||'Migration refused');
    pull();
   }catch(error){
    issues.push({module:item.module,role:'failed',error:error.message});renderRecovery();
   }
   return;
  }
  if(!item||!ev.data||ev.data.type!=='orebit-legacy-migration')return;
  if(ev.data.ok){pull();}
  else{
   issues.push({module:item.module||'Legacy',role:'failed',error:ev.data.error||'migration failed'});
   renderRecovery();
  }
 });
 function bootRecovery(){
  renderRecovery();
  if(/[?&]recovery=import(?:&|$)/.test(location.search)&&typeof window.openProjectManager==='function'){
   setTimeout(()=>{try{window.openProjectManager();}catch(e){}},0);
  }
  if(rec&&Array.isArray(rec.legacyUrls)&&rec.legacyUrls.length&&!document.querySelector('meta[http-equiv="Content-Security-Policy"]')){
   try{
    if(!sessionStorage.getItem('orebit_legacy_iframes_started')){
     sessionStorage.setItem('orebit_legacy_iframes_started','1');
     for(const item of rec.legacyUrls){
      const f=document.createElement('iframe');
      item.frame=f;f.src=item.url;f.style.display='none';f.setAttribute('aria-hidden','true');f.tabIndex=-1;
      f.addEventListener('error',()=>{issues.push({module:item.module||'Legacy',role:'failed',error:'iframe load failed'});renderRecovery();});
      document.body.appendChild(f);
     }
    }
   }catch(e){}
  }
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bootRecovery);
 else bootRecovery();
 async function pull(){if(busy)return;busy=true;try{
 const r=await fetch('/legacy-storage.json',{cache:'no-store'});if(!r.ok)return;
 const text=await r.text();if(text===last)return;const snap=JSON.parse(text);
 for(const k of Object.keys(snap.localStorage||{})){
   if(k.indexOf('orebit')===0&&typeof snap.localStorage[k]==='string'&&localStorage.getItem(k)===null)localStorage.setItem(k,snap.localStorage[k]);
 }
 const rows=snap.projects||[];if(!rows.length){last=text;return;}
 const db=await new Promise(res=>{const q=indexedDB.open('orebit-projects',1);
   q.onupgradeneeded=()=>{const d=q.result;if(!d.objectStoreNames.contains('projects'))d.createObjectStore('projects',{keyPath:'name'});};
   q.onsuccess=()=>res(q.result);q.onerror=()=>res(null);});
 if(!db)return;
 if(!db.objectStoreNames.contains('projects')){db.close();return;}
 const existing=new Set(await new Promise(res=>{const g=db.transaction('projects').objectStore('projects').getAllKeys();
   g.onsuccess=()=>res(g.result||[]);g.onerror=()=>res([]);}));
 const tx=db.transaction('projects','readwrite'),store=tx.objectStore('projects');
 let added=0;
 for(const row of rows){
   if(!row||typeof row.name!=='string'||!row.name||existing.has(row.name))continue;
   store.add(row);existing.add(row.name);added++;
 }
 await new Promise((res,reject)=>{tx.oncomplete=res;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);});
 db.close();last=text;
 if(added>0){try{window.dispatchEvent(new CustomEvent('orebit:legacy-migrated',{detail:{added}}));}catch(e){}}
}catch(e){console.warn('GeoSuite legacy project import failed',e);}
 finally{busy=false;}}
 const timer=setInterval(()=>{if(Date.now()>=until){clearInterval(timer);return;}pull();},1000);
 window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});pull();
})();</script>"""

LEGACY_PORTS = {"Assay": 18768, "Resource": 18769}
MIGRATION_FILE = "legacy-storage.json"
_MIGRATION_LOCK = threading.Lock()


def merge_legacy(existing, incoming):
    """Merge a snapshot from an old per-module origin into the current one.

    The rule the owner set: a project saved on the single origin is never
    overwritten by an older module origin, and nothing is ever deleted. Local
    keys are added only when absent; projects are appended only when their
    native IndexedDB name key is unknown. Optional legacy IDs are not keys.
    """
    merged = {"localStorage": dict((existing or {}).get("localStorage") or {})}
    for key, value in (incoming.get("localStorage") or {}).items():
        merged["localStorage"].setdefault(key, value)
    projects = list((existing or {}).get("projects") or [])
    known = {
        p.get("name")
        for p in projects
        if isinstance(p, dict) and isinstance(p.get("name"), str)
    }
    for project in incoming.get("projects") or []:
        if not isinstance(project, dict):
            continue
        name = project.get("name")
        if not isinstance(name, str) or not name:
            continue
        if name not in known:
            known.add(name)
            projects.append(project)
    merged["projects"] = projects
    return merged


def write_migration(base_dir, incoming, limit=8 * 1024 * 1024):
    """Persist a merged snapshot beside the app; return what changed."""
    path = os.path.join(base_dir, MIGRATION_FILE)
    with _MIGRATION_LOCK:
        existing = {}
        if os.path.exists(path):
            try:
                with open(path, "r", encoding="utf-8") as f:
                    existing = json.load(f)
            except Exception:
                existing = {}
        merged = merge_legacy(existing, incoming)
        text = json.dumps(merged, separators=(",", ":"))
        if len(text.encode("utf-8")) > limit:
            raise ValueError("legacy storage snapshot too large")
        fd, tmp = tempfile.mkstemp(
            dir=base_dir, prefix=MIGRATION_FILE + ".", suffix=".tmp"
        )
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(text)
            os.replace(tmp, path)
        finally:
            if os.path.exists(tmp):
                os.unlink(tmp)
        return {
            "ok": True,
            "keys": len(merged.get("localStorage") or {}),
            "projects": len(merged.get("projects") or []),
            "added": len(merged.get("projects") or [])
            - len(existing.get("projects") or []),
        }


def legacy_migration_page(target_port):
    """Page served on an old module origin so it can hand its storage over."""
    return """<!doctype html><meta charset="utf-8"><title>GeoSuite migration</title>
<body style="font:15px system-ui;padding:32px">
<p>Moving projects saved by an older GeoSuite window into the single app…</p>
<pre id="out" style="white-space:pre-wrap"></pre>
<script>
(async () => {
  const out = document.getElementById('out');
  const localStorageData = {};
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf('orebit') === 0) localStorageData[k] = localStorage.getItem(k);
  }
  const projects = [];
  await new Promise(resolve => {
    const req = indexedDB.open('orebit-projects');
    req.onerror = () => resolve();
    req.onsuccess = () => {
      const db = req.result;
      if (!db.objectStoreNames.length) return resolve();
      const tx = db.transaction(db.objectStoreNames[0], 'readonly');
      const all = tx.objectStore(db.objectStoreNames[0]).getAll();
      all.onerror = () => resolve();
      all.onsuccess = () => { projects.push(...(all.result || [])); resolve(); };
    };
    req.onupgradeneeded = () => resolve();
  });
  try {
    const snapshot = JSON.stringify({localStorage: localStorageData, projects});
    if (window.parent !== window) {
      window.parent.postMessage({type:'orebit-legacy-snapshot',body:snapshot}, 'http://127.0.0.1:__TARGET_PORT__');
      return;
    }
    const res = await fetch('http://127.0.0.1:__TARGET_PORT__/__migrate', {
      method: 'POST', headers: {'Content-Type': 'application/json'},
      body: snapshot
    });
    const body = await res.json();
    out.textContent = body.ok
      ? 'Done. ' + body.projects + ' projects, ' + body.keys + ' settings kept. Nothing was deleted.'
      : 'Migration refused: ' + (body.error || 'unknown error') + '. No saved projects were deleted. Close old GeoSuite windows and reopen Orebit GeoSuite, or export your project (.orebit or CSV) from the old app and import it manually.';
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({type: 'orebit-legacy-migration', ok: !!body.ok, error: body.error || null, projects: body.projects || 0}, 'http://127.0.0.1:__TARGET_PORT__');
      }
    } catch (e) {}
  } catch (e) {
    out.textContent = 'Migration failed: ' + e.message + '. No saved projects were deleted. Close old GeoSuite windows and reopen Orebit GeoSuite, or export your project (.orebit or CSV) from the old app and import it manually.';
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({type: 'orebit-legacy-migration', ok: false, error: e.message}, 'http://127.0.0.1:__TARGET_PORT__');
      }
    } catch (err) {}
  }
})();
</script>""".replace("__TARGET_PORT__", str(target_port))


def legacy_handler(target_port, html=None):
    """Serve only the migration page, from an old per-module origin."""
    page = (html if html is not None else legacy_migration_page(target_port)).encode(
        "utf-8"
    )

    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, format, *args):
            pass

        def do_GET(self):
            if self.path.split("?", 1)[0] in ("", "/", "/index.html", "/migrate"):
                self.send_response(200)
                self.send_header("Content-Type", "text/html; charset=utf-8")
                self.send_header("Content-Length", str(len(page)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(page)
                return
            self.send_error(404)

    return Handler


def start_legacy_migration(target_port, ports=None, base=LEGACY_PORTS):
    """Bind the old per-module origins so their storage can be handed over.

    A port already in use belongs to another running app; it is skipped, never
    stolen. Returns the servers that started (callers shut them down after the
    migration window).
    """
    started = []
    for name, port in (ports if ports is not None else base).items():
        try:
            server = _ExclusiveServer(("127.0.0.1", port), legacy_handler(target_port))
        except OSError:
            continue
        threading.Thread(target=server.serve_forever, daemon=True).start()
        started.append((name, server))
    return started


LEGACY_WINDOW_SECONDS = 180


def close_legacy_after_window(servers):
    """Retire only the old-origin listeners opened by this launch."""
    time.sleep(LEGACY_WINDOW_SECONDS)
    for _, old in servers:
        old.shutdown()
        old.server_close()


def _single_origin(base_dir):
    """True when this bundle carries the other module pages beside index.html."""
    return all(
        os.path.exists(os.path.join(base_dir, name))
        for name in ("Core.html", "Assay.html", "Resource.html")
    )


def make_handler(base_dir, legacy_ports=None, occupied_ports=None, mcp_controller=None):
    """Serve the bundled pages, marking every HTML response as desktop."""

    root = os.path.realpath(base_dir)
    # A single-origin bundle serves all three modules from one origin, so module
    # handoff and the Quick run use the same in-window path as the web build.
    single = _single_origin(base_dir)
    extra_ports = (legacy_ports or {}).values()
    legacy_origins = {
        f"http://127.0.0.1:{port}"
        for port in list(LEGACY_PORTS.values()) + list(extra_ports)
    }
    migration_until = time.monotonic() + LEGACY_WINDOW_SECONDS
    mcp = mcp_controller if mcp_controller is not None else MCPController()

    class Handler(SimpleHTTPRequestHandler):
        _mcp = mcp
        _recovery = {
            "legacy_ports": dict(legacy_ports or {}),
            "occupied": list(occupied_ports or []),
        }

        def __init__(self, *args, **kwargs):
            super().__init__(*args, directory=base_dir, **kwargs)

        def log_message(self, format, *args):
            pass

        def do_GET(self):
            requested = urllib.parse.unquote(
                self.path.split("?", 1)[0].split("#", 1)[0]
            )
            if "\x00" in requested or "\\" in requested or ".." in requested.split("/"):
                self.send_error(404)
                return
            if requested in ("", "/"):
                requested = "/index.html"
            resolved = os.path.realpath(self.translate_path(requested))
            if resolved != root and not resolved.startswith(root + os.sep):
                self.send_error(404)
                return
            if requested.endswith(".html"):
                if resolved.startswith(root + os.sep) and os.path.isfile(resolved):
                    rec_state = getattr(type(self), "_recovery", None) or {}
                    legacy_map = rec_state.get("legacy_ports") or {}
                    occupied = rec_state.get("occupied") or []
                    recovery = None
                    if legacy_map or occupied:
                        recovery = {
                            "legacyUrls": [
                                {"module": name, "url": f"http://127.0.0.1:{p}/migrate"}
                                for name, p in legacy_map.items()
                            ],
                            "occupied": list(occupied),
                        }
                    with open(resolved, "rb") as f:
                        html = inject_runtime(
                            f.read(),
                            single,
                            recovery,
                            mcp_bridge={"bridgeId": mcp.bridge_secret},
                        )
                    self.send_response(200)
                    self.send_header("Content-Type", "text/html; charset=utf-8")
                    self.send_header("Content-Length", str(len(html)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(html)
                    return
                self.send_error(404)
                return
            if requested == "/" + MIGRATION_FILE:
                if os.path.isfile(resolved):
                    with open(resolved, "rb") as f:
                        data = f.read()
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json; charset=utf-8")
                    self.send_header("Content-Length", str(len(data)))
                    self.send_header("Cache-Control", "no-store")
                    self.end_headers()
                    self.wfile.write(data)
                    return
                self.send_error(404)
                return
            return super().do_GET()

        def _mcp_bridge_allowed(self):
            expected_host = f"127.0.0.1:{self.server.server_port}"
            hosts = self.headers.get_all("Host") or []
            if len(hosts) != 1 or hosts[0].strip() != expected_host:
                return False
            sfs = self.headers.get("Sec-Fetch-Site")
            if sfs is not None and sfs.strip().lower() not in (
                "",
                "same-origin",
                "none",
            ):
                return False
            origin = self.headers.get("Origin")
            if origin is not None and origin != f"http://{expected_host}":
                return False
            secrets_hdr = self.headers.get_all("X-Orebit-Bridge") or []
            if len(secrets_hdr) != 1:
                return False
            return hmac.compare_digest(secrets_hdr[0], mcp.bridge_secret)

        def _send_bridge_json(self, status, payload):
            body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
            try:
                self.send_response(status)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("X-Content-Type-Options", "nosniff")
                self.end_headers()
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def _handle_mcp_bridge_post(self, path):
            if not self._mcp_bridge_allowed():
                self._send_bridge_json(403, {"ok": False, "error": "Forbidden"})
                return
            try:
                if self.headers.get("Transfer-Encoding"):
                    raise ValueError("unsupported transfer encoding")
                if self.headers.get_content_type() != "application/json":
                    raise ValueError("requires application/json")
                length = int(self.headers.get("Content-Length") or 0)
                limit = {
                    "/__mcp/bridge/reply": 8 * 1024 * 1024,
                    # base64 of the save limit plus names
                    "/__mcp/save-content": MCP_DISK_SAVE_MAX_BYTES * 4 // 3 + 65536,
                }.get(path, _MCP_BRIDGE_MAX_BODY)
                if length <= 0:
                    raise ValueError("invalid payload size")
                if length > limit:
                    self._send_bridge_json(
                        413, {"ok": False, "error": "Payload Too Large"}
                    )
                    return
                raw = self.rfile.read(length)
                if len(raw) != length:
                    raise ValueError("incomplete payload")
                payload = json.loads(
                    raw.decode("utf-8"), parse_constant=_reject_json_constant
                )
                if not isinstance(payload, dict):
                    raise ValueError("payload must be an object")
            except (UnicodeDecodeError, ValueError, TypeError):
                self._send_bridge_json(400, {"ok": False, "error": "Bad Request"})
                return

            if path == "/__mcp/control":
                action = payload.get("action")
                if action == "status":
                    self._send_bridge_json(200, mcp.status(include_token=True))
                elif action == "enable":
                    self._send_bridge_json(200, mcp.enable())
                elif action == "disable":
                    self._send_bridge_json(200, mcp.disable())
                elif action == "rotate":
                    self._send_bridge_json(200, mcp.rotate_token())
                else:
                    self._send_bridge_json(
                        400, {"ok": False, "error": "Unknown action"}
                    )
                return

            if path == "/__mcp/bridge/poll":
                client_id = payload.get("clientId")
                if not isinstance(client_id, str) or not client_id.strip():
                    self._send_bridge_json(
                        400, {"ok": False, "error": "Invalid clientId"}
                    )
                    return
                self._send_bridge_json(200, mcp.poll_bridge(client_id.strip()))
                return

            if path == "/__mcp/bridge/reply":
                job_id = payload.get("id")
                if not isinstance(job_id, str) or not job_id:
                    self._send_bridge_json(
                        400, {"ok": False, "error": "Invalid job id"}
                    )
                    return
                ok_flag = bool(payload.get("ok"))
                mcp.reply_bridge(
                    job_id,
                    ok_flag,
                    result=payload.get("result"),
                    error=payload.get("error"),
                )
                self._send_bridge_json(200, {"ok": True})
                return

            if path == "/__mcp/import-batch":
                stage_id = payload.get("stageId")
                batch = mcp.take_staged_import(stage_id)
                if not batch:
                    self._send_bridge_json(
                        404, {"ok": False, "error": "Import batch expired or not found"}
                    )
                    return
                self._send_bridge_json(
                    200,
                    {
                        "ok": True,
                        "folder": batch["folder"],
                        "files": batch["files"],
                    },
                )
                return

            if path == "/__mcp/save-content":
                raw_files = payload.get("files")
                if not isinstance(raw_files, list) or not (1 <= len(raw_files) <= 16):
                    self._send_bridge_json(400, {"ok": False, "error": "Bad Request"})
                    return
                files = []
                total_bytes = 0
                for f in raw_files:
                    if (
                        not isinstance(f, dict)
                        or not isinstance(f.get("name"), str)
                        or not isinstance(f.get("data"), str)
                    ):
                        files = []
                        break
                    try:
                        decoded = base64.b64decode(f["data"], validate=True)
                    except (TypeError, ValueError):
                        files = []
                        break
                    if not decoded:
                        files = []
                        break
                    total_bytes += len(decoded)
                    if total_bytes > MCP_DISK_SAVE_MAX_BYTES:
                        self._send_bridge_json(
                            413, {"ok": False, "error": "Payload Too Large"}
                        )
                        return
                    files.append((f["name"], decoded))
                if not files:
                    self._send_bridge_json(400, {"ok": False, "error": "Bad Request"})
                elif not mcp.stage_save(payload.get("saveId"), files):
                    self._send_bridge_json(
                        404, {"ok": False, "error": "Save request expired or not found"}
                    )
                else:
                    self._send_bridge_json(200, {"ok": True})
                return

            if path == "/__mcp/bridge/unregister":
                client_id = payload.get("clientId")
                if isinstance(client_id, str) and client_id.strip():
                    mcp.unregister_bridge(client_id.strip())
                self._send_bridge_json(200, {"ok": True})
                return

            self._send_bridge_json(404, {"ok": False, "error": "Not Found"})

        def _migration_origin_allowed(self):
            if self.headers.get("Sec-Fetch-Site") == "cross-site":
                return False
            origin = self.headers.get("Origin")
            return (
                origin is None
                or origin in legacy_origins
                or origin == f"http://127.0.0.1:{self.server.server_port}"
            )

        def _migration_headers(self):
            origin = self.headers.get("Origin")
            if origin and self._migration_origin_allowed():
                # Send the allowlisted value, never the request header itself.
                own = f"http://127.0.0.1:{self.server.server_port}"
                self.send_header(
                    "Access-Control-Allow-Origin",
                    next((o for o in legacy_origins if o == origin), own),
                )
                self.send_header("Vary", "Origin")
            self.send_header("Cache-Control", "no-store")

        def do_OPTIONS(self):
            path = self.path.split("?", 1)[0]
            if path.startswith("/__mcp/"):
                self._send_bridge_json(403, {"ok": False, "error": "Forbidden"})
                return
            if path != "/__migrate":
                self.send_error(404)
                return
            if (
                self.headers.get("Origin") is None
                or not self._migration_origin_allowed()
                or self.headers.get("Access-Control-Request-Method") != "POST"
                or self.headers.get("Access-Control-Request-Headers", "").lower()
                != "content-type"
            ):
                self.send_error(403)
                return
            if time.monotonic() >= migration_until:
                self.send_error(410)
                return
            self.send_response(204)
            self._migration_headers()
            self.send_header("Access-Control-Allow-Methods", "POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Content-Length", "0")
            self.end_headers()

        def do_POST(self):
            path = self.path.split("?", 1)[0]
            if path.startswith("/__mcp/"):
                self._handle_mcp_bridge_post(path)
                return
            if path != "/__migrate":
                self.send_error(404)
                return
            if not self._migration_origin_allowed():
                self.send_error(403)
                return
            if time.monotonic() >= migration_until:
                self.send_error(410)
                return
            try:
                if self.headers.get("Transfer-Encoding"):
                    raise ValueError("unsupported transfer encoding")
                if self.headers.get_content_type() != "application/json":
                    raise ValueError("snapshot requires application/json")
                length = int(self.headers.get("Content-Length") or 0)
                if length <= 0 or length > 8 * 1024 * 1024:
                    raise ValueError("empty or oversized snapshot")
                raw = self.rfile.read(length)
                if len(raw) != length:
                    raise ValueError("incomplete snapshot body")
                payload = json.loads(raw.decode("utf-8"))
                if not isinstance(payload, dict):
                    raise ValueError("snapshot must be an object")
                if set(payload.keys()) - {"localStorage", "projects"}:
                    raise ValueError("unexpected snapshot fields")
                projects = payload.get("projects", [])
                if not isinstance(projects, list) or any(
                    not isinstance(p, dict)
                    or not isinstance(p.get("name"), str)
                    or not p.get("name").strip()
                    for p in projects
                ):
                    raise ValueError("projects must be a list of named objects")
                settings = payload.get("localStorage", {})
                if not isinstance(settings, dict) or any(
                    not isinstance(key, str)
                    or not key.startswith("orebit")
                    or not isinstance(value, str)
                    for key, value in settings.items()
                ):
                    raise ValueError("invalid legacy settings")
                result = write_migration(base_dir, payload)
                body = json.dumps(result).encode("utf-8")
                status = 200
            except Exception as exc:  # a refused migration must not kill the app
                body = json.dumps({"ok": False, "error": str(exc)}).encode("utf-8")
                status = 400
            self.send_response(status)
            self._migration_headers()
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

    return Handler


def _module_from_html(html):
    """Which module page is this? A single-artifact launcher has no stage yet."""
    match = re.search(
        r'<meta name="product-stage" content="(Core|Assay|Resource)"', html
    )
    return match.group(1) if match else "Core"


_PITOPT_HANDOFF_VERSION = 1
_PITOPT_HANDOFF_TTL_S = 30 * 60
_PITOPT_MAX_UPLOAD = 4 * 2**30
_PITOPT_TOKEN_RE = re.compile(r"^[0-9a-f]{32}\.(csv|json|claiming)$")


def _pitopt_handoff_root():
    return os.path.join(os.path.expanduser("~"), "PitOpt")


def _find_pitopt_executable():
    """Return a trusted OS-installed PitOpt executable path, or None. Rejects symlinks."""
    candidates = []
    if sys.platform == "darwin":
        candidates.extend(
            [
                "/Applications/PitOpt.app/Contents/MacOS/PitOpt",
                os.path.join(
                    os.path.expanduser("~"),
                    "Applications",
                    "PitOpt.app",
                    "Contents",
                    "MacOS",
                    "PitOpt",
                ),
            ]
        )
    elif sys.platform == "win32":
        for env_key, rel in (
            ("LOCALAPPDATA", os.path.join("Programs", "PitOpt", "PitOpt.exe")),
            ("ProgramFiles", os.path.join("PitOpt", "PitOpt.exe")),
            ("ProgramFiles(x86)", os.path.join("PitOpt", "PitOpt.exe")),
        ):
            base = os.environ.get(env_key)
            if base and os.path.isabs(base):
                candidates.append(os.path.join(base, rel))
    for path in candidates:
        try:
            if os.path.islink(path):
                continue
            app_dir = path
            symlink_ancestor = False
            for _ in range(4):
                parent = os.path.dirname(app_dir)
                if parent in ("", app_dir, "/"):
                    break
                if os.path.basename(parent) in (
                    "PitOpt.app",
                    "PitOpt",
                ) and os.path.islink(parent):
                    symlink_ancestor = True
                    break
                app_dir = parent
            if symlink_ancestor:
                continue
            st = os.lstat(path)
            if not stat.S_ISREG(st.st_mode):
                continue
            if sys.platform == "win32" or os.access(path, os.X_OK):
                return path
        except OSError:
            continue
    return None


def _purge_expired_pitopt_handoffs(hdir, now=None):
    """Remove expired managed 32-hex transfer files without touching capability.json or symlinks."""
    ts = time.time() if now is None else float(now)
    try:
        entries = list(os.scandir(hdir))
    except OSError:
        return
    for entry in entries:
        if entry.name == "capability.json" or not _PITOPT_TOKEN_RE.match(entry.name):
            continue
        try:
            if entry.is_symlink():
                continue
            st = entry.stat(follow_symlinks=False)
            if stat.S_ISREG(st.st_mode) and (ts - st.st_mtime) > _PITOPT_HANDOFF_TTL_S:
                os.unlink(entry.path)
        except OSError:
            continue


def _launch_pitopt(exe, csv_path):
    """Launch installed PitOpt with separate argv (never shell=True)."""
    subprocess.Popen(
        [exe, "--geosuite-import", str(csv_path)],
        shell=False,
        close_fds=True,
        start_new_session=(os.name == "posix"),
    )


def _handoff_dir():
    base = os.environ.get("APPDATA") if sys.platform == "win32" else None
    if not base:
        base = os.environ.get("XDG_CONFIG_HOME") or os.path.join(
            os.path.expanduser("~"), ".config"
        )
    path = os.path.join(base, "Orebit", "handoff")
    os.makedirs(path, exist_ok=True)
    return path


def _bind_server(handler, module):
    """Bind the stable origin first; use an OS-assigned port only if occupied."""
    try:
        server = _ExclusiveServer(("127.0.0.1", MODULE_PORTS[module]), handler)
        server._orebit_occupied_port = None
        return server
    except OSError as exc:
        if exc.errno not in (errno.EADDRINUSE, errno.EACCES):
            raise
        print(
            f"Port {MODULE_PORTS[module]} unavailable; saved browser projects "
            "will be hidden during this session. Close the other process "
            "and reopen GeoSuite to recover the normal origin.",
            file=sys.stderr,
        )
        server = _ExclusiveServer(("127.0.0.1", 0), handler)
        server._orebit_occupied_port = MODULE_PORTS[module]
        return server


def _collect_recovery_state(module, server, legacy):
    """Build recovery metadata for occupied primary/legacy ports and started listeners."""
    occupied = []
    if getattr(server, "_orebit_occupied_port", None):
        occupied.append(
            {
                "module": module,
                "port": server._orebit_occupied_port,
                "role": "primary",
            }
        )
    started_names = {name for name, _ in legacy}
    legacy_ports = {name: srv.server_port for name, srv in legacy}
    if legacy_ports or legacy is not None:
        for name, legacy_port in LEGACY_PORTS.items():
            if name not in started_names:
                occupied.append({"module": name, "port": legacy_port, "role": "legacy"})
    return {"legacy_ports": legacy_ports, "occupied": occupied}


def check_webview2():
    """Check if WebView2 Runtime is installed on Windows.

    Checks multiple reliable registry paths AND the install directory
    (some users have the runtime but missing/limited registry perms).
    """
    if sys.platform != "win32":
        return True

    # Method 1: HKLM EdgeUpdate Clients (32-bit, admin-installed runtime)
    try:
        import winreg

        key = winreg.OpenKey(
            winreg.HKEY_LOCAL_MACHINE,
            r"SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BEB-235B8DB523D0}",
        )
        winreg.CloseKey(key)
        return True
    except Exception:
        pass

    # Method 2: HKCU EdgeUpdate Clients (per-user install)
    try:
        import winreg

        key = winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BEB-235B8DB523D0}",
        )
        winreg.CloseKey(key)
        return True
    except Exception:
        pass

    # Method 3: Install directory check (most reliable — works even with
    # broken/missing registry entries, e.g. corporate policies)
    import os as _os

    candidates = [
        _os.path.expandvars(r"%ProgramFiles(x86)%\Microsoft\EdgeWebView\Application"),
        _os.path.expandvars(r"%ProgramFiles%\Microsoft\EdgeWebView\Application"),
        _os.path.expandvars(r"%LocalAppData%\Microsoft\EdgeWebView\Application"),
    ]
    for path in candidates:
        try:
            if _os.path.isdir(path):
                # Look for an exe in any version subdirectory
                for entry in _os.listdir(path):
                    full = _os.path.join(path, entry, "msedgewebview2.exe")
                    if _os.path.isfile(full):
                        return True
        except Exception:
            continue

    return False


def install_webview2_with_ui():
    """Install the WebView2 Runtime with a visible Tk progress popup.

    Resolution order for the bootstrapper (smaller is better — fully offline):
      1. Bundled: <base_dir>/MicrosoftEdgeWebview2Setup.exe  (shipped in ZIP)
      2. System PATH: MicrosoftEdgeWebview2Setup.exe
      3. Download:    https://go.microsoft.com/fwlink/p/?LinkId=2124703

    Returns True on success (runtime now present), False on failure. The popup
    gives the user feedback during the one-time ~100MB install so the app
    never looks frozen, and reports a clear success/failed outcome. Network +
    install run on a worker thread; the Tk mainloop keeps the window painting.

    If the install FAILS and the bundled bootstrapper was used, the popup
    surfaces a clear "download manually" CTA so the user always knows
    the next step. The caller (main) does NOT fall back to webbrowser.open()
    anymore; it fails loud and lets the user act instead.
    """
    import urllib.request
    import tempfile
    import subprocess
    import os as _os

    bootstrapper_url = "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
    bundled_new = _os.path.join(get_base_dir(), "install-webview2-runtime.exe")
    bundled_legacy = _os.path.join(get_base_dir(), "MicrosoftEdgeWebview2Setup.exe")

    def resolve_bootstrapper():
        """Return (path, source_label) where path is where the bootstrapper
        can be read from and source_label describes where it came from
        (for the install UI)."""
        # 1. Bundled inside the EXE/PYZ (best — fully offline, no network).
        #    Preferred name: install-webview2-runtime.exe (user-friendly).
        #    Legacy: MicrosoftEdgeWebview2Setup.exe (kept for back-compat with
        #    ZIPs built before the rename).
        if _os.path.exists(bundled_new):
            return bundled_new, "bundled"
        if _os.path.exists(bundled_legacy):
            return bundled_legacy, "bundled-legacy"
        # 2. On PATH (admin pre-installed the bootstrapper somewhere).
        from shutil import which

        w = which("MicrosoftEdgeWebview2Setup.exe") or which(
            "install-webview2-runtime.exe"
        )
        if w:
            return w, "system"
        # 3. Download from Microsoft's evergreen URL.
        tmp = _os.path.join(tempfile.gettempdir(), "WebView2Setup.exe")
        try:
            urllib.request.urlretrieve(bootstrapper_url, tmp)
            return tmp, "downloaded"
        except Exception as e:
            return None, f"download-failed: {e}"

    # State shared between worker thread and the Tk UI.
    state = {"phase": "prepare", "done": False, "ok": False, "err": "", "src": ""}

    try:
        win = tk.Tk()
    except Exception as e:
        # No display / Tk unavailable — silent install path. If anything goes
        # wrong here we propagate the error so the caller can show a clear
        # message instead of silently falling back to a browser.
        print(
            f"WebView2 UI unavailable ({e}); silent install fallback.",
            file=sys.stderr,
        )
        path, src = resolve_bootstrapper()
        if path is None:
            print(f"WebView2 bootstrapper not available: {src}", file=sys.stderr)
            return False
        try:
            subprocess.run([path, "/silent", "/install"], check=True, timeout=180)
            if src == "downloaded":
                try:
                    _os.unlink(path)
                except Exception:
                    pass
            return bool(check_webview2())
        except Exception as e2:
            print(f"WebView2 silent install failed: {e2}", file=sys.stderr)
            return False

    win.title("Orebit GeoSuite — Setup")
    win.geometry("440x180")
    win.resizable(False, False)
    win.configure(bg="#0f172a")
    try:
        win.attributes("-topmost", True)
    except Exception:
        pass

    # Center on screen.
    win.update_idletasks()
    sw, sh = win.winfo_screenwidth(), win.winfo_screenheight()
    win.geometry(f"440x180+{(sw - 440) // 2}+{(sh - 180) // 2}")

    tk.Label(
        win,
        text="Menyiapkan Orebit GeoSuite",
        font=("Segoe UI", 13, "bold"),
        fg="#f1f5f9",
        bg="#0f172a",
    ).pack(pady=(24, 4))

    status_var = tk.StringVar(value="Mempersiapkan installer WebView2…")
    tk.Label(
        win,
        textvariable=status_var,
        font=("Segoe UI", 9),
        fg="#94a3b8",
        bg="#0f172a",
        wraplength=400,
    ).pack(pady=(0, 12))

    # Indeterminate progress via ttk if available, else an animated text bar.
    bar_var = tk.StringVar(value="")
    try:
        from tkinter import ttk

        pb = ttk.Progressbar(win, mode="indeterminate", length=380)
        pb.pack(pady=4)
        pb.start(12)
        _use_ttk = True
    except Exception:
        _use_ttk = False
        tk.Label(
            win, textvariable=bar_var, font=("Consolas", 11), fg="#14b8a6", bg="#0f172a"
        ).pack(pady=4)

    tk.Label(
        win,
        text="Hanya sekali saat pertama membuka aplikasi.",
        font=("Segoe UI", 8),
        fg="#64748b",
        bg="#0f172a",
    ).pack(side="bottom", pady=(0, 12))

    def worker():
        try:
            path, src = resolve_bootstrapper()
            if path is None:
                # No bootstrapper anywhere. Surface the download URL so the
                # user has an obvious next step.
                state["err"] = (
                    "Installer WebView2 tidak tersedia.\n"
                    f"Otomatis gagal: {src}\n\n"
                    "Solusi: download manual di\n"
                    "https://developer.microsoft.com/en-us/microsoft-edge/webview2/\n"
                    "Pilih 'Evergreen Standalone Installer' (MicrosoftEdgeWebview2Setup.exe).\n"
                    "Letakkan di folder yang sama dengan Orebit-*.exe, lalu jalankan ulang."
                )
                state["ok"] = False
                return
            state["src"] = src
            if src == "downloaded":
                state["phase"] = "download"
                # status_var.set is called from the main thread via the poll loop
                # after `state["phase"]` flips; just bump the phase here.
            state["phase"] = "install"
            subprocess.run([path, "/silent", "/install"], check=True, timeout=180)
            if src == "downloaded":
                try:
                    _os.unlink(path)
                except Exception:
                    pass
            state["ok"] = check_webview2()
        except Exception as e:
            state["err"] = str(e)
            state["ok"] = False
        finally:
            state["done"] = True

    threading.Thread(target=worker, daemon=True).start()

    tick = {"n": 0}

    def poll():
        tick["n"] += 1
        if not _use_ttk:
            frames = [
                "[=     ]",
                "[==    ]",
                "[===   ]",
                "[ ===  ]",
                "[  === ]",
                "[   ===]",
                "[    ==]",
                "[     =]",
            ]
            bar_var.set(frames[tick["n"] % len(frames)])
        if state["phase"] == "download":
            status_var.set("Mengunduh WebView2 Runtime (~1.6 MB bootstrapper)…")
        elif state["phase"] == "install":
            if state["src"] == "bundled":
                status_var.set("Memasang WebView2 dari installer offline (~100 MB)…")
            else:
                status_var.set("Memasang WebView2 Runtime… mohon tunggu.")
        if state["done"]:
            if state["ok"]:
                status_var.set("✓ WebView2 berhasil dipasang. Membuka aplikasi…")
                if _use_ttk:
                    try:
                        pb.stop()
                        pb.configure(mode="determinate", value=100)
                    except Exception:
                        pass
                win.after(1100, win.destroy)
            else:
                # FAIL — show clear next-step UI instead of silently opening
                # the app in a browser.
                if _use_ttk:
                    try:
                        pb.stop()
                    except Exception:
                        pass
                for w in win.winfo_children():
                    try:
                        w.destroy()
                    except Exception:
                        pass
                win.geometry("540x360")
                tk.Label(
                    win,
                    text="WebView2 gagal dipasang",
                    font=("Segoe UI", 14, "bold"),
                    fg="#fca5a5",
                    bg="#0f172a",
                ).pack(pady=(24, 8))
                tk.Label(
                    win,
                    text=state["err"] or "Error tidak diketahui.",
                    font=("Segoe UI", 9),
                    fg="#f1f5f9",
                    bg="#0f172a",
                    wraplength=500,
                    justify="left",
                ).pack(padx=20, pady=8)
                tk.Label(
                    win,
                    text="Setelah install WebView2 berhasil, jalankan ulang Orebit-*.exe.",
                    font=("Segoe UI", 9, "italic"),
                    fg="#94a3b8",
                    bg="#0f172a",
                    wraplength=500,
                ).pack(padx=20, pady=(4, 12))
                tk.Button(
                    win,
                    text="Tutup",
                    font=("Segoe UI", 10, "bold"),
                    command=win.destroy,
                    bg="#1e293b",
                    fg="#f1f5f9",
                    activebackground="#334155",
                    activeforeground="#f1f5f9",
                    padx=20,
                    pady=6,
                ).pack(pady=(8, 16))
                # Don't auto-close — user must read the error.
            return
        win.after(120, poll)

    win.after(120, poll)
    try:
        win.mainloop()
    except Exception:
        pass

    return bool(state["ok"])


def main():
    html_path = get_html_path()

    if not os.path.exists(html_path):
        root = tk.Tk()
        root.withdraw()
        messagebox.showerror("Orebit GeoSuite", f"ERROR: {html_path}\nnot found")
        root.destroy()
        sys.exit(1)

    # No licence gate (removed 2026-09-25): GeoSuite is GPL-3.0 open source and
    # every module is free, web and Desktop -- owner decision O2 in
    # docs/PLAN-opensource-dan-excellence.md.

    # Read HTML content for title extraction
    with open(html_path, "r", encoding="utf-8") as f:
        html_content = f.read()

    app_title = extract_title(html_content)

    # Start local HTTP server FIRST (avoids WebView2 2MB NavigateToString limit).
    # The server must be up BEFORE any fallback path so that EVERY way of opening
    # the app goes through http://127.0.0.1, never file://: that is where the
    # page gets window.__OREBIT_RT__ (desktop mode) and its default profile.
    base_dir = get_base_dir()
    module = _module_from_html(html_content)

    Handler = make_handler(base_dir)
    server = _bind_server(Handler, module)
    port = server.server_port
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()

    # SHELL-1: a single-origin bundle also carries the other module pages. For a
    # short window after launch the old per-module origins are opened so their
    # saved projects can be handed over; a port in use is skipped, and the
    # servers stop on their own so the window is not left listening.
    legacy = []
    if _single_origin(base_dir):
        legacy = start_legacy_migration(port)
        if legacy:
            threading.Thread(
                target=close_legacy_after_window, args=(legacy,), daemon=True
            ).start()
        Handler._recovery = _collect_recovery_state(module, server, legacy)
    elif getattr(server, "_orebit_occupied_port", None):
        Handler._recovery = {
            "legacy_ports": {},
            "occupied": [
                {
                    "module": module,
                    "port": server._orebit_occupied_port,
                    "role": "primary",
                }
            ],
        }

    start_page = (
        "GeoSuite.html"
        if os.path.isfile(os.path.join(base_dir, "GeoSuite.html"))
        else "index.html"
    )
    url = f"http://127.0.0.1:{port}/{start_page}"

    # WebView2 on Windows — auto-install if missing so the native window works.
    # WebView2 on Windows — auto-install if missing so the native window works.
    # We DO NOT silently fall back to webbrowser.open() right away.
    #
    # But: a hard exit on WebView2 install failure is also a dead end for
    # users on locked-down corporate machines where the bootstrapper
    # silently reports "success" but the runtime is incomplete. So we try
    # pywebview first; if every native backend fails, we fall back to the
    # SYSTEM DEFAULT BROWSER (the URL is still http://127.0.0.1:PORT, served
    # by our local server, so the page still runs in desktop mode).
    webview2_installed = True
    if sys.platform == "win32" and not check_webview2():
        print("WebView2 Runtime not found. Auto-installing...", file=sys.stderr)
        installed_ok = install_webview2_with_ui()
        if installed_ok and check_webview2():
            print("WebView2 installed successfully.", file=sys.stderr)
        else:
            # Don't hard-fail — let the pywebview start attempt below surface
            # the real error. If pywebview also fails, we then fall back to
            # the system browser with a clear notice.
            print(
                "WebView2 install may have failed. Will attempt native window anyway.",
                file=sys.stderr,
            )
            webview2_installed = False

    # Try pywebview first (native window), fall back to system browser
    try:
        import webview

        api = FileAPI(
            module,
            mcp_controller=Handler._mcp,
            single_origin=_single_origin(base_dir),
        )

        gui_options = ["edgechromium", "mshtml", "gtk", "qt"]
        last_err = None
        for gui in gui_options:
            try:
                webview.create_window(
                    title=app_title,
                    url=url,
                    width=WINDOW_SIZE[0],
                    height=WINDOW_SIZE[1],
                    min_size=MIN_SIZE,
                    resizable=True,
                    text_select=True,
                    confirm_close=True,
                    js_api=api,
                )
                # private_mode=False + a fixed storage_path. Without both,
                # pywebview defaults to private_mode=True, which hands the
                # webview a throwaway profile in a randomly-named temp folder
                # — a different one every launch (measured 2026-09-06:
                # Temp\tmp94a4_jky\EBWebView then Temp\tmp3te8dp_4\EBWebView),
                # left behind on disk afterwards.
                #
                # Everything the browser side persists therefore died on close
                # in the Desktop Edition while working fine in the web build:
                # saved projects (IndexedDB), the "last project" key that
                # autoLoadLastProject() reads, the language choice, dismissed
                # banners, Resource's saved variogram/block settings. "Save
                # Project" appeared to work and was gone next launch.
                #
                # Placed under one Orebit folder per user on purpose: it can
                # be pointed at, backed up, or deleted, instead of an
                # unnameable temp directory.
                webview.start(
                    gui=gui,
                    debug=False,
                    private_mode=False,
                    storage_path=_webview_storage_path(),
                )
                Handler._mcp.stop()
                server.shutdown()
                return
            except Exception as _e:
                last_err = _e
                continue

        # Every native backend failed. Fall back to the system default browser.
        # The URL is the local HTTP server we just started, so the desktop
        # marker is still injected — the user gets a working app
        # in their default browser, with a clear one-time notice about why.
        raise ImportError(f"No pywebview backend available (last: {last_err})")

    except Exception as e:
        # Native window failed. Offer the system browser as a fallback so the
        # user always has a way to open the app.
        _open_in_system_browser_with_notice(url, str(e), webview2_installed)
        # Keep the local HTTP server alive while the browser tab is open.
        # User closes the browser tab to release everything.
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
        finally:
            Handler._mcp.stop()
            server.shutdown()


def _open_in_system_browser_with_notice(url, err_msg, webview2_installed):
    """Open the app in the system default browser with a clear notice.

    Used as a fallback when the native pywebview window cannot start (e.g.
    WebView2 install is broken, no display, GPU issue). The URL is the local
    HTTP server (not file://), so the page still runs in desktop mode.
    """
    notice_title = "Orebit GeoSuite — Browser Mode"
    if webview2_installed:
        # WebView2 is supposedly installed but the native window still failed.
        # This is almost always a display/GPU issue.
        notice = (
            "Native window tidak dapat dibuka (kemungkinan masalah display/GPU),\n"
            "jadi aplikasi dibuka di browser default kamu.\n\n"
            "Fitur GeoSuite tetap tersedia. Proyek tersimpan mengikuti profil browser yang digunakan.\n\n"
            f"URL: {url}\n\n"
            "Tutup tab browser untuk keluar."
        )
    else:
        # WebView2 itself failed to install. Browser fallback is the only path.
        notice = (
            "WebView2 Runtime tidak berhasil dipasang otomatis,\n"
            "jadi aplikasi dibuka di browser default kamu.\n\n"
            "Fitur GeoSuite tetap tersedia. Proyek tersimpan mengikuti profil browser yang digunakan.\n\n"
            "Untuk window native di kemudian hari, install manual:\n"
            "  https://developer.microsoft.com/en-us/microsoft-edge/webview2/\n\n"
            f"URL: {url}\n\n"
            "Tutup tab browser untuk keluar."
        )
    print(
        notice_title + "\n" + notice + "\n--- detail ---\n" + err_msg, file=sys.stderr
    )
    try:
        root = tk.Tk()
        root.withdraw()
        messagebox.showinfo(notice_title, notice)
        root.destroy()
    except Exception:
        # No Tk — the stderr message above is the only signal, but the browser
        # still opens. User will figure it out from the URL.
        pass
    try:
        webbrowser.open(url)
    except Exception as _e:
        print(f"Failed to open browser: {_e}", file=sys.stderr)


def _show_webview2_failure_and_exit(message):
    """Show a Tk error dialog and exit. No silent browser fallback."""
    try:
        root = tk.Tk()
        root.withdraw()
        messagebox.showerror("Orebit GeoSuite — Error", message)
        root.destroy()
    except Exception:
        # No Tk either — print to stderr and bail.
        print("FATAL:", message, file=sys.stderr)
    sys.exit(1)


if __name__ == "__main__":
    main()
