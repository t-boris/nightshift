---
type: feature
id: f25-codex-app-server-session-bridge
title: P0.10 · F25 Codex app-server session bridge
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V35 · docs/architecture/agent-adapters.md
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
priority: critical
updated: 2026-12-29
---

# P0.10 · F25 Codex app-server session bridge

## Idea

**Delivery**  P0.10 · Local MVP

**Requires**  [F58](../f58-personal-worktrees-and-disposable-guest-clones/overview.md) · [F76](../f76-websocket-transport-and-https-fallback/overview.md)

**Build at this stage**  Run one installed Codex through the local app-server adapter inside the task worktree. Bind prompts, approvals, test execution, cancellation and final status to the current invocation.

**Pass this stage**  Complete a real, authorized model turn that changes a fixture and runs its test. Capture the diff, command, exit code and final status. An initialization probe alone does not pass.

**Later**  Generic MCP tools, additional providers, custom adapters and cost analysis.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer wants to operate a managed Codex session from a phone. The local connector spawns codex app-server over stdio, binds a thread and turn to an attempt, and forwards permitted events to NightShift.

[Wire protocol](../../executor-protocol.md) · [Русская версия](../../executor-protocol.ru.md)

### Expected behavior

Open managed thread → Start or steer turn → Reconcile completion.

Never claim an arbitrary open chat. Persist correlation before launch. If the process dies during a turn, inspect recoverable thread state before retrying and reject stale approval replies.

### Design view

```mermaid
flowchart TD
    A["Open managed thread"] --> B["Start or steer turn"]
    B -->|Normal path| C["Reconcile completion"]
    B -->|Exception| D["Approval belongs to an older turn"]
```

#### Example in the preview

- **Maya** · Check the report API as a manager.
- **Codex** · May I run the role tests?
- **Adapter** · Thread T7 · turn 4 · request 19

![End-to-end communication](../../executor-en.svg)

![Architecture context for F25](../../atlas/figures/08.en.svg)

[Component contract](../../architecture/agent-adapters.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Run the isolated handshake probe. Replay a transcript with deltas, approval, usage, interrupt and final status. Confirm one action per request ID and no credentials or unrelated thread content in the service.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V35**  Use the documented interface to add the sample reviewer without changing NightShift. Test before and after the owner offers it to the team. Replay its result. Request an interactive interview and a hard-capped task. Install an incompatible version, then disable it.

An eligible team review runs only after the offer. The known finding appears. One session reports 8,000 tokens and an unknown request count. Both incompatible tasks show reasons. The update cannot inherit qualification. Disabling blocks new use while the prior version, result and cost evidence remain visible.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
