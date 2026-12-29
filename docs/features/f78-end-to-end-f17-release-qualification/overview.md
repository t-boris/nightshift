---
type: feature
id: f78-end-to-end-f17-release-qualification
title: P2.32 · F78 End-to-end F17 release qualification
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
priority: medium
updated: 2026-12-29
---

# P2.32 · F78 End-to-end F17 release qualification

## Idea

**Delivery**  P2.32 · Further development

**Requires**  [F66](../f66-release-trace-and-feedback-classification/overview.md) · [F37](../f37-decision-synchronization-to-git/overview.md) · [F42](../f42-local-ai-analysis-of-conversations/overview.md) · [F45](../f45-live-transcription-and-concurrent-assistance/overview.md) · [F46](../f46-recording-expiry-and-verified-erasure/overview.md) · [F76](../f76-websocket-transport-and-https-fallback/overview.md) · [F77](../f77-operational-diagnostics-and-outage-recovery/overview.md) · [F10](../f10-backup-restoration-and-reconciliation/overview.md) · [F41](../f41-team-channels-threads-and-searchable-history/overview.md) · [F61](../f61-merge-decisions-and-multi-repository-integration/overview.md) · [F64](../f64-test-selection-and-ci-permissions/overview.md) · [F03](../f03-production-control-plane-on-vercel-and-neon/overview.md) · [F07](../f07-team-admission-and-voting/overview.md) · [F17](../f17-adapter-sdk-and-conformance-lab/overview.md) · [F12](../f12-pairing-device-identity-and-revocation/overview.md) · [F25](../f25-codex-app-server-session-bridge/overview.md) · [F51](../f51-ui-studio-and-approved-preview-criteria/overview.md) · [F54](../f54-local-planning-complexity-and-risk-estimates/overview.md) · [F56](../f56-purpose-specific-supervisor/overview.md) · [F59](../f59-automatic-checkpoints-cancellation-and-handoff/overview.md) · [F62](../f62-scenario-authoring-and-test-execution/overview.md) · [F63](../f63-defect-reproduction-repair-and-regression/overview.md) · [F65](../f65-build-verification-deployment-and-rollback/overview.md) · [F28](../f28-rate-snapshots-and-api-equivalent/overview.md) · [F29](../f29-budget-limits-and-atomic-reservations/overview.md) · [F30](../f30-subscription-attribution-and-corrections/overview.md) · [F31](../f31-labor-hosting-and-project-economics/overview.md) · [F19](../f19-machine-offers-and-owner-controls/overview.md) · [F20](../f20-delegation-and-execution-isolation/overview.md) · [F21](../f21-priority-queue-and-member-rotation/overview.md) · [F39](../f39-discovery-before-a-project-exists/overview.md) · [F43](../f43-meetings-screen-sharing-and-external-capture/overview.md) · [F44](../f44-private-interview-uploads/overview.md)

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
