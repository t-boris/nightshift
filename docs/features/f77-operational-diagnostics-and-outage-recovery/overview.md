---
type: feature
id: f77-operational-diagnostics-and-outage-recovery
title: P1.27 · F77 Operational diagnostics and outage recovery
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V09 · V11 · docs/architecture/storage.md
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
priority: high
updated: 2026-12-29
---

# P1.27 · F77 Operational diagnostics and outage recovery

## Idea

**Delivery**  P1.27 · Personal platform · Stage 3

**Requires**  [F03](../f03-production-control-plane-on-vercel-and-neon/overview.md) · [F10](../f10-backup-restoration-and-reconciliation/overview.md) · [F76](../f76-websocket-transport-and-https-fallback/overview.md)

**Build at this stage**  Show service health to the owner: queue delay, missed lease renewals, outbox lag, disconnected computers, failed cleanups and unsettled usage. Give each stalled item a correlation ID and a documented recovery step.

**Pass this stage**  Interrupt the database and stall one executor. Restore both, read the alerts and compare cursors, queue depth and duplicate count before and after.

**Later**  External alerting, on-call procedures and media expiry monitoring.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Operators need service metrics and incident procedures for queue delay, missed renewals, outbox lag, cleanup failures, expired media and unresolved spending.

### Expected behavior

Detect stalled work → Inspect correlation ID → Reconcile and recover.

Redact credentials and private text from logs. During DB loss stop new assignments, keep outstanding work bounded and reconcile pending effects before resuming.

### Design view

```mermaid
flowchart TD
    A["Detect stalled work"] --> B["Inspect correlation ID"]
    B -->|Normal path| C["Reconcile and recover"]
    B -->|Exception| D["Outstanding incident"]
```

[Installation and release notes](../../deployment.md)

![Architecture context for F77](../../atlas/figures/22.en.svg)

[Component contract](../../architecture/storage.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Inject a database outage and a stalled connector. Restore connectivity, inspect alerts and compare before and after cursors, queue depth, receipts and duplicate count.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V09**  Restart the service between assignment and acknowledgment. Recover Git, analytics and materials separately.

Replay starts no duplicate task. Unavailable history is labeled. Recovered references respect revocations.

**V11**  Queue CI for seven minutes and run for four. Lose a deployment acknowledgment and serve an old release.

End-to-end CI fails a ten-minute goal. Check target state before retry. Recovery leaves the change open. Test independent rebuild where contracted.

## Problem

## Scope
