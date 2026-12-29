---
type: feature
id: f43-meetings-screen-sharing-and-external-capture
title: P1.32 · F43 Meetings, screen sharing and external capture
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-10B · V04 · V38 · docs/architecture/collaboration.md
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

# P1.32 · F43 Meetings, screen sharing and external capture

## Idea

**Delivery**  P1.32 · Personal platform · Stage 4

**Requires**  [F44](../f44-private-interview-uploads/overview.md) · [F46](../f46-recording-expiry-and-verified-erasure/overview.md)

**Build at this stage**  Capture a Zoom or Google Meet conversation on the owner's Mac: system audio plus microphone, after an explicit start and a consent reminder. Show a capture indicator and a stop action. Feed the result into transcription and erasure.

**Pass this stage**  Record a test call in Zoom and in Meet with both sides audible in the transcript. Without the macOS permission, capture refuses and explains what to grant. Stopping ends capture at once.

**Later**  Built-in meetings, screen sharing, Windows and Linux capture and other call applications.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Participants need built-in voice, video and screen sharing plus explicitly permitted capture of a supported external conversation. Keep media outside the command channel.

### Expected behavior

- **NS-10B** Support built-in audio and video meetings with screen sharing and permitted external call capture. Show available audio sources, consent and recording state.

Choose meeting source → Confirm consent and screen → Start authorized capture.

Without required consent, keep recording and analysis off. On withdrawal, stop new capture and indicate which stream or participant stopped.

### Design view

```mermaid
flowchart TD
    A["Choose meeting source"] --> B["Confirm consent and screen"]
    B -->|Normal path| C["Start authorized capture"]
    B -->|Exception| D["Consent withdrawn"]
```

#### Example in the preview

- **Meeting** · Retail review · 4 people
- **Capture** · Waiting for consent
- **Screen** · Report window only

![Architecture context for F43](../../atlas/figures/13.en.svg)

[Component contract](../../architecture/collaboration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Join a built-in call, share one window and switch source. Detect an external call without recording, obtain consent and verify the capture indicator and stop action.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V04**  Host a built-in audio and video meeting with two local assistants. Obtain consent, share one panel and replay the conflicting statements from D8. Correct a speaker and update a moving link after approval.

The presenter receives a private clarification during the call. The client sees only the selected panel. Speaker and version history remain available. The prior decision identifies the original Preview.

**V38**  Detect an external call, then enable capture with consent. Run two assistants against D8 and verify the live private suggestion. Disconnect the analysis computer while an authorized recorder continues for two minutes. Withdraw consent for further recording. Reconnect with and without permission to process the retained interval. Repeat with only microphone access.

Detection alone records nothing. A visible indicator tracks capture. Withdrawal stops recording. The two-minute backlog clears only with permission. Missing remote speech remains a gap. Later findings are labeled and preserve confirmed answers.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
