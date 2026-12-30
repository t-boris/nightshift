---
type: feature
id: a-signed-app-and-executors-that-update-themselves
title: P3.25 · F81 Update a computer from the site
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
priority: medium
---

# P3.25 · F81 Update a computer from the site

## Idea

**Delivery**  P3.25 · Product record, calls and communication · Stage 5 · Around the project

**Requires**  Set up a computer from the site with one line (delivered) · F85

**Problem**  The site shows which revision a computer runs and the command to update it, and `nightshift update` works. But every computer is updated by hand in its own terminal, the site cannot tell whether an old revision still speaks the protocol, and a failed update leaves a computer wherever it stopped.

**Build at this stage**  The Computers page marks a computer whose revision is too old for the protocol. "Update" in a computer's settings sends a command that the computer carries out when no task runs, and a computer can be set to update itself while idle. A failed update returns to the previous commit and reports why. Nothing is updated without the owner's press or that setting.

**Pass this stage**  Release a new revision: the computers show "update available". Update two from the site, one of them while a task runs: the task finishes first. Break an update on purpose: the computer comes back on the old revision with the reason. Switch one to "update while idle": it follows the next release by itself.

**Later**  Updates in steps (one computer first), a notice before a breaking protocol change.

**Needs the owner**  An Apple Developer ID for signing and notarization.

## Problem

## Scope
