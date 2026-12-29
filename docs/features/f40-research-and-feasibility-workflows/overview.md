---
type: feature
id: f40-research-and-feasibility-workflows
title: P2.10 · F40 Research and feasibility workflows
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-09B · V03 · docs/architecture/exploration.md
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

# P2.10 · F40 Research and feasibility workflows

## Idea

**Delivery**  P2.10 · Further development

**Requires**  [F39](../f39-discovery-before-a-project-exists/overview.md) · [F29](../f29-budget-limits-and-atomic-reservations/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A product lead wants to combine client evidence, technical feasibility and economic hypotheses in a bounded investigation.

### Expected behavior

- **NS-09B** Combine product, client, feasibility and economic research into workflows.

Frame research question → Compare sources and estimates → Save recommendation.

Label missing evidence and disagreements. A stopped study retains its partial results and cost without turning an assumption into a requirement.

### Design view

```mermaid
flowchart TD
    A["Frame research question"] --> B["Compare sources and estimates"]
    B -->|Normal path| C["Save recommendation"]
    B -->|Exception| D["Source no longer accessible"]
```

#### Example in the preview

- **Hypothesis** · Adapt the existing report
- **Evidence** · 2 interviews · 1 API
- **Research limit** · USD 2.00

![Architecture context for F40](../../atlas/figures/14.en.svg)

[Component contract](../../architecture/exploration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Compare building and adapting a report. Remove a supporting interview, recalculate confidence and keep the original source revision visible to its authorized audience.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V03**  Resume an unassigned Discovery with another agent. Introduce conflicting interview answers. Link selected results to a project.

Both positions and uncertainty survive. Only authorized decisions transfer. Spend is counted once.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
