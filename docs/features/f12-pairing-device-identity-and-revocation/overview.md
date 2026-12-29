---
type: feature
id: f12-pairing-device-identity-and-revocation
title: P0.04 · F12 Pairing, device identity and revocation
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-06E · V47 · docs/architecture/workers.md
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
priority: critical
updated: 2026-12-29
---

# P0.04 · F12 Pairing, device identity and revocation

## Idea

**Delivery**  P0.04 · Local MVP

**Requires**  [F02](../f02-postgres-schema-and-release-migrations/overview.md) · [F11](../f11-desktop-tray-and-headless-service/overview.md)

**Build at this stage**  Pair the single local executor to the local installation using an expiring code. Require the owner session and allow immediate revocation.

**Pass this stage**  Use one code twice. The second attempt fails. An unpaired process cannot fetch a task or its inputs.

**Later**  Additional machines, remote enrollment and team permission templates.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An owner needs to connect a laptop or remote machine to exactly one installation and withdraw trust from a lost device.

### Expected behavior

- **NS-06E** Pair each computer with one NightShift server across Desktop and Headless modes. Allow multiple computers per server and multiple team offers per computer on that server.

Enter pairing code → Verify site and device → Approve this machine.

Reject expired or replayed codes and conflicting sites even when the original service is unreachable. Revocation blocks new leases.

### Design view

```mermaid
flowchart TD
    A["Enter pairing code"] --> B["Verify site and device"]
    B -->|Normal path| C["Approve this machine"]
    B -->|Exception| D["Paired with another site"]
```

#### Example in the preview

- **Installation** · Retail self-hosted
- **Device** · Jo’s workstation
- **One-time code** · 728 149

![Architecture context for F12](../../atlas/figures/28.en.svg)

[Component contract](../../architecture/workers.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Use one code twice, change app mode and attempt to pair with another server. Confirm that the first identity survives and no offer leaks across sites.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V47**  Pair a laptop and workstation with the same self-hosted server. Offer the workstation to two teams there and enable idle sharing. Try to pair it with the shared website while a review runs. After the review, interrupt the original service, restart the app in the other mode and retry enrollment on the shared site. Restore the original service.

Both enrollment attempts fail without changing the pairing. The review completes once. The shared website receives no capacity or usage. Both computers reconnect to the original server and both teams retain their respective limits. Repeat with the sites reversed.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
