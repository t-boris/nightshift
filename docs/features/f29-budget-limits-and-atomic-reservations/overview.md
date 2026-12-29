---
type: feature
id: f29-budget-limits-and-atomic-reservations
title: P1.21 · F29 Budget limits and atomic reservations
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-23B · V13 · docs/architecture/pricing.md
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

# P1.21 · F29 Budget limits and atomic reservations

## Idea

**Delivery**  P1.21 · Personal platform · Stage 2

**Requires**  [F21](../f21-priority-queue-and-member-rotation/overview.md) · [F28](../f28-rate-snapshots-and-api-equivalent/overview.md)

**Build at this stage**  Set limits per task, workflow run, day and project in money, tokens, requests, time and repair attempts. Reserve before each step, warn near the limit and stop new steps when it is reached.

**Pass this stage**  Race two USD 0.040 steps against a USD 0.050 limit and allow one. Deliver a late usage report and check the remaining amount and the audit trail. A stopped run says which limit stopped it.

**Later**  Budgets across team members and borrowed resources.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An initiator needs bounded spend, requests, tokens, time and repair attempts before a run can consume a teammate's resources.

### Expected behavior

- **NS-23B** Forecast, reserve and re-evaluate cost, time, requests, tokens and iterations against explicit limits.

Set run limits → Reserve eligible work → Settle observed use.

When the last allowance is contested, reserve atomically or leave no partial hold. Unknown usage stays visible for reconciliation before a retry.

### Design view

```mermaid
flowchart TD
    A["Set run limits"] --> B["Reserve eligible work"]
    B -->|Normal path| C["Settle observed use"]
    B -->|Exception| D["B exceeds available balance"]
```

#### Example in the preview

- **Available** · USD 0.050
- **Attempt A** · USD 0.040
- **Attempt B** · USD 0.040

![Architecture context for F29](../../atlas/figures/27.en.svg)

[Component contract](../../architecture/pricing.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Race two USD 0.040 requests against USD 0.050. Allow one, interrupt it, deliver a delayed receipt and inspect available funds and the audit trail.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V13**  Compete for the last USD 0.050 with two USD 0.040 reservations. Drop a receipt and attempt a plan revision.

At most one reservation succeeds. The disputed balance stays reserved. Revision cannot reset spend.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
