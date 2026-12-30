---
type: feature
id: f66-release-trace-and-feedback-classification
title: P2.28 · F66 Releases, trace and findings
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-30A · NS-30B · V18 · docs/architecture/hosting.md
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
updated: 2026-12-30
---

# P2.28 · F66 Releases, trace and findings

## Idea

**Delivery**  P2.28 · Team platform · Stage 3 · From an issue to a merged pull request

**Requires**  [F65](../f65-build-verification-deployment-and-rollback/overview.md) · [F35](../f35-work-items-and-evidence-links/overview.md) · [F27](../f27-usage-ledger-and-cost-drill-down/overview.md) · [F38](../f38-github-and-jira-synchronization/overview.md)

**Also needs**  [F92 A change is delivered as a pull request](../a-change-is-delivered-as-a-pull-request/overview.md)

**Build at this stage**  A release is a tag or GitHub release of a repository. The computer lists the commits since the previous one and the service matches them to merged pull requests and work items. A work item gets a trace: release, criterion, passing evidence at its revision, task and review, pull request, decision commit, source passage, cost, and who did each. A missing link is shown as unresolved with the reason. From a release or a done item a member files a finding as a regression (it names the criterion that used to pass and makes a bug and a GitHub issue linked to it) or as a new requirement (a separate item that follows from the first).

**Pass this stage**  Merge two items and tag a release: both are listed under it. Walk one from criterion to evidence, review, pull request, decision, passage and cost. Withdraw its source: that link shows unresolved. File a regression against criterion 2: a bug and an issue appear, linked to the criterion and the release, and the history of the done item is unchanged.

**Later**  Deployments read from the host, an agent proposing the kind of a finding, cost per release.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Support needs to explain observed behavior from the delivered build through tests and decisions to source and expense, then classify the next action.

### Expected behavior

- **NS-30A** Navigate from observed behavior back through a release, test, implementation, plan, decision, source and expense.
- **NS-30B** Preserve the distinction between a new requirement, regression and reusable knowledge.

Inspect observed behavior → Trace release to D8 → Classify follow-up.

Mark broken evidence and unauthorized details explicitly within the viewer's scope. Never alter accepted history to make a new request look like a regression.

### Design view

```mermaid
flowchart TD
    A["Inspect observed behavior"] --> B["Trace release to D8"]
    B -->|Normal path| C["Classify follow-up"]
    B -->|Exception| D["Evidence link unavailable"]
```

#### Example in the preview

- **Observed** · Denied report · B17
- **Evidence** · AC3 → P3 → D8
- **Follow-up** · Regional role

![Architecture context for F66](../../atlas/figures/24.en.svg)

[Component contract](../../architecture/hosting.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Explain a denied direct link, a previously passing test that fails and a new regional role. File distinct follow-ups and reconcile the F17 cost.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V18**  Trace an incident from a delivered version to its originating decision, tests and costs. Reuse an authorized rule from a team library with sales disabled.

New scope and a regression follow separate histories. The consuming project can trace its imported version and measure adaptation work without purchase or billing steps.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
