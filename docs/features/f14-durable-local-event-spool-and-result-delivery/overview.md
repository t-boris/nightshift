---
type: feature
id: f14-durable-local-event-spool-and-result-delivery
title: P0.07 · F14 Durable local event spool and result delivery
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V09 · V26 · docs/architecture/storage.md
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

# P0.07 · F14 Durable local event spool and result delivery

## Idea

**Delivery**  P0.07 · Local MVP

**Requires**  [F13](../f13-outbound-command-channel-and-lease-renewal/overview.md)

**Build at this stage**  Buffer progress, questions, test results and terminal status on the host until acknowledged. Restore the last continuous event sequence after reconnect.

**Pass this stage**  Send events 1, 3 and 2 across a restart. The browser recovers the correct order and one final outcome.

**Later**  Cost normalization, reconciliation of late expense records and reporting.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer needs reliable progress, questions and usage after an executor restart. Acknowledgment of one message must not conceal a missing event.

[Wire protocol](../../executor-protocol.md) · [Русская версия](../../executor-protocol.ru.md)

### Expected behavior

Append locally → Send numbered batch → Confirm contiguous cursor.

If a batch contains a gap, retain the missing range and request replay. Deduplicate retries by event identity and separate late usage from stale task output.

### Design view

```mermaid
flowchart TD
    A["Append locally"] --> B["Send numbered batch"]
    B -->|Normal path| C["Confirm contiguous cursor"]
    B -->|Exception| D["Gap in event sequence"]
```

![End-to-end communication](../../executor-en.svg)

![Architecture context for F14](../../atlas/figures/26.en.svg)

[Component contract](../../architecture/storage.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Send events 1, 3, 3, restart and send 2. Check the cursor advances from 1 to 3 once, the question appears once and unconfirmed records survive.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V09**  Restart the service between assignment and acknowledgment. Recover Git, analytics and materials separately.

Replay starts no duplicate task. Unavailable history is labeled. Recovered references respect revocations.

**V26**  Save two plan versions and a question. Disconnect all executors. From a phone, compare the plans and answers, make a decision and request a fresh Git document. Clear the live cache, restart the service and reopen the run.

Both plans, the question, answer, actor, decision and pending Git update survive. The user sees the saved decision. The document request waits. No model call or Git operation occurred during the outage. Private history remains restricted.

## Problem

## Scope
