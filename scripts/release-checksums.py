#!/usr/bin/env python3
"""Generate and verify deterministic SHA256SUMS.txt files for GeoSuite releases."""

from __future__ import annotations

import argparse
import hashlib
import re
import sys
from pathlib import Path

LINE_RE = re.compile(r"^([0-9a-f]{64})  ([^\s/\\][^/\\]*)$")


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def format_checksums(
    directory: Path,
    required: list[str] | None = None,
    output_name: str = "SHA256SUMS.txt",
) -> str:
    """Return sorted `<sha256>  <filename>` lines for files in `directory`."""
    if not directory.is_dir():
        raise ValueError(f"asset directory not found: {directory}")
    files = sorted(
        (p for p in directory.iterdir() if p.is_file() and p.name != output_name),
        key=lambda p: p.name,
    )
    names = {p.name for p in files}
    missing = sorted(set(required or []) - names)
    if missing:
        raise ValueError("missing required release asset(s): " + ", ".join(missing))
    if not files:
        raise ValueError(f"no release assets found in {directory}")
    lines = [f"{sha256_file(path)}  {path.name}" for path in files]
    return "\n".join(lines) + "\n"


def write_checksums(
    directory: Path, output: Path, required: list[str] | None = None
) -> str:
    content = format_checksums(directory, required=required, output_name=output.name)
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("w", encoding="utf-8", newline="\n") as handle:
        handle.write(content)
    return content


def parse_checksums(text: str) -> list[tuple[str, str]]:
    entries: list[tuple[str, str]] = []
    seen: set[str] = set()
    for lineno, raw in enumerate(text.splitlines(), start=1):
        if not raw.strip():
            raise ValueError(f"blank line in checksums at line {lineno}")
        match = LINE_RE.match(raw)
        if not match:
            raise ValueError(f"malformed checksum line {lineno}: {raw!r}")
        expected_hash, name = match.group(1), match.group(2)
        if name in seen:
            raise ValueError(f"duplicate checksum entry for {name}")
        seen.add(name)
        entries.append((expected_hash, name))
    if not entries:
        raise ValueError("checksum file is empty")
    names = [name for _, name in entries]
    if names != sorted(names):
        raise ValueError(
            "checksum entries are not sorted deterministically by filename"
        )
    return entries


def verify_checksums(checksum_file: Path, directory: Path | None = None) -> list[str]:
    """Return a list of mismatch/error strings; empty list means all hashes match."""
    base = directory if directory is not None else checksum_file.parent
    try:
        entries = parse_checksums(checksum_file.read_text(encoding="utf-8"))
    except (OSError, ValueError) as exc:
        return [str(exc)]
    errors: list[str] = []
    for expected_hash, name in entries:
        target = base / name
        if not target.is_file():
            errors.append(f"MISSING {name}")
            continue
        actual_hash = sha256_file(target)
        if actual_hash != expected_hash:
            errors.append(
                f"MISMATCH {name}: expected {expected_hash}, got {actual_hash}"
            )
    return errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="cmd", required=True)

    gen = sub.add_parser("generate", help="Generate deterministic SHA256SUMS.txt")
    gen.add_argument("directory", type=Path)
    gen.add_argument("--output", type=Path, required=True)
    gen.add_argument("--require", action="append", default=[])

    ver = sub.add_parser("verify", help="Verify files against SHA256SUMS.txt")
    ver.add_argument("checksum_file", type=Path)
    ver.add_argument("--dir", type=Path, default=None)

    args = parser.parse_args(argv)
    if args.cmd == "generate":
        try:
            write_checksums(args.directory, args.output, required=args.require)
        except ValueError as exc:
            print(f"ERROR: {exc}", file=sys.stderr)
            return 1
        print(f"Wrote {args.output}")
        return 0

    errors = verify_checksums(args.checksum_file, args.dir)
    if errors:
        for err in errors:
            print(f"FAIL: {err}", file=sys.stderr)
        return 1
    print(f"OK: {args.checksum_file} verified")
    return 0


if __name__ == "__main__":
    sys.exit(main())
