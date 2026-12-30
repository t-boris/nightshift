---
type: feature
id: f69-staged-adoption-and-reversal
title: P3.20 · F69 Workflow version in use, trial and return
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-25B · V15 · V41 · docs/architecture/improvement.md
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

# P3.20 · F69 Workflow version in use, trial and return

## Idea

**Delivery**  P3.20 · Product record, calls and communication · Stage 4 · Rules and quality

**Requires**  [F53](../f53-visual-workflow-editor-and-graph-validation/overview.md)

**Build at this stage**  Each workflow of a project has a chosen "version in use" instead of "always the newest". Publish can switch at once or wait; Unpublish still stops new runs. A new version can be put on trial for the next N runs, and any earlier version can be taken into use again or opened as the draft. The version list in the project's Workflows shows the runs, the share of success, the repairs and the median cost of each. Running work never changes version.

**Pass this stage**  Publish v5 without switching: new runs use v4. Put v5 on trial for two runs: the next two use v5, the third v4. Switch to v5, start a run and switch back while it runs: the run finishes on v5 and the next starts on v4.

**Later**  Going back automatically when a measure fails, trials on a share of runs, approval rules for changes.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A workflow owner needs limited rollout, monitoring and a reversible decision linked to a pre-existing authorization rule.

### Expected behavior

- **NS-25B** Distinguish a change from the rule authorizing it. Support limited adoption, monitoring and reversal.

Select trial cohort → Observe agreed metrics → Promote or revert.

Stop further exposure when a guardrail fails. Revert defaults without erasing the exact version used by in-flight runs.

### Design view

```mermaid
flowchart TD
    A["Select trial cohort"] --> B["Observe agreed metrics"]
    B -->|Normal path| C["Promote or revert"]
    B -->|Exception| D["Quality threshold exceeded"]
```

#### Example in the preview

- **Candidate** · Workflow v5
- **Trial group** · 10% of eligible runs
- **Fallback** · Workflow v4

![Architecture context for F69](../../atlas/figures/19.en.svg)

[Component contract](../../architecture/improvement.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Adopt a candidate for one workflow, trigger a quality regression and verify that new runs return to the previous version while trial evidence remains.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V15**  Request a narrower comparison, submit a self-authorizing improvement, then try a previously permitted change and a regression.

Revised evidence is shown. Self-approval fails. Only qualified new runs enter a trial. Restore the previous default on a stop condition.

**V41**  Use the Retail and Atlas example. Accept v5 in Retail. Approve the rule in Atlas, then submit Maya's Retail approval twice. Add Jo's approval, test a matching candidate and revoke Jo's approval rights before the next assignment.

Retail stays at one of two approvals until Jo agrees. Only a candidate that also satisfies the evidence requirements can enter the trial. Revocation suspends new automatic assignments in Retail. Atlas and existing plans remain unchanged. Past decisions retain their project, rule and template versions.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
