#!/usr/bin/env python3
"""Cross-platform (Windows + macOS + Linux) local CI gate for public GeoSuite repo.

Mirrors .github/workflows/ci.yml locally so development never depends on GitHub Actions minutes.

Usage:
  python3 scripts/local_ci.py [--fast|--full]
  py -3   scripts/local_ci.py [--fast|--full]
"""

from __future__ import annotations

import argparse
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path


def run_step(label: str, cmd: list[str], cwd: Path) -> None:
    t0 = time.monotonic()
    print(f"==> [{label}] ", end="", flush=True)
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "utf-8"
    env["PYTHONUTF8"] = "1"
    res = subprocess.run(
        cmd,
        cwd=cwd,
        env=env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
    )
    dt = int(time.monotonic() - t0)
    if res.returncode == 0:
        print(f"PASS ({dt}s)", flush=True)
        return
    print(f"FAIL (rc={res.returncode})", flush=True)
    lines = ((res.stdout or "") + "\n" + (res.stderr or "")).strip().splitlines()
    for line in lines[-60:]:
        print(line, file=sys.stderr)
    sys.exit(res.returncode)


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Portable local CI gate for GeoSuite")
    ap.add_argument("--fast", action="store_const", const="fast", dest="mode")
    ap.add_argument("--full", action="store_const", const="full", dest="mode")
    ap.set_defaults(mode="fast")
    args = ap.parse_args(argv)

    root = Path(__file__).resolve().parents[1]
    py = sys.executable
    npm_bin = (
        shutil.which("npm.cmd" if sys.platform.startswith("win") else "npm") or "npm"
    )
    started = time.monotonic()

    run_step("build", [npm_bin, "run", "build"], root)
    run_step("node-tests", [npm_bin, "test"], root)
    if (root / "tests" / "known-answer" / "csv-parser-characterization.py").is_file():
        run_step(
            "csv-parser-characterization",
            [py, "tests/known-answer/csv-parser-characterization.py"],
            root,
        )

    if args.mode == "full":
        servers = []
        try:
            for port in (8767, 8768, 8769):
                servers.append(
                    subprocess.Popen(
                        [py, "-m", "http.server", str(port), "-d", "dist"],
                        cwd=root,
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                )
            time.sleep(1.5)
            for label, script in (
                ("pipeline-known-answer", "tests/test_pipeline_known_answer.py"),
                ("lab-conventions", "tests/test_lab_conventions.py"),
                ("estimation-inputs", "tests/test_estimation_inputs.py"),
                ("module-handoff", "tests/test_module_handoff.py"),
                ("vignettes", "tests/test_vignettes.py"),
                ("pwa-install", "tests/test_pwa_install.py"),
            ):
                if (root / script).is_file():
                    run_step(label, [py, script], root)
        finally:
            for proc in servers:
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()

    print(f"local-ci ({args.mode}): ALL PASSED in {int(time.monotonic() - started)}s")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
