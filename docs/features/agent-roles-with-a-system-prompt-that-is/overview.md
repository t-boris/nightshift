---
type: feature
id: agent-roles-with-a-system-prompt-that-is
title: Agent roles with a system prompt that is seen and edited in Settings
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-30
provenance: "Created by an AI agent through MarkView from Owner's message of 2026-12-30: roles of agents (supervisor, project manager, UI designer, staff engineer, coder, tester) with system prompts visible and editable in Settings"
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: partial
  Permissions: partial
  Failure Scenarios: partial
  Data Model: partial
  Notifications: unknown
  Security: partial
  Analytics: unknown
  Dependencies: known
  Acceptance Criteria: unknown
schema: 1
related: model-mode-and-skills-for-every-task-and
ui_change: yes
priority: high
---

# Agent roles with a system prompt that is seen and edited in Settings

## Idea

**Problem.** Agents work in roles: a project manager, a supervisor, a coder, a tester, a UI designer, a staff engineer. Today a role is only a hard-coded text inside the program: three prompts (the concierge of a computer, the manager of a project, the assistant of a call) are put in front of the first message, nobody can read or change them, and the worker agents of tasks and workflow steps get no role at all, only the instruction of the step. A workflow step has one of three fixed roles (plan, implement, review).

**Wanted.** A role is a named bundle: a system prompt, a default model, a permission mode and skills. NightShift ships a starter set of roles (concierge, project manager, supervisor, coder, tester, UI designer, staff engineer, reviewer, call assistant). In Settings the person sees every role with its full system prompt, edits it, duplicates it, creates their own and removes the ones they made. A role is chosen where an agent is launched: the New task form, a step of a workflow (in the library and in a project's copy), a project's manager, the concierge. The lines that NightShift itself reads (the ANSWER / ACCEPT / ESCALATE lines of a manager, the VERDICT line of a reviewer) and the rules about secrets are fixed, shown read-only under the editable text, and always added after it, so an edited role cannot break the machine-read protocol.

**Who.** The owner of a computer and every member of a project (nobody is the chief). Roles of a project are shared with its members; personal roles stay with their author. Roles travel with a workflow when it is exported or imported.

**Not in this feature.** An agent that itself launches other agents (a supervisor that starts a tester after a coder) is a later step; workflows already order the roles. A role never widens what the computer allows: full access, the allowed services and the sandbox stay the computer's.

## Problem

## Scope
