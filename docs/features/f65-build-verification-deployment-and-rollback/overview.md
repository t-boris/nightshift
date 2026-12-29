---
type: feature
id: f65-build-verification-deployment-and-rollback
title: P1.24 · F65 Build verification, deployment and rollback
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-21B · V11 · V22 · docs/architecture/hosting.md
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

# P1.24 · F65 Build verification, deployment and rollback

## Idea

**Delivery**  P1.24 · Personal platform · Stage 3

**Requires**  [F61](../f61-merge-decisions-and-multi-repository-integration/overview.md) · [F63](../f63-defect-reproduction-repair-and-regression/overview.md) · [F64](../f64-test-selection-and-ci-permissions/overview.md)

**Build at this stage**  Build the integrated NightShift revision, run it in a separate local Compose environment and verify its behavior. Keep a tested way back to the previous build.

**Pass this stage**  Verify the served revision and feature, then simulate failure and restore the prior local build without losing saved tasks.

**Later**  Production promotion, external provider automation and timing dashboards.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A delivery owner needs a verified build from merged revisions, explicit destination authority and a safe response to uncertain external operations.

### Expected behavior

- **NS-21B** Measure end-to-end CI and apply the project's delivery and recovery policy.

Measure CI end to end → Deploy authorized build → Verify served version.

After a lost acknowledgment, inspect the target before retrying. Wrong version or failed behavior triggers the project's rollback or escalation rule.

### Design view

```mermaid
flowchart TD
    A["Measure CI end to end"] --> B["Deploy authorized build"]
    B -->|Normal path| C["Verify served version"]
    B -->|Exception| D["Observed B16 instead of B17"]
```

#### Example in the preview

- **CI queue** · 7 min
- **Execution** · 4 min
- **Target** · Staging · candidate B17

![Architecture context for F65](../../atlas/figures/16.en.svg)

[Component contract](../../architecture/hosting.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Queue CI for seven minutes and run for four. Verify eleven elapsed minutes, simulate stale deployment and capture recovery evidence from the target.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V11**  Queue CI for seven minutes and run for four. Lose a deployment acknowledgment and serve an old release.

End-to-end CI fails a ten-minute goal. Check target state before retry. Recovery leaves the change open. Test independent rebuild where contracted.

**V22**  Replay F17. Fail the API test, correct the complexity estimate and deliver an older AI assessment late. Repeat with no computer online when the correction is recorded.

Complexity returns to Medium while risk stays High. The earlier AI result cannot undo the correction. Independent review and role tests remain required. Preserve both forecasts and prior spend. Compare runs using the initial assessment. While offline, accept the correction and queue any new AI work.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
