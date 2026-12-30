---
type: feature
id: each-member-s-own-project-manager
title: P2.14 · F90 Each member's own project manager
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: server/manager.mjs allows one live manager per project, found by account"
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

# P2.14 · F90 Each member's own project manager

## Idea

**Delivery**  P2.14 · Team platform · Stage 2 · People and shared computers

**Requires**  A project manager answers the questions of its workers (delivered) · F05

**Problem**  A project has one manager, on one computer, on one person's subscription. In a shared project the questions of a teammate's workers would be answered on somebody else's computer and paid by somebody else's plan, and would reach that person when the manager passes them on.

**Build at this stage**  In a shared project each member may run their own manager on one of their own computers. It answers the workers that member started on their own computers and passes on only to that member. On a lent computer a worker's questions go straight to the member who started it, with no manager between. What the managers know in common comes from the repository itself: the conventions and the project rules committed there. The project's Agents shows which member has a manager and whether it is running.

**Pass this stage**  Two members start managers for the same project. A worker of each asks a question that the conventions file answers: each is answered by its own member's manager, and usage shows the cost under that member. A question nobody can answer reaches only the member whose worker asked.

**Later**  One manager offered to the whole team by its owner, a manager that reads the discussion of the project.

## Problem

## Scope
