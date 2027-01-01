---
type: feature
id: f06-permission-templates-and-resource-boundaries
title: P2.12 · F06 What stays with the owner of a computer
status: in-progress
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
priority: critical
updated: 2026-12-30
---

# P2.12 · F06 What stays with the owner of a computer

## Idea

**Delivery**  P2.12 · Team platform · Stage 2 · People and shared computers

**Requires**  [F05](../f05-projects-invitations-and-overlapping-teams/overview.md) · [F12](../f12-pairing-device-identity-and-revocation/overview.md)

**Also needs**  [F86 One place for access checks, and who did what](../one-place-for-access-checks-and-who-did/overview.md)

**Build at this stage**  In a project every member may do everything: start, stop and answer any work, change settings, invite. Three things stay outside that, enforced in the one access function, so the page, the local MCP server and a typed request get the same answer. A computer belongs to its owner: only the owner lends it, sets its limits and changes its settings, and the owner may stop anything that runs on it. Full access on a computer is switched on only by its owner; a guest's work runs in ask mode or under the rules the owner made. And every action is kept with who did it: a message to an agent, a stop, an answer, a merge, a changed setting. The project has a page of these actions.

**Pass this stage**  A teammate changes the default workflow of the project and stops another member's task: both work, and both are in the project's history under the teammate's name. The teammate tries to raise the slots of a computer that is not theirs, and to switch its agent to full access: both are refused, also by direct request and through `nightshift mcp`. The owner stops the teammate's run on their computer: it stops and the teammate is told.

**Later**  Roles and presets for larger groups, classes for clients.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
