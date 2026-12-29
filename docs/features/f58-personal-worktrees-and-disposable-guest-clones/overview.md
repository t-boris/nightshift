---
type: feature
id: f58-personal-worktrees-and-disposable-guest-clones
title: P0.09 · F58 Personal worktrees and disposable guest clones
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-17A · NS-18D · V28 · V19 · docs/architecture/workers.md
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
priority: critical
updated: 2026-12-29
---

# P0.09 · F58 Personal worktrees and disposable guest clones

## Idea

**Delivery**  P0.09 · Local MVP

**Requires**  [F12](../f12-pairing-device-identity-and-revocation/overview.md)

**Build at this stage**  Let the owner explicitly select a local Git repository, from the command line or the menu app. Prepare a separate task branch and worktree at the recorded base. Preserve changes until reviewed. List finished worktrees and remove them once their change is on the task branch.

**Pass this stage**  Start from a dirty owner checkout. After a task edit and cancellation, the original checkout is untouched and the changed files remain recoverable. Removing finished worktrees keeps every task branch and refuses a directory that holds unsaved work.

**Later**  Parallel slots, guest clones for teammates, multi-repository coordination and automatic remote handoff.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Developers need separate task branches and isolated mutable resources. Delegated work starts from a fresh authorized GitHub clone on the host, independent of its owner's checkout.

### Expected behavior

- **NS-17A** Support personal checkouts, parallel branches or worktrees, isolated mutable resources and multi-repository integration.
- **NS-18D** For teammates with shared GitHub access, use a fresh task clone and verify cleanup after delivery or termination.

Verify repository access → Create isolated task clone → Confirm cleanup.

Quarantine failed cleanup or the only unpublished copy. On reconnect, remove task-owned processes, files, credentials and caches after recovery and verify the result.

### Design view

```mermaid
flowchart TD
    A["Verify repository access"] --> B["Create isolated task clone"]
    B -->|Normal path| C["Confirm cleanup"]
    B -->|Exception| D["Cleanup pending on Jo’s host"]
```

#### Example in the preview

- **Source** · retail/api · 27bba2
- **Workspace** · Guest clone · J18
- **Task branch** · task/F17-api

![Architecture context for F58](../../atlas/figures/11.en.svg)

[Component contract](../../architecture/workers.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Start two tasks on the same repository, dirty the owner's checkout, interrupt deletion and reconnect. Verify unique environments, surviving owner files and an empty guest workspace.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V28**  Use the Retail rules with Maya's laptop off. Start a feature from her phone. Approve pull requests for that run. Try a second run and a different project. Approve a release, then change the build or revoke the grant before execution.

Branch creation and checkpoint pushes proceed within scope. The pull request approval applies only to the first run. Automatic merge cannot override the prohibition. Only the release workflow may request publication. A changed build or revoked grant blocks the old approval. History identifies the rule, actor, target and result.

**V19**  Prepare three checkpoints in each of two disposable repositories for one task. Authorize the default merge. Temporarily block the second merge, then retry. Choose a different supported method in a separate project and exercise it.

The partial result is visible. Each main branch ultimately gains one descriptive commit for the task. All six checkpoint IDs remain reachable on the original task branches. The other project uses its chosen method. Neither project's merge permissions change.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
