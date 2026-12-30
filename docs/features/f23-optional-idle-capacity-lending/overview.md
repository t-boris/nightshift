---
type: feature
id: f23-optional-idle-capacity-lending
title: P2.15 · F23 Lend a computer to the project within a limit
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
priority: critical
updated: 2026-12-30
---

# P2.15 · F23 Lend a computer to the project within a limit

## Idea

**Delivery**  P2.15 · Team platform · Stage 2 · People and shared computers

**Requires**  [F19](../f19-machine-offers-and-owner-controls/overview.md) · [F06](../f06-permission-templates-and-resource-boundaries/overview.md)

**Also needs**  [F86 One place for access checks, and who did what](../one-place-for-access-checks-and-who-did/overview.md) · [F89 One repository on many computers](../one-repository-on-many-computers/overview.md) · [F96 An agent sees only what its task needs](../an-agent-sees-only-what-its-task-needs/overview.md) · [F83 Know and respect the limits of each subscription](../know-and-respect-the-limits-of-each-subscription/overview.md)

**Build at this stage**  A member lends a computer to a project in the project's Settings › Computers: which agents, how many slots, which hours, and a limit per day or week in runs, tokens or money, for the project as a whole or per member. Members then choose that computer for a task, a check or a workflow step, and see what is left of the allowance. The agent runs there isolated, in a clone of the project's repository, in ask mode or under the rules its owner allowed; full access is the owner's alone. Whoever started the work answers its questions and may stop it; the owner of the computer sees every run, whose it was and what it used, can stop any of them or withdraw the loan, and the owner's own work always goes first. Usage is counted to the starter as "ran for me" and to the owner as "ran on my computers for others".

**Pass this stage**  Lend a Mac to the project: Claude Code only, one slot, 20 runs a week. A teammate starts a task there from a phone: it runs in the project's clone and its question reaches the teammate, not the owner. The owner starts a task of their own: it goes first. A read of the owner's home folder is refused by the system. The 21st run of the week is refused naming the limit. The owner stops a guest's run: it stops and the guest is told. Withdraw the loan while a task waits: its starter is told and can move it to another computer.

**Later**  Giving a running slot back at once when its owner needs it, lending to every project of a team.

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
