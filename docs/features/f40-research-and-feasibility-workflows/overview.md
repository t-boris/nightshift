---
type: feature
id: f40-research-and-feasibility-workflows
title: P2.40 · F40 Research questions in discovery
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-09B · V03 · docs/architecture/exploration.md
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

# P2.40 · F40 Research questions in discovery

## Idea

**Delivery**  P2.40 · Team platform · Stage 5 · Knowledge and reuse

**Requires**  [F39](../f39-discovery-before-a-project-exists/overview.md) · [F29](../f29-budget-limits-and-atomic-reservations/overview.md) · [F42](../f42-local-ai-analysis-of-conversations/overview.md)

**Build at this stage**  A research question in a discovery space: a member writes the question with its options and chooses a repository, an agent, a computer and a limit. It runs as an investigation that gets the question and the space's cited passages. The answer returns into the space as a source: a recommendation, evidence for and against each option citing passages and places in the code, and lines marked "not established". Findings become proposals that a person approves. A stopped study keeps what it returned and its cost. Readings of transcripts are held against limits like any step.

**Pass this stage**  In a space with two notes that disagree, ask "build new or adapt the existing" with a limit of 1 USD: both options, citations, and what could not be established. Withdraw a note: the recommendation is marked out of date. Stop a second study midway: its text and cost stay. With a limit of 0.01 USD it is refused, naming the limit.

**Later**  Research in several steps in the workflow editor, studies without a repository, promoting into a new project.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A product lead wants to combine client evidence, technical feasibility and economic hypotheses in a bounded investigation.

### Expected behavior

- **NS-09B** Combine product, client, feasibility and economic research into workflows.

Frame research question → Compare sources and estimates → Save recommendation.

Label missing evidence and disagreements. A stopped study retains its partial results and cost without turning an assumption into a requirement.

### Design view

```mermaid
flowchart TD
    A["Frame research question"] --> B["Compare sources and estimates"]
    B -->|Normal path| C["Save recommendation"]
    B -->|Exception| D["Source no longer accessible"]
```

#### Example in the preview

- **Hypothesis** · Adapt the existing report
- **Evidence** · 2 interviews · 1 API
- **Research limit** · USD 2.00

![Architecture context for F40](../../atlas/figures/14.en.svg)

[Component contract](../../architecture/exploration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Compare building and adapting a report. Remove a supporting interview, recalculate confidence and keep the original source revision visible to its authorized audience.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V03**  Resume an unassigned Discovery with another agent. Introduce conflicting interview answers. Link selected results to a project.

Both positions and uncertainty survive. Only authorized decisions transfer. Spend is counted once.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
