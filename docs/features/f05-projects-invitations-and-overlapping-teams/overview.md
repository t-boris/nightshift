---
type: feature
id: f05-projects-invitations-and-overlapping-teams
title: P2.14 · F05 Share a project with people
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-03A · V48 · docs/architecture/orders.md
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

# P2.14 · F05 Share a project with people

## Idea

**Delivery**  P2.14 · Team platform · Stage 2 · Three people, one project

**Requires**  [F04](../f04-free-registration-and-account-sessions/overview.md) · [F35](../f35-work-items-and-evidence-links/overview.md)

**Also needs**  [F86 One place for access checks, and who did what](../one-place-for-access-checks-and-who-did/overview.md) · [F89 One repository on many computers](../one-repository-on-many-computers/overview.md)

**Build at this stage**  Share a project with people. The owner creates a one-time link in the project's settings; a person who opens it signs in (GitHub sign-in creates the account when needed) and becomes a member once the owner admits them. A member sees the project in the header menu with its overview, repositories, work items and who works on what, attaches clones on their own computers and runs work only there. Each person's computers, agents, terminals, questions, subscriptions and costs stay their own; the project shows spend per member to its owner. Removing a member ends their access at the next request.

**Pass this stage**  With three accounts and two projects, invite two people to one project. Each sees that project and not the other, clones its repository on their own computer and runs a task there. The owner sees the task and its result under the member's name and cannot launch anything on the member's computer. Remove a member: after a reload the project is gone for them and a direct request answers "not found".

**Later**  Teams as named groups, several teams per project, overlapping membership, admission by vote (F07).

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A project owner needs to invite an individual or several teams while keeping unrelated personal work private.

### Expected behavior

- **NS-03A** Allow personal projects, individual invitations, overlapping teams and several teams per project.

Create Retail → Invite Atlas team → Review effective members.

When one grant is withdrawn, recompute remaining access through all other teams and direct invitations. Disclose the surviving path only to authorized viewers.

### Design view

```mermaid
flowchart TD
    A["Create Retail"] --> B["Invite Atlas team"]
    B -->|Normal path| C["Review effective members"]
    B -->|Exception| D["Invite expired"]
```

#### Example in the preview

- **Project visibility** · Private
- **Direct invite** · Jo · developer
- **Team invitation** · Atlas · 4 members

![Architecture context for F05](../../atlas/figures/04.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Give Jo direct and team access, remove one path and then the other. Verify both search and direct project URLs after each change.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V48**  Start with 10 team hours remaining and all agents offline. Sam accepts a team invitation. Lee and Jo approve. Repeat Jo's response. Bring an offered machine online and let Sam try to reserve time for an otherwise authorized task. Then have Maya approve. Repeat with an objection and separately with another three-person team using majority approval.

The default stays at two of three. The reservation fails for lack of membership. Maya's approval counts equally without a subscription and admits Sam to the same 10-hour pool. A private project stays inaccessible. One objection blocks unanimous approval. The other team can admit Sam with two votes of its own.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
