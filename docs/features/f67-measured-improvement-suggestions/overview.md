---
type: feature
id: f67-measured-improvement-suggestions
title: P2.25 · F67 Measured improvement suggestions
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-25A · NS-25D · V15 · V42 · docs/architecture/improvement.md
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

# P2.25 · F67 Measured improvement suggestions

## Idea

**Delivery**  P2.25 · Further development

**Requires**  [F27](../f27-usage-ledger-and-cost-drill-down/overview.md) · [F55](../f55-cockpit-operator-questions-and-replanning/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Project leads need evidence-based recommendations comparing cost, elapsed time, quality and risk against their chosen tolerances.

### Expected behavior

- **NS-25A** Use service statistics and locally executed analysis to propose improvements with evidence and alternatives.
- **NS-25D** Configure priorities and tolerances for cost, elapsed time and quality by project and workflow. Explain each result against the effective settings and preserve the comparison.

Set trade-offs → Compare matched runs → Review alternatives.

Insufficient or incompatible evidence must be disclosed. Queue AI analysis when no executor is available and keep statistical comparison accessible.

### Design view

```mermaid
flowchart TD
    A["Set trade-offs"] --> B["Compare matched runs"]
    B -->|Normal path| C["Review alternatives"]
    B -->|Exception| D["Insufficient matched runs"]
```

#### Example in the preview

- **Objective** · Reduce elapsed time
- **Constraint** · No additional failures
- **Cohort** · 18 comparable runs

![Architecture context for F67](../../atlas/figures/19.en.svg)

[Component contract](../../architecture/improvement.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Score the same change under two workflow policies. Narrow the comparison cohort and show which recommendation changes and why.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V15**  Request a narrower comparison, submit a self-authorizing improvement, then try a previously permitted change and a regression.

Revised evidence is shown. Self-approval fails. Only qualified new runs enter a trial. Restore the previous default on a stop condition.

**V42**  Apply the two workflow examples to the same figures. Inherit the quality limit from the project. Compare at days 10 and 14. Repeat with three regressions in 100 accepted changes and edit the policy afterward.

At day 10 quality is pending. With two regressions at day 14 only overnight work meets all targets. Three regressions breach both quality limits. Each decision shows the applicable thresholds and their source. Earlier decisions survive the edit. Meeting the targets alone grants no execution rights.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
