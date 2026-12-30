---
type: feature
id: statuses-a-project-names-with-the-reason-of
title: P3.04 · F102 Statuses a project names, with the reason of every change
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second refresh of the wave, 2026-12-30: MarkView parity (lifecycle)"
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

# P3.04 · F102 Statuses a project names, with the reason of every change

## Idea

**Delivery**  P3.04 · Product record, calls and communication · Stage 1 · The product record

**Requires**  F35 (delivered) · F86

**Problem**  The seven states of a work item are fixed, and their history says only from, to and when. A team that names its columns differently cannot, a refused change leaves no trace, and nobody can tell why an item moved.

**Build at this stage**  A project names its columns and maps each to one of the fixed states, so "not started", "active", "completed" and "cancelled" keep their meaning and their evidence rules. Work items can be shown as a board with those columns. Every change keeps who asked, why and on what evidence; a refused request is kept with what was missing. Any member may force a state, but only with a reason, which is shown. Completion is never set without evidence: today's rule stays.

**Pass this stage**  Name the columns Backlog, Ready, In progress, In review, Done and Won't do. Drag an item to Done without a merged change: refused, and the refusal is in its history with the missing evidence. Merge its pull request: it moves by itself and names the evidence. Force another item with a reason: the history shows who and why.

**Later**  Other columns per kind of work, a limit of work in progress per column.

## Problem

## Scope
