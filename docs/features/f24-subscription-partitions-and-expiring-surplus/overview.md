---
type: feature
id: f24-subscription-partitions-and-expiring-surplus
title: P2.45 · F24 Subscriptions of a shared project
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
priority: low
updated: 2026-12-30
---

# P2.45 · F24 Subscriptions of a shared project

## Idea

**Delivery**  P2.45 · Team platform · Stage 6 · Shared capacity and people outside

**Requires**  [F30](../f30-subscription-attribution-and-corrections/overview.md) · [F23](../f23-optional-idle-capacity-lending/overview.md)

**Also needs**  [F83 Know and respect the limits of each subscription](../know-and-respect-the-limits-of-each-subscription/overview.md)

**Build at this stage**  The project page shows the subscriptions its members bring: per person which plans, what is known of the current window, when it resets, and how the month's price splits over the project's work. A member may mark a part of a plan as available to the project. Work started by others can be sent to that member's computer only within that part, and only once agent runs on offered computers exist (F23, later).

**Pass this stage**  Three members with their plans: the project shows three lines with resets, and shares that sum to the price of each plan. Mark 20% of one plan as available: the page shows it, and nothing runs on it until its owner also offers a computer.

**Later**  Reserves, surplus that expires before a reset, one plan split across several teams, forecasts.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
