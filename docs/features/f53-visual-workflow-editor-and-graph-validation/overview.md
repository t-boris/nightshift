---
type: feature
id: f53-visual-workflow-editor-and-graph-validation
title: P1.19 · F53 Visual workflow editor and graph validation
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-14B · V07 · docs/architecture/workflows.md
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

# P1.19 · F53 Visual workflow editor and graph validation

## Idea

**Delivery**  P1.19 · Personal platform · Stage 2

**Requires**  [F52](../f52-lifecycle-rules-and-execution-triggers/overview.md) · [F26](../f26-additional-agent-integrations-and-compatibility-matrix/overview.md)

**Build at this stage**  Edit the workflow as a versioned graph: steps, the agent or tool assigned to each, approval gates, branches and bounded repair loops. Validate every path before publishing. Running work keeps the version it started with.

**Pass this stage**  Publish a workflow where Claude Code plans, Codex implements, tests run and a second agent reviews, with two owner approvals. Run one work item through it. An unbounded repair loop or a step with no eligible agent is refused with a diagnostic.

**Later**  Nested workflows, shared templates and team-level rules.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Workflow authors need versioned blocks, branches, joins, dependencies, approval gates and bounded repair loops with an inspectable compiled graph.

### Expected behavior

- **NS-14B** Compose versioned workflows visually and inspect the resulting graph in Cockpit.

Connect workflow blocks → Validate all paths → Publish graph version.

Reject unbounded loops, orphaned dependencies and nested paths that bypass required checks. Preserve the previous version for existing runs.

### Design view

```mermaid
flowchart TD
    A["Connect workflow blocks"] --> B["Validate all paths"]
    B -->|Normal path| C["Publish graph version"]
    B -->|Exception| D["Nested QA bypass found"]
```

#### Example in the preview

- **Workflow** · Repair and retest v3
- **Branch** · API check failed
- **Loop bound** · 2 repairs

![Architecture context for F53](../../atlas/figures/07.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Create one invalid nested repair and one bounded repair. Compare diagnostics and the exact published graph in Cockpit.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V07**  Submit an unbounded loop, a nested process bypassing QA and a valid bounded repair.

Invalid plans fail before work. The repair keeps previous costs and evidence. Lifecycle gates are independent of execution status.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
