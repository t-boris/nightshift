---
type: bug
id: BUG-033
title: "The macOS app build fails in GitHub CI: desktop/share.mjs needs the repository root node_modules, which the job never installs"
status: done
severity: high
reporter: Boris Tsekinovsky
created: 2027-01-02
provenance: Created by an AI agent through MarkView
related: BUG-018
issues: [104]
schema: 1
updated: 2027-01-02
---

# The macOS app build fails in GitHub CI: desktop/share.mjs needs the repository root node_modules, which the job never installs

## Summary

On pull request #104 (head b9e3804c2baf5a5f63c182b266ce7c84c02d56f8) the required check "NightShift CI" was red because its job "macOS app build" failed in 17 seconds. The fix of BUG-018 made desktop/share.mjs copy marked from the repository root (node_modules/marked/lib/marked.esm.js). The job installed dependencies only in desktop/ (npm ci with working-directory: desktop), so the root node_modules did not exist on the runner. Locally and on the acceptance stand the root dependencies were installed, so the "clean Mac build exit 0" of steps 6 and 8 never met the layout CI uses. Related: BUG-018. Feature: wave-1-nightshift-dogfood.

Fix: commit a250173c9356b260e6ec1e32525e1901c047dff7 (pushed to PR #104 on the owner's and supervisor's approval). The mac-app job in .github/workflows/checks.yml now also runs npm ci at the repository root and caches both package-lock.json files; the integration job and the required check "NightShift CI" are unchanged. Reproduced first in a clean git archive of b9e3804 outside the repository: without root dependencies share.mjs stops with the same ENOENT; after a root npm ci and a desktop npm ci it exits 0 and writes desktop/ui/shared/vendor/marked.esm.js, with no node_modules inside desktop/ui.

Evidence on a250173: GitHub Actions run 53225541313 (event pull_request) passed every job: Integration tests 1/4, 2/4, 3/4, 4/4, macOS app build (2 min 35 s) and NightShift CI; merge state CLEAN. The failing run on b9e3804 is 53224891244 (job 164824018260). actionlint passes on the workflow.

## Steps to reproduce

1. Open pull request https://github.com/t-boris/nightshift/pull/104 (head b9e3804) or push that commit to any branch of t-boris/nightshift so the workflow .github/workflows runs on it.
2. Open the job "macOS app build" of run 53224891244 (job 164824018260).
3. Step 5 (npm ci, working-directory: desktop) passes; step 6 (npm run build, working-directory: desktop) runs the tauri beforeBuildCommand `node share.mjs`.
4. Or reproduce locally: fresh clone, run only `npm ci` in desktop/, then `npm run build` in desktop/.

## Expected

The job installs what the Mac build needs and produces desktop/src-tauri/target/release/bundle/macos/NightShift.app, so the required check "NightShift CI" (which needs integration and mac-app) can turn green on the candidate.

## Actual

beforeBuildCommand `node share.mjs` exits 1: "Error: ENOENT: no such file or directory, open '/Users/runner/work/nightshift/nightshift/node_modules/marked/lib/marked.esm.js'" at desktop/share.mjs:46. The steps after the build are skipped, the job fails, and "NightShift CI" cannot pass, so the branch cannot be merged (main protection requires it, enforce_admins is on).

## Environment

GitHub Actions, macos-15, Node 22.24.0, Rust 1.93.0 (pinned in the workflow). Candidate commit b9e3804c2baf5a5f63c182b266ce7c84c02d56f8. marked 18.4.5 is declared only in the root package.json, not in desktop/package.json. Local Rust is 1.93.1 and the local checkouts have root node_modules, which is why the local build passed. Options for the fix, all needing the owner's approval because they touch CI or dependencies: (1) the job also runs npm ci at the repository root and caches that lock file; (2) marked becomes a dependency of desktop/package.json; (3) a reviewed copy of marked.esm.js with its licence is committed under desktop/. Option 1 changes one workflow step and no library.
