---
type: feature
id: hand-work-to-another-computer-or-to-a
title: P2.22 · F91 Hand work to another computer or to a teammate
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: F59 and F58 \"Later\" (handoff, restore on another host)"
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

# P2.22 · F91 Hand work to another computer or to a teammate

## Idea

**Delivery**  P2.22 · Team platform · Stage 2 · People and shared computers

**Requires**  F59 (delivered) · One repository on many computers · F05

**Problem**  Work that was started on one computer stays there. When that computer has to be switched off, or a teammate in another time zone should continue in the morning, the branch, the conversation and the open question cannot follow.

**Build at this stage**  "Hand over" on a task or a work item: the computer saves a checkpoint and pushes the task branch to GitHub, and the service writes a short hand-over note (what was asked, what is done, what is open, the last answers). The receiver, another computer of the same person, a lent computer or a teammate who accepts, continues from that branch with their own agent and subscription. The history shows both parts and who did each. The first computer keeps nothing running.

**Pass this stage**  Start a task on the Mac Studio, hand it to the Linux machine mid-way: it continues from the pushed commit and finishes once. Hand a second one to a teammate: they see the request, accept, and their agent continues with the note. Costs of each part are counted to the person whose computer ran it.

**Later**  Handing over a running conversation with its full agent memory, automatic hand-over when a computer goes to sleep.

## Problem

## Scope
