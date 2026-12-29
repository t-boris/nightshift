---
type: feature
id: f23-optional-idle-capacity-lending
title: P2.13 · F23 Optional idle capacity lending
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-18C · V28 · docs/architecture/routing.md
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

# P2.13 · F23 Optional idle capacity lending

## Idea

**Delivery**  P2.13 · Further development

**Requires**  [F21](../f21-priority-queue-and-member-rotation/overview.md) · [F20](../f20-delegation-and-execution-isolation/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An owner wants to lend unused slots for work that can yield safely and reclaim them on return without changing the normal team share.

### Expected behavior

- **NS-18C** Let owners lend idle machine capacity voluntarily and reclaim it automatically on demand.

Enable idle lending → Lend one extra slot → Reclaim after checkpoint.

When activity returns, stop lending immediately and wait for confirmed release before reallocating a slot. Keep the base offer intact.

### Design view

```mermaid
flowchart TD
    A["Enable idle lending"] --> B["Lend one extra slot"]
    B -->|Normal path| C["Reclaim after checkpoint"]
    B -->|Exception| D["Waiting for checkpoint"]
```

#### Example in the preview

- **Regular offer** · 3 team slots
- **Extra slot** · Idle lending only
- **Running task** · Checkpoint available

![Architecture context for F23](../../atlas/figures/18.en.svg)

[Component contract](../../architecture/routing.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Compare disabled and enabled lending with the same workload. Reject non-interruptible work and verify that extra machine time creates no subscription quota.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V28**  Use the Retail rules with Maya's laptop off. Start a feature from her phone. Approve pull requests for that run. Try a second run and a different project. Approve a release, then change the build or revoke the grant before execution.

Branch creation and checkpoint pushes proceed within scope. The pull request approval applies only to the first run. Automatic merge cannot override the prohibition. Only the release workflow may request publication. A changed build or revoked grant blocks the old approval. History identifies the rule, actor, target and result.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
