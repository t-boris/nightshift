---
type: feature
id: f09-online-history-and-data-ownership
title: P1.02 · F09 Online history and data ownership
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-08A · NS-08C · V26 · docs/architecture/storage.md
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

# P1.02 · F09 Online history and data ownership

## Idea

**Delivery**  P1.02 · Personal platform · Stage 1

**Requires**  [F08](../f08-idempotent-commands-and-durable-dispatch/overview.md) · [F14](../f14-durable-local-event-spool-and-result-delivery/overview.md) · [F55](../f55-cockpit-operator-questions-and-replanning/overview.md)

**Build at this stage**  Keep a durable timeline of instructions, answers, evidence and attempts for a development task. Restore it after reopening the browser.

**Pass this stage**  Restart a run viewer and follow a failed check to its earlier correction and latest result.

**Later**  Portfolio reporting and analytical comparisons.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An operator must inspect every plan, decision, question and handoff while laptops sleep, including how fresh each value is and where its original lives.

### Expected behavior

- **NS-08A** Distinguish Git, local-only state, analytics, transient streams and published materials with their access and freshness.
- **NS-08C** Keep the full workflow history online, including all plan versions, questions, answers and decisions. Keep engineering documents in Git.

Open run history → Compare P1 and P2 → Read saved answer.

Mark disconnected streams and unsynchronized Git changes explicitly. Never present a cached status as live or infer that offline work has completed.

### Design view

```mermaid
flowchart TD
    A["Open run history"] --> B["Compare P1 and P2"]
    B -->|Normal path| C["Read saved answer"]
    B -->|Exception| D["Executor disconnected"]
```

#### Example in the preview

- **Earlier plan** · P1 · 6 steps
- **Revision** · P2 · 7 steps
- **Decision D8** · Waiting for Git

![Architecture context for F09](../../atlas/figures/05.en.svg)

[Component contract](../../architecture/storage.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Disconnect every executor and reopen the run on another device. Compare cost, pending sync and the last confirmed checkpoint without a model call.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V26**  Save two plan versions and a question. Disconnect all executors. From a phone, compare the plans and answers, make a decision and request a fresh Git document. Clear the live cache, restart the service and reopen the run.

Both plans, the question, answer, actor, decision and pending Git update survive. The user sees the saved decision. The document request waits. No model call or Git operation occurred during the outage. Private history remains restricted.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
