---
type: feature
id: f70-personal-libraries-and-sharing-review
title: P2.28 · F70 Personal libraries and sharing review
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
updated: 2026-12-29
---

# P2.28 · F70 Personal libraries and sharing review

## Idea

**Delivery**  P2.28 · Further development

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md) · [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md)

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
