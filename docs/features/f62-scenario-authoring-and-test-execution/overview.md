---
type: feature
id: f62-scenario-authoring-and-test-execution
title: P1.12 · F62 Scenario authoring and test execution
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-20A · V10 · docs/architecture/quality.md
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

# P1.12 · F62 Scenario authoring and test execution

## Idea

**Delivery**  P1.12 · Personal platform · Stage 1

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md) · [F52](../f52-lifecycle-rules-and-execution-triggers/overview.md) · [F58](../f58-personal-worktrees-and-disposable-guest-clones/overview.md)

**Build at this stage**  Run declared tests against a worktree and link commands, exit codes and evidence to an acceptance criterion. Start with existing repository tests.

**Pass this stage**  Capture a known failing test and distinguish it from an unavailable test environment. Keep the exact tested revision.

**Later**  Visual scenario authoring, generated role matrices and UI Studio integration.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

QA needs role-based UI and API cases, dependencies, environment fixtures and explicit evidence for every branch of a scenario.

### Expected behavior

- **NS-20A** Author and observe branched, role-based scenarios with environments, dependencies, data, UI and API actions.

Choose role and fixture → Execute API and UI paths → Review evidence.

When a fixture is unavailable, mark affected paths blocked or uncovered. Keep independent observations and avoid reporting an unexecuted step as passing.

### Design view

```mermaid
flowchart TD
    A["Choose role and fixture"] --> B["Execute API and UI paths"]
    B -->|Normal path| C["Review evidence"]
    B -->|Exception| D["Test database unavailable"]
```

#### Example in the preview

- **Actor** · Store 17 manager
- **Request** · GET /stores/18
- **Expected** · Denied · no sales

![Architecture context for F62](../../atlas/figures/15.en.svg)

[Component contract](../../architecture/quality.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Run store manager and owner flows. Directly request another store's report, then stop one environment and compare assertions and untouched paths.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V10**  Reproduce the store report problem through the API, interrupt another case, repair and retest.

Only the demonstrated defect opens a bug. An interrupted case is inconclusive. The fix has an independent regression case.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
