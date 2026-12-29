---
type: feature
id: f44-private-interview-uploads
title: P1.30 · F44 Private interview uploads
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-10C · V37 · docs/architecture/collaboration.md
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

# P1.30 · F44 Private interview uploads

## Idea

**Delivery**  P1.30 · Personal platform · Stage 4

**Requires**  [F39](../f39-discovery-before-a-project-exists/overview.md) · [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md)

**Build at this stage**  Record from the microphone or upload an audio or video file. Transcribe on the owner's computer with a local model and store the transcript with timestamps. The recording never leaves that computer.

**Pass this stage**  Dictate a short brief and upload a recorded interview. Read both transcripts in the browser and open any passage by its time. With the computer off, the upload waits and says so.

**Later**  Audience controls, multi-part uploads and speaker identification.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A researcher needs to submit an authorized recording for later transcription, set its audience and see what happens while computers are asleep.

### Expected behavior

- **NS-10C** Accept authorized audio and video recording uploads for retrospective transcription and analysis on an eligible computer. Link results to the source timeline, audience and cost.

Select recording → Confirm source and audience → Queue transcription.

A partial upload cannot start analysis. Resume from confirmed chunks, reject unsupported input and preserve the original retention deadline on retry.

### Design view

```mermaid
flowchart TD
    A["Select recording"] --> B["Confirm source and audience"]
    B -->|Normal path| C["Queue transcription"]
    B -->|Exception| D["Upload paused"]
```

#### Example in the preview

- **Recording** · Interview 02 · 24 MB
- **Audience** · Private Discovery
- **Transfer** · 2 of 3 parts

![Architecture context for F44](../../atlas/figures/13.en.svg)

[Component contract](../../architecture/collaboration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Upload a private interview in two parts, disconnect after the first and finish with no executor. Reconnect, trace two transcript passages and confirm no public search hit.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V37**  Upload an authorized interview under a private Discovery. With all computers off, request analysis. Reconnect one eligible computer. Follow a finding to minute 12, correct the speaker and promote the confirmed decision to a project.

Analysis waits without model use. The original time and correction remain traceable. A project member sees the approved text without gaining access to the private transcript. Transcription and assistant usage count once across the transfer.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
