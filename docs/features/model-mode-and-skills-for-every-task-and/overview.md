---
type: feature
id: model-mode-and-skills-for-every-task-and
title: P2.04 · F82 Model, permission mode and skills for every task and workflow step
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Second-wave review 2026-12-30: executor/runner.mjs forces \"ask\" and loads skills only for agents launched from Computers; server/graph.mjs keeps role and agents only"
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

# P2.04 · F82 Model, permission mode and skills for every task and workflow step

## Idea

**Delivery**  P2.04 · Team platform · Stage 1 · Foundations for sharing

**Requires**  F53 · Skills for agents · Concierge settings, permission modes and Always allow (delivered)

**Problem**  Model, permission mode and skills are chosen only for conversations launched from the Computers page and for a project's manager. Ordinary tasks and the steps of a workflow, which do the real development work, run with the default model, always ask, and can be given no skill. Unattended runs, reviewers with a purpose and rules all need this first.

**Build at this stage**  The New task form and the step editor of a workflow (in the library and in a project's copy) offer a model, a permission mode (ask or auto; full only where the computer allows it) and skills, filled from the project's agent defaults in Settings › General. The service passes them to worker tasks, not only to conversations. A step that names a model or a skill the chosen computer lacks waits with that reason. The attempt records what the agent was really started with. Export and import of a workflow carry these fields in a new version of the file.

**Pass this stage**  Publish a workflow whose plan step uses one model and whose implement step uses another with a skill. Run it with the real Claude Code and the real Codex: each attempt shows the model, mode and skill it ran with, read from what the agent was started with. Name a skill that the computer lacks: the step waits with that reason.

**Later**  Choosing the model by cost or by the risk of the work item.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
