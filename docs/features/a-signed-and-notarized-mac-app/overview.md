---
type: feature
id: a-signed-and-notarized-mac-app
title: P3.26 · F113 A signed and notarized Mac app
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: split from \"A signed app and executors that update themselves\""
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
priority: medium
---

# P3.26 · F113 A signed and notarized Mac app

## Idea

**Delivery**  P3.26 · Product record, calls and communication · Stage 5 · Around the project

**Requires**  F85

**Needs the owner**  The Developer ID Application certificate is on the owner's Mac (found 2026-12-30). Still needed: a credential for notarization, an app-specific password or an App Store Connect key.

**Problem**  The Mac app is unsigned and has the fixed version 0.1.0. A teammate gets a system warning at the first start, and every release means rebuilding and reinstalling the app by hand on every Mac.

**Build at this stage**  The release command builds the Mac app, signs it with a Developer ID and has it notarized; its version follows the release. The site offers the download beside the install line. The app learns of a newer release from the site and replaces itself once its executor is idle.

**Pass this stage**  A teammate downloads the app and opens it with a double click and no warning. Release a new version: the app offers it and restarts on it while no task runs.

**Later**  A signing certificate for Windows.

## Problem

## Scope
