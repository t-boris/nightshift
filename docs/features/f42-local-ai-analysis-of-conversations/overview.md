---
type: feature
id: f42-local-ai-analysis-of-conversations
title: P1.33 · F42 Local AI analysis of conversations
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-10H · V49 · V50 · docs/architecture/collaboration.md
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

# P1.33 · F42 Local AI analysis of conversations

## Idea

**Delivery**  P1.33 · Personal platform · Stage 4

**Requires**  [F44](../f44-private-interview-uploads/overview.md) · [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md) · [F27](../f27-usage-ledger-and-cost-drill-down/overview.md)

**Build at this stage**  On request, have a local agent read a transcript and propose requirements, open questions, decisions and contradictions, each citing its passage. The owner accepts, edits or rejects each one before it becomes part of a work item.

**Pass this stage**  Analyze a transcript with one planted contradiction. The proposal cites both passages. Repeating the analysis of the same revision adds no usage. A changed transcript marks earlier proposals stale.

**Later**  Live assistance during a call, channel analysis and passive mode.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Participants want passive, on-demand and active assistance that turns authorized conversation into a traceable question, criterion, decision or test suggestion.

### Expected behavior

- **NS-10H** Analyze conversations with local AI in passive, on-demand or active mode. Track coverage, source revisions, findings, dispositions and usage. Queue analysis while executors are unavailable.

Choose analysis mode → Review cited suggestion T1 → Confirm criterion AC3.

With all machines offline, preserve the analysis cursor. On reconnect, exclude revoked sources, flag edited evidence and keep human confirmation separate from model output.

### Design view

```mermaid
flowchart TD
    A["Choose analysis mode"] --> B["Review cited suggestion T1"]
    B -->|Normal path| C["Confirm criterion AC3"]
    B -->|Exception| D["Source edited after analysis"]
```

#### Example in the preview

- **Source** · M41 + M42 · revision 2
- **Assistant T1** · Deny cross-store requests at the API.
- **Maya** · Confirm this as AC3.

![Architecture context for F42](../../atlas/figures/12.en.svg)

[Component contract](../../architecture/collaboration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Ask @agent, replay the same revision and change M42. Check one charge for the first analysis, visible coverage and a stale proposal linked to its original evidence.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V49**  With all executors off, post M41 and M42 in the F17 thread. Retry delivery of M42, mention Maya and link a test fixture. Add a separate private message. Restart the service and search from a phone as Maya, another teammate and a client. Reconnect Jo's computer with passive analysis enabled. Confirm AC3 and follow its test back to the discussion.

The log contains each message once with its author, time, reply and attachments. Search, mentions and previews respect access. No AI calls occur while waiting. T1 cites both messages and records Maya's confirmation separately. The client sees only the approved criterion. T1 plus R9 totals five requests, 107,750 tokens, USD 0.156 equivalent and USD 0.066 allocated.

**V50**  In separate runs, ask `@agent` in on-demand mode and introduce a conflict in active mode. Edit a cited message. While further analysis is queued, revoke access to one source and expire another. Reconnect, then inspect the findings, search results and usage history.

On-demand analysis waits for a request. Active analysis flags the conflicting statements. An edit marks the previous suggestion for review without rewriting the human decision. Restricted text stays out of new context and derived views. Gaps remain visible. A real reanalysis has its own cost. Replaying its receipt adds none.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
