---
type: feature
id: f13-outbound-command-channel-and-lease-renewal
title: P0.06 · F13 Outbound command channel and lease renewal
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V09 · docs/architecture/engine.md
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

# P0.06 · F13 Outbound command channel and lease renewal

## Idea

**Delivery**  P0.06 · Local MVP

**Requires**  [F08](../f08-idempotent-commands-and-durable-dispatch/overview.md) · [F12](../f12-pairing-device-identity-and-revocation/overview.md)

**Build at this stage**  Give one eligible attempt a bounded lease. Record the invocation before launch, renew while active and support cancellation.

**Pass this stage**  Drop the first acknowledgment and deliver the same command again. One invocation survives. An expired attempt cannot advance the task.

**Later**  Routing between machines and delegated work.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A host behind a router must discover new work and stop requests with outbound requests alone. A Vercel invocation may end between any two messages.

[Wire protocol](../../executor-protocol.md) · [Русская версия](../../executor-protocol.ru.md)

### Expected behavior

Resume WSS or poll by cursor → Persist command and acknowledge → Renew or stop.

Reject wrong-device or expired authority. During a partition, stop new privileged actions by the local deadline and back off with jitter. Never switch sites.

### Design view

```mermaid
flowchart TD
    A["Resume WSS or poll by cursor"] --> B["Persist command and acknowledge"]
    B -->|Normal path| C["Renew or stop"]
    B -->|Exception| D["Lease expired"]
```

![End-to-end communication](../../executor-en.svg)

![Architecture context for F13](../../atlas/figures/26.en.svg)

[Component contract](../../architecture/engine.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Drop the first acknowledgment, redeliver the command and confirm one local handle. Force lease expiry and verify that the old generation cannot advance the plan.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V09**  Restart the service between assignment and acknowledgment. Recover Git, analytics and materials separately.

Replay starts no duplicate task. Unavailable history is labeled. Recovered references respect revocations.

## Problem

## Scope
