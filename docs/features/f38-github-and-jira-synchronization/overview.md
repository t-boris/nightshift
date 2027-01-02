---
type: feature
id: f38-github-and-jira-synchronization
title: P2.23 · F38 GitHub issues and work items · Wave 1 pilot
status: done
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-07B · V06 · docs/architecture/orders.md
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
updated: 2027-01-01
---

# P2.23 · F38 GitHub issues and work items · Wave 1 pilot

## Idea

**Delivery**  P2.23 · Team platform · Stage 3 · From an issue to a merged pull request

**Requires**  [F36](../f36-project-repository-and-multi-repository-map/overview.md) · [F35](../f35-work-items-and-evidence-links/overview.md) · [F64](../f64-test-selection-and-ci-permissions/overview.md)

**Also needs**  [F89 One repository on many computers](../one-repository-on-many-computers/overview.md)

**Build at this stage**  GitHub issues are the team's list of work. In a project's Work items, for a repository on GitHub, a member picks open issues, or pastes an address, and each becomes a work item with title, description, checklist lines as criteria, labels and the link; importing again opens the same item. Taking an item assigns the issue to that member on GitHub, so two people's agents do not start the same work. A work item created in NightShift can be filed as an issue. Refresh shows both versions of a changed field before anything is replaced. Everything goes through the member's own `gh` on their computer, with a grant given there to write.

**Pass this stage**  In Work items of a project import an issue: one work item with a link back; import it again: the same item. Take it: the issue shows you as assignee, and a teammate who tries to take it is told who has it. Change the title on GitHub and locally, then refresh: both are shown. With every computer off the import waits and runs once later. File a local item as an issue with the connection cut midway: exactly one issue exists.

**Later**  Milestones and GitHub Projects, a GitHub App so that changes arrive with every computer off, other trackers.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Teams need selective imports, mapped creation and updates through a local adapter while preserving ownership and distinct remote identities.

### Expected behavior

- **NS-07B** Use local GitHub and Jira adapters for selected imports, mapped outbound creation and automatic updates, and explicit inbound refresh.

Map remote fields → Preview selected changes → Reconcile remote state.

Hold concurrent edits for review. A lost create response requires remote lookup before retry, and a deleted remote cannot silently erase the local record.

### Design view

```mermaid
flowchart TD
    A["Map remote fields"] --> B["Preview selected changes"]
    B -->|Normal path| C["Reconcile remote state"]
    B -->|Exception| D["Both sides edited the title"]
```

#### Example in the preview

- **Origin** · Jira · RT-42
- **Target** · GitHub · issue 18
- **Sync** · Two fields changed

![Architecture context for F38](../../atlas/figures/14.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Import one issue, edit both sides, disconnect during creation and reconnect. Check one linked counterpart and conflict evidence with both revisions.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V06**  Import one Jira issue, edit it concurrently, simulate lost acknowledgment, and change a document externally.

No broad import or duplicate external issue. Conflicts are visible. File changes do not fabricate usage or chat history.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
