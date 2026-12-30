---
type: feature
id: f49-x-ray-component-map-and-source-navigation
title: P2.42 · F49 Project map checked against the code
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-12A · V05 · docs/architecture/exploration.md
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
updated: 2026-12-30
---

# P2.42 · F49 Project map checked against the code

## Idea

**Delivery**  P2.42 · Team platform · Stage 5 · Knowledge and reuse

**Requires**  [F36](../f36-project-repository-and-multi-repository-map/overview.md) · [F35](../f35-work-items-and-evidence-links/overview.md) · [F50](../f50-existing-repository-onboarding-and-comparison/overview.md)

**Also needs**  [F82 Model, mode and skills for every task and workflow step](../model-mode-and-skills-for-every-task-and/overview.md)

**Build at this stage**  "Map this project" starts one investigation in the project folder with a NightShift skill. The agent returns components and connections; each connection carries repository, revision, path, line and how it was seen. The computer then checks every place: the file exists at that revision and the line holds the named thing. A connection that fails is kept as unresolved, never drawn as fact. A Map section shows them, with the cited lines fetched from a computer on demand and links to GitHub. The map is marked out of date when the default branch moves.

**Pass this stage**  Map NightShift itself and follow a button to its route and its function, opening the cited lines of each connection. Rename a folder and map again: the same components, new paths. Remove an import: the connection becomes unresolved.

**Later**  History of components with cost, links from a component to work items, refreshing only what changed, comparison of documents and code.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An engineer needs an evidence-backed path from a UI action to an API, component and definition. Keep the folder tree available as a separate navigation mode.

### Expected behavior

- **NS-12A** Derive logical maps from code, contracts and explicit build or deployment evidence. Support navigation to definitions and back to requirements.

Select entry point → Follow documented edge → Open source definition.

If evidence disappears, mark the relationship unresolved. Never infer a logical edge from a directory name or file proximity.

### Design view

```mermaid
flowchart TD
    A["Select entry point"] --> B["Follow documented edge"]
    B -->|Normal path| C["Open source definition"]
    B -->|Exception| D["Dynamic call unresolved"]
```

#### Example in the preview

- **Entry point** · Report screen
- **Contract** · GET /stores/{id}
- **Definition** · ReportPolicy · line 38

![Architecture context for F49](../../atlas/figures/14.en.svg)

[Component contract](../../architecture/exploration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Rename a folder, then remove an explicit build edge and compare the maps. Show source locations and unresolved dynamic calls.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V05**  Rename a folder, remove evidence for a dynamic dependency and compare UI Studio with an approved mockup.

No new logical component appears from the name. The edge stays unresolved. UI evidence identifies role, build and tolerance.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
