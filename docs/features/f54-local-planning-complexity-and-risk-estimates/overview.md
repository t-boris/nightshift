---
type: feature
id: f54-local-planning-complexity-and-risk-estimates
title: P3.17 · F54 Complexity, risk and forecast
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
updated: 2026-12-30
---

# P3.17 · F54 Complexity, risk and forecast

## Idea

**Delivery**  P3.17 · Product record, calls and communication · Stage 4 · Rules and quality

**Requires**  [F52](../f52-lifecycle-rules-and-execution-triggers/overview.md) · [F29](../f29-budget-limits-and-atomic-reservations/overview.md) · [F60](../f60-risk-based-final-review/overview.md) · [F53](../f53-visual-workflow-editor-and-graph-validation/overview.md)

**Also needs**  [F92 A change is delivered as a pull request](../a-change-is-delivered-as-a-pull-request/overview.md)

**Build at this stage**  A work item carries complexity and risk (low, medium, high), each with its source (rule, agent, person), reason and history. Rules give a first value with no computer online. "Ask an agent" runs an investigation that returns both with reasons and the files it expects to touch. A person's correction wins, and a late agent answer cannot overwrite it. A high-risk item can only start a workflow that has a review step and a person's gate, and, in a shared project, its pull request asks for a second person. A token and cost range from the project's own finished items of the same complexity is shown before the start and beside the actual afterwards.

**Pass this stage**  A typo item and a one-line permission change get low/low and low/high from rules alone. Ask an agent, then lower complexity by hand; deliver the agent's older answer late: nothing changes and both stay in the history. Start the high-risk item on a workflow without review: refused, naming the rule. Finish it and read forecast against actual.

**Later**  A planner that proposes a workflow draft, reassessment during a run, priority proposed from the assessment.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
