---
type: feature
id: f15-tool-discovery-and-inference-destinations
title: P1.03 · F15 Tool discovery and inference destinations
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-05B · V35 · docs/architecture/agent-adapters.md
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

# P1.03 · F15 Tool discovery and inference destinations

## Idea

**Delivery**  P1.03 · Personal platform · Stage 1

**Requires**  [F12](../f12-pairing-device-identity-and-revocation/overview.md) · [F25](../f25-codex-app-server-session-bridge/overview.md)

**Build at this stage**  Probe the local development tools and their permitted destinations before using them on the NightShift source tree.

**Pass this stage**  An absent tool or disallowed destination blocks the affected step with a useful reason.

**Later**  Team routing, recommendations and tool performance statistics.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A machine owner must see which tools actually work, whether inference is local or remote and where project inputs could travel.

### Expected behavior

- **NS-05B** Distinguish an installed agent from the location of model inference and external execution.

Probe capabilities → Inspect data destinations → Allow eligible route.

An unknown destination or failed probe blocks sensitive work. A binary on disk gives no permission to send project material.

### Design view

```mermaid
flowchart TD
    A["Probe capabilities"] --> B["Inspect data destinations"]
    B -->|Normal path| C["Allow eligible route"]
    B -->|Exception| D["Remote provider blocked"]
```

#### Example in the preview

- **Codex CLI** · Remote inference
- **Local reviewer** · On device
- **Data policy** · Local only

![Architecture context for F15](../../atlas/figures/08.en.svg)

[Component contract](../../architecture/agent-adapters.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Probe an offline model and a local client of a hosted model on the same machine. Restrict destination and compare eligibility without exposing credentials.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V35**  Use the documented interface to add the sample reviewer without changing NightShift. Test before and after the owner offers it to the team. Replay its result. Request an interactive interview and a hard-capped task. Install an incompatible version, then disable it.

An eligible team review runs only after the offer. The known finding appears. One session reports 8,000 tokens and an unknown request count. Both incompatible tasks show reasons. The update cannot inherit qualification. Disabling blocks new use while the prior version, result and cost evidence remain visible.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
