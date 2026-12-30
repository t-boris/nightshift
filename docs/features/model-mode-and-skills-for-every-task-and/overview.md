---
type: feature
id: model-mode-and-skills-for-every-task-and
title: P2.05 · F82 Model, mode and skills for every task and workflow step
status: backlog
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
---

# P2.05 · F82 Model, mode and skills for every task and workflow step

## Idea

**Delivery**  P2.05 · Team platform · Stage 1 · Every computer

**Requires**  F53 · Skills for agents · Concierge settings, permission modes and Always allow (delivered)

**Problem**  Only agents launched from the Computers view get a model, a permission mode and skills. Ordinary tasks and the steps of a workflow, which do the real development work, always run with the default model, always ask, and can be given no skill. Rules, reviewers with a purpose and the project map all need this first.

**Build at this stage**  A task and a workflow step carry a model, a mode (ask or auto; full only where the computer allows it) and a list of skills. The task form and the step editor offer them, with the project's defaults filled in. A step that names a model or a skill its agent does not have on the chosen computer is refused before it starts, with the reason. The attempt records what was really used.

**Pass this stage**  Publish a workflow whose plan step uses one model and whose implement step uses another with a skill. Run it with the real Claude Code and the real Codex: each attempt shows the model, mode and skill it ran with, read from what the agent was started with. Name a skill that the computer lacks: the step waits with that reason.

**Later**  Choosing the model by cost or by the risk of the work item.

## Problem

## Scope
