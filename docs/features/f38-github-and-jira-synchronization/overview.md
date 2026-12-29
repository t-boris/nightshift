---
type: feature
id: f38-github-and-jira-synchronization
title: P2.09 · F38 GitHub and Jira synchronization
status: backlog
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
priority: medium
updated: 2026-12-29
---

# P2.09 · F38 GitHub and Jira synchronization

## Idea

**Delivery**  P2.09 · Further development

**Requires**  [F36](../f36-project-repository-and-multi-repository-map/overview.md)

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
