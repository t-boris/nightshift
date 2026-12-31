---
type: feature
id: f33-activity-tabs-and-project-selection
title: P2.02 · F33 Addresses and tabs for every screen
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-02A · NS-02B · V01 · docs/architecture/orders.md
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

# P2.02 · F33 Addresses and tabs for every screen

## Idea

**Delivery**  P2.02 · Team platform · Stage 1 · Foundations for sharing

**Requires**  [F55](../f55-cockpit-operator-questions-and-replanning/overview.md)

**Build at this stage**  The address carries the top-level page or the project, its section (and the tab of Settings) and the opened item, so reload, Back and Forward, a second window and a link sent to a teammate each open the same place, for those who may see it; the browser's storage no longer decides which project is open. The tab strip holds work items, workflow runs, calls and agent conversations as well as tasks. The draft of a new task is kept per project. A notification opens the address of its item.

**Pass this stage**  Open Settings › Costs of project A in one window and Tasks of project B in another and reload both: each returns to its own screen. Open a task, a work item and a run as tabs and close the run's tab: the run goes on. Send a work item's link to a teammate: it opens the same item; a person outside the project gets "not found".

**Later**  Choosing several projects at once, one action across projects, saved selections.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Developers moving between costs, tests and work queues need independent tabs and explicit one, many or all-project scopes.

### Expected behavior

- **NS-02A** Provide independent activity pages and tab state, reachable project-first or activity-first.
- **NS-02B** Support single, multiple and all eligible project selections across activities.

Open activity → Choose eligible projects → Restore independent tab.

When eligibility changes, remove unauthorized entries from aggregates and show the narrowed scope before bulk work. An empty selection cannot silently mean all.

### Design view

```mermaid
flowchart TD
    A["Open activity"] --> B["Choose eligible projects"]
    B -->|Normal path| C["Restore independent tab"]
    B -->|Exception| D["Selection no longer available"]
```

#### Example in the preview

- **Costs** · Retail + Atlas
- **Tests** · Retail only
- **New tab** · All eligible projects

![Architecture context for F33](../../atlas/figures/04.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Open costs for two projects and tests for one. Reload, change the test selection and compare both filters and back navigation.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V01**  Seed 500 projects, two teams, a private project, two tabs and one overnight task. Run a portfolio action.

Navigation preserves context. Visit order differs from activity. Rights, costs and results remain separate per project.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
