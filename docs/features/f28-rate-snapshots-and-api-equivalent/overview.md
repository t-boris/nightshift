---
type: feature
id: f28-rate-snapshots-and-api-equivalent
title: P1.20 · F28 Rate snapshots and API equivalent
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-23A · V12 · docs/architecture/pricing.md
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

# P1.20 · F28 Rate snapshots and API equivalent

## Idea

**Delivery**  P1.20 · Personal platform · Stage 2

**Requires**  [F27](../f27-usage-ledger-and-cost-drill-down/overview.md)

**Build at this stage**  Price measured usage at the official API rates in force on the day of each request and keep the rate snapshot with the result. Label the total as an API-equivalent estimate.

**Pass this stage**  Change a rate between two attempts. Each keeps its own price and source, and recalculation reproduces the stored amount. A model with no published rate shows no estimate.

**Later**  Automatic rate updates and local-inference equivalents.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Developers want comparable economics for hosted and local models without treating a reference price as an actual payment.

### Expected behavior

- **NS-23A** Calculate official API equivalent and estimated actual AI expense separately.

Select model and date → Price measured units → Compare actual estimate.

A missing model rate or token class remains unpriced. Later rate changes must not rewrite the original calculation or turn missing usage into zero.

### Design view

```mermaid
flowchart TD
    A["Select model and date"] --> B["Price measured units"]
    B -->|Normal path| C["Compare actual estimate"]
    B -->|Exception| D["Model rate unavailable"]
```

#### Example in the preview

- **API equivalent** · USD 0.156
- **Allocated cost** · USD 0.066
- **Rate basis** · Versioned per model

![Architecture context for F28](../../atlas/figures/17.en.svg)

[Component contract](../../architecture/pricing.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Change rates between attempts. Recalculate each request from its provider, model, unit classes, date and source, then compare to the immutable original.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V12**  Replay the ledger, change rates between retries and omit one model identity in a separate run.

The original four calls total 105,500 tokens, 0.150 equivalent and 0.063 estimated actual USD. Original rates remain reproducible. Unknown usage is visible.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
