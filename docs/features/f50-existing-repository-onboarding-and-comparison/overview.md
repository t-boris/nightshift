---
type: feature
id: f50-existing-repository-onboarding-and-comparison
title: P4.03 · F50 Read this repository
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
priority: low
updated: 2026-12-30
---

# P4.03 · F50 Read this repository

## Idea

**Delivery**  P4.03 · Knowledge, reuse and people outside · Stage 1 · Knowledge and reuse

**Requires**  [F36](../f36-project-repository-and-multi-repository-map/overview.md) · [F29](../f29-budget-limits-and-atomic-reservations/overview.md)

**Build at this stage**  "Read this repository" in a project's Settings › Repositories: for a repository of the project the computer measures three depths for free with Git (the current state, plus 90 days of history, all history), and the site shows a token and cost range for each from the project's own priced history. Nothing runs until one is chosen. The reading is one investigation under its own limit. It produces a brief (what the project is, how to build and test it on each system, its conventions, where documents and code disagree, with places) and a list of what was read and skipped. The brief is shown on the project's Overview, every manager of the project gets it at its start, and it can be proposed as a pull request to the repository's agent instructions.

**Pass this stage**  Add an old repository: three estimates and no attempt yet. Choose the current state with a low limit: the reading stops, names the limit and keeps what it covered; raise the limit and finish. Ask a manager a convention question: it answers from the brief. Ask for 90 more days: a separate estimate and a separate usage line.

**Later**  Comparison across sources and history of components (with F49), PDFs and diagrams, standing exclusions.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
