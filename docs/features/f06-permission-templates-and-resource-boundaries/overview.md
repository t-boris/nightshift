---
type: feature
id: f06-permission-templates-and-resource-boundaries
title: P2.02 · F06 Permission templates and resource boundaries
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-03B · V02 · docs/architecture/orders.md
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

# P2.02 · F06 Permission templates and resource boundaries

## Idea

**Delivery**  P2.02 · Further development

**Requires**  [F05](../f05-projects-invitations-and-overlapping-teams/overview.md) · [F12](../f12-pairing-device-identity-and-revocation/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Project administrators need to grant review, execution and finance rights independently. The same checks must apply to forms, agents, automation and direct requests.

### Expected behavior

- **NS-03B** Separate permissions for settings, operations, sessions, finance, clients, resources and publication.

Select reviewer → Inspect effective grants → Apply role.

Reject a stale or overbroad grant at execution time. Record actor and policy version without revealing protected details.

### Design view

```mermaid
flowchart TD
    A["Select reviewer"] --> B["Inspect effective grants"]
    B -->|Normal path| C["Apply role"]
    B -->|Exception| D["Policy changed during edit"]
```

#### Example in the preview

- **Role** · Reviewer
- **View checks** · Allowed
- **Finance and publishing** · Denied

![Architecture context for F06](../../atlas/figures/28.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Let a reviewer see tests but deny raw sessions, cost details and publishing. Retry through a nested workflow, a copied URL and MCP.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V02**  Change a custom hierarchy and permissions while a feature is active. Restore the previous template.

Unmapped states are visible. History survives. A new template cannot grant access to a private machine or silently rewrite a running plan.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
