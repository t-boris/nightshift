---
type: feature
id: f18-persistent-sessions-and-investigation-handoff
title: P1.06 · F18 Persistent sessions and investigation handoff
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-06B · V26 · docs/architecture/exploration.md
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

# P1.06 · F18 Persistent sessions and investigation handoff

## Idea

**Delivery**  P1.06 · Personal platform · Stage 1

**Requires**  [F09](../f09-online-history-and-data-ownership/overview.md) · [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md)

**Build at this stage**  Resume a development investigation after a browser restart and keep the session connected to the originating task.

**Pass this stage**  Close the browser mid-task, return and continue the same thread without losing recorded questions.

**Later**  Cross-team handoffs and session analytics.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer can close a terminal, reopen the session on a phone and attach useful findings to a feature created later.

### Expected behavior

- **NS-06B** Keep managed sessions independent of views and link an investigation to a later object.

Start investigation → Reattach by cursor → Link to F17.

After access changes, redact unavailable history and reject unauthorized input. Losing a viewer must not terminate the underlying task.

### Design view

```mermaid
flowchart TD
    A["Start investigation"] --> B["Reattach by cursor"]
    B -->|Normal path| C["Link to F17"]
    B -->|Exception| D["Input grant expired"]
```

#### Example in the preview

- **Session** · Review · S82
- **Viewer** · Maya · operator
- **New link** · F17 · API boundary

![Architecture context for F18](../../atlas/figures/26.en.svg)

[Component contract](../../architecture/exploration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Attach two viewers with different rights. Disconnect one, reconnect from its last cursor and link the session while keeping private prompts restricted.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V26**  Save two plan versions and a question. Disconnect all executors. From a phone, compare the plans and answers, make a decision and request a fresh Git document. Clear the live cache, restart the service and reopen the run.

Both plans, the question, answer, actor, decision and pending Git update survive. The user sees the saved decision. The document request waits. No model call or Git operation occurred during the outage. Private history remains restricted.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
