---
type: feature
id: f05-projects-invitations-and-overlapping-teams
title: P2.11 · F05 Share a project with people
status: in-review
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
priority: critical
updated: 2026-12-30
---

# P2.11 · F05 Share a project with people

## Idea

**Delivery**  P2.11 · Team platform · Stage 2 · People and shared computers

**Requires**  [F04](../f04-free-registration-and-account-sessions/overview.md) · [F35](../f35-work-items-and-evidence-links/overview.md)

**Also needs**  [F86 One place for access checks, and who did what](../one-place-for-access-checks-and-who-did/overview.md) · [F89 One repository on many computers](../one-repository-on-many-computers/overview.md)

**Build at this stage**  Share a project with people. A project has no chief: every member may do everything in it. Any member makes a one-time link in the project's Settings; a person who opens it signs in (GitHub sign-in creates the account when needed) and is a member at once. A member sees the project in the Projects list and opens its workspace: Overview, Agents, Tasks, Work items, Workflows and Calls, with who works on what. A member attaches their own clones in Settings › Repositories and may lend their own computers to the project in Settings › Computers. Computers and subscriptions stay their owner's; Settings › Costs shows the spend per member to everyone. Everything a member does is kept under their name. A member leaves by themselves or is removed by vote (F07).

**Pass this stage**  With three accounts and two projects, one member makes a link and a second person joins project A with it: they see A in Projects and not B, clone its repository on their own computer and run a task there. Every member sees the task and its result under that name. The link does not work a second time. The new member makes a link for a third person. A direct request for project B answers "not found".

**Later**  Teams as named groups over several projects, roles for larger groups.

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
