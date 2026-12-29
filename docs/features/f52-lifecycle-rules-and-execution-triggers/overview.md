---
type: feature
id: f52-lifecycle-rules-and-execution-triggers
title: P1.09 · F52 Lifecycle rules and execution triggers
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-14A · V07 · docs/architecture/workflows.md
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

# P1.09 · F52 Lifecycle rules and execution triggers

## Idea

**Delivery**  P1.09 · Personal platform · Stage 1

**Requires**  [F08](../f08-idempotent-commands-and-durable-dispatch/overview.md) · [F35](../f35-work-items-and-evidence-links/overview.md)

**Build at this stage**  Provide a fixed development workflow for a work item from selection through implementation, checking, review and completion. Keep state changes separate from command results.

**Pass this stage**  A passing implementation step cannot close an item while a required test or review is missing.

**Later**  Visual workflow composition and AI-generated execution plans.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A project maintainer needs independent status transitions and execution triggers so finishing a command cannot silently approve a feature.

### Expected behavior

- **NS-14A** Configure lifecycle transitions independently from triggered execution workflows.

Define transition → Attach workflow trigger → Evaluate gates.

Reject a prohibited transition even if its workflow succeeded. Replaying the same trigger must not duplicate the run.

### Design view

```mermaid
flowchart TD
    A["Define transition"] --> B["Attach workflow trigger"]
    B -->|Normal path| C["Evaluate gates"]
    B -->|Exception| D["Transition denied"]
```

#### Example in the preview

- **Work item** · F17 · in review
- **Workflow** · QA · passed
- **Required approval** · Maya · pending

![Architecture context for F52](../../atlas/figures/07.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Finish QA while a required approval is missing, submit the approval and replay the event. Verify separate status and run histories.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V07**  Submit an unbounded loop, a nested process bypassing QA and a valid bounded repair.

Invalid plans fail before work. The repair keeps previous costs and evidence. Lifecycle gates are independent of execution status.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
