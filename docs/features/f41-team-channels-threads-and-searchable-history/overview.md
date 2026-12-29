---
type: feature
id: f41-team-channels-threads-and-searchable-history
title: P2.04 · F41 Team channels, threads and searchable history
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
priority: medium
updated: 2026-12-29
---

# P2.04 · F41 Team channels, threads and searchable history

## Idea

**Delivery**  P2.04 · Further development

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md) · [F07](../f07-team-admission-and-voting/overview.md) · [F18](../f18-persistent-sessions-and-investigation-handoff/overview.md)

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
