---
type: feature
id: f56-purpose-specific-supervisor
title: P3.18 · F56 A reviewer with a purpose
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
updated: 2026-12-30
---

# P3.18 · F56 A reviewer with a purpose

## Idea

**Delivery**  P3.18 · Product record, calls and communication · Stage 4 · Rules and quality

**Requires**  [F53](../f53-visual-workflow-editor-and-graph-validation/overview.md)

**Also needs**  [F82 Model, permission mode and skills for every task and workflow step](../model-mode-and-skills-for-every-task-and/overview.md) · [F92 A change is delivered as a pull request](../a-change-is-delivered-as-a-pull-request/overview.md)

**Build at this stage**  A workflow review step uses the starter role Reviewer (F115) and gets a purpose (free text or a review skill such as "access checks"), a model and a level. Block is today's behaviour. Advise records a finding bound to the reviewed commit and lets the run go on. Findings are posted to the pull request as comments marked as an agent's and shown in the item's review with agent, model and revision. Usage and a project's Costs can be grouped by role, so the cost of reviewing is one line.

**Pass this stage**  Publish a workflow with an "access reviewer" on a chosen model and plant a change that prints a token. With block the run goes to repair. With advise it finishes, and the finding is on the pull request and in the review with agent, model, revision and one cost line. Take the reviewer's agent offline: the step waits.

**Later**  The manager watches working agents and may stop a step and pass it on; watching tasks outside workflows.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
