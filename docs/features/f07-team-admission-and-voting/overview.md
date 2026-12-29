---
type: feature
id: f07-team-admission-and-voting
title: P2.03 · F07 Team admission and voting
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
priority: medium
updated: 2026-12-29
---

# P2.03 · F07 Team admission and voting

## Idea

**Delivery**  P2.03 · Further development

**Requires**  [F06](../f06-permission-templates-and-resource-boundaries/overview.md)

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
