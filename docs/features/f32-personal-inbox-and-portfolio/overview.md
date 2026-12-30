---
type: feature
id: f32-personal-inbox-and-portfolio
title: P2.19 · F32 Catch-up since the last visit
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-01A · NS-01B · V01 · docs/architecture/orders.md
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
updated: 2026-12-30
---

# P2.19 · F32 Catch-up since the last visit

## Idea

**Delivery**  P2.19 · Team platform · Stage 2 · Three people, one project

**Requires**  [F33](../f33-activity-tabs-and-project-selection/overview.md) · [F05](../f05-projects-invitations-and-overlapping-teams/overview.md) · [F09](../f09-online-history-and-data-ownership/overview.md) · [F27](../f27-usage-ledger-and-cost-drill-down/overview.md)

**Also needs**  [F84 Tell me when work finishes, fails or gets stuck](../tell-me-when-work-finishes-fails-or-gets/overview.md)

**Build at this stage**  The "All projects" page becomes the catch-up. Each card says what finished, failed and waits since this person last opened the project, and by whom, with the last activity and this month's spend, counted by the service per project. Cards sort by attention, activity, last opened or name and can be searched. A project can be archived: out of the menu, cards and counts, with records and costs kept. The inbox groups items by project, shows requests for one's review, follows the chosen project and lets a workflow gate be approved in place.

**Pass this stage**  Leave tasks running overnight in two projects, one of them shared; a teammate merges something meanwhile. In the morning on a phone the project with the open question is first and says what finished, what failed and what the teammate did. Answer from the card. Open the project and return: only its marks are gone. Archive the other: it leaves the menu and counts, and its spend stays in Costs.

**Later**  Favourites, saved filters, a check with 500 projects.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer returning after an overnight run needs the exact unresolved question, recent changes, active resources and costs across hundreds of projects.

### Expected behavior

- **NS-01A** Show personal changes since the last visit, unresolved decisions, progress, resources and costs.
- **NS-01B** Navigate a large portfolio by search, favorites, saved filters, last access, activity, archive and attention.

Open since last visit → Filter attention → Jump to waiting step.

An archived or inaccessible project must not leak through a favorite, count or cached result. Preserve unread attention until the user actually opens it.

### Design view

```mermaid
flowchart TD
    A["Open since last visit"] --> B["Filter attention"]
    B -->|Normal path| C["Jump to waiting step"]
    B -->|Exception| D["Project access changed"]
```

#### Example in the preview

- **Your inbox** · 3 decisions pending
- **Last visit** · Yesterday · 18:10
- **Retail · F17** · Review a role mismatch

![Architecture context for F32](../../atlas/figures/04.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Use 500 projects, save a filter and mark a favorite. Open the waiting question on a phone, return to the same list and revoke project access.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V01**  Seed 500 projects, two teams, a private project, two tabs and one overnight task. Run a portfolio action.

Navigation preserves context. Visit order differs from activity. Rights, costs and results remain separate per project.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
