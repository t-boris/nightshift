# NightShift implementation order

[Open the interactive plan](gallery.html) · [Docker and production](deployment.md) · [Executor protocol](executor-protocol.md) · [Протокол на русском](executor-protocol.ru.md) · [Full product qualification](first-release.md)

**P0 and P1 are built. Continue with stage 1 of P2 and finish each stage before starting the next.** MarkView titles carry the planned order. For example, P0.10 is the tenth MVP step and F25 is its stable feature ID. Sort by title ascending to follow the sequence within each priority. Dependencies are the minimum for the specified stage. Independent steps can run in parallel.

| MarkView priority | Work | Evidence needed to move on |
| --- | --- | --- |
| [P0 · Critical](#p0--local-mvp) | 11 features for one local developer | An actual Codex edit and test from the local browser, recoverable after reconnect |
| [P1 · High](#p1--personal-platform) | 33 features in four stages for one person with several agents | Sign in, connect agents, turn a conversation into requirements, run an editable workflow and see what it cost, locally or on Vercel |
| [P2 · by stage](#p2--team-platform) | 51 features (32 from the original backlog, F79 to F97 added) in six stages for a team of three on Macs, Windows and Linux, and 2 parked commercial concepts | Three people take GitHub issues to merged pull requests on their own computers, checked on three systems, and each sees what the others did |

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

Three people develop large software together. Each brings several computers: Macs, a Windows machine, a Linux machine, a Windows server. GitHub is used for everything: issues, pull requests, reviews, checks and releases. Each person keeps their own computers, agents and subscriptions; the project, its rules and its work are shared.

Build in six stages. F05 to F78 come from the original backlog: each now has a first stage on top of what is built, a title that says what that stage is, and the rest of its text as its later scope. F79 to F97 were added on 2026-12-30 from the review of the wave and from what P0 and P1 left open. Priority follows the stage: stage 1 critical, stages 2 and 3 high, stages 4 and 5 medium, stage 6 and the parked cards low.

```mermaid
flowchart LR
  A["Stage 1 · Every computer"] --> B["Stage 2 · Three people, one project"]
  B --> C["Stage 3 · GitHub is the backbone"]
  A --> D["Stage 4 · Rules and quality"]
  C --> D
  D --> E["Stage 5 · Knowledge and reuse"]
  C --> F["Stage 6 · Shared capacity and people outside"]
```

### Team acceptance

1. **Stage 1.** Paste one line on an empty Windows server and an empty Linux machine. Run the same fix on a Mac, on Windows and on Linux with a workflow whose steps name different models and a skill. Let one agent reach its plan limit: its task waits for the reset, the next runs on a fallback, and a notification arrives with the site closed. Update all three computers from the site.
2. **Stage 2.** Three accounts share one project and each clones its repository on two computers. Each person runs a task on "any of my computers that fits". One hands a half-done task to a teammate, who finishes it. Everyone opens the project in the morning and reads what the others did; nobody can launch on another person's computer or read their costs.
3. **Stage 3.** Take a GitHub issue: it is assigned to you. Run it through a workflow: a pull request opens under your name, the checks pass on macOS, Windows and Linux, a teammate requests a change on GitHub, the agent repairs it, the teammate merges. The item is done, the issue is closed, and a tagged release lists it with its trace.
4. **Stage 4.** Add a required rule through a pull request and see every member's agents held to it. Start a high-risk item: it needs a review step and a second person. Put a new workflow version on trial for two runs, compare it with the old one and go back.
5. **Stage 5.** Commit a skill to the repository and watch a teammate's agent on Windows use it. Read an old repository within a limit and ask a manager a question it answers from the brief. Record a call and follow the transcript from a phone while it runs.
6. **Stage 6.** A teammate offers a Windows server to the project and your change is checked there in a clone that is gone afterwards. A fourth person is admitted by vote. A client approves a work item through a link that then expires.

### Stage 1 · Every computer

Macs, Windows and Linux machines all take work, are set up with one line, update themselves and tell their owner what happened. Agents get a model, a mode and skills on every task, and a reached plan limit no longer ends a night.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.01 | [F79 NightShift on Windows and Linux](features/nightshift-on-windows-and-linux/overview.md) | Run the executor as a background service on Windows and Linux: pairing from a terminal, agents in worktrees, tests in a sandbox of the system. | F11, F12, F58, F25 | — |
| P2.02 | [F80 Set up a new computer with one command](features/set-up-a-new-computer-with-one-command/overview.md) | One pasted line installs a self-contained NightShift, pairs it and starts it with the computer. Name, working folder, slots and hours are set on the site. | F11, F12 | — |
| P2.03 | [F81 A signed app and executors that update themselves](features/a-signed-app-and-executors-that-update-themselves/overview.md) | Sign and notarize the Mac app. Show each executor's version against the service and update a computer from the site without interrupting work. | — | — |
| P2.04 | [F17 Adapter contract and capability matrix](features/f17-adapter-sdk-and-conformance-lab/overview.md) | Write the adapter interface down and make each adapter declare what it supports: speaking while it works, questions, skills, resume, choice of model, modes, token counters per model. The check proves each declared item with a real run on that computer and system and stores the result per item; each attempt records the version of the agent and of the adapter. | F16, F26 | [Diagram](atlas/figures/08.en.svg) · [Preview](features/f17-adapter-sdk-and-conformance-lab/preview/index.html) |
| P2.05 | [F82 Model, mode and skills for every task and workflow step](features/model-mode-and-skills-for-every-task-and/overview.md) | Let an ordinary task and each workflow step name a model, a permission mode and skills, and record what was really used. | F53 | — |
| P2.06 | [F83 Know and respect the limits of each subscription](features/know-and-respect-the-limits-of-each-subscription/overview.md) | Tie a subscription to its person, agent and computers. Recognise a reached plan limit, wait for the reset or use the fallback agent, never switch to paid use. | F30, F29, F21 | — |
| P2.07 | [F84 Tell me when work finishes, fails or gets stuck](features/tell-me-when-work-finishes-fails-or-gets/overview.md) | Notify each person, as chosen per project, when work finishes, fails, is stopped by a limit or waits on an offline computer. Check for stuck work on a schedule. | F77 | — |
| P2.08 | [F85 NightShift is tested on GitHub and released with one command](features/nightshift-is-tested-on-github-and-released-with/overview.md) | Run NightShift's own tests on GitHub for three systems on every pull request. Release with one command that can go back. Back up on a schedule. | F03, F10, F65 | — |
| P2.09 | [F78 Qualification on real computers and agents](features/f78-end-to-end-f17-release-qualification/overview.md) | One repeatable run, kept in the repository, drives a disposable account and repository through the checks of the platform with a real browser and the real Claude Code and Codex, chosen explicitly: the four P1 stage checks, a manager answering a worker, a limit stopping a run. It writes an evidence folder (revision, schema, system, agent versions, each step with its attempts, usage and price, and what was not checked) and ticks the acceptance criteria of the cards it proves. | F17, F65, F77, F79, F85 | [Diagram](atlas/figures/24.en.svg) |

### Stage 2 · Three people, one project

A project is shared by its members. Each person keeps their own computers, agents, subscriptions and costs; the repository is one thing wherever it is cloned, and work can move between computers and people.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.10 | [F86 One place for access checks, and who did what](features/one-place-for-access-checks-and-who-did/overview.md) | Send every route through one access function and keep who caused each answer, approval, note and setting. Nothing visible changes. | F04 | — |
| P2.11 | [F87 Keep secrets out of stored agent output, and choose how long it is kept](features/keep-secrets-out-of-stored-agent-output-and/overview.md) | Remove secrets on the computer before output is sent. Delete stored output after the time a project sets; keep results, evidence and costs. | — | — |
| P2.12 | [F88 A second confirmation before the site commands a computer](features/a-second-confirmation-before-the-site-commands-a/overview.md) | Offer a second sign-in factor and ask for a recent confirmation before an action that commands a computer. | F04 | — |
| P2.13 | [F89 One repository on many computers](features/one-repository-on-many-computers/overview.md) | Know a repository by its Git address, list its clones, and send a task to a named computer or to any of the starter's computers that fits its labels. | F36, F21, F19 | — |
| P2.14 | [F05 Share a project with people](features/f05-projects-invitations-and-overlapping-teams/overview.md) | Share a project with people. The owner creates a one-time link in the project's settings; a person who opens it signs in (GitHub sign-in creates the account when needed) and becomes a member once the owner admits them. | F04, F35, F86, F89 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f05-projects-invitations-and-overlapping-teams/preview/index.html) |
| P2.15 | [F06 What a member may do](features/f06-permission-templates-and-resource-boundaries/overview.md) | Each member of a project gets fixed switches: operate (stop and pause runs of the project), sessions (read other members' agent output), costs, settings. Three presets are offered: owner, member, reviewer. | F05, F12, F86, F87 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f06-permission-templates-and-resource-boundaries/preview/index.html) |
| P2.16 | [F90 Each member's own project manager](features/each-member-s-own-project-manager/overview.md) | In a shared project each member runs their own manager, which answers only that member's workers and is counted to that member. | F05 | — |
| P2.17 | [F91 Hand work to another computer or to a teammate](features/hand-work-to-another-computer-or-to-a/overview.md) | Push a checkpoint to GitHub with a hand-over note and continue the task on another computer or with a teammate. | F59, F05 | — |
| P2.18 | [F33 Addresses and tabs for every screen](features/f33-activity-tabs-and-project-selection/overview.md) | Every screen gets an address: view, project, section and opened item are in the URL, so reload, Back and Forward, a second window and a link sent to a teammate each open the same place, for those who may see it. The tab strip holds work items, workflow runs, discovery spaces and agent terminals as well as tasks. | F55 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f33-activity-tabs-and-project-selection/preview/index.html) |
| P2.19 | [F32 Catch-up since the last visit](features/f32-personal-inbox-and-portfolio/overview.md) | The "All projects" page becomes the catch-up. Each card says what finished, failed and waits since this person last opened the project, and by whom, with the last activity and this month's spend, counted by the service per project. | F33, F05, F09, F27, F84 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f32-personal-inbox-and-portfolio/preview/index.html) |

### Stage 3 · GitHub is the backbone

Issues are the list of work, a pull request is the delivery, the issue thread is the discussion and a tag is the release. Everything goes through each member's own `gh` sign-in on their computer.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.20 | [F38 GitHub issues and work items](features/f38-github-and-jira-synchronization/overview.md) | GitHub issues are the team's list of work. For a repository on GitHub a member picks open issues, or pastes an address, and each becomes a work item with title, description, checklist lines as criteria, labels and the link; importing again opens the same item. | F36, F35, F64, F89 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f38-github-and-jira-synchronization/preview/index.html) |
| P2.21 | [F92 A change is delivered as a pull request](features/a-change-is-delivered-as-a-pull-request/overview.md) | Push the branch and open a pull request through the member's own `gh`. Show reviews and checks, send review comments back to the agent, finish the item when it is merged on GitHub. | F61, F64, F59, F53, F38 | — |
| P2.22 | [F41 Discussion in the GitHub thread, with the manager](features/f41-team-channels-threads-and-searchable-history/overview.md) | The discussion of a work item is the thread of its GitHub issue and pull request, shown on the item and written from it under the member's own name, so the team keeps one conversation. Writing `@manager` hands the message to that member's project manager, and its answer is posted to the thread, marked as the manager's. | F38, F35, F18, F90, F92 | [Diagram](atlas/figures/12.en.svg) · [Preview](features/f41-team-channels-threads-and-searchable-history/preview/index.html) |
| P2.23 | [F93 Checks on Mac, Windows and Linux before review](features/checks-on-mac-windows-and-linux-before-review/overview.md) | Run a project's check on the exact revision on a computer of each system it names and show one result per system. | F62 | — |
| P2.24 | [F20 Rules for delivery actions](features/f20-delegation-and-execution-isolation/overview.md) | Rules for delivery actions per project. For pushing a branch, opening a pull request, merging, publishing a decision to Git and restarting CI, the project says allow, ask each time or forbid, and may ask for a person other than the one who started the work. | F61, F59, F06, F92 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f20-delegation-and-execution-isolation/preview/index.html) |
| P2.25 | [F66 Releases, trace and findings](features/f66-release-trace-and-feedback-classification/overview.md) | A release is a tag or GitHub release of a repository. The computer lists the commits since the previous one and the service matches them to merged pull requests and work items. | F65, F35, F27, F38, F92 | [Diagram](atlas/figures/24.en.svg) · [Preview](features/f66-release-trace-and-feedback-classification/preview/index.html) |

### Stage 4 · Rules and quality of the work

The team agrees on rules, defaults and reviews once, and every member's agents follow them. Runs can be compared, and a workflow version can be tried and taken back.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.26 | [F57 Project rules](features/f57-compliance-rule-enforcement/overview.md) | Project rules that every member's agents follow. They live in a file in the repository, so they are versioned, reviewed in a pull request and the same for everyone; the site shows them. | F52, F62, F82 | [Diagram](atlas/figures/07.en.svg) · [Preview](features/f57-compliance-rule-enforcement/preview/index.html) |
| P2.27 | [F34 Project defaults and templates](features/f34-versioned-project-templates/overview.md) | A project gets defaults that every member's work starts from: the workflow its items run through, and the agent, model, mode, test command per system and skills offered when a task starts. Workflows can belong to a project, so the team edits and uses one process. | F53, F57, F82 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f34-versioned-project-templates/preview/index.html) |
| P2.28 | [F94 Always allow for one project](features/always-allow-for-one-project/overview.md) | Let an "always allow" rule apply to one project on one computer instead of the whole computer. | — | — |
| P2.29 | [F54 Complexity, risk and forecast](features/f54-local-planning-complexity-and-risk-estimates/overview.md) | A work item carries complexity and risk (low, medium, high), each with its source (rule, agent, person), reason and history. Rules give a first value with no computer online. | F52, F29, F60, F53, F92 | [Diagram](atlas/figures/07.en.svg) · [Preview](features/f54-local-planning-complexity-and-risk-estimates/preview/index.html) |
| P2.30 | [F56 A reviewer with a purpose](features/f56-purpose-specific-supervisor/overview.md) | No new role. A workflow review step gets a purpose (free text or a review skill such as "access checks"), a model and a level. | F53, F54, F82, F92 | [Diagram](atlas/figures/15.en.svg) · [Preview](features/f56-purpose-specific-supervisor/preview/index.html) |
| P2.31 | [F51 Approved previews and screenshots](features/f51-ui-studio-and-approved-preview-criteria/overview.md) | A work item can name a preview: an HTML file in its repository. A member opens it on the site and approves it; the approval is bound to the content of the file. | F35, F62, F92 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f51-ui-studio-and-approved-preview-criteria/preview/index.html) |
| P2.32 | [F69 Workflow version in use, trial and return](features/f69-staged-adoption-and-reversal/overview.md) | A workflow has a chosen "version in use" instead of "always the newest". Publishing can switch at once or wait. | F53 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f69-staged-adoption-and-reversal/preview/index.html) |
| P2.33 | [F67 Compare runs](features/f67-measured-improvement-suggestions/overview.md) | A Compare view on Usage. Choose a selection (project, workflow, version, step, agent, model, person, computer or system, period) and see the sample size, the share accepted (pull request merged), repairs per run, median and total cost, and median elapsed and waiting time, with unknown readings counted apart. | F27, F53, F69 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f67-measured-improvement-suggestions/preview/index.html) |
| P2.34 | [F68 Try a workflow version on past work](features/f68-experiment-authority-design-and-budgets/overview.md) | Try a version on past work: pick up to N finished runs and a draft or an older version of a workflow. Each is run again from its recorded base commit on a branch that can never be merged and opens no pull request, under a limit set for this trial. | F67, F29 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f68-experiment-authority-design-and-budgets/preview/index.html) |
| P2.35 | [F22 A queue you can see and steer](features/f22-manual-rule-and-ai-priority-policies/overview.md) | The queue is visible and can be steered: per computer, in order, each row with its priority, where that came from (a person, a rule) and why it waits. A waiting task can be raised, lowered or given a start time from its row; each change is kept with time and source. | F21 | [Diagram](atlas/figures/10.en.svg) · [Preview](features/f22-manual-rule-and-ai-priority-policies/preview/index.html) |
| P2.36 | [F95 Search and export what agents did](features/search-and-export-what-agents-did/overview.md) | Search instructions, messages, agent output, questions and notes by project, person, computer, agent and time. Export a selection with its output. | F09 | — |

### Stage 5 · Knowledge and reuse

Skills, repository briefs, research, live transcripts and a project map: what one person or one agent learned becomes available to the others.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.37 | [F70 Skills from the repository and a personal library](features/f70-personal-libraries-and-sharing-review/overview.md) | Skills come from three places. Skills committed in the project's repository are offered to every member's agents working there, on any computer. | F16, F82 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f70-personal-libraries-and-sharing-review/preview/index.html) |
| P2.38 | [F72 Skill versions and origin](features/f72-versioned-packages-and-provenance/overview.md) | Every library skill has numbered versions with a content hash; a repository skill is known by its commit. A launch records name, version or commit, hash and source of each skill, and the task shows what really ran. | F70 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f72-versioned-packages-and-provenance/preview/index.html) |
| P2.39 | [F50 Read this repository](features/f50-existing-repository-onboarding-and-comparison/overview.md) | "Read this repository": for a repository of a project the computer measures three depths for free with Git (the current state, plus 90 days of history, all history), and the site shows a token and cost range for each from the project's own priced history. Nothing runs until one is chosen. | F36, F29 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f50-existing-repository-onboarding-and-comparison/preview/index.html) |
| P2.40 | [F40 Research questions in discovery](features/f40-research-and-feasibility-workflows/overview.md) | A research question in a discovery space: a member writes the question with its options and chooses a repository, an agent, a computer and a limit. It runs as an investigation that gets the question and the space's cited passages. | F39, F29, F42 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f40-research-and-feasibility-workflows/preview/index.html) |
| P2.41 | [F45 Live transcript during a call](features/f45-live-transcription-and-concurrent-assistance/overview.md) | While a call is recorded on a Mac, the computer transcribes it in segments of about half a minute and sends the passages to the discovery space of the project, where every member sees the transcript grow, with its delay. On a press one agent reads what was said so far against the space's proposals and returns contradictions and open questions with their passages. | F43, F42 | [Diagram](atlas/figures/13.en.svg) · [Preview](features/f45-live-transcription-and-concurrent-assistance/preview/index.html) |
| P2.42 | [F49 Project map checked against the code](features/f49-x-ray-component-map-and-source-navigation/overview.md) | "Map this project" starts one investigation in the project folder with a NightShift skill. The agent returns components and connections; each connection carries repository, revision, path, line and how it was seen. | F36, F35, F50, F82 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f49-x-ray-component-map-and-source-navigation/preview/index.html) |

### Stage 6 · Shared capacity and people outside

A computer offered to teammates, votes, links for people outside and the remaining team features. Each needs the stages before it.

| Order | MarkView feature | Scope at this stage | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.43 | [F96 An agent sees only what its task needs](features/an-agent-sees-only-what-its-task-needs/overview.md) | Start a worker with only its task's environment and limit its reads to its worktree, tools and project folders on all three systems. | F58, F25 | — |
| P2.44 | [F23 Offer a computer to the project](features/f23-optional-idle-capacity-lending/overview.md) | Offer a computer to a project for checks. Its owner switches the offer on per project, with slots and hours. | F19, F06, F20, F79, F93 | [Diagram](atlas/figures/18.en.svg) · [Preview](features/f23-optional-idle-capacity-lending/preview/index.html) |
| P2.45 | [F24 Subscriptions of a shared project](features/f24-subscription-partitions-and-expiring-surplus/overview.md) | The project page shows the subscriptions its members bring: per person which plans, what is known of the current window, when it resets, and how the month's price splits over the project's work. A member may mark a part of a plan as available to the project. | F30, F23, F83 | [Diagram](atlas/figures/18.en.svg) · [Preview](features/f24-subscription-partitions-and-expiring-surplus/preview/index.html) |
| P2.46 | [F07 Admission by vote](features/f07-team-admission-and-voting/overview.md) | A project can require that a new person is admitted by its members, not by the owner alone: all agree, a majority, or the owner decides (the default). The request waits in each member's inbox with a notification. | F06 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f07-team-admission-and-voting/preview/index.html) |
| P2.47 | [F48 Review links for people outside](features/f48-client-portal-and-expiring-review-links/overview.md) | A member creates a review link for one thing: the approved requirements of a discovery space, or one work item with its criteria. It is a long random address with an expiry and a revoke button. | F35, F06 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f48-client-portal-and-expiring-review-links/preview/index.html) |
| P2.48 | [F47 Follow one screen together](features/f47-presenter-mode-and-controlled-co-editing/overview.md) | Follow one screen together: a member shares a view of the site (a work item, a run, an agent's terminal) with the members of the project as a link. The others see it move as the presenter moves, read only, and can leave comments tied to what is shown. | F41, F18 | [Diagram](atlas/figures/12.en.svg) · [Preview](features/f47-presenter-mode-and-controlled-co-editing/preview/index.html) |
| P2.49 | [F71 Nothing leaves this project](features/f71-exclusive-project-export-controls/overview.md) | A project setting "nothing leaves this project". While it is on, nothing from its folders or agents can be added to a personal skill library, comparisons and suggestions for other projects leave its runs out, and an export leaves it out unless it is asked for by name. | F70 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f71-exclusive-project-export-controls/preview/index.html) |
| P2.50 | [F73 Look for earlier work before building](features/f73-reuse-comparison-and-adoption-modes/overview.md) | Before something new is built: a workflow step "look for earlier work" searches the team's repositories, work items and skills for something to reuse and returns candidates with their source, how they would have to be changed, and an estimate against building anew from the project's history. | F72, F54 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f73-reuse-comparison-and-adoption-modes/preview/index.html) |
| P2.51 | [F97 Open registration and password recovery by email](features/open-registration-and-password-recovery-by-email/overview.md) | Let the operator open registration with a confirmed e-mail address and reset a forgotten password by link. | F04, F05 | — |

### Parked commercial concepts

F74 and F75 are reference material only. Keep sales and paid plans disabled unless the owner makes a new product decision.

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.52 | [F74 Deferred commercial offer comparison](features/f74-deferred-commercial-offer-comparison/overview.md) | NS-29A, NS-29B, NS-29C | F73 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f74-deferred-commercial-offer-comparison/preview/index.html) |
| P2.53 | [F75 Deferred entitlement history](features/f75-deferred-entitlement-history/overview.md) | NS-29D, NS-29E | F74 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f75-deferred-entitlement-history/preview/index.html) |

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
