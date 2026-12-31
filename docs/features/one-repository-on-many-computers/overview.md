---
type: feature
id: one-repository-on-many-computers
title: P2.03 · F89 One repository on many computers
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: a repository row belongs to one device and has no remote address; server/scheduler.mjs offers a task only to that device; a work item is bound to that row"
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

# P2.03 · F89 One repository on many computers

## Idea

**Delivery**  P2.03 · Team platform · Stage 1 · Foundations for sharing

**Requires**  F36 · F21 · F19 · A project lives in its own folder of the working folder (delivered)

**Problem**  A repository is a row of one computer. The same GitHub repository cloned on a Mac Studio, a Windows machine and a teammate's Mac Pro is three unrelated things: a work item belongs to one of them, a task can run only there, and when that computer is off the work waits although two others are free.

**Build at this stage**  A repository of a project is known by its Git address and listed once in Settings › Repositories, with the computers that hold a clone and whose they are. A work item belongs to the project's repository, not to a clone. A task is started on a named computer or on "any of my computers that fits". Computers report labels (system, processor, installed tools) and a task or a workflow step may require some, for example Linux or Docker. The reason for the choice is recorded. When the chosen computer is offline, the owner of the task is offered to move the waiting task to another computer.

**Pass this stage**  Clone one GitHub repository on three computers: the project lists it once with three computers. Start a task with "any that fits": it runs on the free one and says why. Require Linux: it goes to the Linux machine. Turn the chosen computer off before the start: the offer to move appears, and after accepting the task runs once.

**Later**  A change across several repositories, moving running work.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
