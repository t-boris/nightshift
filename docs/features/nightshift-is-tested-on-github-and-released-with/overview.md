---
type: feature
id: nightshift-is-tested-on-github-and-released-with
title: P2.29 · F85 NightShift is tested on GitHub and released with one command
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: no .github directory; docs/deployment.md releases typed by hand; backups by hand; F03, F10, F65 \"Later\""
understanding:
  Problem: unknown
  Target Users: unknown
  Primary Workflow: unknown
  Permissions: unknown
  Failure Scenarios: unknown
  Data Model: unknown
  Notifications: unknown
  Security: unknown
  Analytics: unknown
  Dependencies: unknown
  Acceptance Criteria: unknown
schema: 1
ui_change: no
priority: high
---

# P2.29 · F85 NightShift is tested on GitHub and released with one command

## Idea

**Delivery**  P2.29 · Team platform · Stage 3 · From an issue to a merged pull request

**Requires**  F03 · F10 · F65 (delivered)

**Problem**  NightShift's own repository has no checks on GitHub: `npm test` is run by hand before a merge, on a Mac only. A release is a list of commands typed by hand, backups are made by hand, and the site has no address of its own. Once three people depend on the service, that is too fragile.

**Build at this stage**  Every pull request of NightShift runs the test suite on GitHub for macOS and Linux and cannot be merged while it fails. One command releases: migration job, deployment with the commit the site announces, check of the served revision, promotion, and the way back when the check fails. Backups run on a schedule, and the health card on the Computers page shows the last one and the last restore that was tried. The site answers on its own domain, nightshiftdev.app, registered through Vercel.

**Pass this stage**  Open a pull request with a failing test: GitHub blocks the merge on both systems. Fix it, merge, run the release command: production serves the new revision and the install line installs it. Release a build that fails its check: production stays on the previous one. The health card shows a backup from the last 24 hours.

**Later**  Windows in the matrix (with NightShift on Windows), a release for every merge, previews per pull request with their own database branch.

## Problem

## Scope
