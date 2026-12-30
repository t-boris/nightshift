---
type: feature
id: f57-compliance-rule-enforcement
title: P3.16 · F57 Project rules
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-16B · V08 · docs/architecture/workflows.md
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

# P3.16 · F57 Project rules

## Idea

**Delivery**  P3.16 · Product record, calls and communication · Stage 4 · Rules and quality

**Requires**  [F52](../f52-lifecycle-rules-and-execution-triggers/overview.md) · [F62](../f62-scenario-authoring-and-test-execution/overview.md)

**Also needs**  [F82 Model, permission mode and skills for every task and workflow step](../model-mode-and-skills-for-every-task-and/overview.md)

**Build at this stage**  Project rules that every member's agents follow. They live in a file in the repository, so they are versioned, reviewed in a pull request and the same for everyone; the project's Settings show them. Each rule has a text, an optional check command and a strength. Tell: the text is given to every worker and manager of the project. Report: the command runs with the item's checks, and a failure is a finding that blocks nothing. Require: it must pass on the current revision before review, the pull request, done and merge. A rule without a command cannot be required. A member with the settings right can waive one rule for one item with a reason and an expiry.

**Pass this stage**  Add the rule "a bug fix changes a test file" with a command, as Report, through a pull request. Break it: a finding, nothing blocked. Change it to Require: the same violation is refused, naming the rule and the commit of the file. A teammate's worker gets the Tell text in its prompt. Waive it for one item with an expiry: it passes once and the waiver is in the history.

**Later**  Rules judged by a reviewer agent (F56), rule sets shared between projects, blocking a class of commands.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A project owner needs to decide which rules guide prompts, produce validation findings or actively block work, including nested workflows.

### Expected behavior

- **NS-16B** Set Instructions, Validation or Enforcement per compliance rule and project.

Select rule version → Choose enforcement level → Evaluate evidence.

A failed mandatory rule blocks advancement at every entry point. Record exceptions only with the specific authority and expiry they require.

### Design view

```mermaid
flowchart TD
    A["Select rule version"] --> B["Choose enforcement level"]
    B -->|Normal path| C["Evaluate evidence"]
    B -->|Exception| D["Required check failed"]
```

#### Example in the preview

- **Rule** · Store boundary v3
- **Mode** · Enforcement
- **Evidence** · AC3 · API denial

![Architecture context for F57](../../atlas/figures/07.en.svg)

[Component contract](../../architecture/workflows.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Replay a violation across Instructions, Validation and Enforcement. Compare generated context, findings and actual transition decisions.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V08**  Give conflicting instructions, trigger Supervisor escalation and try all three Compliance levels.

Affected work pauses. Independent work may continue. A reminder and a finding are distinguishable from a technically blocked action.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
