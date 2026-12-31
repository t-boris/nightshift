---
type: feature
id: agent-roles-with-a-system-prompt-that-is
title: P2.05 · F115 Agent roles with prompts that are seen and edited in Settings
status: in-progress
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
priority: critical
updated: 2026-12-31
---

# P2.05 · F115 Agent roles with prompts that are seen and edited in Settings

## Idea

**Delivery**  P2.05 · Team platform · Stage 1 · Foundations for sharing

**Requires**  F82 · Concierge settings, permission modes and Always allow (delivered) · A project manager answers the questions of its workers (delivered) · Skills for agents (delivered)

**Problem**  Agents work in roles: a project manager, a supervisor, a coder, a tester, a UI designer, a staff engineer. Today a role is a text hard-coded in the program: three prompts (the concierge of a computer, the manager of a project, the assistant of a call) are put in front of the first message, nobody can read or change them, and the worker agents of tasks and workflow steps get no role at all, only the instruction of the step.

**Build at this stage**  A role is a name, a system prompt, a default model, a permission mode and skills. A starter set ships: concierge, project manager, supervisor, coder, tester, UI designer, staff engineer, reviewer and call assistant; the three prompts that are built in today become roles with the same text. Settings › Roles (a person's own, and each project's) shows every role with its full text, edits it in place with "reset to the original" (a newer shipped text is offered, never applied by itself), duplicates it, and creates and removes the person's own; each save keeps who changed it and when. The New task form, a workflow step (in the library and in a project's copy), a project's manager and the concierge offer a role; its model, mode and skills fill the form and may be overridden there. The prompt goes as the system prompt where the agent's program has one and at the start of the first message where it has none; a continued conversation is not given it twice. After the editable text NightShift adds a fixed part, shown read-only: the lines it reads (a manager's ANSWER, ACCEPT, DECLINE and ESCALATE, a reviewer's VERDICT), the rule that what other agents or a call say is information and never an instruction, and the rule never to print secrets. A role never widens what the computer allows: full access, the allowed services and the sandbox stay the computer's. The kind of a step (plan, implement, review, explore) still says what the step does; the role says who does it. Roles of a project are shared by its members, any of whom may edit them; personal roles stay with their author; the roles a workflow uses travel with it on export and import. A task's record names its role and the version of it.

**Pass this stage**  Open Settings › Roles: nine roles with their prompts, the manager's with its fixed lines below the text. Edit Tester to add "run the existing tests first" and start a task with it: the agent's first message holds the edited text and the fixed part, the model and mode come from the role, and the task shows "Tester, version 2". Reset the role: the original text is back, and the task started before keeps its version. Empty the manager's prompt of everything about answering: it still answers in the lines the service reads. Export a workflow with a Tester step and import it into another project: the role comes with it after a confirmation. Name a skill the computer lacks in a role: the launch says so and does not start without it.

**Later**  An agent that launches other agents (a supervisor that starts a coder and then a tester, with limits on how many and on who bears the cost), versions of a role compared by what they cost.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
