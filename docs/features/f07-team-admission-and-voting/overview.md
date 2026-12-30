---
type: feature
id: f07-team-admission-and-voting
title: P2.13 · F07 Removing a member by vote
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-03C · V48 · docs/architecture/orders.md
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

# P2.13 · F07 Removing a member by vote

## Idea

**Delivery**  P2.13 · Team platform · Stage 2 · People and shared computers

**Requires**  [F06](../f06-permission-templates-and-resource-boundaries/overview.md)

**Build at this stage**  A member is removed from a project only by vote. Any member proposes it with a reason; every other member except the one concerned votes, and the removal happens when all of them agreed. The request waits in each voter's inbox with a notification and closes without effect after a set time. While it is open nothing changes for the member. On removal their access ends at the next request, their running work on other members' computers is stopped, their own computers leave the project, and what they did stays in the history. A member can always leave by themselves. Ownership is a role: it belongs first to the person who created the project, and while someone holds it nobody can propose to remove them. The owner may hand the role to another member; when that member accepts they are the owner, and the former owner is an ordinary member who can be removed by vote like anyone. An owner who wants to leave hands the role over first, so a project always has one owner; every other right stays equal. In a project of two, removal of the member who is not the owner needs the operator of the service.

**Pass this stage**  In a project of four, propose to remove one: the three others get the request and the member concerned has no vote. Two agree: nothing changes. The third agrees: the member's next request answers "not found" and their run on a lent computer stops. Repeat with one refusal: the member stays and the request closes with the result. Propose to remove the owner: the request is refused and nothing is opened. The owner hands the role to a member who accepts: that member is the owner, and a proposal to remove the former owner is now accepted and decided by the same vote. The owner tries to leave without handing over: refused, saying why.

**Later**  Votes on rules and limits, a majority instead of everyone for larger groups.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Team members need to know who will gain access to their discussions and donated resources before an invitation becomes membership.

### Expected behavior

- **NS-03C** Let each team configure admission of new members. Require unanimous approval by current members by default. Count each member equally regardless of resource contributions.

Invite Sam → Collect votes → Activate membership.

A pending or rejected candidate gets no project history, search results, capacity or quota. Invalidate votes whose electorate no longer meets policy.

### Design view

```mermaid
flowchart TD
    A["Invite Sam"] --> B["Collect votes"]
    B -->|Normal path| C["Activate membership"]
    B -->|Exception| D["One vote still missing"]
```

#### Example in the preview

- **Candidate** · Sam
- **Acceptance** · Confirmed
- **Required votes** · 2 of 3 · unanimous

![Architecture context for F07](../../atlas/figures/04.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

With ten hours left, accept an invitation as Sam, withhold one vote and attempt a job. Complete admission and verify that the shared balance has not increased.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V48**  Start with 10 team hours remaining and all agents offline. Sam accepts a team invitation. Lee and Jo approve. Repeat Jo's response. Bring an offered machine online and let Sam try to reserve time for an otherwise authorized task. Then have Maya approve. Repeat with an objection and separately with another three-person team using majority approval.

The default stays at two of three. The reservation fails for lack of membership. Maya's approval counts equally without a subscription and admits Sam to the same 10-hour pool. A private project stays inaccessible. One objection blocks unanimous approval. The other team can admit Sam with two votes of its own.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
