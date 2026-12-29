---
type: feature
id: f20-delegation-and-execution-isolation
title: P2.05 · F20 Delegation and execution isolation
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-18B · NS-18E · V28 · docs/architecture/workers.md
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

# P2.05 · F20 Delegation and execution isolation

## Idea

**Delivery**  P2.05 · Further development

**Requires**  [F19](../f19-machine-offers-and-owner-controls/overview.md) · [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md) · [F58](../f58-personal-worktrees-and-disposable-guest-clones/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer without a subscription can request a permitted teammate resource while using their own limited project identity for Git and an authorized provider route.

### Expected behavior

- **NS-18B** Separate guest isolation, owner AI authority and the initiator's limited project identity.
- **NS-18E** Let the initiator configure delegation per project, workflow and action. Show the effective rule and record approvals and revocations.

Set project default → Restrict action scope → Inspect delegated identity.

Where a provider forbids delegation or a required grant is missing, keep the step blocked. Do not transfer account secrets or inherit the host owner's project rights.

### Design view

```mermaid
flowchart TD
    A["Set project default"] --> B["Restrict action scope"]
    B -->|Normal path| C["Inspect delegated identity"]
    B -->|Exception| D["Delivery requires own machine"]
```

#### Example in the preview

- **Initiator** · Maya · Retail
- **Agent route** · Jo’s workstation
- **Git grant** · Task branch only

![Architecture context for F20](../../atlas/figures/28.en.svg)

[Component contract](../../architecture/workers.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Allow review on Jo's machine but require a personal device for delivery. Try an unauthorized repository, shared cache and provider route. Verify denials.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V28**  Use the Retail rules with Maya's laptop off. Start a feature from her phone. Approve pull requests for that run. Try a second run and a different project. Approve a release, then change the build or revoke the grant before execution.

Branch creation and checkpoint pushes proceed within scope. The pull request approval applies only to the first run. Automatic merge cannot override the prohibition. Only the release workflow may request publication. A changed build or revoked grant blocks the old approval. History identifies the rule, actor, target and result.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
