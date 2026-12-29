---
type: feature
id: f55-cockpit-operator-questions-and-replanning
title: P0.11 · F55 Cockpit, operator questions and replanning
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-15B · V22 · V26 · docs/architecture/workflows.md
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: partial
  Failure Scenarios: known
  Data Model: partial
  Notifications: partial
  Security: partial
  Analytics: partial
  Dependencies: known
  Acceptance Criteria: known
schema: 1
ui_change: yes
priority: critical
updated: 2026-12-29
---

# P0.11 · F55 Cockpit, operator questions and replanning

## Idea

**Delivery**  P0.11 · Local MVP

**Requires**  [F08](../f08-idempotent-commands-and-durable-dispatch/overview.md) · [F14](../f14-durable-local-event-spool-and-result-delivery/overview.md) · [F25](../f25-codex-app-server-session-bridge/overview.md)

**Build at this stage**  Provide one browser screen for an owner to select the permitted repository, enter a task and test command, launch, answer an approval, cancel and inspect the result. Show every running agent with its current step, last output, open question and a stop action.

**Pass this stage**  With the host offline, queue a real change and reload. Bring it online, read its step and last output in the live view and answer its question there. Complete one edit and display its diff, test result and local task branch. Stop a second run and verify its status.

**Later**  Plan revisions with changed estimates, pausing one branch of a plan, supervisor interventions, advanced dashboards and cost forecasts.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer supervising a run from a phone needs to answer a specific question, pause work at a chosen scope and compare changes from P1 to P2.

### Expected behavior

- **NS-15B** Handle operator intervention and plan revisions at project, feature, run, step or agent scope.

Inspect blocked step → Answer with revision → Resume approved branch.

Reject stale answers, pause only the affected branch on conflicting instructions and preserve unaffected completed steps and their original cost.

### Design view

```mermaid
flowchart TD
    A["Inspect blocked step"] --> B["Answer with revision"]
    B -->|Normal path| C["Resume approved branch"]
    B -->|Exception| D["Two conflicting answers"]
```

#### Example in the preview

- **Maya** · Why did the API test fail?
- **Supervisor** · The direct link returned another store’s data.
- **Plan change** · P2 adds a server-side check.

![Architecture context for F55](../../atlas/figures/15.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Send simultaneous conflicting answers, resolve one and compare the new forecast and required retests. Close the tab and confirm continuity.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V22**  Replay F17. Fail the API test, correct the complexity estimate and deliver an older AI assessment late. Repeat with no computer online when the correction is recorded.

Complexity returns to Medium while risk stays High. The earlier AI result cannot undo the correction. Independent review and role tests remain required. Preserve both forecasts and prior spend. Compare runs using the initial assessment. While offline, accept the correction and queue any new AI work.

**V26**  Save two plan versions and a question. Disconnect all executors. From a phone, compare the plans and answers, make a decision and request a fresh Git document. Clear the live cache, restart the service and reopen the run.

Both plans, the question, answer, actor, decision and pending Git update survive. The user sees the saved decision. The document request waits. No model call or Git operation occurred during the outage. Private history remains restricted.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
