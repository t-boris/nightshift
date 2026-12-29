# NightShift implementation order

[Open the interactive plan](gallery.html) · [Docker and production](deployment.md) · [Executor protocol](executor-protocol.md) · [Протокол на русском](executor-protocol.ru.md) · [Full product qualification](first-release.md)

**P0 is built. Continue with P1.01 and finish each stage before starting the next.** MarkView titles carry the planned order. For example, P0.10 is the tenth MVP step and F25 is its stable feature ID. Sort by title ascending to follow the sequence within each priority. Dependencies are the minimum for the specified stage. Independent steps can run in parallel.

| MarkView priority | Work | Evidence needed to move on |
| --- | --- | --- |
| [P0 · Critical](#p0--local-mvp) | 11 features for one local developer | An actual Codex edit and test from the local browser, recoverable after reconnect |
| [P1 · High](#p1--personal-platform) | 33 features in four stages for one person with several agents | Sign in, connect agents, turn a conversation into requirements, run an editable workflow and see what it cost, locally or on Vercel |
| [P2 · Medium](#p2--further-development) | 32 follow-ups and 2 parked commercial concepts | Qualify each expansion separately under its full requirements |

The stage-specific scope and passing check appear first on every P0 and P1 card. A card can have later requirements, for example a personal worktree grows into delegated guest isolation. Track the remaining requirements separately from the milestone result. A stage pass never approves an untested requirement. The design gallery, readiness endpoint and Codex handshake are starting infrastructure. They do not pass the MVP exercise.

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

One person, several agents, any device. Sign in with an account and keep the menu app running on each computer. Connect the installed agents, describe work by voice or text, route it through a workflow you can edit, watch each agent and see what it cost. Run the service locally or on Vercel with Neon. Teams, shared capacity and public registration stay in P2.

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

## P2 · Further development

Follow the order below after the personal platform works. Extend the P0 and P1 cards as each related capability arrives. Gate shared access on membership, explicit authorization and isolation. Keep [the full F17 exercise](first-release.md) for product qualification across both deployment modes.

### Teams and shared execution

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.01 | [F05 Projects, invitations and overlapping teams](features/f05-projects-invitations-and-overlapping-teams/overview.md) | NS-03A | F04, F35 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f05-projects-invitations-and-overlapping-teams/preview/index.html) |
| P2.02 | [F06 Permission templates and resource boundaries](features/f06-permission-templates-and-resource-boundaries/overview.md) | NS-03B | F05, F12 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f06-permission-templates-and-resource-boundaries/preview/index.html) |
| P2.03 | [F07 Team admission and voting](features/f07-team-admission-and-voting/overview.md) | NS-03C | F06 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f07-team-admission-and-voting/preview/index.html) |
| P2.04 | [F41 Team channels, threads and searchable history](features/f41-team-channels-threads-and-searchable-history/overview.md) | NS-10A, NS-10G | F35, F07, F18 | [Diagram](atlas/figures/12.en.svg) · [Preview](features/f41-team-channels-threads-and-searchable-history/preview/index.html) |
| P2.05 | [F20 Delegation and execution isolation](features/f20-delegation-and-execution-isolation/overview.md) | NS-18B, NS-18E | F19, F16, F58 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f20-delegation-and-execution-isolation/preview/index.html) |

### Portfolio and templates

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.06 | [F32 Personal inbox and portfolio](features/f32-personal-inbox-and-portfolio/overview.md) | NS-01A, NS-01B | F05, F09, F27 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f32-personal-inbox-and-portfolio/preview/index.html) |
| P2.07 | [F33 Activity tabs and project selection](features/f33-activity-tabs-and-project-selection/overview.md) | NS-02A, NS-02B | F32 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f33-activity-tabs-and-project-selection/preview/index.html) |
| P2.08 | [F34 Versioned project templates](features/f34-versioned-project-templates/overview.md) | NS-04A | F06 | [Diagram](atlas/figures/04.en.svg) · [Preview](features/f34-versioned-project-templates/preview/index.html) |

### Integrations, adapters and routing

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.09 | [F38 GitHub and Jira synchronization](features/f38-github-and-jira-synchronization/overview.md) | NS-07B | F36 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f38-github-and-jira-synchronization/preview/index.html) |
| P2.10 | [F40 Research and feasibility workflows](features/f40-research-and-feasibility-workflows/overview.md) | NS-09B | F39, F29 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f40-research-and-feasibility-workflows/preview/index.html) |
| P2.11 | [F17 Adapter SDK and conformance lab](features/f17-adapter-sdk-and-conformance-lab/overview.md) | NS-06C | F16 | [Diagram](atlas/figures/08.en.svg) · [Preview](features/f17-adapter-sdk-and-conformance-lab/preview/index.html) |
| P2.12 | [F22 Manual, rule and AI priority policies](features/f22-manual-rule-and-ai-priority-policies/overview.md) | NS-19C | F21, F16 | [Diagram](atlas/figures/10.en.svg) · [Preview](features/f22-manual-rule-and-ai-priority-policies/preview/index.html) |
| P2.13 | [F23 Optional idle capacity lending](features/f23-optional-idle-capacity-lending/overview.md) | NS-18C | F21, F20 | [Diagram](atlas/figures/18.en.svg) · [Preview](features/f23-optional-idle-capacity-lending/preview/index.html) |
| P2.14 | [F24 Subscription partitions and expiring surplus](features/f24-subscription-partitions-and-expiring-surplus/overview.md) | NS-19D, NS-19E, NS-19F | F21 | [Diagram](atlas/figures/18.en.svg) · [Preview](features/f24-subscription-partitions-and-expiring-surplus/preview/index.html) |

### Design, planning and advanced quality controls

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.15 | [F49 X-Ray component map and source navigation](features/f49-x-ray-component-map-and-source-navigation/overview.md) | NS-12A | F36, F16, F35 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f49-x-ray-component-map-and-source-navigation/preview/index.html) |
| P2.16 | [F50 Existing repository onboarding and comparison](features/f50-existing-repository-onboarding-and-comparison/overview.md) | NS-12B, NS-12C | F49, F29 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f50-existing-repository-onboarding-and-comparison/preview/index.html) |
| P2.17 | [F51 UI Studio and approved Preview criteria](features/f51-ui-studio-and-approved-preview-criteria/overview.md) | NS-13A, NS-13B | F35, F49, F62 | [Diagram](atlas/figures/14.en.svg) · [Preview](features/f51-ui-studio-and-approved-preview-criteria/preview/index.html) |
| P2.18 | [F54 Local planning, complexity and risk estimates](features/f54-local-planning-complexity-and-risk-estimates/overview.md) | NS-15A, NS-15C | F52, F29, F16, F55 | [Diagram](atlas/figures/07.en.svg) · [Preview](features/f54-local-planning-complexity-and-risk-estimates/preview/index.html) |
| P2.19 | [F56 Purpose-specific Supervisor](features/f56-purpose-specific-supervisor/overview.md) | NS-16A | F55, F27 | [Diagram](atlas/figures/15.en.svg) · [Preview](features/f56-purpose-specific-supervisor/preview/index.html) |
| P2.20 | [F57 Compliance rule enforcement](features/f57-compliance-rule-enforcement/overview.md) | NS-16B | F52, F06 | [Diagram](atlas/figures/07.en.svg) · [Preview](features/f57-compliance-rule-enforcement/preview/index.html) |
| P2.21 | [F66 Release trace and feedback classification](features/f66-release-trace-and-feedback-classification/overview.md) | NS-30A, NS-30B | F65, F35, F27 | [Diagram](atlas/figures/24.en.svg) · [Preview](features/f66-release-trace-and-feedback-classification/preview/index.html) |

### Meetings and collaboration

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.22 | [F45 Live transcription and concurrent assistance](features/f45-live-transcription-and-concurrent-assistance/overview.md) | NS-10D | F43, F42 | [Diagram](atlas/figures/13.en.svg) · [Preview](features/f45-live-transcription-and-concurrent-assistance/preview/index.html) |
| P2.23 | [F47 Presenter mode and controlled co-editing](features/f47-presenter-mode-and-controlled-co-editing/overview.md) | NS-11A | F41, F18 | [Diagram](atlas/figures/12.en.svg) · [Preview](features/f47-presenter-mode-and-controlled-co-editing/preview/index.html) |
| P2.24 | [F48 Client portal and expiring review links](features/f48-client-portal-and-expiring-review-links/overview.md) | NS-11B | F35, F06 | [Diagram](atlas/figures/28.en.svg) · [Preview](features/f48-client-portal-and-expiring-review-links/preview/index.html) |

### Improvement, reuse and full qualification

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.25 | [F67 Measured improvement suggestions](features/f67-measured-improvement-suggestions/overview.md) | NS-25A, NS-25D | F27, F55 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f67-measured-improvement-suggestions/preview/index.html) |
| P2.26 | [F68 Experiment authority, design and budgets](features/f68-experiment-authority-design-and-budgets/overview.md) | NS-25C, NS-25E, NS-25F | F67, F29 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f68-experiment-authority-design-and-budgets/preview/index.html) |
| P2.27 | [F69 Staged adoption and reversal](features/f69-staged-adoption-and-reversal/overview.md) | NS-25B | F68 | [Diagram](atlas/figures/19.en.svg) · [Preview](features/f69-staged-adoption-and-reversal/preview/index.html) |
| P2.28 | [F70 Personal libraries and sharing review](features/f70-personal-libraries-and-sharing-review/overview.md) | NS-26A, NS-26B | F35, F16 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f70-personal-libraries-and-sharing-review/preview/index.html) |
| P2.29 | [F71 Exclusive project export controls](features/f71-exclusive-project-export-controls/overview.md) | NS-26C, NS-26D | F70 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f71-exclusive-project-export-controls/preview/index.html) |
| P2.30 | [F72 Versioned packages and provenance](features/f72-versioned-packages-and-provenance/overview.md) | NS-27A, NS-27B | F71 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f72-versioned-packages-and-provenance/preview/index.html) |
| P2.31 | [F73 Reuse comparison and adoption modes](features/f73-reuse-comparison-and-adoption-modes/overview.md) | NS-28A, NS-28B | F72, F28 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f73-reuse-comparison-and-adoption-modes/preview/index.html) |
| P2.32 | [F78 End-to-end F17 release qualification](features/f78-end-to-end-f17-release-qualification/overview.md) | Engineering | F66, F37, F42, F45, F46, F76, F77, F10, F41, F61, F64, F03, F07, F17, F12, F25, F51, F54, F56, F59, F62, F63, F65, F28, F29, F30, F31, F19, F20, F21, F39, F43, F44 | [Diagram](atlas/figures/24.en.svg) |

### Parked commercial concepts

F74 and F75 are reference material only. Keep sales and paid plans disabled unless the owner makes a new product decision.

| Order | MarkView feature | Product references | Requires | Visuals |
| --- | --- | --- | --- | --- |
| P2.33 | [F74 Deferred commercial offer comparison](features/f74-deferred-commercial-offer-comparison/overview.md) | NS-29A, NS-29B, NS-29C | F73 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f74-deferred-commercial-offer-comparison/preview/index.html) |
| P2.34 | [F75 Deferred entitlement history](features/f75-deferred-entitlement-history/overview.md) | NS-29D, NS-29E | F74 | [Diagram](atlas/figures/20.en.svg) · [Preview](features/f75-deferred-entitlement-history/preview/index.html) |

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
