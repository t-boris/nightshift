---
type: feature
id: f56-purpose-specific-supervisor
title: P2.19 · F56 Purpose-specific Supervisor
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-16A · V08 · docs/architecture/workflows.md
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
priority: medium
updated: 2026-12-29
---

# P2.19 · F56 Purpose-specific Supervisor

## Idea

**Delivery**  P2.19 · Further development

**Requires**  [F55](../f55-cockpit-operator-questions-and-replanning/overview.md) · [F27](../f27-usage-ledger-and-cost-drill-down/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A team needs an independently configured reviewer for risky steps with a named model, budget and explicit power to observe, suggest or intervene.

### Expected behavior

- **NS-16A** Attach a purpose-specific Supervisor with a chosen model, visible cost and defined intervention level.

Choose purpose and model → Review intervention → Inspect separate cost.

When a required reviewer is unavailable, hold the protected transition. A suggestion cannot become permission to perform a forbidden action.

### Design view

```mermaid
flowchart TD
    A["Choose purpose and model"] --> B["Review intervention"]
    B -->|Normal path| C["Inspect separate cost"]
    B -->|Exception| D["Reviewer unavailable"]
```

#### Example in the preview

- **Supervisor** · Access reviewer
- **Intervention** · Block on leakage
- **Review budget** · USD 0.020

![Architecture context for F56](../../atlas/figures/15.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Try the same finding in advisory and blocking modes. Verify the responsible principal, evidence, model and single cost entry.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V08**  Give conflicting instructions, trigger Supervisor escalation and try all three Compliance levels.

Affected work pauses. Independent work may continue. A reminder and a finding are distinguishable from a technically blocked action.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
