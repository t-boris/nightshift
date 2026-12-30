---
type: feature
id: a-signed-app-and-executors-that-update-themselves
title: P2.03 · F81 A signed app and executors that update themselves
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30; docs/local-mvp.md \"for this computer only\"; tasks/todo.md \"Not built: a signed build\""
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
ui_change: yes
priority: critical
---

# P2.03 · F81 A signed app and executors that update themselves

## Idea

**Delivery**  P2.03 · Team platform · Stage 1 · Every computer

**Requires**  Set up a new computer with one command

**Problem**  The Mac app is unsigned and has a fixed version 0.1.0. A teammate gets a system warning on first start, every release means rebuilding and reinstalling by hand on every computer, and the site cannot tell that a computer runs an old executor.

**Build at this stage**  The Mac app is signed and notarized. Every executor reports its version, and the site shows which computers are behind the service and whether that matters for the protocol. A computer is updated with one press on the site, or by itself while it is idle. Running work finishes first. An update that fails returns the computer to the version it had and says so.

**Pass this stage**  A teammate installs the app on a Mac with a double click and no warning. Release a new version: three computers on three systems show "update available". Update them from the site, one of them while a task runs: the task finishes first. Break an update on purpose: the computer comes back on the old version with the reason.

**Later**  Updates in steps (one computer first), a signing certificate for Windows.

**Needs the owner**  An Apple Developer ID for signing and notarization.

## Problem

## Scope
