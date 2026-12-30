---
type: feature
id: f34-versioned-project-templates
title: P2.27 · F34 Project defaults and templates
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-04A · V02 · docs/architecture/orders.md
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
updated: 2026-12-30
---

# P2.27 · F34 Project defaults and templates

## Idea

**Delivery**  P2.27 · Team platform · Stage 4 · Rules and quality of the work

**Requires**  [F53](../f53-visual-workflow-editor-and-graph-validation/overview.md) · [F57](../f57-compliance-rule-enforcement/overview.md)

**Also needs**  [F82 Model, mode and skills for every task and workflow step](../model-mode-and-skills-for-every-task-and/overview.md)

**Build at this stage**  A project gets defaults that every member's work starts from: the workflow its items run through, and the agent, model, mode, test command per system and skills offered when a task starts. Workflows can belong to a project, so the team edits and uses one process. "Save as template" stores the project's settings, rules file and limits as a named, numbered snapshot, and a new project can start from it.

**Pass this stage**  Set defaults in project A: the task form and the manager form of each member show them, and a work item runs through the default workflow. Save A as a template and create B from it: the same defaults. Change a default while a run is going: the run keeps what it started with.

**Later**  Applying a newer template to an existing project with a preview, custom item types and statuses.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

A team configuring its vocabulary needs reusable object types, fields, relationships, prompts and access defaults without invalidating work already in progress.

### Expected behavior

- **NS-04A** Compose object types, relationships, fields, workflows, prompts, permissions and automation in versioned templates.

Edit template version → Compare migration impact → Activate for new items.

Block incompatible cycles and missing role references. Keep the old definition readable for objects and workflows still pinned to it.

### Design view

```mermaid
flowchart TD
    A["Edit template version"] --> B["Compare migration impact"]
    B -->|Normal path| C["Activate for new items"]
    B -->|Exception| D["Role reference missing"]
```

#### Example in the preview

- **Template** · Delivery v4
- **New field** · Risk class · required
- **Pinned work** · 8 items on v3

![Architecture context for F34](../../atlas/figures/04.en.svg)

[Component contract](../../architecture/orders.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Change a required field on a custom hierarchy. Preview affected objects, migrate one explicitly, then restore the old default and compare both versions.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V02**  Change a custom hierarchy and permissions while a feature is active. Restore the previous template.

Unmapped states are visible. History survives. A new template cannot grant access to a private machine or silently rewrite a running plan.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
