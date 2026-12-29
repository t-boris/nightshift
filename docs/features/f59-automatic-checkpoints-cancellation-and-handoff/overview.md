---
type: feature
id: f59-automatic-checkpoints-cancellation-and-handoff
title: P1.10 · F59 Automatic checkpoints, cancellation and handoff
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-17B · NS-17C · NS-17D · V19 · V22 · docs/architecture/workflows.md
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
priority: high
updated: 2026-12-29
---

# P1.10 · F59 Automatic checkpoints, cancellation and handoff

## Idea

**Delivery**  P1.10 · Personal platform · Stage 1

**Requires**  [F36](../f36-project-repository-and-multi-repository-map/overview.md) · [F58](../f58-personal-worktrees-and-disposable-guest-clones/overview.md)

**Build at this stage**  Save a recoverable Git checkpoint for a development task before cancellation or a phase change. Push only to an explicitly authorized destination.

**Pass this stage**  Interrupt a change, restore it at the saved revision and confirm the original checkout remains intact.

**Later**  Optimized checkpoint timing and cross-machine handoff.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer needs remote commits after meaningful stages, on a timer and before an orderly stop, with a recoverable task branch even after cancellation.

### Expected behavior

- **NS-17B** Allow authorized checkpoint commits and pushes, controlled handoff and policy-specific recovery.
- **NS-17C** Keep task branches on interruption or cancellation. Offer explicit restoration and a separate discard action.
- **NS-17D** Automatically commit and push eligible changes after each meaningful stage, before handoff, before an orderly stop and at a configurable interval during long tasks.

Save eligible changes → Verify remote commit → Restore on another host.

A lost push acknowledgment triggers remote inspection. Revoked authority prevents a final write. Cancellation keeps the branch unless separate removal is explicitly approved.

### Design view

```mermaid
flowchart TD
    A["Save eligible changes"] --> B["Verify remote commit"]
    B -->|Normal path| C["Restore on another host"]
    B -->|Exception| D["Push acknowledgment lost"]
```

#### Example in the preview

- **Remote branch** · task/F17-api
- **Last checkpoint** · 7cb11e · verified
- **Handoff** · Jo to Maya

![Architecture context for F59](../../atlas/figures/11.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Coincide a stage and timer, stop before the next interval and hand off a two-repository task. Verify no empty commits and the exact restored bases.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V19**  Prepare three checkpoints in each of two disposable repositories for one task. Authorize the default merge. Temporarily block the second merge, then retry. Choose a different supported method in a separate project and exercise it.

The partial result is visible. Each main branch ultimately gains one descriptive commit for the task. All six checkpoint IDs remain reachable on the original task branches. The other project uses its chosen method. Neither project's merge permissions change.

**V22**  Replay F17. Fail the API test, correct the complexity estimate and deliver an older AI assessment late. Repeat with no computer online when the correction is recorded.

Complexity returns to Medium while risk stays High. The earlier AI result cannot undo the correction. Independent review and role tests remain required. Preserve both forecasts and prior spend. Compare runs using the initial assessment. While offline, accept the correction and queue any new AI work.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
