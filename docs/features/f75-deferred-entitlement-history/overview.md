---
type: feature
id: f75-deferred-entitlement-history
title: P2.34 · F75 Deferred entitlement history
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-29D · NS-29E · V32 · V33 · docs/architecture/market.md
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

# P2.34 · F75 Deferred entitlement history

## Idea

**Delivery**  P2.34 · Further development · Parked, outside the active plan

**Requires**  [F74](../f74-deferred-commercial-offer-comparison/overview.md)

Keep this for reference only. Do not implement sales or introduce payments without a new product decision.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

If commercial offers are authorized later, participants would need immutable accepted terms and a record of versions already received.

### Expected behavior

- **NS-29D** Compare offers and keep the accepted terms.
- **NS-29E** Preserve use of received versions after a subscription ends in all existing and future projects. Repeat downloads depend on the author maintaining the component in the library.

Inspect agreed terms → End coverage → Verify retained version.

Keep this model outside current registration, usage accounting and free library access. An expired agreement cannot silently grant a new release.

### Design view

```mermaid
flowchart TD
    A["Inspect agreed terms"] --> B["End coverage"]
    B -->|Normal path| C["Verify retained version"]
    B -->|Exception| D["Commercial features deferred"]
```

#### Example in the preview

- **Agreement** · Synthetic example
- **Received** · v2 · retained
- **Later release** · v3 · outside coverage

![Architecture context for F75](../../atlas/figures/20.en.svg)

[Component contract](../../architecture/market.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Use synthetic terms only. End coverage, inspect a previously received version and distinguish a later release without taking a payment.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V32**  Test the accepted offer with a release just before the update cutoff and another just after. Change the listing and try acquiring an already covered component.

Only the first update qualifies under the original window. The purchase retains its original terms. Existing coverage is visible. The project records the acquisition once and the AI ledger remains unchanged.

**V33**  End coverage, download a previously received version again, then remove the component from the library and try again.

The supported component can be downloaded again. After removal, the buyer can use retained copies in existing and new projects. Updates and hosted access require active coverage.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
