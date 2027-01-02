---
type: feature
id: where-the-project-runs-environments-status-and-logs
title: P3.22 · F110 Where the project runs, with environments, status and logs
status: done
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity (deployments)"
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
updated: 2027-01-01
---

# P3.22 · F110 Where the project runs, with environments, status and logs

## Idea

**Delivery**  P3.22 · Product record, calls and communication · Stage 5 · Around the project

**Requires**  F65 (delivered) · F66

**Problem**  After the merge NightShift knows nothing. Where the project runs, which revision is there, whether it is healthy and what its logs say are looked up elsewhere, and an agent that should check production cannot.

**Build at this stage**  A project lists its environments (for example local, preview, production), each with how its state is read: a command or an address, run on a computer the project names. The site shows per environment the revision, the health and when it was last looked at; logs are read on demand. Read-only commands of an environment run at once. Any other command is proposed, shown with what it does, and runs only after a member other than an agent approves it in the inbox. A release (F66) shows where it runs. A workflow step can wait until a revision is healthy in an environment.

**Pass this stage**  Describe preview and production for a project: the site shows the revision and health of both. Read the last errors of production from a phone. Propose a restart: it waits in the inbox, runs once after approval and is in the history with who approved. A run waits for the new revision to be healthy on preview and then finishes.

**Later**  Database reads with a row limit, going back to an earlier release, bugs filed from errors.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
