---
type: feature
id: f30-subscription-attribution-and-corrections
title: P1.22 · F30 Subscription attribution and corrections
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-23C · NS-23D · NS-23E · V23 · V24 · V25 · docs/architecture/economics.md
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

# P1.22 · F30 Subscription attribution and corrections

## Idea

**Delivery**  P1.22 · Personal platform · Stage 2

**Requires**  [F28](../f28-rate-snapshots-and-api-equivalent/overview.md)

**Build at this stage**  Enter each subscription's monthly price and attribute it to tasks and projects in proportion to their API-equivalent usage. Show the estimate separately from metered spend and keep a history of corrections.

**Pass this stage**  Allocate USD 80 across API equivalents 30 and 20 and get USD 48 and USD 32. Post the same correction twice and verify one adjustment.

**Later**  Several account owners, provider data for usage outside NightShift and team allocations.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An account owner needs one period expense shared across machines and beneficiaries, with an estimate for work outside NightShift and a clear correction history.

### Expected behavior

- **NS-23C** Estimate the NightShift share of a subscription automatically from reliable provider statistics, allow the owner to correct the outside share and show any unknown balance separately.
- **NS-23D** Split each subscription's attributable expense among beneficiaries in proportion to their API equivalents for the same account and period.
- **NS-23E** Automatically replace an owner's estimate with exact provider data for the same subscription and period. Notify the owner and retain both versions.

Estimate attributable share → Allocate by API equivalent → Reconcile provider data.

A provider account total alone cannot resolve the outside fraction. Keep unallocated amounts explicit when weights are incomplete and preserve previous statements.

### Design view

```mermaid
flowchart TD
    A["Estimate attributable share"] --> B["Allocate by API equivalent"]
    B -->|Normal path| C["Reconcile provider data"]
    B -->|Exception| D["Outside use unconfirmed"]
```

#### Example in the preview

- **Attributable** · USD 80.00
- **Retail · 60%** · USD 48.00
- **Atlas · 40%** · USD 32.00

![Architecture context for F30](../../atlas/figures/17.en.svg)

[Component contract](../../architecture/economics.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Allocate USD 80 across API equivalents 30 and 20. Check USD 48 and USD 32, then post an exact outside share twice and verify one correction.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V23**  Replay the first four rows of the USD 100 subscription across two computers. Apply the owner estimate, deliver the partial breakdown twice and inspect the result as a project member. Repeat with an incompatible billing period.

Every revision totals USD 100. Unallocated expense moves from 100 to 20 to 5 to 0. The provisional split is 51, 34 and 15. The estimate stays labeled, duplicate evidence adds no cost or calls, and private activity stays hidden. Mismatched periods cannot establish a share.

**V24**  Reproduce the two-project split with 100 calls per project. Swap the model mixes, then add an unrelated account's calls. Repeat with an unpriced model and with zero total API equivalent.

The USD 48 and USD 32 allocations swap with the model mixes. Calls on another subscription leave both unchanged. Missing rates or a zero denominator leave the unsupported expense unallocated. No request-count or token-count fallback occurs.

**V25**  Continue V23. Send an account total alone, then a confirmed outside share of 10% for the same period. Repeat the exact report and replay the earlier partial report.

The total alone leaves the estimate intact. The exact report automatically moves USD 5 from outside use to Retail (+3) and Atlas (+2). One owner notification links to both versions. The invoice, usage and API equivalents stay fixed. Neither replay reverses the correction or sends another notice.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
