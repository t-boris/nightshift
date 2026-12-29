---
type: feature
id: f34-versioned-project-templates
title: P2.08 · F34 Versioned project templates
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
updated: 2026-12-29
---

# P2.08 · F34 Versioned project templates

## Idea

**Delivery**  P2.08 · Further development

**Requires**  [F06](../f06-permission-templates-and-resource-boundaries/overview.md)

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
