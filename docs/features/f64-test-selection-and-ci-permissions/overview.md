---
type: feature
id: f64-test-selection-and-ci-permissions
title: P1.23 · F64 Test selection and CI permissions
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-21A · V11 · docs/architecture/quality.md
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

# P1.23 · F64 Test selection and CI permissions

## Idea

**Delivery**  P1.23 · Personal platform · Stage 3

**Requires**  [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md) · [F62](../f62-scenario-authoring-and-test-execution/overview.md)

**Build at this stage**  Connect existing repository CI under the owner's existing grants. Read check status and run the configured checks with explicit authorization.

**Pass this stage**  A read-only configuration can inspect a result but cannot modify the pipeline. An unavailable required check keeps delivery blocked.

**Later**  AI test selection, organization-wide CI templates and pipeline optimization.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer needs a justified test set and clear separation between observing CI, proposing checks and changing pipeline configuration.

### Expected behavior

- **NS-21A** Explain test selection, omissions and risk. Control CI through distinct observation, proposal and configuration rights.

Inspect affected paths → Review omissions → Propose CI changes.

Reject unauthorized changes and show residual risk for skipped paths. A missing external status cannot satisfy a required gate.

### Design view

```mermaid
flowchart TD
    A["Inspect affected paths"] --> B["Review omissions"]
    B -->|Normal path| C["Propose CI changes"]
    B -->|Exception| D["Configuration write denied"]
```

#### Example in the preview

- **CI rights** · Propose only
- **Selected** · 4 role checks
- **Omitted** · 2 unrelated assets

![Architecture context for F64](../../atlas/figures/16.en.svg)

[Component contract](../../architecture/quality.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Use three different CI grants on the same branch. Compare selected checks and omitted paths and inspect the proposed configuration diff before any write.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V11**  Queue CI for seven minutes and run for four. Lose a deployment acknowledgment and serve an old release.

End-to-end CI fails a ten-minute goal. Check target state before retry. Recovery leaves the change open. Test independent rebuild where contracted.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
