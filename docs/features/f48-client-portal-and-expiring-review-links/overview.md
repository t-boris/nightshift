---
type: feature
id: f48-client-portal-and-expiring-review-links
title: P2.24 · F48 Client portal and expiring review links
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-11B · V18 · docs/architecture/collaboration.md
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

# P2.24 · F48 Client portal and expiring review links

## Idea

**Delivery**  P2.24 · Further development

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md) · [F06](../f06-permission-templates-and-resource-boundaries/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A client without the desktop app needs to review exactly the selected material and record a decision against its presented revision.

### Expected behavior

- **NS-11B** Offer expiring material links and browser-only client portals with revision-bound decisions.

Publish selected revision → Open client link → Record client response.

Expired links lose both preview and download access. Superseded content requires a new decision. Redact internal discussion and cost breakdowns.

### Design view

```mermaid
flowchart TD
    A["Publish selected revision"] --> B["Open client link"]
    B -->|Normal path| C["Record client response"]
    B -->|Exception| D["Revision superseded"]
```

#### Example in the preview

- **Client view** · Report layout · P3
- **Access** · Review only
- **Expiry** · Tomorrow · 10:00

![Architecture context for F48](../../atlas/figures/28.en.svg)

[Component contract](../../architecture/collaboration.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Open P3 as a client, replace it with P4 and attempt to approve P3 from a stale tab. Verify version history and link revocation.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V18**  Trace an incident from a delivered version to its originating decision, tests and costs. Reuse an authorized rule from a team library with sales disabled.

New scope and a regression follow separate histories. The consuming project can trace its imported version and measure adaptation work without purchase or billing steps.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
