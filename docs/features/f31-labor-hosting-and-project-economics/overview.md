---
type: feature
id: f31-labor-hosting-and-project-economics
title: P1.28 · F31 Labor, hosting and project economics
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-24A · NS-24B · V14 · V45 · docs/architecture/economics.md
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

# P1.28 · F31 Labor, hosting and project economics

## Idea

**Delivery**  P1.28 · Personal platform · Stage 3

**Requires**  [F27](../f27-usage-ledger-and-cost-drill-down/overview.md) · [F03](../f03-production-control-plane-on-vercel-and-neon/overview.md)

**Build at this stage**  Record hosting and other operating expenses by period next to AI usage. Show one cost view per project with the AI estimate, subscriptions and infrastructure as separate lines.

**Pass this stage**  Enter a monthly Vercel and Neon expense and split USD 30 into USD 18 and USD 12 between two projects. The AI ledger is unchanged.

**Later**  Human time tracking, client agreements and invoicing terms.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A project lead needs human time and infrastructure alongside AI usage. A software factory can add its own client agreement per project without imposing billing on every team.

### Expected behavior

- **NS-24A** Allocate labor by involvement, timer or manual record and include selected project expenses.
- **NS-24B** Separate user economics, client agreements and the cost of operating NightShift.

Review involvement → Add time and expense → Allocate operating cost.

Flag overlapping time and preserve manual adjustments. Never charge a customer or count an infrastructure expense twice merely because allocation changed.

### Design view

```mermaid
flowchart TD
    A["Review involvement"] --> B["Add time and expense"]
    B -->|Normal path| C["Allocate operating cost"]
    B -->|Exception| D["Overlapping timers"]
```

#### Example in the preview

- **Host invoice** · USD 30.00
- **Retail · Atlas** · USD 18.00 · USD 12.00
- **Human effort** · 01 h 24 min

![Architecture context for F31](../../atlas/figures/17.en.svg)

[Component contract](../../architecture/economics.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Split a USD 30 host expense into USD 18 and USD 12. Correct one timer and compare internal cost, optional client terms and the untouched AI ledger.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V14**  Allocate an invoice shared across machines. Enter parallel HIF estimates and a time correction.

Allocated plus unresolved equals the invoice. Labor respects available minutes. Reproduce 39 minutes and USD 75 independently.

**V45**  Set up a self-hosted installation without a central NightShift account or billing details. Queue a task from a phone with all executors offline. Interrupt the service before the phone receives confirmation. Restore it, reconcile the command and connect an eligible executor. Allocate the example operating costs.

The phone distinguishes waiting for an executor from an unreachable service. Recovery produces one run and one dispatch. No NightShift fee applies. The USD 30 expense becomes USD 18 for Retail and USD 12 for Atlas without changing AI usage or customer invoices.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
