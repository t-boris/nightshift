---
type: feature
id: f72-versioned-packages-and-provenance
title: P4.02 · F72 Skill versions and origin
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-27A · NS-27B · V17 · docs/architecture/reuse.md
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

# P4.02 · F72 Skill versions and origin

## Idea

**Delivery**  P4.02 · Knowledge, reuse and people outside · Stage 1 · Knowledge and reuse

**Requires**  [F70](../f70-personal-libraries-and-sharing-review/overview.md)

**Build at this stage**  Every library skill has numbered versions with a content hash; a repository skill is known by its commit. A launch records name, version or commit, hash and source of each skill, and the task shows what really ran. Two skills with one name and different content are shown as two, with their sources, instead of today's silent choice of one. A project or a launch default either follows the newest version or stays on a chosen one, and the skill shows where an older version is still in use.

**Pass this stage**  Edit a library skill twice and launch with v1 and with v3: each card names its version, and "start again" on the first uses v1. Change the same-named skill locally on one computer: the form shows both with their sources. Open a task from last week: its skill versions can still be opened.

**Later**  Bundles of skills with a workflow, dependencies between them, reuse compared with building anew (F73).

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A library maintainer needs nested packages, contributor-level rights, compatibility constraints and an origin graph across connected libraries.

### Expected behavior

- **NS-27A** Assemble nested packages with separate contributors, rights, versions, compatibility and dependencies.
- **NS-27B** Preserve origin across libraries and distinguish references from independent forks.

Assemble package → Resolve dependency graph → Pin version and origin.

Reject cycles and incompatible or restricted dependencies. Preserve separate fork identity even where a dependency reuses the same origin.

### Design view

```mermaid
flowchart TD
    A["Assemble package"] --> B["Resolve dependency graph"]
    B -->|Normal path| C["Pin version and origin"]
    B -->|Exception| D["Dependency cycle found"]
```

#### Example in the preview

- **Package** · Reporting kit v2
- **Dependencies** · 3 origins · 1 fork
- **Compatibility** · API v4

![Architecture context for F72](../../atlas/figures/20.en.svg)

[Component contract](../../architecture/reuse.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Resolve a diamond dependency across two libraries, a fork and a restricted component. Check attribution, diagnostics and reproducible resolution after an update.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V17**  Resolve a nested package across two libraries with a repeated origin, fork and restricted dependency. Transfer allowed tests to a different stack.

No conflated histories or double counting. Missing parts are visible. Recompute tests on the new implementation. Propagate only permitted corrections.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
