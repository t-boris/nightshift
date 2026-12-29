---
type: feature
id: f50-existing-repository-onboarding-and-comparison
title: P2.16 · F50 Existing repository onboarding and comparison
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-12B · NS-12C · V34 · V05 · docs/architecture/exploration.md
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

# P2.16 · F50 Existing repository onboarding and comparison

## Idea

**Delivery**  P2.16 · Further development

**Requires**  [F49](../f49-x-ray-component-map-and-source-navigation/overview.md) · [F29](../f29-budget-limits-and-atomic-reservations/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A maintainer connecting a long-lived project needs a bounded analysis of chosen code, Markdown, diagrams, PDFs and history while preserving component identity.

### Expected behavior

- **NS-12B** Compare code, Markdown, PDFs, diagrams and history across permitted sources and preserve component history.
- **NS-12C** On first connection, let the developer choose analysis depth after comparing time and cost estimates for each scope. Show actual coverage and estimate later expansions separately.

Choose history depth → Review estimate and exclusions → Compare revisions.

When limits are reached, retain completed ranges and uncovered sources. A moved file must not erase component history or imply new behavior.

### Design view

```mermaid
flowchart TD
    A["Choose history depth"] --> B["Review estimate and exclusions"]
    B -->|Normal path| C["Compare revisions"]
    B -->|Exception| D["Analysis budget exhausted"]
```

#### Example in the preview

- **History** · Last 5 years
- **Sources** · Code + Markdown + PDF
- **Excluded** · Private client notes

![Architecture context for F50](../../atlas/figures/14.en.svg)

[Component contract](../../architecture/exploration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Import selected paths from a five-year repository, exclude a private PDF and stop at the cost cap. Resume and compare the component across a move.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V34**  Connect the five-year project with a store check introduced two years ago and a missing decision record. Compare all three forecasts. Choose current state, then add 90 days. Finally include the introducing commit.

No analysis starts just by comparing forecasts. The first two searches cannot date the change. The last finds the commit and leaves the motive unresolved. Only approved work counts. The summary separates missing evidence, the start of metering and the expense of analyzing old records today.

**V05**  Rename a folder, remove evidence for a dynamic dependency and compare UI Studio with an approved mockup.

No new logical component appears from the name. The edge stays unresolved. UI evidence identifies role, build and tolerance.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
