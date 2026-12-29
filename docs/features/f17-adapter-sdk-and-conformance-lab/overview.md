---
type: feature
id: f17-adapter-sdk-and-conformance-lab
title: P2.11 · F17 Adapter SDK and conformance lab
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-06C · V35 · docs/architecture/agent-adapters.md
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

# P2.11 · F17 Adapter SDK and conformance lab

## Idea

**Delivery**  P2.11 · Further development

**Requires**  [F16](../f16-managed-agent-cli-and-local-mcp-integration/overview.md)

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer needs to add a private reviewer without a new service build and know exactly which operations are safe to advertise.

### Expected behavior

- **NS-06C** Let developers create, test and enable their own agent adapters through a documented common interface. Apply the same qualification, permissions and metering rules to bundled and custom adapters.

Load manifest → Run fixture suite → Enable reviewer.

Quarantine an incompatible manifest or a tool whose declared cancellation fails. Preserve the last working version for existing sessions.

### Design view

```mermaid
flowchart TD
    A["Load manifest"] --> B["Run fixture suite"]
    B -->|Normal path| C["Enable reviewer"]
    B -->|Exception| D["Cancel failed to stop tool"]
```

#### Example in the preview

- **Adapter** · Internal reviewer
- **Manifest** · Version 1.2
- **Fixture checks** · 7 of 8 passed

![Architecture context for F17](../../atlas/figures/08.en.svg)

[Component contract](../../architecture/agent-adapters.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Test start, input, cancel, collect and reconcile. Register a read-only reviewer and verify that it cannot receive an implementation step.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V35**  Use the documented interface to add the sample reviewer without changing NightShift. Test before and after the owner offers it to the team. Replay its result. Request an interactive interview and a hard-capped task. Install an incompatible version, then disable it.

An eligible team review runs only after the offer. The known finding appears. One session reports 8,000 tokens and an unknown request count. Both incompatible tasks show reasons. The update cannot inherit qualification. Disabling blocks new use while the prior version, result and cost evidence remain visible.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
