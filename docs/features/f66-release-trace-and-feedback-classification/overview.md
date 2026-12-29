---
type: feature
id: f66-release-trace-and-feedback-classification
title: P2.21 · F66 Release trace and feedback classification
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-30A · NS-30B · V18 · docs/architecture/hosting.md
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

# P2.21 · F66 Release trace and feedback classification

## Idea

**Delivery**  P2.21 · Further development

**Requires**  [F65](../f65-build-verification-deployment-and-rollback/overview.md) · [F35](../f35-work-items-and-evidence-links/overview.md) · [F27](../f27-usage-ledger-and-cost-drill-down/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Support needs to explain observed behavior from the delivered build through tests and decisions to source and expense, then classify the next action.

### Expected behavior

- **NS-30A** Navigate from observed behavior back through a release, test, implementation, plan, decision, source and expense.
- **NS-30B** Preserve the distinction between a new requirement, regression and reusable knowledge.

Inspect observed behavior → Trace release to D8 → Classify follow-up.

Mark broken evidence and unauthorized details explicitly within the viewer's scope. Never alter accepted history to make a new request look like a regression.

### Design view

```mermaid
flowchart TD
    A["Inspect observed behavior"] --> B["Trace release to D8"]
    B -->|Normal path| C["Classify follow-up"]
    B -->|Exception| D["Evidence link unavailable"]
```

#### Example in the preview

- **Observed** · Denied report · B17
- **Evidence** · AC3 → P3 → D8
- **Follow-up** · Regional role

![Architecture context for F66](../../atlas/figures/24.en.svg)

[Component contract](../../architecture/hosting.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Explain a denied direct link, a previously passing test that fails and a new regional role. File distinct follow-ups and reconcile the F17 cost.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V18**  Trace an incident from a delivered version to its originating decision, tests and costs. Reuse an authorized rule from a team library with sales disabled.

New scope and a regression follow separate histories. The consuming project can trace its imported version and measure adaptation work without purchase or billing steps.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
