---
type: feature
id: f51-ui-studio-and-approved-preview-criteria
title: P3.12 · F51 Approved previews and screenshots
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
priority: high
updated: 2026-12-30
---

# P3.12 · F51 Approved previews and screenshots

## Idea

**Delivery**  P3.12 · Product record, calls and communication · Stage 2 · From a call to work

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md) · [F62](../f62-scenario-authoring-and-test-execution/overview.md)

**Also needs**  [F92 A change is delivered as a pull request](../a-change-is-delivered-as-a-pull-request/overview.md)

**Build at this stage**  A work item can name a preview: an HTML file in its repository. A member opens it on the work item's page, in the sandbox used for the files of a call, and approves it; the approval is bound to the content of the file. An item marked "needs a preview" cannot become ready without one, and a changed file shows the approval as out of date. After implementation a screenshot check runs the computer's own headless browser on declared addresses at desktop and phone width. The pictures are kept as evidence, shown beside the approved preview and attached to the pull request.

**Pass this stage**  Approve a preview and edit the file: the item says "approved for the earlier version" and cannot become ready. Approve again, implement and run the screenshot check: two pictures next to the preview, with their revision. A failing behaviour check still blocks review although the pictures look right.

**Later**  Comparison within a tolerance, criteria made from the preview, prototypes before a feature exists, links for clients.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
