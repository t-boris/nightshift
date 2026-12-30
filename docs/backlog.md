# NightShift implementation order

[Open the interactive plan](gallery.html) · [Docker and production](deployment.md) · [Executor protocol](executor-protocol.md) · [Протокол на русском](executor-protocol.ru.md) · [Full product qualification](first-release.md)

**P0 and P1 are built. Continue with stage 1 of P2 and finish each stage before starting the next; P3 and P4 follow in that order.** MarkView titles carry the planned order. For example, P0.10 is the tenth MVP step and F25 is its stable feature ID. Sort by title ascending to follow the sequence within each priority. Dependencies are the minimum for the specified stage. Independent steps can run in parallel.

| MarkView priority | Work | Evidence needed to move on |
| --- | --- | --- |
| [P0 · Critical](#p0--local-mvp) | 11 features for one local developer | An actual Codex edit and test from the local browser, recoverable after reconnect |
| [P1 · High](#p1--personal-platform) | 33 features in four stages for one person with several agents | Sign in, connect agents, turn a conversation into requirements, run an editable workflow and see what it cost, locally or on Vercel |
| [P2 · Team platform](#p2--team-platform) | 31 features in three stages: foundations for sharing, people and shared computers, from an issue to a merged pull request | Three people share a project in which nobody is the chief, see and steer each other's agents, lend computers within limits, and labelled issues are carried to merged pull requests without a person |
| [P3 · Product record, calls and communication](#p3--product-record-calls-and-communication) | 27 features in five stages: the product record, from a call to work, the team talks, rules and quality, around the project | Epics, specifications and bugs live in the product, a call proposes them, and the team writes, sends voice messages and shares anything in its chat |
| [P4 · Knowledge, reuse and people outside](#p4--knowledge-reuse-and-people-outside) | 11 features in two stages and 2 parked commercial concepts | Skills and briefs are shared, clients approve through links, registration can be opened, and last the team calls inside the product |

The stage-specific scope and passing check appear first on every card. A card can have later requirements, for example a personal worktree grows into delegated guest isolation. Track the remaining requirements separately from the milestone result. A stage pass never approves an untested requirement. The design gallery, readiness endpoint and Codex handshake are starting infrastructure. They do not pass the MVP exercise.

## P0 · Local MVP

One local installation, one owner, one paired host, one installed Codex and one explicitly selected Git repository. Docker Compose runs the service and PostgreSQL. The native executor uses the owner's installed tools. The fixed task sequence needs no Vercel, Neon, external project tracker, team membership, pricing service, model-based planning or monitoring system. The installed agent may need its own provider connection.

```mermaid
flowchart LR
  A["01–02 · Compose and schema"] --> B["03–04 · Local host and pairing"]
  B --> C["05–08 · Queue, leases, events and socket"]
  B --> D["09 · Git worktree"]
  C --> E["10 · Managed Codex"]
  D --> E
  E --> F["11 · Launch and inspect in Cockpit"]
```

### MVP acceptance

1. Start a clean local installation. Establish the owner session and pair the native executor. Choose a disposable repository with a small failing test. Keep the original checkout unchanged.
2. Stop the executor, submit a fix from the browser twice with the same request ID and reload. Expect one waiting task and zero model invocations.
3. Reconnect. Confirm one attempt in a separate worktree, answer an approval and interrupt the connection once. Resume without a duplicate invocation.
4. From the browser inspect the changed files, actual diff, exact test command, exit status and recoverable branch. Reopen the page and verify the result persists.
5. Start a second task and stop it. Verify the final state or explicit pending cancellation, preserve recoverable changes and reject further commands after device revocation.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P0.01 | [F01 Local Docker installation](features/f01-local-docker-installation/overview.md) | Start the local web/API service and PostgreSQL with Compose. Bind to loopback and create a private owner session using a one-time local setup secret. | — | [Diagram](atlas/figures/02.en.svg) |
| P0.02 | [F02 Postgres schema and release migrations](features/f02-postgres-schema-and-release-migrations/overview.md) | Create the local schema for the owner, paired device, permitted checkout, task, attempt and ordered events. Apply schema upgrades once. | F01 | [Diagram](atlas/figures/03.en.svg) |
| P0.03 | [F11 Desktop tray and headless service](features/f11-desktop-tray-and-headless-service/overview.md) | Run one native executor on the developer's computer, from the command line or from a macOS menu bar app that shares its state. Show running, paused or stopped. Pair, permit folders, pause new work and probe the installed Codex from the menu. Permit one local slot. Keep installed tools and credentials on the host. | F01 | [Diagram](atlas/figures/01.en.svg) · [Preview](features/f11-desktop-tray-and-headless-service/preview/index.html) |
| P0.04 | [F12 Pairing, device identity and revocation](features/f12-pairing-device-identity-and-revocation/overview.md) | Pair the single local executor to the local installation using an expiring code. Require the owner session and allow immediate revocation. | F02, F11 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f12-pairing-device-identity-and-revocation/preview/index.html) |
| P0.05 | [F08 Idempotent commands and durable dispatch](features/f08-idempotent-commands-and-durable-dispatch/overview.md) | Accept one local task with a unique request key. Persist it before acknowledging. Run the fixed sequence of edit, test and return. Wait for the paired executor when offline. | F02, F12 | [Diagram](atlas/figures/06.en.svg) |
| P0.06 | [F13 Outbound command channel and lease renewal](features/f13-outbound-command-channel-and-lease-renewal/overview.md) | Give one eligible attempt a bounded lease. Record the invocation before launch, renew while active and support cancellation. | F08, F12 | [Diagram](atlas/figures/26.en.svg) |
| P0.07 | [F14 Durable local event spool and result delivery](features/f14-durable-local-event-spool-and-result-delivery/overview.md) | Buffer progress, questions, test results and terminal status on the host until acknowledged. Restore the last continuous event sequence after reconnect. | F13 | [Diagram](atlas/figures/26.en.svg) |
| P0.08 | [F76 WebSocket transport and HTTPS fallback](features/f76-websocket-transport-and-https-fallback/overview.md) | Use a single authenticated outbound WebSocket for commands and events. Replay both streams by cursor after a disconnect. When the upgrade is refused, carry the same frames over authenticated HTTPS requests. Let several service instances share one database, so that any of them may write a command or answer for a device. Refuse remote plaintext access. | F13, F14 | [Diagram](atlas/figures/26.en.svg) |
| P0.09 | [F58 Personal worktrees and disposable guest clones](features/f58-personal-worktrees-and-disposable-guest-clones/overview.md) | Let the owner explicitly select a local Git repository, from the command line or the menu app. Prepare a separate task branch and worktree at the recorded base. Preserve changes until reviewed. List finished worktrees and remove them once their change is on the task branch. | F12 | [Diagram](atlas/figures/11.en.svg) · [Preview](features/f58-personal-worktrees-and-disposable-guest-clones/preview/index.html) |
| P0.10 | [F25 Codex app-server session bridge](features/f25-codex-app-server-session-bridge/overview.md) | Run one installed Codex through the local app-server adapter inside the task worktree. Bind prompts, approvals, test execution, cancellation and final status to the current invocation. | F58, F76 | [Diagram](atlas/figures/08.en.svg) · [Preview](features/f25-codex-app-server-session-bridge/preview/index.html) |
| P0.11 | [F55 Cockpit, operator questions and replanning](features/f55-cockpit-operator-questions-and-replanning/overview.md) | Provide one browser screen for an owner to select the permitted repository, enter a task and test command, launch, answer an approval, cancel and inspect the result. Show every running agent with its current step, last output, open question and a stop action. | F08, F14, F25 | [Diagram](atlas/figures/15.en.svg) · [Preview](features/f55-cockpit-operator-questions-and-replanning/preview/index.html) |

## P1 · Personal platform

One person, several agents, any device. Sign in with an account and keep the menu app running on each computer. Connect the installed agents, describe work by voice or text, route it through a workflow you can edit, watch each agent and see what it cost. Run the service locally or on Vercel with Neon. Teams, shared capacity and public registration are P2.

Build in four stages. Each stage ends with a check the owner runs, and the owner can develop NightShift inside NightShift after the first one. Keep candidate builds in a separate Compose project, volume and port so an experiment cannot replace its own running coordinator.

```mermaid
flowchart LR
  A["Stage 1 · 01–16 · Personal workspace"] --> B["Stage 2 · 17–22 · Orchestration and spending"]
  A --> C["Stage 3 · 23–28 · Cloud"]
  A --> D["Stage 4 · 29–33 · Requirements from conversations"]
  B --> C
```

### Development acceptance

1. **Stage 1.** Sign in with GitHub or Google. Pair a computer from the menu app, choose a folder and connect Codex and Claude Code. Take one real NightShift change from a work item through implementation, a failing and repaired test, review and merge. Read the token usage of each attempt.
2. **Stage 2.** Publish a workflow with two agents and two approvals and run a work item through it. Watch both agents live, stop one and exceed a budget on purpose. The run stops and names the limit.
3. **Stage 3.** Deploy to Vercel and Neon. Start a task from a phone with the computer off, turn it on and finish the task once. Roll back to the previous deployment and restore a backup.
4. **Stage 4.** Record a Zoom or Meet call and dictate a note. Approve the proposed requirements, follow one to the passage it came from and confirm the recordings are gone.

This exercise needs no second user, team membership or public registration.

### Stage 1 · Personal workspace

Accounts, two agents, the fixed development workflow and measured usage. The menu app from P0 gains sign-in and the second agent.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P1.01 | [F04 Free registration and account sessions](features/f04-free-registration-and-account-sessions/overview.md) | Create accounts on the installation. Sign in with email and password, GitHub or Google. Keep a profile, list active sessions and revoke one. Bind each paired computer to its account. The one-time setup secret creates only the first account. | F02, F12 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f04-free-registration-and-account-sessions/preview/index.html) |
| P1.02 | [F09 Online history and data ownership](features/f09-online-history-and-data-ownership/overview.md) | Keep a durable timeline of instructions, answers, evidence and attempts for a development task. Restore it after reopening the browser. | F08, F14, F55 | [Diagram](atlas/figures/05.en.svg) · [Preview](features/f09-online-history-and-data-ownership/preview/index.html) |
| P1.03 | [F15 Tool discovery and inference destinations](features/f15-tool-discovery-and-inference-destinations/overview.md) | Probe the local development tools and their permitted destinations before using them on the NightShift source tree. | F12, F25 | [Diagram](atlas/figures/08.en.svg) · [Preview](features/f15-tool-discovery-and-inference-destinations/preview/index.html) |
| P1.04 | [F16 Managed agent, CLI and local MCP integration](features/f16-managed-agent-cli-and-local-mcp-integration/overview.md) | Generalize the working local connector into a common interface for the installed agent, Git and test commands. Keep the same authority from browser and IDE. | F15, F25, F76 | [Diagram](atlas/figures/08.en.svg) · [Preview](features/f16-managed-agent-cli-and-local-mcp-integration/preview/index.html) |
| P1.05 | [F26 Additional agent integrations and compatibility matrix](features/f26-additional-agent-integrations-and-compatibility-matrix/overview.md) | Add Claude Code as the second agent through the common interface. Then probe GitHub Copilot CLI, Cline and Antigravity and enable each one whose start, approval, cancellation and usage controls pass. Show the result as a capability matrix. | F16 | [Diagram](atlas/figures/08.en.svg) · [Preview](features/f26-additional-agent-integrations-and-compatibility-matrix/preview/index.html) |
| P1.06 | [F18 Persistent sessions and investigation handoff](features/f18-persistent-sessions-and-investigation-handoff/overview.md) | Resume a development investigation after a browser restart and keep the session connected to the originating task. | F09, F16 | [Diagram](atlas/figures/26.en.svg) · [Preview](features/f18-persistent-sessions-and-investigation-handoff/preview/index.html) |
| P1.07 | [F36 Project Repository and multi-repository map](features/f36-project-repository-and-multi-repository-map/overview.md) | Register the NightShift repository and record exact base, task branch and review revisions under the local owner's existing Git permissions. | F16, F58 | [Diagram](atlas/figures/11.en.svg) · [Preview](features/f36-project-repository-and-multi-repository-map/preview/index.html) |
| P1.08 | [F35 Work items and evidence links](features/f35-work-items-and-evidence-links/overview.md) | Create a feature or bug in the single local project with criteria, decisions, links to sessions, changes and test evidence. | F09, F36 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f35-work-items-and-evidence-links/preview/index.html) |
| P1.09 | [F52 Lifecycle rules and execution triggers](features/f52-lifecycle-rules-and-execution-triggers/overview.md) | Provide a fixed development workflow for a work item from selection through implementation, checking, review and completion. Keep state changes separate from command results. | F08, F35 | [Diagram](atlas/figures/07.en.svg) · [Preview](features/f52-lifecycle-rules-and-execution-triggers/preview/index.html) |
| P1.10 | [F59 Automatic checkpoints, cancellation and handoff](features/f59-automatic-checkpoints-cancellation-and-handoff/overview.md) | Save a recoverable Git checkpoint for a development task before cancellation or a phase change. Push only to an explicitly authorized destination. | F36, F58 | [Diagram](atlas/figures/11.en.svg) · [Preview](features/f59-automatic-checkpoints-cancellation-and-handoff/preview/index.html) |
| P1.11 | [F37 Decision synchronization to Git](features/f37-decision-synchronization-to-git/overview.md) | Write accepted engineering decisions back to the project documentation through the authorized local executor. | F35, F36, F59 | [Diagram](atlas/figures/05.en.svg) · [Preview](features/f37-decision-synchronization-to-git/preview/index.html) |
| P1.12 | [F62 Scenario authoring and test execution](features/f62-scenario-authoring-and-test-execution/overview.md) | Run declared tests against a worktree and link commands, exit codes and evidence to an acceptance criterion. Start with existing repository tests. | F35, F52, F58 | [Diagram](atlas/figures/15.en.svg) · [Preview](features/f62-scenario-authoring-and-test-execution/preview/index.html) |
| P1.13 | [F63 Defect reproduction, repair and regression](features/f63-defect-reproduction-repair-and-regression/overview.md) | Turn a genuine failure into a bug, run a repair and repeat the failed check in the same development cycle. | F55, F62 | [Diagram](atlas/figures/15.en.svg) · [Preview](features/f63-defect-reproduction-repair-and-regression/preview/index.html) |
| P1.14 | [F60 Risk-based final review](features/f60-risk-based-final-review/overview.md) | Require explicit human review against the exact change, base and test evidence before integrating a NightShift task. | F59, F63 | [Diagram](atlas/figures/15.en.svg) · [Preview](features/f60-risk-based-final-review/preview/index.html) |
| P1.15 | [F61 Merge decisions and multi-repository integration](features/f61-merge-decisions-and-multi-repository-integration/overview.md) | Integrate an approved task in one repository under an explicit owner decision. Verify the resulting revision and stop when the base changes. | F60 | [Diagram](atlas/figures/15.en.svg) · [Preview](features/f61-merge-decisions-and-multi-repository-integration/preview/index.html) |
| P1.16 | [F27 Usage ledger and cost drill-down](features/f27-usage-ledger-and-cost-drill-down/overview.md) | Record usage per attempt from every connected agent: tokens by class, requests, duration, waiting and human time. Roll totals up to task, agent, computer and project. Show a missing reading as unknown. | F14, F16, F25 | [Diagram](atlas/figures/17.en.svg) · [Preview](features/f27-usage-ledger-and-cost-drill-down/preview/index.html) |

### Stage 2 · Orchestration, monitoring and spending

Resources and limits, the queue across agents, the workflow editor, prices and budgets.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P1.17 | [F19 Machine offers and owner controls](features/f19-machine-offers-and-owner-controls/overview.md) | Show every paired computer on the site with its permitted folders, connected agents, limits and current load. Let the owner set concurrent slots, working hours and allowed agents from the menu app or the site, and pause new work. Personal use only. | F04, F12, F15 | [Diagram](atlas/figures/09.en.svg) · [Preview](features/f19-machine-offers-and-owner-controls/preview/index.html) |
| P1.18 | [F21 Priority queue and member rotation](features/f21-priority-queue-and-member-rotation/overview.md) | Queue steps for several slots and agents on the owner's computers. Start higher priority first, keep submission order within a priority and record why each step went to its agent and computer. | F19, F08, F13 | [Diagram](atlas/figures/10.en.svg) · [Preview](features/f21-priority-queue-and-member-rotation/preview/index.html) |
| P1.19 | [F53 Visual workflow editor and graph validation](features/f53-visual-workflow-editor-and-graph-validation/overview.md) | Edit the workflow as a versioned graph: steps, the agent or tool assigned to each, approval gates, branches and bounded repair loops. Validate every path before publishing. Running work keeps the version it started with. | F52, F26 | [Diagram](atlas/figures/07.en.svg) · [Preview](features/f53-visual-workflow-editor-and-graph-validation/preview/index.html) |
| P1.20 | [F28 Rate snapshots and API equivalent](features/f28-rate-snapshots-and-api-equivalent/overview.md) | Price measured usage at the official API rates in force on the day of each request and keep the rate snapshot with the result. Label the total as an API-equivalent estimate. | F27 | [Diagram](atlas/figures/17.en.svg) · [Preview](features/f28-rate-snapshots-and-api-equivalent/preview/index.html) |
| P1.21 | [F29 Budget limits and atomic reservations](features/f29-budget-limits-and-atomic-reservations/overview.md) | Set limits per task, workflow run, day and project in money, tokens, requests, time and repair attempts. Reserve before each step, warn near the limit and stop new steps when it is reached. | F21, F28 | [Diagram](atlas/figures/27.en.svg) · [Preview](features/f29-budget-limits-and-atomic-reservations/preview/index.html) |
| P1.22 | [F30 Subscription attribution and corrections](features/f30-subscription-attribution-and-corrections/overview.md) | Enter each subscription's monthly price and attribute it to tasks and projects in proportion to their API-equivalent usage. Show the estimate separately from metered spend and keep a history of corrections. | F28 | [Diagram](atlas/figures/17.en.svg) · [Preview](features/f30-subscription-attribution-and-corrections/preview/index.html) |

### Stage 3 · Cloud

The same service on Vercel and Neon, reachable from a phone, with backups and diagnostics. The HTTPS fallback and delivery across instances from [F76](features/f76-websocket-transport-and-https-fallback/overview.md) are already built and are qualified here against Vercel's limits.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P1.23 | [F64 Test selection and CI permissions](features/f64-test-selection-and-ci-permissions/overview.md) | Connect existing repository CI under the owner's existing grants. Read check status and run the configured checks with explicit authorization. | F16, F62 | [Diagram](atlas/figures/16.en.svg) · [Preview](features/f64-test-selection-and-ci-permissions/preview/index.html) |
| P1.24 | [F65 Build verification, deployment and rollback](features/f65-build-verification-deployment-and-rollback/overview.md) | Build the integrated NightShift revision, run it in a separate local Compose environment and verify its behavior. Keep a tested way back to the previous build. | F61, F63, F64 | [Diagram](atlas/figures/16.en.svg) · [Preview](features/f65-build-verification-deployment-and-rollback/preview/index.html) |
| P1.25 | [F10 Backup, restoration and reconciliation](features/f10-backup-restoration-and-reconciliation/overview.md) | Back up and restore local development records and reconcile Git checkpoints and unfinished attempts before resuming work on NightShift. | F09, F65 | [Diagram](atlas/figures/21.en.svg) |
| P1.26 | [F03 Production control plane on Vercel and Neon](features/f03-production-control-plane-on-vercel-and-neon/overview.md) | Deploy the site and API to Vercel with Neon as the database. Run migrations as a separate controlled job. Deliver commands to a connected computer from any instance, reconnect at the function time limit and fall back to HTTPS polling when the upgrade is blocked. Reach the site from a phone over HTTPS with account sign-in. | F02, F65, F10, F04, F76 | [Diagram](atlas/figures/22.en.svg) |
| P1.27 | [F77 Operational diagnostics and outage recovery](features/f77-operational-diagnostics-and-outage-recovery/overview.md) | Show service health to the owner: queue delay, missed lease renewals, outbox lag, disconnected computers, failed cleanups and unsettled usage. Give each stalled item a correlation ID and a documented recovery step. | F03, F10, F76 | [Diagram](atlas/figures/22.en.svg) |
| P1.28 | [F31 Labor, hosting and project economics](features/f31-labor-hosting-and-project-economics/overview.md) | Record hosting and other operating expenses by period next to AI usage. Show one cost view per project with the AI estimate, subscriptions and infrastructure as separate lines. | F27, F03 | [Diagram](atlas/figures/17.en.svg) · [Preview](features/f31-labor-hosting-and-project-economics/preview/index.html) |

### Stage 4 · Requirements from conversations

Microphone, uploaded recordings and Zoom or Meet capture, transcribed on the owner's computer and turned into approved requirements. Enable capture only together with verified deletion.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P1.29 | [F39 Discovery before a project exists](features/f39-discovery-before-a-project-exists/overview.md) | Open a private discovery space before any project or repository exists. Keep conversations, notes and candidate requirements there and promote only approved items into a project's work items. | F35 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f39-discovery-before-a-project-exists/preview/index.html) |
| P1.30 | [F44 Private interview uploads](features/f44-private-interview-uploads/overview.md) | Record from the microphone or upload an audio or video file. Transcribe on the owner's computer with a local model and store the transcript with timestamps. The recording never leaves that computer. | F39, F16 | [Diagram](atlas/figures/13.en.svg) · [Preview](features/f44-private-interview-uploads/preview/index.html) |
| P1.31 | [F46 Recording expiry and verified erasure](features/f46-recording-expiry-and-verified-erasure/overview.md) | Delete each recording as soon as its transcript is stored, or at the retention deadline if transcription never finishes. Verify removal of the file and its temporary copies and show the outcome. | F44 | [Diagram](atlas/figures/21.en.svg) · [Preview](features/f46-recording-expiry-and-verified-erasure/preview/index.html) |
| P1.32 | [F43 Meetings, screen sharing and external capture](features/f43-meetings-screen-sharing-and-external-capture/overview.md) | Capture a Zoom or Google Meet conversation on the owner's Mac: system audio plus microphone, after an explicit start and a consent reminder. Show a capture indicator and a stop action. Feed the result into transcription and erasure. | F44, F46 | [Diagram](atlas/figures/13.en.svg) · [Preview](features/f43-meetings-screen-sharing-and-external-capture/preview/index.html) |
| P1.33 | [F42 Local AI analysis of conversations](features/f42-local-ai-analysis-of-conversations/overview.md) | On request, have a local agent read a transcript and propose requirements, open questions, decisions and contradictions, each citing its passage. The owner accepts, edits or rejects each one before it becomes part of a work item. | F44, F16, F27 | [Diagram](atlas/figures/12.en.svg) · [Preview](features/f42-local-ai-analysis-of-conversations/preview/index.html) |

## P2 · Team platform

Three people share one project, lend each other computers within limits, and an issue is carried to a merged pull request without a person.

The remaining work is three waves. Each wave ends with a product a team can use; the next one adds to it. F05 to F78 come from the original backlog: each has a first stage on top of what is built, a title that says what that stage is, and the rest of its text as its later scope. F79 to F115 were added on 2026-12-30 from two reviews of the wave against the code, against what a team of three needs and against what MarkView does. Priority follows the order: critical and high in P2, high and medium in P3, low in P4.

```mermaid
flowchart LR
  A["P2 · Team platform"] --> B["P3 · Product record, calls and communication"]
  B --> C["P4 · Knowledge, reuse and people outside"]
```

### P2 acceptance

1. **Stage 1.** Three accounts share one project; each clones its repository on two computers, one of them a Linux machine, and reaches every screen by its address. A task started with the role Tester, whose prompt was edited in Settings, gives the agent that edited text.
2. **Stage 2.** Nobody is the chief: a member joins by a link from any member and is removed only when all the others vote for it. Ownership is a role that starts with the person who created the project: while someone holds it they cannot be voted out, and they can hand it to another member, after which the former owner is an ordinary member who can be voted out. One member lends a Mac and a part of a subscription with a limit; a teammate starts work there from a phone, answers its questions, and it stops at the limit. Every member sees every agent of the team and writes to one that goes wrong.
3. **Stage 3.** Label three GitHub issues: runs start by themselves, open pull requests under their starters' names, pass the checks on macOS and Linux, are merged under the project's rules, close the issues, and a tagged release lists them with their trace.

### P2 · Stage 1 · Foundations for sharing

What sharing stands on: one access check, an address for every screen, a repository that is one thing on every computer, agents that get a model, a permission mode and skills, roles whose prompts can be read and edited, Linux, and subscriptions that know their limits.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.01 | [F86 One place for access checks, and who did what](features/one-place-for-access-checks-and-who-did/overview.md) | One function answers "may this account do this to this thing", and every route goes through it before its module runs. Today it answers from ownership only. | F04 · Projects and working folder (delivered) | — |
| P2.02 | [F33 Addresses and tabs for every screen](features/f33-activity-tabs-and-project-selection/overview.md) | The address carries the top-level page or the project, its section (and the tab of Settings) and the opened item, so reload, Back and Forward, a second window and a link sent to a teammate each open the same place, for those who may see it; the browser's storage no longer decides which project is open. The tab strip holds work items, workflow runs, calls and agent conversations as well as tasks. | F55 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f33-activity-tabs-and-project-selection/preview/index.html) |
| P2.03 | [F89 One repository on many computers](features/one-repository-on-many-computers/overview.md) | A repository of a project is known by its Git address and listed once in Settings › Repositories, with the computers that hold a clone and whose they are. A work item belongs to the project's repository, not to a clone. | F36 · F21 · F19 · A project lives in its own folder of the working folder (delivered) | — |
| P2.04 | [F82 Model, permission mode and skills for every task and workflow step](features/model-mode-and-skills-for-every-task-and/overview.md) | The New task form and the step editor of a workflow (in the library and in a project's copy) offer a model, a permission mode (ask or auto; full only where the computer allows it) and skills, filled from the project's agent defaults in Settings › General. The service passes them to worker tasks, not only to conversations. | F53 · Skills for agents · Concierge settings, permission modes and Always allow (delivered) | — |
| P2.05 | [F115 Agent roles with prompts that are seen and edited in Settings](features/agent-roles-with-a-system-prompt-that-is/overview.md) | A role is a name, a system prompt, a default model, a permission mode and skills. A starter set ships (concierge, project manager, supervisor, coder, tester, UI designer, staff engineer, reviewer, call assistant); the three prompts built in today become roles. Settings › Roles shows every role with its full text and edits, duplicates and resets it. The New task form, a workflow step, a project's manager and the concierge offer a role. NightShift adds a fixed, read-only part after the text (the lines it reads, the rules on secrets and on what other agents say), and a role never widens what the computer allows. | F82 · Concierge settings, permission modes and Always allow · A project manager answers the questions of its workers · Skills for agents (all delivered) | — |
| P2.06 | [F94 Always allow for one project](features/always-allow-for-one-project/overview.md) | "Always allow" on a card in Waiting for you offers two choices: for this project on this computer, or for everything on this computer. The list of rules in a computer's settings on the Computers page shows the project of each and can be filtered. | Concierge settings, permission modes and Always allow (delivered) | — |
| P2.07 | [F79 NightShift on Linux](features/nightshift-on-windows-and-linux/overview.md) | A Linux computer is installed with the one line and proved with real work: Claude Code and Codex in task worktrees, measurements, the systemd unit after a reboot. The test command runs in a sandbox of the system (no network by default, writes only inside the worktree); today only macOS has one. | F11 · F12 · F58 · F25 · F26 · Set up a computer from the site with one line (all delivered) | — |
| P2.08 | [F80 Finish setting up a computer with one command](features/set-up-a-new-computer-with-one-command/overview.md) | Pasting the line on a computer that is already paired updates it and does not pair it twice. The working folder of a computer is changed from its settings on the Computers page. | Set up a computer from the site with one line (delivered) | — |
| P2.09 | [F87 Keep secrets out of stored agent output, and choose how long it is kept](features/keep-secrets-out-of-stored-agent-output-and/overview.md) | The computer removes what looks like a secret before output leaves it: the values of the environment it gave the agent, known token shapes, and the lines of files a project marks as secret. The place shows "removed on the computer". | Agent terminals and computer operations (delivered) | — |
| P2.10 | [F83 Know and respect the limits of each subscription](features/know-and-respect-the-limits-of-each-subscription/overview.md) | A subscription says whose it is, which agent on which computers uses it, and whether that agent runs on the plan or on an API key. Adapters recognise "plan limit reached" and report it with the reset time when the agent gives one. | F30 · F29 · F21 · F26 (delivered) | — |

### P2 · Stage 2 · People and shared computers

People join a project in which nobody is the chief: every member may do everything, sees every agent of the team and may write to it. Ownership is a role, first held by the person who created the project: its holder is protected against removal by vote and hands the role over before leaving, and a former owner is an ordinary member; the role gives no other right. Each keeps their own computers and subscriptions and may lend them to the project within a limit.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.11 | [F05 Share a project with people](features/f05-projects-invitations-and-overlapping-teams/overview.md) | Share a project with people. A project has no chief: every member may do everything in it. | F04, F35, F86, F89 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f05-projects-invitations-and-overlapping-teams/preview/index.html) |
| P2.12 | [F06 What stays with the owner of a computer](features/f06-permission-templates-and-resource-boundaries/overview.md) | In a project every member may do everything: start, stop and answer any work, change settings, invite. Three things stay outside that, enforced in the one access function, so the page, the local MCP server and a typed request get the same answer. | F05, F12, F86 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f06-permission-templates-and-resource-boundaries/preview/index.html) |
| P2.13 | [F07 Removing a member by vote](features/f07-team-admission-and-voting/overview.md) | A member is removed from a project only by vote. Any member proposes it with a reason; every other member except the one concerned votes, and the removal happens when all of them agreed. While someone holds the owner role (first the creator of the project) they cannot be removed by vote; the owner may hand the role to a member who accepts, and then the former owner can be removed by vote like anyone, and an owner leaves only after handing it over. | F06 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f07-team-admission-and-voting/preview/index.html) |
| P2.14 | [F90 Each member's own project manager](features/each-member-s-own-project-manager/overview.md) | In a shared project each member may run their own manager on one of their own computers. It answers the workers that member started on their own computers and passes on only to that member. | A project manager answers the questions of its workers (delivered) · F05 | — |
| P2.15 | [F96 An agent sees only what its task needs](features/an-agent-sees-only-what-its-task-needs/overview.md) | A worker agent starts with an environment that holds only what its task was given, and its reads are limited to its worktree, the tools it needs and the folders its project names. The pairing secret, other projects and the home folder's keys are out of reach on macOS and Linux. | F58 · F25 (delivered) · NightShift on Linux | — |
| P2.16 | [F23 Lend a computer to the project within a limit](features/f23-optional-idle-capacity-lending/overview.md) | A member lends a computer to a project in the project's Settings › Computers: which agents, how many slots, which hours, and a limit per day or week in runs, tokens or money, for the project as a whole or per member. Members then choose that computer for a task, a check or a workflow step, and see what is left of the allowance. | F19, F06, F86, F89, F96, F83 | [Diagram](atlas/figures/18.en.svg) · [Preview](features/f23-optional-idle-capacity-lending/preview/index.html) |
| P2.17 | [F24 A share of a subscription for the project](features/f24-subscription-partitions-and-expiring-surplus/overview.md) | A subscription that runs on a lent computer is shared within a part its owner sets: a share of the plan's window or an amount per week for the project. The project's Settings › Costs shows the subscriptions its members bring: whose, which agent, what is known of the current window, when it resets and how the month's price splits over the project's work. | F30, F23, F83 | [Diagram](atlas/figures/18.en.svg) · [Preview](features/f24-subscription-partitions-and-expiring-surplus/preview/index.html) |
| P2.18 | [F114 The agents of the team, seen and written to by every member](features/the-agents-of-the-team-seen-and-written/overview.md) | A project's Agents shows every agent working for the project, on whose computer and started by whom, as it runs. Any member opens any of them, reads its terminal, writes to it, answers its question and stops it. | F05 · F86 · Keep secrets out of stored agent output · Agent terminals and computer operations (delivered) | — |
| P2.19 | [F88 A second confirmation before the site commands a computer](features/a-second-confirmation-before-the-site-commands-a/overview.md) | An account can switch on a second factor (a passkey or a code from an authenticator app). Actions that command a computer (launching an agent, a message to the concierge, "always allow", changing a mode, pairing, lending a computer, and starting work on another member's computer) ask for it again when the last confirmation is older than a time the person sets. | F04 · Computers view, concierge and speaking to agents (delivered) · F86 | — |
| P2.20 | [F84 Tell me when work finishes, fails or gets stuck](features/tell-me-when-work-finishes-fails-or-gets/overview.md) | Each person chooses what they are told about, for the account and per project (in the project's Settings › General): finished, failed, stopped by a limit, waiting longer than a set time, a computer offline while it has work. A notification opens the exact item by its address. | Agent questions and notifications · Push notification when a workflow gate opens · F77 (delivered) | — |
| P2.21 | [F32 Catch-up since the last visit](features/f32-personal-inbox-and-portfolio/overview.md) | The cards of the Projects list become the catch-up. Each says what finished, failed and waits since this person last opened the project, and by whom, with the last activity and this month's spend, counted by the service per project. | F33, F05, F09, F27, F84 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f32-personal-inbox-and-portfolio/preview/index.html) |
| P2.22 | [F91 Hand work to another computer or to a teammate](features/hand-work-to-another-computer-or-to-a/overview.md) | "Hand over" on a task or a work item: the computer saves a checkpoint and pushes the task branch to GitHub, and the service writes a short hand-over note (what was asked, what is done, what is open, the last answers). The receiver, another computer of the same person, a lent computer or a teammate who accepts, continues from that branch with their own agent and subscription. | F59 (delivered) · One repository on many computers · F05 | — |

### P2 · Stage 3 · From an issue to a merged pull request

GitHub issues are the list of work, a pull request is the delivery, and a run can start by itself and end with a merged change and a tagged release.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.23 | [F38 GitHub issues and work items](features/f38-github-and-jira-synchronization/overview.md) | GitHub issues are the team's list of work. In a project's Work items, for a repository on GitHub, a member picks open issues, or pastes an address, and each becomes a work item with title, description, checklist lines as criteria, labels and the link; importing again opens the same item. | F36, F35, F64, F89 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f38-github-and-jira-synchronization/preview/index.html) |
| P2.24 | [F92 A change is delivered as a pull request](features/a-change-is-delivered-as-a-pull-request/overview.md) | With a grant given on the computer, a finished task opens one pull request on its pushed branch through that person's own `gh`, linked to the work item and its issue, with the summary, the evidence and the cost. The task and the item show its state: reviews, checks, conflicts. | F61 · F64 · F59 · F53 (delivered) · F82 | — |
| P2.25 | [F98 A workflow run starts by itself and carries the item to the end](features/a-workflow-run-starts-by-itself-and-carries/overview.md) | A project can switch on "start by itself": an item that becomes ready (imported from a GitHub issue with a chosen label, promoted from a call, or made ready by a person) starts the project's default workflow, within the project's limits and at most N at a time. Two step kinds are added: "merge when the rules allow" (GitHub's own auto-merge under branch protection, only where the project's delivery rule for merge says allow) and "tag a release". | F53 (delivered) · F92 · F20 · F34 | — |
| P2.26 | [F20 Rules for delivery actions](features/f20-delegation-and-execution-isolation/overview.md) | Rules for delivery actions per project, in a Delivery rules part of the project's Settings. For pushing a branch, opening a pull request, merging, creating a release tag, publishing a decision to Git and restarting CI, the project says allow, ask each time or forbid, and may ask for a person other than the one who started the work. | F61, F59, F06, F92 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f20-delegation-and-execution-isolation/preview/index.html) |
| P2.27 | [F34 Project defaults and templates](features/f34-versioned-project-templates/overview.md) | In Settings › General a project names its default workflow and what a task starts with: agent, model, permission mode, skills and the test command per system. The New task form, the manager and a run started in the project begin from them, and a workflow step may override model, mode and skills. | F53, F82 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f34-versioned-project-templates/preview/index.html) |
| P2.28 | [F93 Checks on every system before review](features/checks-on-mac-windows-and-linux-before-review/overview.md) | In Settings › General a project names the systems its checks must pass on, with a test command per system when they differ. After a change, the exact revision is fetched on a computer of each named system, the person's own or one lent to the project, and the check runs there in the sandbox, with no agent. | F62 (delivered) · NightShift on Linux · One repository on many computers | — |
| P2.29 | [F66 Releases, trace and findings](features/f66-release-trace-and-feedback-classification/overview.md) | A release is a tag or GitHub release of a repository. The computer lists the commits since the previous one and the service matches them to merged pull requests and work items. | F65, F35, F27, F38, F92 | [Diagram](atlas/figures/24.en.svg) · [Preview](features/f66-release-trace-and-feedback-classification/preview/index.html) |
| P2.30 | [F85 NightShift is tested on GitHub and released with one command](features/nightshift-is-tested-on-github-and-released-with/overview.md) | Every pull request of NightShift runs the test suite on GitHub for macOS and Linux and cannot be merged while it fails. One command releases: migration job, deployment with the commit the site announces, check of the served revision, promotion, and the way back when the check fails. | F03 · F10 · F65 (delivered) | — |
| P2.31 | [F78 Qualification on real computers and agents](features/f78-end-to-end-f17-release-qualification/overview.md) | One repeatable run, kept in the repository, drives disposable accounts and a repository through the checks of the platform with a real browser and the real Claude Code and Codex, chosen explicitly: a computer installed with the one line, the four P1 stage checks, a manager answering a worker, a limit stopping a run, and the team story of this wave with three accounts (share a project, lend a computer, carry an issue to a merged pull request). It writes an evidence folder (revision, schema, system, agent versions, each step with its attempts, usage and price, and what was not checked) and ticks the acceptance criteria of the cards it proves. | F65, F77, F85, F79, F80 | [Diagram](atlas/figures/24.en.svg) |

## P3 · Product record, calls and communication

Everything MarkView keeps about a product lives in NightShift, work is made from calls, the team talks inside the product, and the quality of the work is ruled and measured.

### P3 acceptance

1. **Stage 1.** An epic with children, each with an approved specification, a readiness and its decisions; a bug with steps is checked and linked as a regression; the board uses the project's own columns; an agent in a terminal reads and extends all of it.
2. **Stage 2.** A call about a feature, a defect and a larger theme proposes a feature, a bug and an epic, the first of them before the call ends. An agent asks three questions, reviewers return a finding, and a prototype is approved and becomes the preview.
3. **Stage 3.** Three members write in the project chat and to each other, send a voice message and share a failed task with the team. One search finds a word said in a call, written in the chat and printed by an agent.
4. **Stage 4.** A required rule arrives through a pull request and holds every member's agents. A high-risk item needs a review step and a second person. A new workflow version runs on trial and is compared with the old one.
5. **Stage 5.** The project shows where it runs and how it is doing. An agent opens the page it built and attaches screenshots. A Windows server takes work, and a computer is updated from the site.

### P3 · Stage 1 · The product record

What MarkView keeps for a feature: epics, a specification with approved requirements and decisions, full bug records, named statuses with their history, tools for agents and the files of the repository.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P3.01 | [F99 Epics and child work items](features/epics-and-child-work-items/overview.md) | A work item gets the kind "epic", and any item may have a parent. An epic shows its children with their states, a progress line and the sum of their cost; it is done when its children are done or dropped. | F35 · F53 (delivered) | — |
| P3.02 | [F100 The specification of a work item](features/the-specification-of-a-work-item/overview.md) | A work item gets an owner, a priority, related items and an overview with the dimensions that matter (problem, users, main flow, permissions, failures, data, security), each marked known, partly known or unknown. A criterion gets a type (functional, security, UX, performance and so on) and is approved by a person; only approved criteria bind a run. | F35 · F37 (delivered) · F86 | — |
| P3.03 | [F101 Bugs as full records](features/bugs-as-full-records/overview.md) | A bug has steps to reproduce, expected, actual, severity and where it was seen (release, system). "Check this bug" runs an investigation on a computer that tries to reproduce it and answers valid, cannot reproduce, already fixed or duplicate, with its evidence; a person decides. | F63 · F35 (delivered) | — |
| P3.04 | [F102 Statuses a project names, with the reason of every change](features/statuses-a-project-names-with-the-reason-of/overview.md) | A project names its columns and maps each to one of the fixed states, so "not started", "active", "completed" and "cancelled" keep their meaning and their evidence rules. Work items can be shown as a board with those columns. | F35 (delivered) · F86 | — |
| P3.05 | [F103 Agents read and extend the product record](features/agents-read-and-extend-the-product-record/overview.md) | The MCP server adds tools for the record of the project the agent works in: list and read work items with their criteria, notes and status; create an item, a bug or a child item; add a criterion, a decision or a question; tick a criterion with its evidence; ask for a change of status, refused with the reason when the evidence is missing; read the approved proposals of calls; ask the person a question that reaches the inbox. Everything an agent writes is marked as written by an agent, and what records a person's approval cannot be set through the tools. | F16 (delivered) · F86 | — |
| P3.06 | [F104 Files and documents of the repository on the site](features/files-and-documents-of-the-repository-on-the/overview.md) | A project gets a Files section: the tree of a repository at its default branch or at a task's branch, fetched on demand from a computer that holds a clone and kept by commit. Markdown is rendered with its diagrams, code is shown with line numbers, and HTML opens in the sandbox used for call files. | F36 (delivered) · F89 · F92 | — |

### P3 · Stage 2 · From a call to work

A call proposes features, bugs and epics, also while it runs. An agent asks until the work is understood, reviewers read the specification, and a prototype shows it before it is built.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P3.07 | [F105 Work from a call, as features, bugs and epics](features/work-from-a-call-features-bugs-and-epics/overview.md) | The reading of a call proposes work: features, bugs (with steps, expected and actual where they were said) and epics with their children, each with a title, its lines and the passages they cite. The person accepts, edits, merges or rejects each proposal and promotes a chosen set into several work items at once, in a repository of the project; nothing is created without that. | F39 · F42 · F43 · Live calls (delivered) · Epics and child work items · Bugs as full records | — |
| P3.08 | [F45 Read the call so far for contradictions and gaps](features/f45-live-transcription-and-concurrent-assistance/overview.md) | Live words on the call page, the assistant of a call and its summary are delivered. This adds the reading during the call: "Read so far" gives one agent the words heard so far and the call's proposals, and it returns contradictions and open questions as proposals that cite the live lines, attached to passages when the transcript arrives. | F43, F42, F105 | [Diagram](atlas/figures/13.en.svg) · [Preview](features/f45-live-transcription-and-concurrent-assistance/preview/index.html) |
| P3.09 | [F106 Explore, where an agent asks until the work is understood](features/explore-an-agent-asks-until-the-work-is/overview.md) | A workflow step gets the role "explore". The agent reads the item, its sources and the repository and asks the owner of the item the questions that block it, one at a time, in the inbox and by push, each with suggested answers. | F53 · Agent questions and notifications (delivered) · The specification of a work item | — |
| P3.10 | [F107 Review of a specification before it is built](features/review-of-a-specification-before-it-is-built/overview.md) | A review step may stand before implement, with a purpose per reviewer (security, data, failure cases, UX, cost) and a model. Each reviewer returns findings bound to a criterion, to a dimension or to something that is missing. | F53 (delivered) · F82 · The specification of a work item | — |
| P3.11 | [F40 Research questions in discovery](features/f40-research-and-feasibility-workflows/overview.md) | A research question on a call or a note: a member writes the question with its options and chooses a repository, an agent, a computer and a limit. It runs as an investigation that gets the question and the cited passages of that call. | F39, F29, F42 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f40-research-and-feasibility-workflows/preview/index.html) |
| P3.12 | [F51 Approved previews and screenshots](features/f51-ui-studio-and-approved-preview-criteria/overview.md) | A work item can name a preview: an HTML file in its repository. A member opens it on the work item's page, in the sandbox used for the files of a call, and approves it; the approval is bound to the content of the file. | F35, F62, F92 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f51-ui-studio-and-approved-preview-criteria/preview/index.html) |
| P3.13 | [F108 Prototypes made by an agent and turned into work](features/prototypes-made-by-an-agent-and-turned-into/overview.md) | "Make a prototype" on a project, a call or a work item: an agent on a chosen computer writes a clickable HTML prototype into a folder of the repository, shown on the site in the sandbox, with numbered versions. The person comments on a screen and asks for a change; each round is a new version under a limit. | Live calls (files of a call and their sandbox, delivered) · F35 · F51 | — |

### P3 · Stage 3 · The team talks

A chat of the project and chats between two members, with files and voice messages, anything of the project shared into it with one press, and one search over everything that was said and done.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P3.14 | [F41 Team chat, direct chats and sharing with the team](features/f41-team-channels-threads-and-searchable-history/overview.md) | A project has a chat of its members, and any two members have a chat of their own. A message carries text, files, pictures and voice messages; a voice message is turned into text on a computer with the speech model it already has. | F38, F35, F18, F90, F114 | [Diagram](atlas/figures/12.en.svg) · [Preview](features/f41-team-channels-threads-and-searchable-history/preview/index.html) |
| P3.15 | [F95 Search and export what agents did](features/search-and-export-what-agents-did/overview.md) | The search of Tasks, across all projects and inside a project, also covers agent output, questions and answers, the notes of work items, review notes, the words of calls, the team chat and the GitHub threads of items, narrowed by project, person, computer, agent and time. A hit opens the exact step of the terminal or the line of the call. | Agent terminals and computer operations · F09 (delivered) · Keep secrets out of stored agent output | — |

### P3 · Stage 4 · Rules and quality

The team agrees on rules once and every member's agents follow them. Risk is known before the start, reviewers have a purpose, the queue can be steered and workflow versions are compared.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P3.16 | [F57 Project rules](features/f57-compliance-rule-enforcement/overview.md) | Project rules that every member's agents follow. They live in a file in the repository, so they are versioned, reviewed in a pull request and the same for everyone; the project's Settings show them. | F52, F62, F82 | [Diagram](atlas/figures/07.en.svg) · [Preview](features/f57-compliance-rule-enforcement/preview/index.html) |
| P3.17 | [F54 Complexity, risk and forecast](features/f54-local-planning-complexity-and-risk-estimates/overview.md) | A work item carries complexity and risk (low, medium, high), each with its source (rule, agent, person), reason and history. Rules give a first value with no computer online. | F52, F29, F60, F53, F92 | [Diagram](atlas/figures/07.en.svg) · [Preview](features/f54-local-planning-complexity-and-risk-estimates/preview/index.html) |
| P3.18 | [F56 A reviewer with a purpose](features/f56-purpose-specific-supervisor/overview.md) | A workflow review step uses the starter role Reviewer (F115) and gets a purpose (free text or a review skill such as "access checks"), a model and a level. | F53, F82, F92 | [Diagram](atlas/figures/15.en.svg) · [Preview](features/f56-purpose-specific-supervisor/preview/index.html) |
| P3.19 | [F22 A queue you can see and steer](features/f22-manual-rule-and-ai-priority-policies/overview.md) | The queue is visible and can be steered. The Computers page shows each computer's queue in order, and a project's Tasks shows the same rows for the project; each row has its priority, where that came from (a person, a rule) and why it waits. | F21 | [Diagram](atlas/figures/10.en.svg) · [Preview](features/f22-manual-rule-and-ai-priority-policies/preview/index.html) |
| P3.20 | [F69 Workflow version in use, trial and return](features/f69-staged-adoption-and-reversal/overview.md) | Each workflow of a project has a chosen "version in use" instead of "always the newest". Publish can switch at once or wait; Unpublish still stops new runs. | F53 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f69-staged-adoption-and-reversal/preview/index.html) |
| P3.21 | [F67 Compare runs](features/f67-measured-improvement-suggestions/overview.md) | A Compare view on Usage and on a project's Costs. Choose a selection (project, workflow, version, step, agent, model, person, computer or system, period) and see the sample size, the share accepted (pull request merged), repairs per run, median and total cost, and median elapsed and waiting time, with unknown readings counted apart. | F27, F53, F69 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f67-measured-improvement-suggestions/preview/index.html) |

### P3 · Stage 5 · Around the project

Where the project runs, a browser for agents, Windows, updates from the site, a signed Mac app and other agents.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P3.22 | [F110 Where the project runs, with environments, status and logs](features/where-the-project-runs-environments-status-and-logs/overview.md) | A project lists its environments (for example local, preview, production), each with how its state is read: a command or an address, run on a computer the project names. The site shows per environment the revision, the health and when it was last looked at; logs are read on demand. | F65 (delivered) · F66 | — |
| P3.23 | [F111 A browser the agents drive](features/a-browser-the-agents-drive/overview.md) | A computer can offer its agents a browser of its own, headless or visible, with a profile kept apart from the person's: open an address, read the page, click, type, take a screenshot, read the console. It is given to a task by a switch that is off by default, and only for the addresses the project names (localhost and its environments). | F82 · An agent sees only what its task needs | — |
| P3.24 | [F112 NightShift on Windows](features/nightshift-on-windows/overview.md) | The executor runs on Windows 11 and Windows Server as a service: an install line for PowerShell, pairing, a working folder, Claude Code and Codex in task worktrees, PowerShell and line endings handled, and tests in a sandbox the system provides (no network, writes only inside the worktree). The Computers page marks what is unavailable there (call capture, noticing calls, dictation). | F79 · F80 · F85 | — |
| P3.25 | [F81 Update a computer from the site](features/a-signed-app-and-executors-that-update-themselves/overview.md) | The Computers page marks a computer whose revision is too old for the protocol. "Update" in a computer's settings sends a command that the computer carries out when no task runs, and a computer can be set to update itself while idle. | Set up a computer from the site with one line (delivered) · F85 | — |
| P3.26 | [F113 A signed and notarized Mac app](features/a-signed-and-notarized-mac-app/overview.md) | The release command builds the Mac app, signs it with a Developer ID and has it notarized; its version follows the release. The site offers the download beside the install line. | F85 | — |
| P3.27 | [F17 Adapter contract and capability matrix](features/f17-adapter-sdk-and-conformance-lab/overview.md) | Write the adapter interface down and make each adapter declare what it supports: speaking while it works, questions, skills, resume, choice of model, modes, token counters per model. The check proves each declared item with a real run on that computer and system and stores the result per item; each attempt records the version of the agent and of the adapter. | F16, F26 | [Diagram](atlas/figures/08.en.svg) · [Preview](features/f17-adapter-sdk-and-conformance-lab/preview/index.html) |

## P4 · Knowledge, reuse and people outside

What one project learned serves the next, and people outside the team take part.

### P4 acceptance

1. **Stage 1.** A skill committed to the repository is used by a teammate's agent; an old repository is read into a brief; a workflow draft is tried on past runs.
2. **Stage 2.** A client approves a work item through a link that expires; a stranger registers with a confirmed address; three members hold a call with a shared screen from a work item, and it is kept in Calls under their names.

### P4 · Stage 1 · Knowledge and reuse

Skills shared through the repository and a library, a repository read into a brief, a map of the project, trials of a workflow on past work and a search for earlier work.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P4.01 | [F70 Skills from the repository and a personal library](features/f70-personal-libraries-and-sharing-review/overview.md) | Skills of a computer can already be chosen when a conversation is launched; this adds two sources and worker tasks. Skills committed in a project's repository are offered to every agent working there, on any computer, including the steps of a workflow. | F16, F82 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f70-personal-libraries-and-sharing-review/preview/index.html) |
| P4.02 | [F72 Skill versions and origin](features/f72-versioned-packages-and-provenance/overview.md) | Every library skill has numbered versions with a content hash; a repository skill is known by its commit. A launch records name, version or commit, hash and source of each skill, and the task shows what really ran. | F70 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f72-versioned-packages-and-provenance/preview/index.html) |
| P4.03 | [F50 Read this repository](features/f50-existing-repository-onboarding-and-comparison/overview.md) | "Read this repository" in a project's Settings › Repositories: for a repository of the project the computer measures three depths for free with Git (the current state, plus 90 days of history, all history), and the site shows a token and cost range for each from the project's own priced history. Nothing runs until one is chosen. | F36, F29 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f50-existing-repository-onboarding-and-comparison/preview/index.html) |
| P4.04 | [F49 Project map checked against the code](features/f49-x-ray-component-map-and-source-navigation/overview.md) | "Map this project" starts one investigation in the project folder with a NightShift skill. The agent returns components and connections; each connection carries repository, revision, path, line and how it was seen. | F36, F35, F82 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f49-x-ray-component-map-and-source-navigation/preview/index.html) |
| P4.05 | [F68 Try a workflow version on past work](features/f68-experiment-authority-design-and-budgets/overview.md) | Try a version on past work, from the project's Workflows: pick up to N finished runs and a draft or an older version of a workflow. Each is run again from its recorded base commit on a branch that can never be merged and opens no pull request, under a limit set for this trial. | F67, F29 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f68-experiment-authority-design-and-budgets/preview/index.html) |
| P4.06 | [F73 Look for earlier work before building](features/f73-reuse-comparison-and-adoption-modes/overview.md) | Before something new is built: a workflow step "look for earlier work", offered in the workflow library, searches the team's repositories, work items and skills for something to reuse and returns candidates with their source, how they would have to be changed, and an estimate against building anew from the project's history. | F72, F54 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f73-reuse-comparison-and-adoption-modes/preview/index.html) |
| P4.07 | [F71 Nothing leaves this project](features/f71-exclusive-project-export-controls/overview.md) | A switch "nothing leaves this project" in the project's Settings › General. While it is on, nothing from its folders or agents can be added to a personal skill library, comparisons and suggestions for other projects leave its runs out, and an export of a workflow, a template or the history leaves it out unless it is asked for by name. | F70 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f71-exclusive-project-export-controls/preview/index.html) |

### P4 · Stage 2 · People outside, and calls of our own

Review links for clients, open registration, and last of all calls with video and screen sharing inside the product; until then the team uses Zoom, which NightShift already listens to.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P4.08 | [F48 Review links for people outside](features/f48-client-portal-and-expiring-review-links/overview.md) | The links that share the files of a call are extended to two more things: the approved requirements of a call, or one work item with its criteria. The link is a long random address with an expiry and a revoke button; it opens, without sign-in, a page with exactly that frozen content: no costs, no agent output, no passages unless ticked. | F35, F06 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f48-client-portal-and-expiring-review-links/preview/index.html) |
| P4.09 | [F97 Open registration and password recovery by email](features/open-registration-and-password-recovery-by-email/overview.md) | The service sends e-mail through Resend, installed from the Vercel Marketplace, from the site's own domain. With registration open, a person creates an account without an invitation: with an address they confirm through a link, or with the existing GitHub or Google sign-in. | F04 (delivered) · F85 (the domain) | — |
| P4.10 | [F109 Team calls with audio, video and screen sharing](features/team-calls-audio-video-and-screen-sharing/overview.md) | Members of a project start a call from the project, a work item or a pull request: audio, video and screen sharing in the browser and on a phone, on an open-source media server that the installation runs. Everyone sees who is in and that it is recorded. | F05 · F41 · Live calls (delivered) | — |
| P4.11 | [F47 Follow one screen together](features/f47-presenter-mode-and-controlled-co-editing/overview.md) | Follow one screen of the site together: a member shares a view (a work item, a run, an agent's terminal) with the members of the project as a link, alone or inside a team call. The others see it move as the presenter moves, read only, and can leave comments tied to what is shown. | F41, F18, F109 | [Diagram](atlas/figures/12.en.svg) · [Preview](features/f47-presenter-mode-and-controlled-co-editing/preview/index.html) |

### Parked commercial concepts

F74 and F75 are reference material only. Keep sales and paid plans disabled unless the owner makes a new product decision.

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P4.12 | [F74 Deferred commercial offer comparison](features/f74-deferred-commercial-offer-comparison/overview.md) | NS-29A, NS-29B, NS-29C | F73 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f74-deferred-commercial-offer-comparison/preview/index.html) |
| P4.13 | [F75 Deferred entitlement history](features/f75-deferred-entitlement-history/overview.md) | NS-29D, NS-29E | F74 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f75-deferred-entitlement-history/preview/index.html) |

## Coverage

All [100 product requirements](requirements.md) and [50 acceptance exercises](architecture/validation.md) remain mapped. These counts cover the full product. The following index retains traceability independently of scheduling order.

| Feature | Product requirements | Related exercises |
| --- | --- | --- |
| [F01](features/f01-local-docker-installation/overview.md) | NS-24C | V45 |
| [F02](features/f02-postgres-schema-and-release-migrations/overview.md) | Engineering | V09 |
| [F03](features/f03-production-control-plane-on-vercel-and-neon/overview.md) | Engineering | V11 |
| [F04](features/f04-free-registration-and-account-sessions/overview.md) | NS-24D | V46 |
| [F05](features/f05-projects-invitations-and-overlapping-teams/overview.md) | NS-03A | V48 |
| [F06](features/f06-permission-templates-and-resource-boundaries/overview.md) | NS-03B | V02 |
| [F07](features/f07-team-admission-and-voting/overview.md) | NS-03C | V48 |
| [F08](features/f08-idempotent-commands-and-durable-dispatch/overview.md) | NS-05A | V26, V45 |
| [F09](features/f09-online-history-and-data-ownership/overview.md) | NS-08A, NS-08C | V26 |
| [F10](features/f10-backup-restoration-and-reconciliation/overview.md) | NS-08B | V09 |
| [F11](features/f11-desktop-tray-and-headless-service/overview.md) | NS-06D | V36 |
| [F12](features/f12-pairing-device-identity-and-revocation/overview.md) | NS-06E | V47 |
| [F13](features/f13-outbound-command-channel-and-lease-renewal/overview.md) | Engineering | V09 |
| [F14](features/f14-durable-local-event-spool-and-result-delivery/overview.md) | Engineering | V09, V26 |
| [F15](features/f15-tool-discovery-and-inference-destinations/overview.md) | NS-05B | V35 |
| [F16](features/f16-managed-agent-cli-and-local-mcp-integration/overview.md) | NS-06A | V35 |
| [F17](features/f17-adapter-sdk-and-conformance-lab/overview.md) | NS-06C | V35 |
| [F18](features/f18-persistent-sessions-and-investigation-handoff/overview.md) | NS-06B | V26 |
| [F19](features/f19-machine-offers-and-owner-controls/overview.md) | NS-18A | V28, V47 |
| [F20](features/f20-delegation-and-execution-isolation/overview.md) | NS-18B, NS-18E | V28 |
| [F21](features/f21-priority-queue-and-member-rotation/overview.md) | NS-19A, NS-19B | V28, V48 |
| [F22](features/f22-manual-rule-and-ai-priority-policies/overview.md) | NS-19C | V22 |
| [F23](features/f23-optional-idle-capacity-lending/overview.md) | NS-18C | V28 |
| [F24](features/f24-subscription-partitions-and-expiring-surplus/overview.md) | NS-19D, NS-19E, NS-19F | V23 |
| [F25](features/f25-codex-app-server-session-bridge/overview.md) | Engineering | V35 |
| [F26](features/f26-additional-agent-integrations-and-compatibility-matrix/overview.md) | Engineering | V35 |
| [F27](features/f27-usage-ledger-and-cost-drill-down/overview.md) | NS-22A, NS-22B | V12, V49 |
| [F28](features/f28-rate-snapshots-and-api-equivalent/overview.md) | NS-23A | V12 |
| [F29](features/f29-budget-limits-and-atomic-reservations/overview.md) | NS-23B | V13 |
| [F30](features/f30-subscription-attribution-and-corrections/overview.md) | NS-23C, NS-23D, NS-23E | V23, V24, V25 |
| [F31](features/f31-labor-hosting-and-project-economics/overview.md) | NS-24A, NS-24B | V14, V45 |
| [F32](features/f32-personal-inbox-and-portfolio/overview.md) | NS-01A, NS-01B | V01 |
| [F33](features/f33-activity-tabs-and-project-selection/overview.md) | NS-02A, NS-02B | V01 |
| [F34](features/f34-versioned-project-templates/overview.md) | NS-04A | V02 |
| [F35](features/f35-work-items-and-evidence-links/overview.md) | NS-04B | V18 |
| [F36](features/f36-project-repository-and-multi-repository-map/overview.md) | NS-07A | V19 |
| [F37](features/f37-decision-synchronization-to-git/overview.md) | NS-08D | V27 |
| [F38](features/f38-github-and-jira-synchronization/overview.md) | NS-07B | V06 |
| [F39](features/f39-discovery-before-a-project-exists/overview.md) | NS-09A | V03 |
| [F40](features/f40-research-and-feasibility-workflows/overview.md) | NS-09B | V03 |
| [F41](features/f41-team-channels-threads-and-searchable-history/overview.md) | NS-10A, NS-10G | V49 |
| [F42](features/f42-local-ai-analysis-of-conversations/overview.md) | NS-10H | V49, V50 |
| [F43](features/f43-meetings-screen-sharing-and-external-capture/overview.md) | NS-10B | V04, V38 |
| [F44](features/f44-private-interview-uploads/overview.md) | NS-10C | V37 |
| [F45](features/f45-live-transcription-and-concurrent-assistance/overview.md) | NS-10D | V04, V38 |
| [F46](features/f46-recording-expiry-and-verified-erasure/overview.md) | NS-10E, NS-10F | V39, V40 |
| [F47](features/f47-presenter-mode-and-controlled-co-editing/overview.md) | NS-11A | V04 |
| [F48](features/f48-client-portal-and-expiring-review-links/overview.md) | NS-11B | V18 |
| [F49](features/f49-x-ray-component-map-and-source-navigation/overview.md) | NS-12A | V05 |
| [F50](features/f50-existing-repository-onboarding-and-comparison/overview.md) | NS-12B, NS-12C | V34, V05 |
| [F51](features/f51-ui-studio-and-approved-preview-criteria/overview.md) | NS-13A, NS-13B | V05 |
| [F52](features/f52-lifecycle-rules-and-execution-triggers/overview.md) | NS-14A | V07 |
| [F53](features/f53-visual-workflow-editor-and-graph-validation/overview.md) | NS-14B | V07 |
| [F54](features/f54-local-planning-complexity-and-risk-estimates/overview.md) | NS-15A, NS-15C | V22 |
| [F55](features/f55-cockpit-operator-questions-and-replanning/overview.md) | NS-15B | V22, V26 |
| [F56](features/f56-purpose-specific-supervisor/overview.md) | NS-16A | V08 |
| [F57](features/f57-compliance-rule-enforcement/overview.md) | NS-16B | V08 |
| [F58](features/f58-personal-worktrees-and-disposable-guest-clones/overview.md) | NS-17A, NS-18D | V28, V19 |
| [F59](features/f59-automatic-checkpoints-cancellation-and-handoff/overview.md) | NS-17B, NS-17C, NS-17D | V19, V22 |
| [F60](features/f60-risk-based-final-review/overview.md) | NS-17G | V21 |
| [F61](features/f61-merge-decisions-and-multi-repository-integration/overview.md) | NS-17E, NS-17F | V19, V20 |
| [F62](features/f62-scenario-authoring-and-test-execution/overview.md) | NS-20A | V10 |
| [F63](features/f63-defect-reproduction-repair-and-regression/overview.md) | NS-20B | V10, V22 |
| [F64](features/f64-test-selection-and-ci-permissions/overview.md) | NS-21A | V11 |
| [F65](features/f65-build-verification-deployment-and-rollback/overview.md) | NS-21B | V11, V22 |
| [F66](features/f66-release-trace-and-feedback-classification/overview.md) | NS-30A, NS-30B | V18 |
| [F67](features/f67-measured-improvement-suggestions/overview.md) | NS-25A, NS-25D | V15, V42 |
| [F68](features/f68-experiment-authority-design-and-budgets/overview.md) | NS-25C, NS-25E, NS-25F | V41, V43, V44 |
| [F69](features/f69-staged-adoption-and-reversal/overview.md) | NS-25B | V15, V41 |
| [F70](features/f70-personal-libraries-and-sharing-review/overview.md) | NS-26A, NS-26B | V16 |
| [F71](features/f71-exclusive-project-export-controls/overview.md) | NS-26C, NS-26D | V29, V30 |
| [F72](features/f72-versioned-packages-and-provenance/overview.md) | NS-27A, NS-27B | V17 |
| [F73](features/f73-reuse-comparison-and-adoption-modes/overview.md) | NS-28A, NS-28B | V17 |
| [F74](features/f74-deferred-commercial-offer-comparison/overview.md) | NS-29A, NS-29B, NS-29C | V31 |
| [F75](features/f75-deferred-entitlement-history/overview.md) | NS-29D, NS-29E | V32, V33 |
| [F76](features/f76-websocket-transport-and-https-fallback/overview.md) | Engineering | V09, V26 |
| [F77](features/f77-operational-diagnostics-and-outage-recovery/overview.md) | Engineering | V09, V11 |
| [F78](features/f78-end-to-end-f17-release-qualification/overview.md) | Engineering | V22, V45, V46, V49 |
