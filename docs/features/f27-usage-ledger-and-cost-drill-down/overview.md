---
type: feature
id: f27-usage-ledger-and-cost-drill-down
title: P1.16 · F27 Usage ledger and cost drill-down
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-22A · NS-22B · V12 · V49 · docs/architecture/pricing.md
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

# P1.16 · F27 Usage ledger and cost drill-down

## Idea

**Delivery**  P1.16 · Personal platform · Stage 1

**Requires**  [F14](../f14-durable-local-event-spool-and-result-delivery/overview.md) · [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md) · [F25](../f25-codex-app-server-session-bridge/overview.md)

**Build at this stage**  Record usage per attempt from every connected agent: tokens by class, requests, duration, waiting and human time. Roll totals up to task, agent, computer and project. Show a missing reading as unknown.

**Pass this stage**  Replay one finished and one failed attempt twice and confirm each request is counted once. Follow a project total down to a single attempt. An agent that reports no tokens shows unknown, not zero.

**Later**  Per-member visibility rules, Supervisor and chat analysis usage, and portfolio reports.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An authorized project lead must follow a total to a feature, run, machine interval, agent and individual request, including failed and supervised attempts.

### Expected behavior

- **NS-22A** Display project totals and drill down from feature or machine interval to each observable request and outcome.
- **NS-22B** Normalize counters, retain failures and supervision, and compare filtered statistics with uncertainty.

Open project total → Filter by attempt → Inspect request receipt.

Deduplicate cumulative reports and replayed receipts. Missing counters remain unknown and late corrections preserve the previous snapshot.

### Design view

```mermaid
flowchart TD
    A["Open project total"] --> B["Filter by attempt"]
    B -->|Normal path| C["Inspect request receipt"]
    B -->|Exception| D["One receipt still missing"]
```

#### Example in the preview

- **T1 · analysis** · 2 requests
- **R9 · repair** · 3 requests
- **Combined** · 107,750 tokens

![Architecture context for F27](../../atlas/figures/17.en.svg)

[Component contract](../../architecture/pricing.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Replay a failed attempt, retry, chat analysis and Supervisor invocation twice. Reconcile unique requests and separate waiting, execution and human time.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V12**  Replay the ledger, change rates between retries and omit one model identity in a separate run.

The original four calls total 105,500 tokens, 0.150 equivalent and 0.063 estimated actual USD. Original rates remain reproducible. Unknown usage is visible.

**V49**  With all executors off, post M41 and M42 in the F17 thread. Retry delivery of M42, mention Maya and link a test fixture. Add a separate private message. Restart the service and search from a phone as Maya, another teammate and a client. Reconnect Jo's computer with passive analysis enabled. Confirm AC3 and follow its test back to the discussion.

The log contains each message once with its author, time, reply and attachments. Search, mentions and previews respect access. No AI calls occur while waiting. T1 cites both messages and records Maya's confirmation separately. The client sees only the approved criterion. T1 plus R9 totals five requests, 107,750 tokens, USD 0.156 equivalent and USD 0.066 allocated.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
