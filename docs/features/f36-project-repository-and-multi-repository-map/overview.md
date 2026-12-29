---
type: feature
id: f36-project-repository-and-multi-repository-map
title: P1.07 · F36 Project Repository and multi-repository map
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-07A · V19 · docs/architecture/orders.md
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

# P1.07 · F36 Project Repository and multi-repository map

## Idea

**Delivery**  P1.07 · Personal platform · Stage 1

**Requires**  [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md) · [F58](../f58-personal-worktrees-and-disposable-guest-clones/overview.md)

**Build at this stage**  Register the NightShift repository and record exact base, task branch and review revisions under the local owner's existing Git permissions.

**Pass this stage**  Resolve a branch to its commit. Move the base and require a refresh before applying stale work.

**Later**  Multi-repository orchestration and organization-wide project roles.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A maintainer needs a central home for engineering decisions plus precise links to code, documents, branches and pull requests in several repositories.

### Expected behavior

- **NS-07A** Select a central Project Repository and link code, documents, branches and pull requests across repositories.

Select Project Repository → Map web and API → Pin base revisions.

Treat a moved branch, missing repository or changed access as a mapping conflict. Never silently redirect writes to a similarly named remote.

### Design view

```mermaid
flowchart TD
    A["Select Project Repository"] --> B["Map web and API"]
    B -->|Normal path| C["Pin base revisions"]
    B -->|Exception| D["API grant is read only"]
```

#### Example in the preview

- **Project Repository** · retail/spec
- **Web** · retail/web · d31e6a
- **API** · retail/api · 27bba2

![Architecture context for F36](../../atlas/figures/11.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Connect two repositories with identical branch names. Record distinct commit identities, revoke write access to one and verify a scoped blocker.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V19**  Prepare three checkpoints in each of two disposable repositories for one task. Authorize the default merge. Temporarily block the second merge, then retry. Choose a different supported method in a separate project and exercise it.

The partial result is visible. Each main branch ultimately gains one descriptive commit for the task. All six checkpoint IDs remain reachable on the original task branches. The other project uses its chosen method. Neither project's merge permissions change.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
