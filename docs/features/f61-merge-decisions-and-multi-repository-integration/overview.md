---
type: feature
id: f61-merge-decisions-and-multi-repository-integration
title: P1.15 · F61 Merge decisions and multi-repository integration
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-17E · NS-17F · V19 · V20 · docs/architecture/workflows.md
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

# P1.15 · F61 Merge decisions and multi-repository integration

## Idea

**Delivery**  P1.15 · Personal platform · Stage 1

**Requires**  [F60](../f60-risk-based-final-review/overview.md)

**Build at this stage**  Integrate an approved task in one repository under an explicit owner decision. Verify the resulting revision and stop when the base changes.

**Pass this stage**  Merge in a disposable repository, verify the integrated revision, then exercise a moved-base conflict without overwriting another change.

**Later**  Automatic merge decisions and coordinated multi-repository integration.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A maintainer needs squash by default and separate Automatic, Conditional or Manual authority for merging tested task branches.

### Expected behavior

- **NS-17E** Default to squash merge and allow a project to choose another supported method. Preserve intermediate commits on the task branch.
- **NS-17F** Default merge decisions to Automatic. Support Conditional and Manual at project level and overrides by task type.

Check exact revisions → Evaluate merge mode → Verify integrated revisions.

A moved base or partial merge pauses dependent delivery. Reconcile completed repositories before continuing and never repeat an already observed merge.

### Design view

```mermaid
flowchart TD
    A["Check exact revisions"] --> B["Evaluate merge mode"]
    B -->|Normal path| C["Verify integrated revisions"]
    B -->|Exception| D["API base moved"]
```

#### Example in the preview

- **Mode** · Automatic
- **Strategy** · Squash
- **Repositories** · web + api · 3 commits each

![Architecture context for F61](../../atlas/figures/15.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Squash three task commits in each of two repositories. Change the base in one, require fresh checks and compare Automatic, Conditional and Manual outcomes.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V19**  Prepare three checkpoints in each of two disposable repositories for one task. Authorize the default merge. Temporarily block the second merge, then retry. Choose a different supported method in a separate project and exercise it.

The partial result is visible. Each main branch ultimately gains one descriptive commit for the task. All six checkpoint IDs remain reachable on the original task branches. The other project uses its chosen method. Neither project's merge permissions change.

**V20**  In a new project, leave one task type at the default mode, set another to Conditional and a third to Manual. Run each with passing checks and merge rights. Repeat with a failed required check, a revoked grant and a changed candidate.

Automatic allows the agent to merge or defer with a reason. Conditional waits for the last configured condition. Manual requires an authorized person's approval for the exact revision. Failed checks, revoked rights and stale decisions prevent execution in every mode. Changing the mode leaves the Git method unchanged.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
