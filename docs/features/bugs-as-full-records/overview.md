---
type: feature
id: bugs-as-full-records
title: P3.03 · F101 Bugs as full records
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity (bugs)"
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
priority: high
---

# P3.03 · F101 Bugs as full records

## Idea

**Delivery**  P3.03 · Product record, calls and communication · Stage 1 · The product record

**Requires**  F63 · F35 (delivered)

**Problem**  A bug is a work item with a title and criteria. There is no place for the steps, the expected and the actual behaviour or the severity, nothing checks whether a report is valid, and duplicates and regressions are not linked.

**Build at this stage**  A bug has steps to reproduce, expected, actual, severity and where it was seen (release, system). "Check this bug" runs an investigation on a computer that tries to reproduce it and answers valid, cannot reproduce, already fixed or duplicate, with its evidence; a person decides. A bug can be closed as a duplicate of another, or filed as a regression of a done item, which links both. A project names the workflow its bugs are fixed with. With GitHub issues the fields map to the issue body and labels.

**Pass this stage**  File a bug with steps in a project and run the check: the agent reproduces it and attaches the failing output. File the same bug again: the check proposes the first as its duplicate; accept, and the second closes with the link. File a bug against a done item: both show the regression. Fix it through the bug workflow: the bug closes on the merge.

**Later**  Bugs filed from the errors of a running system, grouping of similar failures.

## Problem

## Scope
