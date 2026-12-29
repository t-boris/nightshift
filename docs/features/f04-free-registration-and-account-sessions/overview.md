---
type: feature
id: f04-free-registration-and-account-sessions
title: P1.01 · F04 Free registration and account sessions
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-24D · V46 · docs/architecture/engine.md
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

# P1.01 · F04 Free registration and account sessions

## Idea

**Delivery**  P1.01 · Personal platform · Stage 1

**Requires**  [F02](../f02-postgres-schema-and-release-migrations/overview.md) · [F12](../f12-pairing-device-identity-and-revocation/overview.md)

**Build at this stage**  Create accounts on the installation. Sign in with email and password, GitHub or Google. Keep a profile, list active sessions and revoke one. Bind each paired computer to its account. The one-time setup secret creates only the first account.

**Pass this stage**  Sign in with each configured method and link GitHub and Google to one profile. Revoke a second browser's session and confirm it loses access. With no OAuth keys configured, email sign-in still works and the provider buttons are absent.

**Later**  Open public registration, email delivery for confirmation and recovery, and team membership.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer on a phone needs an account, a personal workspace and a safe way back in. Shared and independent sites maintain separate identities.

### Expected behavior

- **NS-24D** Provide a free shared NightShift website with open registration. Let a person start a project and join a team without providing a server or payment details.

Register by email → Confirm access → Open workspace.

Reject a reused confirmation or recovery link. Revoking a lost device invalidates its existing session and future reads.

### Design view

```mermaid
flowchart TD
    A["Register by email"] --> B["Confirm access"]
    B -->|Normal path| C["Open workspace"]
    B -->|Exception| D["Confirmation link already used"]
```

#### Example in the preview

- **Email address** · maya@example.test
- **Personal workspace** · Retail Lab
- **Active sessions** · Phone + laptop

![Architecture context for F04](../../atlas/figures/04.en.svg)

[Component contract](../../architecture/engine.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Open a second browser, revoke only its session and check access there. Confirm that neither registration path asks for billing details.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V46**  Register on the free shared website from a phone without a server or payment details. Create a project and a team. As the sole member, invite and approve a colleague. Grant the team project access. Have the colleague accept, offer a computer and take it offline. Start a workflow while a separate self-hosted installation has an idle computer. Reconnect the offered computer.

The browser shows the completed service checks and the waiting AI step. The idle computer on the other site receives no task. The eligible computer runs the step once. Usage appears on the shared site, with no platform fee or charge for its infrastructure.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
