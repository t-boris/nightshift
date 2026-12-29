---
type: feature
id: f33-activity-tabs-and-project-selection
title: P2.07 · F33 Activity tabs and project selection
status: backlog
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
priority: medium
updated: 2026-12-29
---

# P2.07 · F33 Activity tabs and project selection

## Idea

**Delivery**  P2.07 · Further development

**Requires**  [F32](../f32-personal-inbox-and-portfolio/overview.md)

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
