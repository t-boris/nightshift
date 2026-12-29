---
type: feature
id: f76-websocket-transport-and-https-fallback
title: P0.08 · F76 WebSocket transport and HTTPS fallback
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V09 · V26 · docs/architecture/engine.md
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: partial
  Failure Scenarios: known
  Data Model: partial
  Notifications: n/a
  Security: partial
  Analytics: partial
  Dependencies: known
  Acceptance Criteria: known
schema: 1
ui_change: no
priority: critical
updated: 2026-12-29
---

# P0.08 · F76 WebSocket transport and HTTPS fallback

## Idea

**Delivery**  P0.08 · Local MVP

**Requires**  [F13](../f13-outbound-command-channel-and-lease-renewal/overview.md) · [F14](../f14-durable-local-event-spool-and-result-delivery/overview.md)

**Build at this stage**  Use a single authenticated outbound WebSocket for commands and events. Replay both streams by cursor after a disconnect. When the upgrade is refused, carry the same frames over authenticated HTTPS requests. Let several service instances share one database, so that any of them may write a command or answer for a device. Refuse remote plaintext access.

**Pass this stage**  Disconnect during execution, reopen the channel and verify the same attempt continues with no missing messages or second launch. Refuse the upgrade and complete a run over HTTPS requests. Write a task through an instance that does not hold the connection, then stop that instance.

**Later**  Deployment on Vercel with its function duration limit, a wake-up channel between instances and transport measurements over 100 machines.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Operators need low-latency bidirectional delivery behind NAT without giving computers Neon credentials. Vercel and Docker should expose the same versioned transport.

[Wire protocol](../../executor-protocol.md) · [Русская версия](../../executor-protocol.ru.md)

### Expected behavior

Connect outbound WSS → Resume both cursors → Exchange commands and events.

On socket expiry, reconnect with jitter and replay durable messages. If upgrade is blocked, use authenticated HTTPS poll and events with identical IDs, grants and deadlines.

### Design view

```mermaid
flowchart TD
    A["Connect outbound WSS"] --> B["Resume both cursors"]
    B -->|Normal path| C["Exchange commands and events"]
    B -->|Exception| D["Socket disconnected"]
```

![End-to-end communication](../../executor-en.svg)

![Architecture context for F76](../../atlas/figures/26.en.svg)

[Component contract](../../architecture/engine.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Route the command writer and socket to different instances, interrupt after execution but before acknowledgment and force fallback. Verify one local invocation, one receipt and no lost stop command.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V09**  Restart the service between assignment and acknowledgment. Recover Git, analytics and materials separately.

Replay starts no duplicate task. Unavailable history is labeled. Recovered references respect revocations.

**V26**  Save two plan versions and a question. Disconnect all executors. From a phone, compare the plans and answers, make a decision and request a fresh Git document. Clear the live cache, restart the service and reopen the run.

Both plans, the question, answer, actor, decision and pending Git update survive. The user sees the saved decision. The document request waits. No model call or Git operation occurred during the outage. Private history remains restricted.

## Problem

## Scope
