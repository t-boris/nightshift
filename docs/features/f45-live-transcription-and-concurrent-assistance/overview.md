---
type: feature
id: f45-live-transcription-and-concurrent-assistance
title: P3.08 · F45 Read the call so far for contradictions and gaps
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
priority: high
updated: 2026-12-30
---

# P3.08 · F45 Read the call so far for contradictions and gaps

## Idea

**Delivery**  P3.08 · Product record, calls and communication · Stage 2 · From a call to work

**Requires**  [F43](../f43-meetings-screen-sharing-and-external-capture/overview.md) · [F42](../f42-local-ai-analysis-of-conversations/overview.md)

**Also needs**  [F105 Work from a call, as features, bugs and epics](../work-from-a-call-features-bugs-and-epics/overview.md)

**Build at this stage**  Live words on the call page, the assistant of a call and its summary are delivered. This adds the reading during the call: "Read so far" gives one agent the words heard so far and the call's proposals, and it returns contradictions and open questions as proposals that cite the live lines, attached to passages when the transcript arrives. A piece that could not be transcribed in time stays a marked gap with its time and is never filled with invented text. In a shared project the members see the same page.

**Pass this stage**  In a recorded call state two rules that cannot both hold and press "Read so far" before the end: the contradiction is returned with both lines. Stop the executor for 30 seconds: a marked gap. After the call the two lines of the contradiction point at passages of the transcript.

**Later**  Readings on a timer, speakers by name, capture on Windows and Linux.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
