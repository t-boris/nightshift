---
type: feature
id: f73-reuse-comparison-and-adoption-modes
title: P2.31 · F73 Reuse comparison and adoption modes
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
priority: medium
updated: 2026-12-29
---

# P2.31 · F73 Reuse comparison and adoption modes

## Idea

**Delivery**  P2.31 · Further development

**Requires**  [F72](../f72-versioned-packages-and-provenance/overview.md) · [F28](../f28-rate-snapshots-and-api-equivalent/overview.md)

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
