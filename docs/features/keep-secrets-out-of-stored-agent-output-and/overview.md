---
type: feature
id: keep-secrets-out-of-stored-agent-output-and
title: P2.09 · F87 Keep secrets out of stored agent output, and choose how long it is kept
status: in-review
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: docs/local-mvp.md says output is stored as is; no redaction in executor/ or server/channel.mjs; nothing deletes events"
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
updated: 2026-12-31
---

# P2.09 · F87 Keep secrets out of stored agent output, and choose how long it is kept

## Idea

**Delivery**  P2.09 · Team platform · Stage 1 · Foundations for sharing

**Requires**  Agent terminals and computer operations (delivered)

**Problem**  Everything an agent prints or reads, up to 64 KB per step, goes to the site as it is and stays for ever. A printed token or an `.env` file read by an agent is then on the hosted service. Before teammates may look at each other's work, that has to stop.

**Build at this stage**  The computer removes what looks like a secret before output leaves it: the values of the environment it gave the agent, known token shapes, and the lines of files a project marks as secret. The place shows "removed on the computer". Each project sets how long output is kept (for example 30 days); results, diffs, evidence and costs stay. A person can erase the output of one task at once.

**Pass this stage**  An agent prints a token from its environment and reads a file marked secret: the site shows the lines with the values removed, and the database holds no copy. Set keeping to one day on a test project: the next day the output is gone and the task still shows its result and cost. Erase one task's output by hand.

**Later**  Rules for removal per project in the repository, a report of what was removed.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
