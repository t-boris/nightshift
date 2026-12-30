---
type: feature
id: f24-subscription-partitions-and-expiring-surplus
title: P2.17 · F24 A share of a subscription for the project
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
priority: critical
updated: 2026-12-30
---

# P2.17 · F24 A share of a subscription for the project

## Idea

**Delivery**  P2.17 · Team platform · Stage 2 · People and shared computers

**Requires**  [F30](../f30-subscription-attribution-and-corrections/overview.md) · [F23](../f23-optional-idle-capacity-lending/overview.md)

**Also needs**  [F83 Know and respect the limits of each subscription](../know-and-respect-the-limits-of-each-subscription/overview.md)

**Build at this stage**  A subscription that runs on a lent computer is shared within a part its owner sets: a share of the plan's window or an amount per week for the project. The project's Settings › Costs shows the subscriptions its members bring: whose, which agent, what is known of the current window, when it resets and how the month's price splits over the project's work. Work started by others stops at the lent part and waits or moves to a fallback, and never switches to paid use of the owner's key. The owner keeps a reserve for their own work.

**Pass this stage**  Three members with their plans: the project shows three lines with resets, and shares that sum to the price of each plan. Lend 20% of one plan: teammates' runs on that computer stop at the part with "lent part used, resets 14:00", the owner's own work goes on. A run paid by an API key is never started for a guest unless its owner allowed that with an amount.

**Later**  Surplus that expires before a reset offered to low-priority work, one plan split over several projects, forecasts.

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
