---
type: feature
id: f54-local-planning-complexity-and-risk-estimates
title: P2.18 · F54 Local planning, complexity and risk estimates
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-15A · NS-15C · V22 · docs/architecture/workflows.md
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

# P2.18 · F54 Local planning, complexity and risk estimates

## Idea

**Delivery**  P2.18 · Further development

**Requires**  [F52](../f52-lifecycle-rules-and-execution-triggers/overview.md) · [F29](../f29-budget-limits-and-atomic-reservations/overview.md) · [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md) · [F55](../f55-cockpit-operator-questions-and-replanning/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer needs an executable plan assembled from allowed blocks with separate risk, complexity, time and cost forecasts before changes begin.

### Expected behavior

- **NS-15A** Let a local agent adapt permitted blocks into a specific forecasted plan.
- **NS-15C** Assess complexity and risk separately using local AI, workflow rules and human corrections. Reassess during execution as evidence changes.

Collect permitted evidence → Review risk and forecast → Pin plan P1.

An unavailable planner leaves a queued planning step. Reject generated blocks that exceed authority, omit required checks or exceed a hard limit.

### Design view

```mermaid
flowchart TD
    A["Collect permitted evidence"] --> B["Review risk and forecast"]
    B -->|Normal path| C["Pin plan P1"]
    B -->|Exception| D["Planner has no eligible host"]
```

#### Example in the preview

- **Scope** · Report API and web
- **Complexity** · Low · one predicate
- **Risk** · High · store access

![Architecture context for F54](../../atlas/figures/07.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Estimate a trivial typo and a security-sensitive small change, compare independent dimensions, then reject an unapproved deployment inserted by the planner.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V22**  Replay F17. Fail the API test, correct the complexity estimate and deliver an older AI assessment late. Repeat with no computer online when the correction is recorded.

Complexity returns to Medium while risk stays High. The earlier AI result cannot undo the correction. Independent review and role tests remain required. Preserve both forecasts and prior spend. Compare runs using the initial assessment. While offline, accept the correction and queue any new AI work.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
