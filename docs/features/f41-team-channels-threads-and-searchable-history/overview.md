---
type: feature
id: f41-team-channels-threads-and-searchable-history
title: P3.14 · F41 Team chat, direct chats and sharing with the team
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-10A · NS-10G · V49 · docs/architecture/collaboration.md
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

# P3.14 · F41 Team chat, direct chats and sharing with the team

## Idea

**Delivery**  P3.14 · Product record, calls and communication · Stage 3 · The team talks

**Requires**  [F38](../f38-github-and-jira-synchronization/overview.md) · [F35](../f35-work-items-and-evidence-links/overview.md) · [F18](../f18-persistent-sessions-and-investigation-handoff/overview.md)

**Also needs**  [F90 Each member's own project manager](../each-member-s-own-project-manager/overview.md) · [F114 The agents of the team, seen and written to by every member](../the-agents-of-the-team-seen-and-written/overview.md)

**Build at this stage**  A project has a chat of its members, and any two members have a chat of their own. A message carries text, files, pictures and voice messages; a voice message is turned into text on a computer with the speech model it already has. "Share with the team" on anything of the project (a task, an agent's output, a call, a file, a work item, a prototype, a run) posts it to the chat as a card that opens the thing. Messages arrive at once on the site and by push, with unread marks per chat. Writing `@manager` hands the message to the writer's project manager, whose answer is posted marked as the manager's. The comments of a work item's GitHub issue and pull request are shown on the item and can be answered from it.

**Pass this stage**  Three members write in the project chat from two laptops and a phone: each message arrives within a second or two, with an unread mark for those who are away. Send a voice message: it plays and shows its words. Share a failed task with the team: the card opens the task. Write to one member directly: the third does not see it, also by direct request. Delete a message with a file: the file is gone from the service.

**Later**  Threads and reactions, calls from a chat (team calls), messages to people outside.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A team needs daily discussion inside NightShift, including mentions, attachments, replies and direct messages that remain accessible when every executor is off.

### Expected behavior

- **NS-10A** Support daily team communication inside NightShift through team and project channels, direct messages, work item threads and calls. Let participants reply, mention, attach material and see the selected AI mode.
- **NS-10G** Log team communication with authors, timestamps, revisions, replies, attachments, decisions and source links. Make retained history searchable within the authorized audience.

Post M41 → Reply with M42 and fixture → Find the corrected thread.

A duplicate send creates one message. Edited text retains revision history. Apply audience checks to search snippets, notifications, previews and linked files.

### Design view

```mermaid
flowchart TD
    A["Post M41"] --> B["Reply with M42 and fixture"]
    B -->|Normal path| C["Find the corrected thread"]
    B -->|Exception| D["Private reply hidden"]
```

#### Example in the preview

- **Maya · M41** · Can a direct link bypass the store filter?
- **Jo · M42** · Let’s test the API as a manager.
- **Attachment** · roles.json · edited

![Architecture context for F41](../../atlas/figures/12.en.svg)

[Component contract](../../architecture/collaboration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Post from one device, edit on another and restart the service. Compare the thread as Maya, a teammate and a client, including mention delivery.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V49**  With all executors off, post M41 and M42 in the F17 thread. Retry delivery of M42, mention Maya and link a test fixture. Add a separate private message. Restart the service and search from a phone as Maya, another teammate and a client. Reconnect Jo's computer with passive analysis enabled. Confirm AC3 and follow its test back to the discussion.

The log contains each message once with its author, time, reply and attachments. Search, mentions and previews respect access. No AI calls occur while waiting. T1 cites both messages and records Maya's confirmation separately. The client sees only the approved criterion. T1 plus R9 totals five requests, 107,750 tokens, USD 0.156 equivalent and USD 0.066 allocated.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
