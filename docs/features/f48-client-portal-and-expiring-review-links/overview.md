---
type: feature
id: f48-client-portal-and-expiring-review-links
title: P4.08 · F48 Review links for people outside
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
priority: low
updated: 2026-12-30
---

# P4.08 · F48 Review links for people outside

## Idea

**Delivery**  P4.08 · Knowledge, reuse and people outside · Stage 2 · People outside, and calls of our own

**Requires**  [F35](../f35-work-items-and-evidence-links/overview.md) · [F06](../f06-permission-templates-and-resource-boundaries/overview.md)

**Build at this stage**  The links that share the files of a call are extended to two more things: the approved requirements of a call, or one work item with its criteria. The link is a long random address with an expiry and a revoke button; it opens, without sign-in, a page with exactly that frozen content: no costs, no agent output, no passages unless ticked. The visitor types a name and records "approve" or "request changes" with a comment. The answer is kept against the content shown, appears on the item or the call with a notification, and is refused when the content changed since.

**Pass this stage**  Create a link for a work item, open it in a private window and approve. Edit a criterion and approve from the old tab: refused, "this changed". Revoke the link: the page shows nothing. Let another expire: the same. No cost and no agent output is in the page's responses.

**Later**  A portal with several items, sign-in for clients, links to previews (F51).

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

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
