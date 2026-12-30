---
type: feature
id: f22-manual-rule-and-ai-priority-policies
title: P3.19 · F22 A queue you can see and steer
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-19C · V22 · docs/architecture/routing.md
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
priority: medium
updated: 2026-12-30
---

# P3.19 · F22 A queue you can see and steer

## Idea

**Delivery**  P3.19 · Product record, calls and communication · Stage 4 · Rules and quality

**Requires**  [F21](../f21-priority-queue-and-member-rotation/overview.md)

**Build at this stage**  The queue is visible and can be steered. The Computers page shows each computer's queue in order, and a project's Tasks shows the same rows for the project; each row has its priority, where that came from (a person, a rule) and why it waits. A waiting task can be raised, lowered or given a start time from its row; each change is kept with time and source. Two rules can be switched on per project: the repair of a bug starts as high, and a follow-up to a running conversation goes before new work. A choice made by hand always wins.

**Pass this stage**  With one slot busy queue A1, A2 and then a bug repair B1: with the rule on, the list shows B1, A1, A2, and B1 says "rule: bug repair". Lower B1 by hand: A1, A2, B1, marked "set by you". Give A2 a start time tonight: it waits with that reason and starts then.

**Later**  Priority proposed by the manager, deadlines and "blocked by" on work items.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A project lead needs to distinguish a human override, a workflow rule and a local suggestion based on deadlines and dependencies.

### Expected behavior

- **NS-19C** Support manual priority, workflow rules and local AI assessment of context, dependencies and deadlines. Configure AI priority per workflow.

Set priority source → Compare recommendation → Apply allowed change.

If AI is offline, retain the current priority and queue the assessment. Prevent recursive reprioritization from starving existing work.

### Design view

```mermaid
flowchart TD
    A["Set priority source"] --> B["Compare recommendation"]
    B -->|Normal path| C["Apply allowed change"]
    B -->|Exception| D["Analysis waiting for host"]
```

#### Example in the preview

- **Current priority** · Normal · manual
- **Recommendation** · High · deadline
- **Mode** · Suggest only

![Architecture context for F22](../../atlas/figures/10.en.svg)

[Component contract](../../architecture/routing.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Set an explicit override, submit a conflicting suggestion and check the selected mode, origin, explanation and effect on the next dispatch.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V22**  Replay F17. Fail the API test, correct the complexity estimate and deliver an older AI assessment late. Repeat with no computer online when the correction is recorded.

Complexity returns to Medium while risk stays High. The earlier AI result cannot undo the correction. Independent review and role tests remain required. Preserve both forecasts and prior spend. Compare runs using the initial assessment. While offline, accept the correction and queue any new AI work.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
