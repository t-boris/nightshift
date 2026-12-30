---
type: feature
id: f23-optional-idle-capacity-lending
title: P2.44 · F23 Offer a computer to the project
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
priority: low
updated: 2026-12-30
---

# P2.44 · F23 Offer a computer to the project

## Idea

**Delivery**  P2.44 · Team platform · Stage 6 · Shared capacity and people outside

**Requires**  [F19](../f19-machine-offers-and-owner-controls/overview.md) · [F06](../f06-permission-templates-and-resource-boundaries/overview.md) · [F20](../f20-delegation-and-execution-isolation/overview.md)

**Also needs**  [F79 NightShift on Windows and Linux](../nightshift-on-windows-and-linux/overview.md) · [F93 Checks on Mac, Windows and Linux before review](../checks-on-mac-windows-and-linux-before-review/overview.md)

**Build at this stage**  Offer a computer to a project for checks. Its owner switches the offer on per project, with slots and hours. Then the checks of the project's members (no agents, no subscription) may run there in the sandbox, in a disposable clone fetched from GitHub that is removed and verified afterwards. The owner sees every run, whose it was and what it used, can stop it or withdraw the offer, and the owner's own work always goes first.

**Pass this stage**  A teammate offers their Windows server to the project. Your change made on a Mac gets its Windows check there: the result names that computer and its owner, who sees the run in their list. The disposable clone is gone afterwards. The owner starts a task of their own: it goes first. The offer is withdrawn: the next check says that no Windows computer is available.

**Later**  Agent runs on a teammate's computer and subscription, giving capacity back when its owner needs it, shares in percent.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
