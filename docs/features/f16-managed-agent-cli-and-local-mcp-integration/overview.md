---
type: feature
id: f16-managed-agent-cli-and-local-mcp-integration
title: P1.04 · F16 Managed agent, CLI and local MCP integration
status: in-progress
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-06A · V35 · docs/architecture/agent-adapters.md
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

# P1.04 · F16 Managed agent, CLI and local MCP integration

## Idea

**Delivery**  P1.04 · Personal platform · Stage 1

**Requires**  [F15](../f15-tool-discovery-and-inference-destinations/overview.md) · [F25](../f25-codex-app-server-session-bridge/overview.md) · [F76](../f76-websocket-transport-and-https-fallback/overview.md)

**Build at this stage**  Generalize the working local connector into a common interface for the installed agent, Git and test commands. Keep the same authority from browser and IDE.

**Pass this stage**  Run the same authorized check through the adapter twice with the same request ID. Confirm one execution and one linked result.

**Later**  Third-party SDK certification and a large agent catalog.

The full specification below spans multiple releases. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A developer wants to run an installed agent, Git or CI tool and issue equivalent authorized commands from an IDE. Each operation needs declared controls and measurable results.

[Wire protocol](../../executor-protocol.md) · [Русская версия](../../executor-protocol.ru.md)

### Expected behavior

- **NS-06A** Connect installed agents and tools through the local app and expose authorized operations to IDEs through local MCP.

Choose adapter → Launch permitted operation → Collect structured result.

A missing control returns an explicit unsupported result. Reject unscoped shell requests and attempts to use a local IDE to expand project rights.

### Design view

```mermaid
flowchart TD
    A["Choose adapter"] --> B["Launch permitted operation"]
    B -->|Normal path| C["Collect structured result"]
    B -->|Exception| D["Write permission missing"]
```

#### Example in the preview

- **Entry point** · IDE via MCP
- **Tool** · Read-only review
- **Target** · F17 · report API

![Architecture context for F16](../../atlas/figures/08.en.svg)

[Component contract](../../architecture/agent-adapters.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Run a disposable review through the browser and through MCP. Compare correlation IDs, effective grants, output and usage. Disable the tool and verify an actionable blocker.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V35**  Use the documented interface to add the sample reviewer without changing NightShift. Test before and after the owner offers it to the team. Replay its result. Request an interactive interview and a hard-capped task. Install an incompatible version, then disable it.

An eligible team review runs only after the offer. The known finding appears. One session reports 8,000 tokens and an unknown request count. Both incompatible tasks show reasons. The update cannot inherit qualification. Disabling blocks new use while the prior version, result and cost evidence remain visible.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
