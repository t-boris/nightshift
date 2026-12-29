---
type: feature
id: f51-ui-studio-and-approved-preview-criteria
title: P2.17 · F51 UI Studio and approved Preview criteria
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-13A · NS-13B · V05 · docs/architecture/exploration.md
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

# P2.17 · F51 UI Studio and approved Preview criteria

## Idea

**Delivery**  P2.17 · Further development

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md) · [F49](../f49-x-ray-component-map-and-source-navigation/overview.md) · [F62](../f62-scenario-authoring-and-test-execution/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Designers and reviewers need to distinguish an exploratory prototype, the feature Preview and running code. Acceptance must preserve chosen fidelity and behavior.

### Expected behavior

- **NS-13A** Distinguish an interactive prototype, feature-specific Preview and running code in UI Studio.
- **NS-13B** Convert approved behavior and fidelity constraints into testable criteria.

Compare three views → Accept Preview P3 → Generate testable criteria.

A later preview cannot inherit approval. Keep evidence of which revision was reviewed, and require explicit confirmation of proposed criteria.

### Design view

```mermaid
flowchart TD
    A["Compare three views"] --> B["Accept Preview P3"]
    B -->|Normal path| C["Generate testable criteria"]
    B -->|Exception| D["P4 needs new approval"]
```

#### Example in the preview

- **Prototype** · Explore store filters
- **Preview P3** · Manager · one store
- **Running build** · Direct API check pending

![Architecture context for F51](../../atlas/figures/14.en.svg)

[Component contract](../../architecture/exploration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Approve P3 with a role-specific action, create P4 and compare running behavior on desktop and mobile. Verify the old approval remains bound to P3.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V05**  Rename a folder, remove evidence for a dynamic dependency and compare UI Studio with an approved mockup.

No new logical component appears from the name. The edge stays unresolved. UI evidence identifies role, build and tolerance.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
