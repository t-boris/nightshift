---
type: feature
id: f45-live-transcription-and-concurrent-assistance
title: P2.22 · F45 Live transcription and concurrent assistance
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-10D · V04 · V38 · docs/architecture/collaboration.md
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

# P2.22 · F45 Live transcription and concurrent assistance

## Idea

**Delivery**  P2.22 · Further development

**Requires**  [F43](../f43-meetings-screen-sharing-and-external-capture/overview.md) · [F42](../f42-local-ai-analysis-of-conversations/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A facilitator needs a running transcript and independent assistants that can flag a contradiction before the call ends.

### Expected behavior

- **NS-10D** Provide live transcription and concurrent AI assistance on both live paths. Show delays and gaps, preserve speaker corrections and queue permitted follow-up work.

Inspect live transcript → Compare assistant coverage → Ask follow-up.

Show per-assistant delay, missing intervals and reconnect status. Never invent text for a gap or let one participant's private assistant leak into shared output.

### Design view

```mermaid
flowchart TD
    A["Inspect live transcript"] --> B["Compare assistant coverage"]
    B -->|Normal path| C["Ask follow-up"]
    B -->|Exception| D["Missing interval · 04:15–04:19"]
```

#### Example in the preview

- **Client · 04:12** · Managers compare all stores.
- **Reviewer · live** · D8 restricts this to owners.
- **Assistant B** · 12 seconds behind

![Architecture context for F45](../../atlas/figures/13.en.svg)

[Component contract](../../architecture/collaboration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Delay one assistant, disconnect a source and resume. Check timestamps, coverage, distinct charges and the cited conflict on both live paths.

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
