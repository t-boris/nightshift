---
type: feature
id: f22-manual-rule-and-ai-priority-policies
title: P2.12 · F22 Manual, rule and AI priority policies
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
updated: 2026-12-29
---

# P2.12 · F22 Manual, rule and AI priority policies

## Idea

**Delivery**  P2.12 · Further development

**Requires**  [F21](../f21-priority-queue-and-member-rotation/overview.md) · [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md)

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
