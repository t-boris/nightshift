---
type: feature
id: f78-end-to-end-f17-release-qualification
title: P2.30 · F78 Qualification on real computers and agents
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from V22 · V45 · V46 · V49 · docs/architecture/validation.md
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
updated: 2026-12-30
---

# P2.30 · F78 Qualification on real computers and agents

## Idea

**Delivery**  P2.30 · Team platform · Stage 3 · From an issue to a merged pull request

**Requires**  [F65](../f65-build-verification-deployment-and-rollback/overview.md) · [F77](../f77-operational-diagnostics-and-outage-recovery/overview.md)

**Also needs**  [F85 NightShift is tested on GitHub and released with one command](../nightshift-is-tested-on-github-and-released-with/overview.md) · [F79 NightShift on Linux](../nightshift-on-windows-and-linux/overview.md) · [F80 Finish setting up a computer with one command](../set-up-a-new-computer-with-one-command/overview.md)

**Build at this stage**  One repeatable run, kept in the repository, drives disposable accounts and a repository through the checks of the platform with a real browser and the real Claude Code and Codex, chosen explicitly: a computer installed with the one line, the four P1 stage checks, a manager answering a worker, a limit stopping a run, and the team story of this wave with three accounts (share a project, lend a computer, carry an issue to a merged pull request). It writes an evidence folder (revision, schema, system, agent versions, each step with its attempts, usage and price, and what was not checked) and ticks the acceptance criteria of the cards it proves. A skipped cell counts as failed. It runs against Compose and a preview deployment, with executors on macOS and Linux, and removes its accounts afterwards.

**Pass this stage**  Run it on a fresh Compose and on a preview: two evidence folders with the same steps, every cell passed or failed with a reason. Remove a price on purpose: the run fails at the priced-usage step and keeps its files. Run the executor part on the Linux machine. The health card on the Computers page shows the last qualification of each installation.

**Later**  Windows, other agents, a real Zoom or Meet call, the transport measurement with 100 computers.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Release managers need a reproducible acceptance gate on a fresh Compose installation and a separately isolated Vercel deployment with Neon. Use only disposable repositories and synthetic sales data.

### Expected behavior

Run D8 to P3 → Repair and release F17 → Validate cost and trace.

Stop promotion on missing evidence, leaking sales data, a duplicated action or an unexplained cost difference. Preserve failure artifacts and the tested revision set.

### Design view

```mermaid
flowchart TD
    A["Run D8 to P3"] --> B["Repair and release F17"]
    B -->|Normal path| C["Validate cost and trace"]
    B -->|Exception| D["Missing release evidence"]
```

![Architecture context for F78](../../atlas/figures/24.en.svg)

[Component contract](../../architecture/validation.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Repeat the full exercise with executors offline, then reconnect a teammate's computer. Verify AC3, deletion, rollback, the trace to the chat and the final usage ledger independently on each installation.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V22**  Replay F17. Fail the API test, correct the complexity estimate and deliver an older AI assessment late. Repeat with no computer online when the correction is recorded.

Complexity returns to Medium while risk stays High. The earlier AI result cannot undo the correction. Independent review and role tests remain required. Preserve both forecasts and prior spend. Compare runs using the initial assessment. While offline, accept the correction and queue any new AI work.

**V45**  Set up a self-hosted installation without a central NightShift account or billing details. Queue a task from a phone with all executors offline. Interrupt the service before the phone receives confirmation. Restore it, reconcile the command and connect an eligible executor. Allocate the example operating costs.

The phone distinguishes waiting for an executor from an unreachable service. Recovery produces one run and one dispatch. No NightShift fee applies. The USD 30 expense becomes USD 18 for Retail and USD 12 for Atlas without changing AI usage or customer invoices.

**V46**  Register on the free shared website from a phone without a server or payment details. Create a project and a team. As the sole member, invite and approve a colleague. Grant the team project access. Have the colleague accept, offer a computer and take it offline. Start a workflow while a separate self-hosted installation has an idle computer. Reconnect the offered computer.

The browser shows the completed service checks and the waiting AI step. The idle computer on the other site receives no task. The eligible computer runs the step once. Usage appears on the shared site, with no platform fee or charge for its infrastructure.

**V49**  With all executors off, post M41 and M42 in the F17 thread. Retry delivery of M42, mention Maya and link a test fixture. Add a separate private message. Restart the service and search from a phone as Maya, another teammate and a client. Reconnect Jo's computer with passive analysis enabled. Confirm AC3 and follow its test back to the discussion.

The log contains each message once with its author, time, reply and attachments. Search, mentions and previews respect access. No AI calls occur while waiting. T1 cites both messages and records Maya's confirmation separately. The client sees only the approved criterion. T1 plus R9 totals five requests, 107,750 tokens, USD 0.156 equivalent and USD 0.066 allocated.

## Problem

## Scope
