---
type: feature
id: f60-risk-based-final-review
title: P1.14 · F60 Risk-based final review
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-17G · V21 · docs/architecture/workflows.md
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

# P1.14 · F60 Risk-based final review

## Idea

**Delivery**  P1.14 · Personal platform · Stage 1

**Requires**  [F59](../f59-automatic-checkpoints-cancellation-and-handoff/overview.md) · [F63](../f63-defect-reproduction-repair-and-regression/overview.md)

**Build at this stage**  Require explicit human review against the exact change, base and test evidence before integrating a NightShift task.

**Pass this stage**  Approve a tested change, amend it and confirm that the old review cannot authorize the new revision.

**Later**  Automatic selection of reviewers by risk, complexity or cost.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A maintainer needs pre-merge review calibrated by complexity, risk and cost for the exact revisions intended for integration.

### Expected behavior

- **NS-17G** Configure review before merge by task complexity, risk and cost in each workflow.

Evaluate review policy → Assign required reviewer → Record revision verdict.

Invalidate a verdict after a relevant commit or base change. An unavailable mandatory reviewer blocks merge even under automatic policy.

### Design view

```mermaid
flowchart TD
    A["Evaluate review policy"] --> B["Assign required reviewer"]
    B -->|Normal path| C["Record revision verdict"]
    B -->|Exception| D["Head changed after review"]
```

#### Example in the preview

- **Change** · Access predicate
- **Risk** · High · review required
- **Head** · 7cb11e

![Architecture context for F60](../../atlas/figures/15.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Compare review choices for a typo, refactor and sensitive one-line change. Amend one revision and show precisely which verdict became stale.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V21**  In Automatic mode, configure review for a typo, a refactoring and an access rule. Offer a second agent using the original model. Bring a different model online later and repeat with insufficient budget.

The typo incurs no separate review call. The second agent qualifies for the refactoring. The access rule waits for a verified different model and sufficient budget. A cheaper ineligible reviewer cannot unblock it. Check the reason, reviewed revision and usage for every attempt.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
