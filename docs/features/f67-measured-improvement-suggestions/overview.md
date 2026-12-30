---
type: feature
id: f67-measured-improvement-suggestions
title: P3.21 · F67 Compare runs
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
updated: 2026-12-30
---

# P3.21 · F67 Compare runs

## Idea

**Delivery**  P3.21 · Product record, calls and communication · Stage 4 · Rules and quality

**Requires**  [F27](../f27-usage-ledger-and-cost-drill-down/overview.md) · [F53](../f53-visual-workflow-editor-and-graph-validation/overview.md) · [F69](../f69-staged-adoption-and-reversal/overview.md)

**Build at this stage**  A Compare view on Usage and on a project's Costs. Choose a selection (project, workflow, version, step, agent, model, person, computer or system, period) and see the sample size, the share accepted (pull request merged), repairs per run, median and total cost, and median elapsed and waiting time, with unknown readings counted apart. Two selections stand side by side. On request an agent on a chosen computer reads the two tables with the failure reasons and review notes of those runs and returns up to five suggestions, each naming its runs. The reading has its own usage line and counts against limits.

**Pass this stage**  After six runs of one workflow across two versions, the numbers match a count by hand from Usage. A narrower period changes the sample size and says "too few runs" under the stated threshold instead of a verdict. Ask for suggestions: each opens its runs. With the computer off the request waits and the tables still show.

**Later**  Targets and tolerances per project, regression rate from releases (F66), matching by complexity (F54), reading full output.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
