---
type: feature
id: f35-work-items-and-evidence-links
title: P1.08 · F35 Work items and evidence links
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-04B · V18 · docs/architecture/orders.md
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

# P1.08 · F35 Work items and evidence links

## Idea

**Delivery**  P1.08 · Personal platform · Stage 1

**Requires**  [F09](../f09-online-history-and-data-ownership/overview.md) · [F36](../f36-project-repository-and-multi-repository-map/overview.md)

**Build at this stage**  Create a feature or bug in the single local project with criteria, decisions, links to sessions, changes and test evidence.

**Pass this stage**  Choose a pending NightShift change and navigate from its acceptance criterion to the linked run and test result.

**Later**  Cross-project templates, external client views and cost rollups.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An engineer needs a single feature dossier connecting decisions, questions, sources, criteria, previews, tests, releases and cost without copying private content.

### Expected behavior

- **NS-04B** Keep requirements, questions, decisions, sources, research, Preview, changes, tests, costs and history connected.

Create F17 → Attach approved evidence → Traverse history.

A target revision change marks dependent proof stale. Hide inaccessible evidence even when the parent feature remains visible.

### Design view

```mermaid
flowchart TD
    A["Create F17"] --> B["Attach approved evidence"]
    B -->|Normal path| C["Traverse history"]
    B -->|Exception| D["Approved evidence is stale"]
```

#### Example in the preview

- **Source** · D8 · store policy
- **Design** · P3 · accepted
- **Check** · AC3 · test failed

![Architecture context for F35](../../atlas/figures/04.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Link D8, P3 and a failing API check. Replace P3, inspect the prior acceptance and confirm a client cannot open an internal link.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V18**  Trace an incident from a delivered version to its originating decision, tests and costs. Reuse an authorized rule from a team library with sales disabled.

New scope and a regression follow separate histories. The consuming project can trace its imported version and measure adaptation work without purchase or billing steps.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
