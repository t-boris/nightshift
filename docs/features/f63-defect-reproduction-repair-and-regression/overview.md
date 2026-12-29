---
type: feature
id: f63-defect-reproduction-repair-and-regression
title: P1.13 · F63 Defect reproduction, repair and regression
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-20B · V10 · V22 · docs/architecture/quality.md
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

# P1.13 · F63 Defect reproduction, repair and regression

## Idea

**Delivery**  P1.13 · Personal platform · Stage 1

**Requires**  [F55](../f55-cockpit-operator-questions-and-replanning/overview.md) · [F62](../f62-scenario-authoring-and-test-execution/overview.md)

**Build at this stage**  Turn a genuine failure into a bug, run a repair and repeat the failed check in the same development cycle.

**Pass this stage**  Follow a failing NightShift test through a linked fix to a passing rerun. Retain the first failure.

**Later**  Automated diagnosis and aggregate quality analysis.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A tester needs to convert a confirmed failure into a reproducible defect, link its fix and retain original evidence through retesting.

### Expected behavior

- **NS-20B** Separate failed checks, unavailable environments and uncovered paths. Connect confirmed defects to fixes, retests and regression.

Capture failed assertion → Link repair attempt → Retest affected paths.

An environment outage cannot automatically create a code defect. A partial retest keeps unrelated failures and omitted scenarios visible.

### Design view

```mermaid
flowchart TD
    A["Capture failed assertion"] --> B["Link repair attempt"]
    B -->|Normal path| C["Retest affected paths"]
    B -->|Exception| D["One role still uncovered"]
```

#### Example in the preview

- **Defect** · Direct report leaked data
- **Repair** · P2 · server-side check
- **Retest** · API + browser

![Architecture context for F63](../../atlas/figures/15.en.svg)

[Component contract](../../architecture/quality.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Leak synthetic store data in the API fixture, repair on P2 and verify denial through both entry points. Reopen against a regressed build.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V10**  Reproduce the store report problem through the API, interrupt another case, repair and retest.

Only the demonstrated defect opens a bug. An interrupted case is inconclusive. The fix has an independent regression case.

**V22**  Replay F17. Fail the API test, correct the complexity estimate and deliver an older AI assessment late. Repeat with no computer online when the correction is recorded.

Complexity returns to Medium while risk stays High. The earlier AI result cannot undo the correction. Independent review and role tests remain required. Preserve both forecasts and prior spend. Compare runs using the initial assessment. While offline, accept the correction and queue any new AI work.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
