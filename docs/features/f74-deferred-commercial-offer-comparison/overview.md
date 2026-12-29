---
type: feature
id: f74-deferred-commercial-offer-comparison
title: P2.33 · F74 Deferred commercial offer comparison
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-29A · NS-29B · NS-29C · V31 · docs/architecture/market.md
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

# P2.33 · F74 Deferred commercial offer comparison

## Idea

**Delivery**  P2.33 · Further development · Parked, outside the active plan

**Requires**  [F73](../f73-reuse-comparison-and-adoption-modes/overview.md)

Keep this for reference only. Do not implement sales or introduce payments without a new product decision.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Only if commercial libraries are revisited, a buyer would need version-specific offers with rights, evidence, contributors and comparable acquisition and reproduction costs.

### Expected behavior

- **NS-29A** Show version-specific evidence, terms, authors and prices for commercial offers.
- **NS-29B** Compare historical investment, buyer reproduction and all-in acquisition over the same period.
- **NS-29C** Let authors choose among four sales models and set the terms for each offer.

Inspect version → Compare four models → Review full-period estimate.

Keep the sales path inactive in the current product. Do not enable payments, subscriptions or fees as a dependency of free sharing.

### Design view

```mermaid
flowchart TD
    A["Inspect version"] --> B["Compare four models"]
    B -->|Normal path| C["Review full-period estimate"]
    B -->|Exception| D["Commercial features deferred"]
```

#### Example in the preview

- **Version** · Reporting kit v2
- **Comparison** · 4 offers · 12 months
- **Status** · Design exercise only

![Architecture context for F74](../../atlas/figures/20.en.svg)

[Component contract](../../architecture/market.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

In a future design exercise compare the same twelve-month horizon, including adaptation and recurring charges. Verify the active library has no checkout.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V31**  Compare the four Store Reporting offers over 12 months and reproduce the acquisition example.

The offers total USD 249, 329, 300 and 720 respectively. Only the two subscriptions recur. Acquisition costs USD 419 with a projected difference of USD 881.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
