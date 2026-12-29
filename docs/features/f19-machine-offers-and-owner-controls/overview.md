---
type: feature
id: f19-machine-offers-and-owner-controls
title: P1.17 · F19 Machine offers and owner controls
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-18A · V28 · V47 · docs/architecture/workers.md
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

# P1.17 · F19 Machine offers and owner controls

## Idea

**Delivery**  P1.17 · Personal platform · Stage 2

**Requires**  [F04](../f04-free-registration-and-account-sessions/overview.md) · [F12](../f12-pairing-device-identity-and-revocation/overview.md) · [F15](../f15-tool-discovery-and-inference-destinations/overview.md)

**Build at this stage**  Show every paired computer on the site with its permitted folders, connected agents, limits and current load. Let the owner set concurrent slots, working hours and allowed agents from the menu app or the site, and pause new work. Personal use only.

**Pass this stage**  Set two slots and queue three tasks: two run and one waits with the reason. Pause the computer and confirm nothing new starts while running work finishes. A limit tightened on the site applies before the next assignment.

**Later**  Offers to teams, percentage shares and idle-capacity lending.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An owner with two computers wants to allocate a percentage to a whole team. Everyone admitted competes on equal terms regardless of their own subscription.

### Expected behavior

- **NS-18A** Link multiple desktop or headless machines and let owners configure or revoke whole-team offers.

Select workstation → Offer 30% to Retail → Inspect shared capacity.

Reject a personal preference inside the common offer. Revoking an offer stops admission, signals affected work and reports what is still unconfirmed.

### Design view

```mermaid
flowchart TD
    A["Select workstation"] --> B["Offer 30% to Retail"]
    B -->|Normal path| C["Inspect shared capacity"]
    B -->|Exception| D["Share revoked by owner"]
```

#### Example in the preview

- **Owner** · Jo · workstation
- **Shared capacity** · 30% · 3 of 10 slots
- **Audience** · All Retail members

![Architecture context for F19](../../atlas/figures/09.en.svg)

[Component contract](../../architecture/workers.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Offer three of ten slots. Have three members compete and verify the combined ceiling, then revoke one machine while the other remains eligible.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V28**  Use the Retail rules with Maya's laptop off. Start a feature from her phone. Approve pull requests for that run. Try a second run and a different project. Approve a release, then change the build or revoke the grant before execution.

Branch creation and checkpoint pushes proceed within scope. The pull request approval applies only to the first run. Automatic merge cannot override the prohibition. Only the release workflow may request publication. A changed build or revoked grant blocks the old approval. History identifies the rule, actor, target and result.

**V47**  Pair a laptop and workstation with the same self-hosted server. Offer the workstation to two teams there and enable idle sharing. Try to pair it with the shared website while a review runs. After the review, interrupt the original service, restart the app in the other mode and retry enrollment on the shared site. Restore the original service.

Both enrollment attempts fail without changing the pairing. The review completes once. The shared website receives no capacity or usage. Both computers reconnect to the original server and both teams retain their respective limits. Repeat with the sites reversed.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
