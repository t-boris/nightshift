---
type: feature
id: f73-reuse-comparison-and-adoption-modes
title: P4.06 · F73 Look for earlier work before building
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-28A · NS-28B · V17 · docs/architecture/reuse.md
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

# P4.06 · F73 Look for earlier work before building

## Idea

**Delivery**  P4.06 · Knowledge, reuse and people outside · Stage 1 · Knowledge and reuse

**Requires**  [F72](../f72-versioned-packages-and-provenance/overview.md) · [F54](../f54-local-planning-complexity-and-risk-estimates/overview.md)

**Build at this stage**  Before something new is built: a workflow step "look for earlier work", offered in the workflow library, searches the team's repositories, work items and skills for something to reuse and returns candidates with their source, how they would have to be changed, and an estimate against building anew from the project's history.

**Pass this stage**  Ask for a feature that an earlier work item already delivered in another repository of the project: the step finds it with its pull request and proposes to adapt it; the estimate shows both ways with the number of items it rests on.

**Later**  Copy, reference or managed dependency as ways of adopting, advisories when a reused piece has a defect, transfer between languages.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Developers need to compare reuse, adaptation and fresh work across stacks and choose Copy, Reference or Managed Dependency with visible trade-offs.

### Expected behavior

- **NS-28A** Compare eligible existing solutions, adaptation and fresh implementation. Support Copy, Reference and Managed Dependency.
- **NS-28B** Transfer knowledge across stacks and compare forecast with observed effort.

Compare eligible options → Choose integration mode → Compare actual effort.

A revoked or incompatible dependency cannot silently change the pinned result. Exclude ineligible alternatives and record unresolved migration costs.

### Design view

```mermaid
flowchart TD
    A["Compare eligible options"] --> B["Choose integration mode"]
    B -->|Normal path| C["Compare actual effort"]
    B -->|Exception| D["Pinned version incompatible"]
```

#### Example in the preview

- **Options** · Copy · Reference · Managed
- **Adaptation** · 6 h estimated
- **Fresh build** · 14 h estimated

![Architecture context for F73](../../atlas/figures/20.en.svg)

[Component contract](../../architecture/reuse.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Apply the same rule in a different stack. Compare each mode after publishing an update and reconcile forecast against measured effort.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V17**  Resolve a nested package across two libraries with a repeated origin, fork and restricted dependency. Transfer allowed tests to a different stack.

No conflated histories or double counting. Missing parts are visible. Recompute tests on the new implementation. Propagate only permitted corrections.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
