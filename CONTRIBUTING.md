# Contributing to Orebit GeoSuite

Thank you for helping. Geologists' bug reports are the most valuable contribution —
you do not need to write code.

## Reporting a problem

- **Wrong number** (a grade, tonnage, metal content or statistic you believe is wrong):
  use the *Wrong numbers* issue template. Attach the smallest CSV that shows it (make
  the coordinates and grades synthetic if the data is confidential), the module and
  version, and the value you expected with how you calculated it.
- **Bug or crash:** use the *Bug report* template; include the browser or Desktop
  version and the steps.
- **A file that will not import:** attach it (or its first 20 lines, anonymised). Every
  such file becomes a test case.
- **Faster triage:** in Core Validation (stage 07) click
  **Copy Diagnostic Summary** and paste it into the issue. It carries the app version,
  module, row counts, parser settings and diagnostic codes only. It never includes
  coordinates, grades, hole IDs or file paths, so it is safe to paste as-is.

## How public contributions reach releases

The public repository is currently exported from selected product paths in the
private `orebit-ops` repository. A maintainer must carry an accepted public PR
back to those source paths before the next export. Otherwise the next export
replaces the public tree and can erase the contribution. Please open PRs here
as usual; maintainers will track that carry-back as part of merging and release.
Do not include credentials, customer data, or private infrastructure details.

## First contribution

Clone/build using [INSTALLATION.md](docs/INSTALLATION.md), reproduce a small
issue, create a feature branch, add a failing test, fix it and open a PR with
the input, expected behavior and commands/results. Contributions do not require
a particular editor, assistant or a maintainer infrastructure account.

## Changing the code

1. `phases/*.html` and `src/` are the source. `dist/` is build output — never edit it.
2. Shared logic lives in `src/shared/` and is inlined into all three modules by
   `build/build.mjs`. If two modules need the same rule, put it there once.
3. **Test first.** A change in behaviour comes with a test that fails before the change
   and passes after it. For import or math changes, prefer a known-answer test (compute
   the expected value independently, by hand or in the test) over re-running the app's
   own code.
4. Run before opening a pull request:
   ```bash
   node build/build.mjs
   npm test
   ```
   and, for anything touching estimation, `tests/test_pipeline_known_answer.py`.
   Its [browser prerequisites and local server commands](docs/DEVELOPMENT.md#run-tests)
   are documented separately; these checks require Playwright and Chromium.
5. User-visible text goes in `src/locales/<module>/en.json` **and** `id.json`.
6. Never ship a price, trial or paywall — GeoSuite is free by design.
7. Describe *why* in the commit message (`fix(assay): …`, `feat(resource): …`).

By contributing you agree that your contribution is licensed under AGPL-3.0-only.

## Code of conduct

See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).


## Commit authorship

Use the identity of the person responsible for reviewing and submitting the
change. Do not add development-tool authors, assistant signatures, or automatic
tool co-author trailers. Preserve credit for human contributors and licensed
third-party work.

Every pull request runs **Contribution checks → Check new commit authorship**. It
walks the commits the pull request adds and fails if any commit:

- has an author name that is only a tool name (`Claude`, `ChatGPT`, `Codex`,
  `GitHub Copilot`, `Gemini`), or a vendor `noreply` e-mail address from that
  tool; or
- carries a `Co-authored-by:` or `Signed-off-by:` line crediting one of those tools.

A human must be accountable for the commit. If a tool wrote part of the patch, say so
in the pull request text, not in the commit trailers. Rewriting the metadata is enough:
`git commit --amend --reset-author` for the last commit, or an interactive rebase with
`--reset-author` for older ones. The check only looks at commits introduced by the pull
request; history before the base is not touched.
