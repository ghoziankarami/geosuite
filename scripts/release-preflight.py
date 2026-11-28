#!/usr/bin/env python3
"""Refuse a release that cannot be traced to a reviewed, CI-passing exact source.

AUD-05. The release workflow builds from a tag; this gate runs before anything is
attached to the release and answers one question: may this exact artifact be
published? It looks at five facts and nothing else:

  tag           vX.Y.Z assembled by the workflow
  version       package.json version
  source        commit the artifact was built from
  tag commit    commit the tag resolves to
  main          current main commit (ancestry check)
  ci            success | failed | missing, for that source commit
  asset         whether the release already carries this asset name

Exit 0 when every check passes, 1 with the failing codes otherwise. No network
calls, no workflow dispatch: the caller supplies the facts.
"""

import argparse
import json
import re
import subprocess
import sys

SHA = re.compile(r"^[0-9a-f]{40}$")


def evaluate(*, tag, version, source, tag_commit, main, on_main, ci, asset_exists):
    """Stable codes for every reason this release may not be published."""
    errors = []
    if str(tag or "").strip() != "v" + str(version or "").strip():
        errors.append("TAG_VERSION_MISMATCH")
    if not all(SHA.match(str(value or "")) for value in (source, tag_commit, main)):
        errors.append("COMMIT_INVALID")
    if source != tag_commit:
        errors.append("SOURCE_NOT_TAG")
    if not on_main:
        errors.append("TAG_NOT_ON_MAIN")
    if str(ci or "").strip().lower() != "success":
        errors.append("CI_NOT_SUCCESS")
    if asset_exists:
        errors.append("ASSET_IMMUTABLE")
    return errors


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--tag", required=True)
    parser.add_argument("--version", required=True)
    parser.add_argument("--source", required=True)
    parser.add_argument("--tag-commit", required=True)
    parser.add_argument("--main", required=True)
    parser.add_argument("--ci", required=True, choices=["success", "failed", "missing"])
    parser.add_argument("--asset-exists", action="store_true")
    parser.add_argument("--repo", default=".")
    args = parser.parse_args(argv)

    on_main = (
        subprocess.run(
            ["git", "merge-base", "--is-ancestor", args.tag_commit, args.main],
            cwd=args.repo,
            capture_output=True,
        ).returncode
        == 0
    )
    errors = evaluate(
        tag=args.tag,
        version=args.version,
        source=args.source,
        tag_commit=args.tag_commit,
        main=args.main,
        on_main=on_main,
        ci=args.ci,
        asset_exists=args.asset_exists,
    )
    print(
        json.dumps(
            {"release": "PASS" if not errors else "REFUSED", "errors": errors}, indent=2
        )
    )
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
