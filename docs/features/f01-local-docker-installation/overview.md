---
type: feature
id: f01-local-docker-installation
title: P0.01 · F01 Local Docker installation
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-24C · V45 · docs/architecture/engine.md · Owner brief · Docker Compose, Vercel and Neon
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: partial
  Failure Scenarios: known
  Data Model: partial
  Notifications: n/a
  Security: partial
  Analytics: partial
  Dependencies: known
  Acceptance Criteria: known
schema: 1
ui_change: no
priority: critical
updated: 2026-12-29
---

# P0.01 · F01 Local Docker installation

## Idea

**Delivery**  P0.01 · Local MVP

**Requires**  Start here

**Build at this stage**  Start the local web/API service and PostgreSQL with Compose. Bind to loopback and create a private owner session using a one-time local setup secret.

**Pass this stage**  Start from an empty volume without cloud credentials. A second browser without the session cannot execute a task. Restart and confirm persistence.

**Later**  Public registration, team access and operating-cost allocation.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

An operator needs a private installation that can start on a clean machine with Docker Compose and keep working without the public site.

### Expected behavior

- **NS-24C** Allow individuals and teams to self-host the open-source platform without a NightShift fee or a central NightShift account. Track operating expenses separately.

Start Compose → Web API and Postgres → Ready on localhost.

If the database is unavailable, refuse work with a retryable readiness failure and recover without dropping the volume.

### Design view

```mermaid
flowchart TD
    A["Start Compose"] --> B["Web API and Postgres"]
    B -->|Normal path| C["Ready on localhost"]
    B -->|Exception| D["Database unavailable"]
```

[Installation and release notes](../../deployment.md)

![Architecture context for F01](../../atlas/figures/02.en.svg)

[Component contract](../../architecture/engine.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Start without cloud credentials. Create a marker, restart both containers and read it back. Check that no database port or host credentials are exposed.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V45**  Set up a self-hosted installation without a central NightShift account or billing details. Queue a task from a phone with all executors offline. Interrupt the service before the phone receives confirmation. Restore it, reconcile the command and connect an eligible executor. Allocate the example operating costs.

The phone distinguishes waiting for an executor from an unreachable service. Recovery produces one run and one dispatch. No NightShift fee applies. The USD 30 expense becomes USD 18 for Retail and USD 12 for Atlas without changing AI usage or customer invoices.

## Problem

## Scope
