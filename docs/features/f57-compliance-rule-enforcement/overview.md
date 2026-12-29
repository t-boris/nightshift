---
type: feature
id: f57-compliance-rule-enforcement
title: P2.20 · F57 Compliance rule enforcement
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
updated: 2026-12-29
---

# P2.20 · F57 Compliance rule enforcement

## Idea

**Delivery**  P2.20 · Further development

**Requires**  [F52](../f52-lifecycle-rules-and-execution-triggers/overview.md) · [F06](../f06-permission-templates-and-resource-boundaries/overview.md)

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
