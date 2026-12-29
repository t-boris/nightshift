---
type: feature
id: f21-priority-queue-and-member-rotation
title: P1.18 · F21 Priority queue and member rotation
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-19A · NS-19B · V28 · V48 · docs/architecture/routing.md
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

# P1.18 · F21 Priority queue and member rotation

## Idea

**Delivery**  P1.18 · Personal platform · Stage 2

**Requires**  [F19](../f19-machine-offers-and-owner-controls/overview.md) · [F08](../f08-idempotent-commands-and-durable-dispatch/overview.md) · [F13](../f13-outbound-command-channel-and-lease-renewal/overview.md)

**Build at this stage**  Queue steps for several slots and agents on the owner's computers. Start higher priority first, keep submission order within a priority and record why each step went to its agent and computer.

**Pass this stage**  With one slot, queue A1, A2 and an urgent C1 and expect C1, A1, A2. Take the chosen agent offline before assignment and verify the step waits or moves to another eligible agent with the reason recorded.

**Later**  Rotation between team members and shared-resource arbitration.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A team needs an explainable assignment for every manual and scheduled run. Higher eligible priority goes first and peers alternate at the same priority.

### Expected behavior

- **NS-19A** By default, select the highest eligible task priority and rotate among members within it. Respect shared quota, reserves and preemption rules.
- **NS-19B** Show supplier, initiator and beneficiary for personal, project, team and scheduled activity.

Inspect waiting work → Rotate eligible initiators → Explain assignment.

Skip ineligible work with a visible reason. Preserve fair position during retries and enforce a shared account cap even across different hosts.

### Design view

```mermaid
flowchart TD
    A["Inspect waiting work"] --> B["Rotate eligible initiators"]
    B -->|Normal path| C["Explain assignment"]
    B -->|Exception| D["Shared account limit reached"]
```

#### Example in the preview

- **C1 · urgent** · Sam · running
- **A1 · normal** · Maya · next
- **B1 · normal** · Jo · before A2

![Architecture context for F21](../../atlas/figures/10.en.svg)

[Component contract](../../architecture/routing.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Queue A1, A2, B1 and an urgent C1 with one slot. Starting at A, expect C1, A1, B1, A2. Revoke B before assignment and verify the recorded exclusion.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V28**  Use the Retail rules with Maya's laptop off. Start a feature from her phone. Approve pull requests for that run. Try a second run and a different project. Approve a release, then change the build or revoke the grant before execution.

Branch creation and checkpoint pushes proceed within scope. The pull request approval applies only to the first run. Automatic merge cannot override the prohibition. Only the release workflow may request publication. A changed build or revoked grant blocks the old approval. History identifies the rule, actor, target and result.

**V48**  Start with 10 team hours remaining and all agents offline. Sam accepts a team invitation. Lee and Jo approve. Repeat Jo's response. Bring an offered machine online and let Sam try to reserve time for an otherwise authorized task. Then have Maya approve. Repeat with an objection and separately with another three-person team using majority approval.

The default stays at two of three. The reservation fails for lack of membership. Maya's approval counts equally without a subscription and admits Sam to the same 10-hour pool. A private project stays inaccessible. One objection blocks unanimous approval. The other team can admit Sam with two votes of its own.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
