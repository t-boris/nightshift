---
type: feature
id: f08-idempotent-commands-and-durable-dispatch
title: P0.05 · F08 Idempotent commands and durable dispatch
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-05A · V26 · V45 · docs/architecture/engine.md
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

# P0.05 · F08 Idempotent commands and durable dispatch

## Idea

**Delivery**  P0.05 · Local MVP

**Requires**  [F02](../f02-postgres-schema-and-release-migrations/overview.md) · [F12](../f12-pairing-device-identity-and-revocation/overview.md)

**Build at this stage**  Accept one local task with a unique request key. Persist it before acknowledging. Run the fixed sequence of edit, test and return. Wait for the paired executor when offline.

**Pass this stage**  Submit the same request twice with the executor stopped. Restart the API, then reconnect the executor. Only one runnable task exists.

**Later**  General workflow rules, scheduling, shared-resource arbitration and statistics.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer can start work from an unreliable phone connection. Service rules run immediately and the first local action waits for an eligible computer.

### Expected behavior

- **NS-05A** Start authorized workflows and run business rules, templating and statistics on the service. Dispatch AI and project tools to local apps.

Accept command → Commit state and outbox → Dispatch eligible work.

After a timeout, retry the same key and payload to recover the original result. Reject reuse with different content and reconcile ambiguous assignments before issuing new work.

### Design view

```mermaid
flowchart TD
    A["Accept command"] --> B["Commit state and outbox"]
    B -->|Normal path| C["Dispatch eligible work"]
    B -->|Exception| D["Prior request found"]
```

![Architecture context for F08](../../atlas/figures/06.en.svg)

[Component contract](../../architecture/engine.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Crash just after commit and before acknowledgment. Check for one run, one current lease and no model requests while all executors are offline.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V26**  Save two plan versions and a question. Disconnect all executors. From a phone, compare the plans and answers, make a decision and request a fresh Git document. Clear the live cache, restart the service and reopen the run.

Both plans, the question, answer, actor, decision and pending Git update survive. The user sees the saved decision. The document request waits. No model call or Git operation occurred during the outage. Private history remains restricted.

**V45**  Set up a self-hosted installation without a central NightShift account or billing details. Queue a task from a phone with all executors offline. Interrupt the service before the phone receives confirmation. Restore it, reconcile the command and connect an eligible executor. Allocate the example operating costs.

The phone distinguishes waiting for an executor from an unreachable service. Recovery produces one run and one dispatch. No NightShift fee applies. The USD 30 expense becomes USD 18 for Retail and USD 12 for Atlas without changing AI usage or customer invoices.

## Problem

## Scope
