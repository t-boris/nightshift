---
type: feature
id: f24-subscription-partitions-and-expiring-surplus
title: P2.14 · F24 Subscription partitions and expiring surplus
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-19D · NS-19E · NS-19F · V23 · docs/architecture/routing.md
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

# P2.14 · F24 Subscription partitions and expiring surplus

## Idea

**Delivery**  P2.14 · Further development

**Requires**  [F21](../f21-priority-queue-and-member-rotation/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An owner needs one account ceiling across machines, explicit team shares and voluntary redistribution of unused allowances before reset.

### Expected behavior

- **NS-19D** Let an owner share unused quota automatically before reset per subscription, with a configurable time window and personal reserve.
- **NS-19E** Let an owner split one subscription across teams and independently authorize use of surplus between selected teams.
- **NS-19F** Forecast available surplus from usage history, queue, schedule and time to reset. Let the owner protect each team's reserve.

Split pool across teams → Forecast spare quota → Lend until reset.

Insufficient usage evidence or a new reservation reduces available surplus. Never offer the same capacity to two teams or dip into a protected reserve.

### Design view

```mermaid
flowchart TD
    A["Split pool across teams"] --> B["Forecast spare quota"]
    B -->|Normal path| C["Lend until reset"]
    B -->|Exception| D["Forecast confidence too low"]
```

#### Example in the preview

- **Retail** · 60% · 14 units spare
- **Atlas** · 40% · 5 waiting
- **Owner reserve** · 10 units protected

![Architecture context for F24](../../atlas/figures/18.en.svg)

[Component contract](../../architecture/routing.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Compare demand forecasts with an active queue. Race two claims against the last spare unit, advance the provider window and reconcile both team totals.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V23**  Replay the first four rows of the USD 100 subscription across two computers. Apply the owner estimate, deliver the partial breakdown twice and inspect the result as a project member. Repeat with an incompatible billing period.

Every revision totals USD 100. Unallocated expense moves from 100 to 20 to 5 to 0. The provisional split is 51, 34 and 15. The estimate stays labeled, duplicate evidence adds no cost or calls, and private activity stays hidden. Mismatched periods cannot establish a share.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
