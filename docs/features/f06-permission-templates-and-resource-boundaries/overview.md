---
type: feature
id: f06-permission-templates-and-resource-boundaries
title: P2.15 · F06 What a member may do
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
priority: high
updated: 2026-12-30
---

# P2.15 · F06 What a member may do

## Idea

**Delivery**  P2.15 · Team platform · Stage 2 · Three people, one project

**Requires**  [F05](../f05-projects-invitations-and-overlapping-teams/overview.md) · [F12](../f12-pairing-device-identity-and-revocation/overview.md)

**Also needs**  [F86 One place for access checks, and who did what](../one-place-for-access-checks-and-who-did/overview.md) · [F87 Keep secrets out of stored agent output, and choose how long it is kept](../keep-secrets-out-of-stored-agent-output-and/overview.md)

**Build at this stage**  Each member of a project gets fixed switches: operate (stop and pause runs of the project), sessions (read other members' agent output), costs, settings. Three presets are offered: owner, member, reviewer. The check sits in the one access function, so the page, the local MCP server and a typed request get the same answer. Nobody but its owner can launch on a computer or answer its agents' questions. Every refusal and every change of access is kept with who made it.

**Pass this stage**  Make the third account a reviewer: it opens a work item and its evidence and is refused agent output, Costs and Settings, also by direct request and through `nightshift mcp`. Grant operate: it can stop a teammate's running task but not answer its question. Remove the grant while a page is open: the next click is refused.

**Later**  Editable permission templates, classes for clients and publication, rules per workflow step.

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
