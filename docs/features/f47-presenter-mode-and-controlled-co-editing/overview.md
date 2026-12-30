---
type: feature
id: f47-presenter-mode-and-controlled-co-editing
title: P4.11 · F47 Follow one screen together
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
priority: low
updated: 2026-12-30
---

# P4.11 · F47 Follow one screen together

## Idea

**Delivery**  P4.11 · Knowledge, reuse and people outside · Stage 2 · People outside, and calls of our own

**Requires**  [F41](../f41-team-channels-threads-and-searchable-history/overview.md) · [F18](../f18-persistent-sessions-and-investigation-handoff/overview.md)

**Also needs**  [F109 Team calls with audio, video and screen sharing](../team-calls-audio-video-and-screen-sharing/overview.md)

**Build at this stage**  Follow one screen of the site together: a member shares a view (a work item, a run, an agent's terminal) with the members of the project as a link, alone or inside a team call. The others see it move as the presenter moves, read only, and can leave comments tied to what is shown.

**Pass this stage**  Share a run with two teammates: both see the presenter's place within a second or two and cannot act. A comment made by one appears for all. The presenter stops: the others stay on the last screen with a note.

**Later**  Editing together, handing control over, sharing with people outside the project (F48).

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
