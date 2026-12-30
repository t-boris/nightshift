---
type: feature
id: checks-on-mac-windows-and-linux-before-review
title: P2.27 · F93 Checks on every system before review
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

# P2.27 · F93 Checks on every system before review

## Idea

**Delivery**  P2.27 · Team platform · Stage 3 · From an issue to a merged pull request

**Requires**  F62 (delivered) · NightShift on Linux · One repository on many computers

**Problem**  Large software has to work on several systems, and the team already owns them. Today a check runs only on the computer where the task ran, so a change made on a Mac is first tried elsewhere by the hosted CI, late and slowly, or by nobody.

**Build at this stage**  In Settings › General a project names the systems its checks must pass on, with a test command per system when they differ. After a change, the exact revision is fetched on a computer of each named system, the person's own or one lent to the project, and the check runs there in the sandbox, with no agent. The work item shows one result per system; a failure can be sent to the agent as a repair with the output of that system. A workflow check step may ask for every named system. A system with no computer online is shown as "not checked", never as passed.

**Pass this stage**  Name macOS and Linux for a project. Make a change on the Mac that breaks a path on Linux: the item shows passed, failed, with the Linux output. Send the failure to the agent: after the repair both pass on the new revision. Turn the Linux machine off: its result is "not checked" and review is held.

**Later**  Windows (with NightShift on Windows), a matrix of versions.

## Problem

## Scope
