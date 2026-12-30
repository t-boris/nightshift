---
type: feature
id: checks-on-mac-windows-and-linux-before-review
title: P2.23 · F93 Checks on Mac, Windows and Linux before review
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: the team's own computers cover three systems; a check runs only on the computer that holds the task"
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

# P2.23 · F93 Checks on Mac, Windows and Linux before review

## Idea

**Delivery**  P2.23 · Team platform · Stage 3 · GitHub is the backbone

**Requires**  F62 (delivered) · NightShift on Windows and Linux · One repository on many computers

**Problem**  Large software has to work on several systems, and the team already owns them: a Mac Studio, a Windows machine, a Linux machine. Today a check runs only on the computer where the task ran, so a change made on a Mac is first tried on Windows by the hosted CI, late and slowly, or by nobody.

**Build at this stage**  A project names the systems its checks must pass on, with a test command per system when they differ. After a change, the exact revision is fetched on one of the person's computers of each named system and the check runs there in the sandbox, with no agent. The work item shows one result per system; a failure can be sent to the agent as a repair with the output of that system. A system with no computer online is shown as "not checked", never as passed.

**Pass this stage**  Name macOS, Windows and Linux for a project. Make a change on the Mac that breaks a path on Windows: the item shows passed, failed, passed, with the Windows output. Send the failure to the agent: after the repair all three pass on the new revision. Turn the Linux machine off: its result is "not checked" and review is held.

**Later**  Checks on a teammate's computer that is offered to the project (F23), a matrix of versions.

## Problem

## Scope
