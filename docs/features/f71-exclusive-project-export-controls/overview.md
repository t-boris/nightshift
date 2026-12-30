---
type: feature
id: f71-exclusive-project-export-controls
title: P4.07 · F71 Nothing leaves this project
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-26C · NS-26D · V29 · V30 · docs/architecture/reuse.md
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

# P4.07 · F71 Nothing leaves this project

## Idea

**Delivery**  P4.07 · Knowledge, reuse and people outside · Stage 1 · Knowledge and reuse

**Requires**  [F70](../f70-personal-libraries-and-sharing-review/overview.md)

**Build at this stage**  A switch "nothing leaves this project" in the project's Settings › General. While it is on, nothing from its folders or agents can be added to a personal skill library, comparisons and suggestions for other projects leave its runs out, and an export of a workflow, a template or the history leaves it out unless it is asked for by name. What was taken before the switch stays.

**Pass this stage**  Take a skill from project A into the library, then close A: the earlier skill still works elsewhere, a second taking is refused naming the setting, and a comparison across projects shows A as left out, with the number of runs.

**Later**  Rules for people outside, bundles and advisories.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A project owner needs one-way reuse. Switching to Exclusive must stop all new outward sharing while leaving previously published versions and valid inbound use intact.

### Expected behavior

- **NS-26C** Enforce one-way sharing for Exclusive projects across all connected libraries. Allow authorized imports and prohibit project exports.
- **NS-26D** Preserve all published versions when switching to Exclusive. Stop new publications from that project.

Review prior releases → Enable Exclusive → Check queued exports.

Recheck every path at publication time, including a pending candidate, nested dependency or derived knowledge. Prevent indirect disclosure after the switch.

### Design view

```mermaid
flowchart TD
    A["Review prior releases"] --> B["Enable Exclusive"]
    B -->|Normal path| C["Check queued exports"]
    B -->|Exception| D["New export blocked"]
```

#### Example in the preview

- **Project** · Retail
- **Existing releases** · v1 · v2 available
- **Queued** · v3 · review export

![Architecture context for F71](../../atlas/figures/20.en.svg)

[Component contract](../../architecture/reuse.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Publish v1 and v2, queue v3, enable Exclusive and resolve a consumer pinned to v2. Confirm v3 is blocked and an eligible import still works.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V29**  In an Exclusive project, import an authorized rule and tests. Receive an advisory and repair the local adaptation. Try Make Shared, automated feedback and a nested package. Repeat with a personal library and a team library. Queue a publication in a shareable project and switch it to Exclusive before delivery.

Import and updates work within existing permissions. The project retains the origin, fix and test results. No project content, derived insight, project identity or private query reaches either library. The queued publication is blocked.

**V30**  Publish two versions of a rule, pin a dependency to the second and queue a third. Switch to Exclusive. Rebuild, fetch both earlier versions as a new eligible user and try again without library access. Edit the rule privately.

The rebuild succeeds. Both published versions retain their original contents and terms. The unauthorized user gains no access. The queued release remains blocked and the private edit changes neither version.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
