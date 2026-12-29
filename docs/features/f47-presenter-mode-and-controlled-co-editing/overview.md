---
type: feature
id: f47-presenter-mode-and-controlled-co-editing
title: P2.23 · F47 Presenter mode and controlled co-editing
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-11A · V04 · docs/architecture/collaboration.md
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

# P2.23 · F47 Presenter mode and controlled co-editing

## Idea

**Delivery**  P2.23 · Further development

**Requires**  [F41](../f41-team-channels-threads-and-searchable-history/overview.md) · [F18](../f18-persistent-sessions-and-investigation-handoff/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A facilitator needs to share a selected view, invite comments or co-editing and transfer assistant control without exposing an entire private workspace.

### Expected behavior

- **NS-11A** Let a presenter choose a view and permit following, comments, co-editing and controlled assistant handoffs.

Present selected view → Grant temporary editing → Reclaim assistant.

A disconnected presenter must not leave permanent control. Reject stale handoffs and keep private notifications outside the shared view.

### Design view

```mermaid
flowchart TD
    A["Present selected view"] --> B["Grant temporary editing"]
    B -->|Normal path| C["Reclaim assistant"]
    B -->|Exception| D["Presenter disconnected"]
```

#### Example in the preview

- **Presenter** · Maya · Preview P3
- **Jo** · Comments only
- **Assistant control** · One-time handoff

![Architecture context for F47](../../atlas/figures/12.en.svg)

[Component contract](../../architecture/collaboration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Join as follower and co-editor. Attempt a private navigation, revoke control mid-edit and inspect the preserved attribution.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V04**  Host a built-in audio and video meeting with two local assistants. Obtain consent, share one panel and replay the conflicting statements from D8. Correct a speaker and update a moving link after approval.

The presenter receives a private clarification during the call. The client sees only the selected panel. Speaker and version history remain available. The prior decision identifies the original Preview.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
