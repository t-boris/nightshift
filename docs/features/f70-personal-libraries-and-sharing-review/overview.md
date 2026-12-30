---
type: feature
id: f70-personal-libraries-and-sharing-review
title: P2.37 · F70 Skills from the repository and a personal library
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-26A · NS-26B · V16 · docs/architecture/reuse.md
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

# P2.37 · F70 Skills from the repository and a personal library

## Idea

**Delivery**  P2.37 · Team platform · Stage 5 · Knowledge and reuse

**Requires**  [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md)

**Also needs**  [F82 Model, mode and skills for every task and workflow step](../model-mode-and-skills-for-every-task-and/overview.md)

**Build at this stage**  Skills come from three places. Skills committed in the project's repository are offered to every member's agents working there, on any computer. A personal library on the site holds a person's own skills and delivers them to all their computers: a skill is added by taking one that exists on a computer or by writing it on the site. NightShift's own skills are delivered the same way, so a new one needs no new app. Each skill shows where it came from and which agents ran with it.

**Pass this stage**  Commit a skill to the repository: a teammate's agent on Windows is offered it without any setup. Take a skill that exists only on the laptop into the library and launch an agent with it on the Linux machine: it uses it. Edit it on the site and launch again: the new text. A folder with a binary or an oversized file is refused with the reason.

**Later**  Suggestions of new skills from repeated instructions, sharing a personal skill with the team through a pull request, review of rights.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An author wants to identify reusable code, prompts, documentation, tests and compliance rules, select manually or accept a local suggestion, and review origin and audience before publishing.

### Expected behavior

- **NS-26A** Offer personal and connected libraries with automatic local candidate discovery and manual Make Shared selection.
- **NS-26B** Check source rights and intended audience for each contribution, including derived knowledge.

Find candidate → Inspect rights and audience → Publish approved version.

Unknown rights or a restricted derivative blocks export. A candidate remains private until the necessary source and destination permissions pass.

### Design view

```mermaid
flowchart TD
    A["Find candidate"] --> B["Inspect rights and audience"]
    B -->|Normal path| C["Publish approved version"]
    B -->|Exception| D["Derived text lacks permission"]
```

#### Example in the preview

- **Candidate** · Store policy prompt
- **Origin** · Retail · D8
- **Audience** · Personal library

![Architecture context for F70](../../atlas/figures/20.en.svg)

[Component contract](../../architecture/reuse.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Discover a prompt derived from a private document, attempt publication and inspect the blocked contribution. Publish a separately cleared rule and verify origin.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V16**  Discover candidates in an Exclusive project and a shareable project. Attempt to include a derived client insight from the first. Select a permitted rule and synthetic tests from the second.

Exclusive information stays out of cross-project search, shared prompts and feedback. Only approved parts from the shareable project reach the chosen audience.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
