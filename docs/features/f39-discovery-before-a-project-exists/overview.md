---
type: feature
id: f39-discovery-before-a-project-exists
title: P1.29 · F39 Discovery before a project exists
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-09A · V03 · docs/architecture/exploration.md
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

# P1.29 · F39 Discovery before a project exists

## Idea

**Delivery**  P1.29 · Personal platform · Stage 4

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md)

**Build at this stage**  Open a private discovery space before any project or repository exists. Keep conversations, notes and candidate requirements there and promote only approved items into a project's work items.

**Pass this stage**  Record two incompatible rules, defer one question and promote the approved scope. The work item links back to the passage each requirement came from.

**Later**  Resuming discovery under another agent and sharing with a team.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A product owner needs to investigate an idea privately, resume with another agent and decide later whether to turn it into a project.

### Expected behavior

- **NS-09A** Start Discovery before a project and retain questions, decisions, rejected options, deferred and unexplored topics.

Start private D8 → Compare conflicting answers → Promote approved scope.

Keep rejected, deferred and unexplored topics distinct. Confirm the destination audience before promoting sources or sharing excerpts.

### Design view

```mermaid
flowchart TD
    A["Start private D8"] --> B["Compare conflicting answers"]
    B -->|Normal path| C["Promote approved scope"]
    B -->|Exception| D["Conflicting evidence"]
```

#### Example in the preview

- **Interview A** · Managers see all stores.
- **Interview B** · One store per manager.
- **Deferred** · Regional access

![Architecture context for F39](../../atlas/figures/14.en.svg)

[Component contract](../../architecture/exploration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Record two incompatible store rules and defer the regional role. Resume under another agent and show exactly which decision reached F17.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V03**  Resume an unassigned Discovery with another agent. Introduce conflicting interview answers. Link selected results to a project.

Both positions and uncertainty survive. Only authorized decisions transfer. Spend is counted once.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
