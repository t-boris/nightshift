# NightShift · Software architecture

[English](architecture.en.md) · [Русский](architecture.ru.md) · [PDF](../../output/pdf/NightShift-Architecture-EN.pdf) · [NightShift](../../README.md)

![NightShift](figures/nightshift.svg)

[System map · PDF A3](../../output/pdf/NightShift-Map-EN.pdf) · [System map · SVG](figures/map.en.svg)

Target architecture · 29 December 2026. The product requirements describe intended behavior. Concrete protocols, storage choices and screens are design proposals. The Retail case uses illustrative data.

## Contents

- [01 · System boundaries](#01--system-boundaries)
- [02 · Two ways to deploy](#02--two-ways-to-deploy)
- [03 · Inside the service](#03--inside-the-service)
- [04 · Domain model and identity](#04--domain-model-and-identity)
- [05 · Where the truth lives](#05--where-the-truth-lives)
- [06 · A command from a phone](#06--a-command-from-a-phone)
- [07 · Plans that can change](#07--plans-that-can-change)
- [08 · The local application](#08--the-local-application)
- [09 · Three people, two subscriptions](#09--three-people-two-subscriptions)
- [10 · Who gets the next slot](#10--who-gets-the-next-slot)
- [11 · A clean workspace for each task](#11--a-clean-workspace-for-each-task)
- [12 · From chat to acceptance test](#12--from-chat-to-acceptance-test)
- [13 · Meetings and privacy](#13--meetings-and-privacy)
- [14 · From an idea to evidence](#14--from-an-idea-to-evidence)
- [15 · The operator's view](#15--the-operators-view)
- [16 · Proof of delivery](#16--proof-of-delivery)
- [17 · What one result costs](#17--what-one-result-costs)
- [18 · Quotas, holds and expenses](#18--quotas-holds-and-expenses)
- [19 · Testing a better workflow](#19--testing-a-better-workflow)
- [20 · Libraries of engineering work](#20--libraries-of-engineering-work)
- [21 · Recovery after a disconnect](#21--recovery-after-a-disconnect)
- [22 · Operating the platform](#22--operating-the-platform)
- [23 · Design review and open risks](#23--design-review-and-open-risks)
- [24 · The first complete release](#24--the-first-complete-release)
- [25 · State transitions](#25--state-transitions)
- [26 · Message contracts](#26--message-contracts)
- [27 · Competing reservations](#27--competing-reservations)
- [28 · Data on a teammate's machine](#28--data-on-a-teammates-machine)

## 01 · System boundaries

> A developer starts a workflow from a phone. The service can decide what is allowed even when no machine is ready to run an agent.

![System boundaries](figures/01.en.svg)

### Three responsibilities

The browser sends an intention and displays confirmed state. The service applies workflow rules, evaluates rights, schedules steps and totals usage. A computer under its owner's control runs the agent, reads the working copy and calls GitHub, Jira or CI. The service never initiates model calls.

### What local execution means

The adapter starts on a connected computer. It may use an on-device model or a permitted provider endpoint. Before dispatch, record the runtime, model, account, machine, data destination and beneficiary. A local process alone gives no guarantee that data stays on the device.

### When every executor is off

The service still accepts answers, shows history and runs deterministic branches. A branch that needs AI, a fresh file or a build waits without occupying a slot. The scheduler rechecks all limits when a machine returns. A service outage instead leaves new commands unconfirmed.

[Source: design.md, lines 5-57](../design.md#nightshift-architecture) · [Source: engine.md, lines 7-31](../architecture/engine.md#two-free-ways-to-use-nightshift) · [Source: README.md, lines 5-21](../../README.md#nightshift)

[Requirement groups](../requirements.md) NS-05  /  [Exercises](../architecture/validation.md) V45, V46

## 02 · Two ways to deploy

> The free shared site and an independent installation have the same execution model. Each computer belongs to one NightShift service.

![Two ways to deploy](figures/02.en.svg)

### Independent installations

Anyone can register on the shared site. A self-hosting team operates its own address, records and backups without registering there. Neither option carries a NightShift fee. Provider charges, team infrastructure and hosting a product for a customer are separate expenses.

### One pairing across both modes

An owner may connect many computers. A tray application and a headless process on the same computer share the pairing. A second site cannot claim an idle machine, including during a disconnect. Opening that site in the browser is harmless. Test both modes on macOS, Windows and Linux.

### Proposed installation unit

Package the web client, API, background workers, database and file store together. A small deployment can share one host. If that host also runs the only executor, powering it down takes the site offline too. Project migration between sites is outside the first release.

[Source: first-release.md, lines 7-18](../first-release.md#choose-a-free-service) · [Source: workers.md, lines 9-36](../architecture/workers.md#one-nightshift-server-per-computer) · [Source: economics.md, lines 85-95](../architecture/economics.md#the-cost-of-running-nightshift)

[Requirement groups](../requirements.md) NS-06, NS-24  /  [Exercises](../architecture/validation.md) V36, V45, V46, V47

## 03 · Inside the service

> Proposed design. Begin with one modular application and one transactional database. Keep the most important write operations atomic.

![Inside the service](figures/03.en.svg)

### Separate modules, one transaction

Identity owns people, teams and grants. Projects owns work items and revisions. Workflow owns plans, transitions and approvals. Dispatch owns queues, leases and offers. Accounting owns holds and receipts. Conversation and Library own their respective audiences and versions.

### Example implementation

Serve a TypeScript browser client through an HTTPS API. A Go application can run as an API process and background workers using the same domain code. Use PostgreSQL for transactions and an object store for permitted attachments. Keep provider SDKs in local adapters.

### Why keep dispatch and accounting together

An assignment must claim the step, reserve capacity and funds, and append an outgoing command in one commit. Separate services would need a recovery protocol for partial reservations. Split out reporting or media transport first if measurements show contention.

[Source: engine.md, lines 33-46](../architecture/engine.md#proposed-implementation-boundary) · [Source: design.md, lines 59-71](../design.md#records-that-connect-the-system) · [Source: decisions.md, lines 63-73](../decisions.md#engineering-decisions)

[Requirement groups](../requirements.md) NS-05, NS-08, NS-14  /  [Exercises](../architecture/validation.md) V07, V09

## 04 · Domain model and identity

> A feature describes the desired result. Several plans, attempts and releases can belong to it. Their identities must survive edits.

![Domain model and identity](figures/04.en.svg)

### Long-lived records

A project may have several repositories, teams and individual contributors. Templates define the hierarchy, fields, permissions and lifecycle. Give a work item a stable ID and immutable revisions. A decision refers to its exact source and criterion revision, even after a later correction.

### Execution records

One work item can have many runs. Each run has ordered plan versions. Each version contains steps and dependency edges. An attempt executes a particular step revision. Receipts belong to invocations. Multiple work items can refer to one receipt without increasing its value.

### Proposed database constraints

Use a project key on every project-owned relation. Enforce unique pairs for run and plan version, step and lease generation, and source and event ID. Keep explicit links from release to build, commits, evidence, checks and decisions. Reject a reference that crosses an unauthorized project boundary.

[Source: design.md, lines 52-71](../design.md#four-independent-questions-for-every-run) · [Source: orders.md, lines 37-66](../architecture/orders.md#compose-the-template) · [Source: workflows.md, lines 5-17](../architecture/workflows.md#lifecycle-execution-plans-and-supervision)

[Requirement groups](../requirements.md) NS-03, NS-04, NS-14, NS-30  /  [Exercises](../architecture/validation.md) V02, V18

## 05 · Where the truth lives

> A phone can recover the reason for a change while the workstation is asleep. Reading the current source file requires an authorized computer.

![Where the truth lives](figures/05.en.svg)

### Online history and Git

The online service keeps every run, plan, question, answer and decision, including superseded versions. Git owns code, specifications, templates and published checkpoints. Only the active workspace holds uncommitted edits. Treat presence and partial output as disposable.

### A decision made from a phone

Save the decision and a pending sync entry together. Acknowledge the answer online. Later a local app verifies authority and the base revision, writes the approved engineering text through the project branch process and reports the remote commit. Private discussions stay in their channels.

### Conflict and recovery

If the branch moved, retain the answer, show the diff and pause the affected write. Reconcile an unknown push before repeating it. A Git clone can restore published work. Restoring the discussion, service history and accounting requires their own backups.

[Source: storage.md, lines 11-30](../architecture/storage.md#different-kinds-of-state) · [Source: storage.md, lines 57-78](../architecture/storage.md#online-workflow-history) · [Source: orders.md, lines 51-66](../architecture/orders.md#a-central-repository-with-multiple-codebases)

[Requirement groups](../requirements.md) NS-07, NS-08  /  [Exercises](../architecture/validation.md) V26, V27

## 06 · A command from a phone

> Proposed protocol. The browser can retry a request, and a local app can reconnect, without starting the same operation twice.

![A command from a phone](figures/06.en.svg)

### Command contract

POST /projects/{id}/runs carries commandId, featureId, expectedRevision and workflowVersion. Derive the actor from the session. Return 202 with runId. Replaying the same command returns the same run after an access check. Conflicting payload or revision returns 409 with the current revision.

### Durable dispatch

Use a transactional outbox. The app opens an outbound connection and receives attemptId, generation, expiry, invocationId and scoped input references. Record invocationId on disk before starting. A replay returns the existing handle or enters reconciliation if the local outcome is uncertain.

### Events and authority

Order events by stream and sequence. Resume after the last acknowledged sequence and request missing intervals. A newer lease generation invalidates stale results. Genuine late usage still posts once. For a lost external acknowledgment, inspect the target before any retry.

[Source: engine.md, lines 48-100](../architecture/engine.md#one-command-from-a-phone) · [Source: storage.md, lines 74-93](../architecture/storage.md#a-possible-durable-service-model)

[Requirement groups](../requirements.md) NS-05, NS-08, NS-15  /  [Exercises](../architecture/validation.md) V09, V26

## 07 · Plans that can change

> The lifecycle describes the state of a feature. The workflow defines allowed actions. A versioned plan records which of those actions will run.

![Plans that can change](figures/07.en.svg)

### From a template to a graph

A visual editor composes branches, conditions, approvals and nested processes. A local planner proposes a graph. The service checks references, budgets and mandatory checks, rejects unbounded loops and expands a bounded repair into another iteration. A child inherits its parent's restrictions.

### A failure in plan P1

In Retail, the web selector hides store B but its API still exposes the report. The Supervisor escalates. Maya finds an existing check and approves plan P2. The complexity falls to medium while the risk remains high. Independent test fixtures can continue throughout.

### Replacing part of a plan

Keep P1, the failed result and its costs. Carry forward only evidence whose inputs are unchanged. Revoke obsolete assignments, reprice the remaining graph and require fresh approval for new authority. A completed attempt alone cannot close a feature.

[Source: workflows.md, lines 5-81](../architecture/workflows.md#lifecycle-execution-plans-and-supervision) · [Source: example.md, lines 49-70](../example.md#the-plan-changes-overnight) · [Source: engine.md, lines 89-100](../architecture/engine.md#state-changes-stay-separate)

[Requirement groups](../requirements.md) NS-14, NS-15, NS-16  /  [Exercises](../architecture/validation.md) V07, V08, V22

## 08 · The local application

> The owner controls a long-running process. The tray, browser, terminal and IDE can all attach to the same managed session.

![The local application](figures/08.en.svg)

### Proposed process boundary

A local supervisor maintains pairing, a durable invocation journal and a session registry. It launches each adapter in a separate process with a scoped working directory. A browser tab subscribes to session output. Closing the tab detaches the view. Cancelling the task sends a separate command.

### An open adapter interface

An author implements describe, probe, start, observe, input, pause, resume, cancel, collect and reconcile. Unsupported operations must be explicit. Test a disposable fixture on the actual OS, runtime and mode. Codex and Claude Code are candidates. A team can add its own reviewer without a server release.

### An example limit

An adapter that reports only 8,000 tokens per session cannot prove request counts or enforce a per-call ceiling. Restrict it to compatible work. Local MCP requests from an IDE use the same checks as the browser. A file watcher can report a change without inventing an agent history.

[Source: agent-adapters.md, lines 5-89](../architecture/agent-adapters.md#agents-mcp-and-persistent-sessions) · [Source: workers.md, lines 17-45](../architecture/workers.md#desktop-and-headless-operation)

[Requirement groups](../requirements.md) NS-06, NS-18  /  [Exercises](../architecture/validation.md) V35, V36

## 09 · Three people, two subscriptions

> Maya directs work on her phone. Lee supplies an eligible coding slot. Jo supplies separate test capacity. The project receives the result and the expense.

![Three people, two subscriptions](figures/09.en.svg)

### Joining the team

The team chooses its admission rule. The default requires unanimous approval and the invitee's acceptance. Each member has an equal vote regardless of contributed capacity. Two of three votes leave Sam waiting. A team grant applies after admission. Personal projects remain private.

### Permission for an action

Intersect project rights, workflow restrictions, the initiator's grant, the owner's offer, provider eligibility and adapter capabilities. Maya may allow branches, approve a pull request at launch and forbid merge. A new build or a different target needs its own check.

### Two identities at execution

Lee controls the AI route. GitHub and Jira actions require Maya's scoped authority. Record the actual principal if an app acts for her. Keep credentials on authorized machines. If delegated use cannot be verified, block that route and offer an eligible alternative. D03 and D04 remain open.

[Source: orders.md, lines 7-35](../architecture/orders.md#start-with-the-people-and-the-project) · [Source: workers.md, lines 61-102](../architecture/workers.md#three-people-with-two-subscriptions) · [Source: decisions.md, lines 23-38](../decisions.md#product-direction)

[Requirement groups](../requirements.md) NS-03, NS-18, NS-19  /  [Exercises](../architecture/validation.md) V28, V48

## 10 · Who gets the next slot

> First find a task the available computer can actually run. Among those tasks, respect priority and rotate between people.

![Who gets the next slot](figures/10.en.svg)

### One team pool

Lee gives the team 30 of 100 machine-hours. After Maya uses 12 and Jo uses 8, everyone shares the remaining 10. No member has a private slice. A newly admitted member cannot increase the pool. Access to another team's leftover resources needs the owner's permission.

### Priority and fairness

Filter by scope, capabilities, quality and spend limits. At the highest eligible priority, take the next member's oldest eligible step. Advance the cursor only on assignment. Urgent L1 preserves Jo's next normal turn. Manual priority wins over rules and authorized AI adjustments.

### Borrowing a spare slot

Idle lending is optional. Use extra slots only for tasks that can yield safely. When personal demand returns, stop admitting work to those slots, checkpoint and confirm release before reassigning. Keep the regular offer and queue age. Lending CPU time creates no model quota.

[Source: routing.md, lines 9-55](../architecture/routing.md#separate-the-resources) · [Source: routing.md, lines 115-145](../architecture/routing.md#select-and-explain) · [Source: workers.md, lines 38-59](../architecture/workers.md#what-the-owner-controls)

[Requirement groups](../requirements.md) NS-18, NS-19  /  [Exercises](../architecture/validation.md) V28, V47, V48

## 11 · A clean workspace for each task

> A teammate's computer starts from a fresh clone. The remote task branch is the recovery point for published work.

![A clean workspace for each task](figures/11.en.svg)

### Prepare and contain

Verify both members already have repository access. Resolve the selected branch, record its commit and clone into an isolated environment. Constrain processes, files, secrets, ports, devices and network. A folder alone cannot isolate build tools. Exclude an unqualified environment from delegated work.

### Save, verify and clean

Checkpoint after meaningful stages, periodically, before handoff and before an orderly stop. Push permitted changes and verify remote commits in each repository. Normal cancellation preserves branches. If the only copy is local or a grant expired, isolate it for recovery. Confirm cleanup separately.

### Merge and integration

Automatic is the default decision mode and squash the default method. Conditional and manual modes still require checks and authority. Keep intermediate commits on the task branch. A local Jira adapter compares the last synced version with both current versions before writing mapped fields.

[Source: workers.md, lines 94-131](../architecture/workers.md#a-delegated-run) · [Source: workflows.md, lines 105-179](../architecture/workflows.md#parallel-work-and-recovery) · [Source: orders.md, lines 92-102](../architecture/orders.md#github-and-jira-through-local-adapters)

[Requirement groups](../requirements.md) NS-07, NS-17, NS-18  /  [Exercises](../architecture/validation.md) V06, V19, V20, V21

## 12 · From chat to acceptance test

> A thread in NightShift is an engineering source. The service records what was said. Local AI identifies a possible decision. A person confirms it.

![From chat to acceptance test](figures/12.en.svg)

### Conversations and audiences

Team channels, project channels, direct messages and task threads each have an audience. Record author, time, revision, reply, attachments and context. Recheck permissions for search, notifications, summaries and linked sources. A link to a feature cannot expose a private message.

### The role of AI

Passive analysis is the proposed default for shared work. On-demand mode waits for a mention. Active mode can flag contradictions. With all machines off, communication continues. Show the last message saved and the last one reviewed. Resume from the confirmed position after checking access and budget.

### The origin of AC3

Lee asks whether hiding a store is enough. Jo asks about a direct link. Agent review T1 cites both messages and proposes an API denial test. Maya confirms it. A later edit flags the proposal for review. The thread, criterion and failing test share one analysis receipt.

[Source: collaboration.md, lines 7-62](../architecture/collaboration.md#team-communication-inside-nightshift) · [Source: storage.md, lines 24-30](../architecture/storage.md#conversation-history) · [Source: example.md, lines 25-39](../example.md#the-team-discusses-a-direct-link)

[Requirement groups](../requirements.md) NS-10, NS-11, NS-30  /  [Exercises](../architecture/validation.md) V49, V50

## 13 · Meetings and privacy

> The transcript can survive the recording. Consent, source availability and the processing deadline govern what each assistant may use.

![Meetings and privacy](figures/13.en.svg)

### Three input paths

Use an uploaded file, capture an authorized external call through the local app or join a built-in audio and video meeting with screen sharing. Show capture status, consent, available channels and missing audio. External call detection alone cannot start recording. Verify each OS and device combination.

### Live assistance

A proposed media relay carries the call. Eligible computers transcribe timestamped speech and correct speaker attribution. The service distributes permitted passages. A private assistant can flag ambiguity while another drafts a screen. Show capture, transcript and analysis progress separately.

### Deletion and client access

Delete every managed media copy immediately after the complete transcript is saved, or at the project's earlier deadline. Stop access and retry failed cleanup. Keep gaps visible. Share only authorized panels and passages. Approval belongs to the version presented, even if the link later opens a newer one.

[Source: collaboration.md, lines 64-127](../architecture/collaboration.md#three-ways-to-bring-a-conversation-into-nightshift) · [Source: storage.md, lines 32-55](../architecture/storage.md#delete-meeting-recordings-after-transcription)

[Requirement groups](../requirements.md) NS-10, NS-11  /  [Exercises](../architecture/validation.md) V04, V37, V38, V39, V40

## 14 · From an idea to evidence

> A project can start with an interview or years of existing code. Both paths need traceable answers and visible gaps.

![From an idea to evidence](figures/14.en.svg)

### Discovery before Git

Keep hypotheses, questions, dissent, deferred topics, research versions and costs under a Discovery ID. A local interviewer asks one question at a time. Resume with a different agent from authorized history. Promote selected findings into a project with their source and one expense reference.

### Adopting an existing product

Compare estimates for the current revision, a time range and full accessible history. The developer chooses depth. A local adapter reads selected Git and Jira material. X-Ray derives dependencies from code, contracts, builds and deployment evidence. A folder name alone proves no relationship.

### Three design artifacts

Prototype Studio explores alternatives. A Feature Preview records an intended change and approval, such as store-first navigation in P3. UI Studio exercises actual code with fixed data, role, language and viewport. Convert the agreed behavior and visual tolerance into repeatable checks.

[Source: collaboration.md, lines 30-36](../architecture/collaboration.md#discovery-before-git) · [Source: orders.md, lines 51-99](../architecture/orders.md#a-central-repository-with-multiple-codebases) · [Source: exploration.md, lines 5-44](../architecture/exploration.md#x-ray-prototypes-and-ui-verification)

[Requirement groups](../requirements.md) NS-04, NS-07, NS-09, NS-12, NS-13  /  [Exercises](../architecture/validation.md) V03, V05, V06, V34

## 15 · The operator's view

> A person returning to a running project needs the decision, its consequences and the evidence. The illustration shows a proposed Cockpit view.

![The operator's view](figures/15.en.svg)

### From portfolio to one step

Start with changes since the last visit, mentions, unresolved decisions and spend. Filter by project or activity and keep independent tabs. For a batch command, authorize each project separately and display results individually. Opening a tab preserves the run and its costs.

### Scoped intervention

R9 pauses the API change while test fixtures continue. A phone answer includes question ID and plan revision. Store the decision, author, evidence and impacted steps. Repeated input has one effect. Two incompatible answers require resolution before the branch resumes.

### Supervision and enforcement

A Supervisor observes a defined goal and may escalate within its grant. Charge its calls separately. Compliance instructions guide an agent, validation checks output, and enforcement needs a control point able to stop the action. A passive terminal observer cannot certify prevention.

[Source: product.md, lines 22-49](../product.md#start-the-day-with-the-decisions-only-you-can-make) · [Source: workflows.md, lines 83-103](../architecture/workflows.md#operate-from-cockpit) · [Source: example.md, lines 49-63](../example.md#the-plan-changes-overnight)

[Requirement groups](../requirements.md) NS-01, NS-02, NS-15, NS-16  /  [Exercises](../architecture/validation.md) V01, V08, V22

## 16 · Proof of delivery

> A build identifier connects the code that passed the checks to the version a customer can actually use. Verify both identity and behavior.

![Proof of delivery](figures/16.en.svg)

### Risk-based checks

Record role, fixture, environment, criterion revision and exact candidate. AC1 checks the owner's comparison. AC2 checks the manager's store. AC3 requests another store directly and expects denial with no data. Track failure, interruption, missing environment and untested scope separately.

### Review, merge and CI

A required independent reviewer must inspect the final revisions. Combine the actual merged commits and retest affected behavior. A local adapter tracks CI. Seven minutes in queue plus four executing miss a ten-minute target. Keep mandatory checks when optimizing elapsed time.

### Release and recovery

Bind approval to artifact, environment and baseline. On a lost response, inspect the target before retrying. A successful response serving the old build leaves the feature open. Verify recovery against subsequent writes. Hosting, support and customer invoices depend on the project agreement.

[Source: quality.md, lines 5-47](../architecture/quality.md#qa-continuous-integration-and-acceptance) · [Source: hosting.md, lines 9-39](../architecture/hosting.md#choose-the-target-separately-from-the-build-machine) · [Source: example.md, lines 86-94](../example.md#verify-release-and-revisit)

[Requirement groups](../requirements.md) NS-17, NS-20, NS-21, NS-30  /  [Exercises](../architecture/validation.md) V10, V11, V18, V19, V20, V21

## 17 · What one result costs

> A request has two valuations. One estimates the equivalent API purchase. The other attributes actual expense. Adding the two would double count.

![What one result costs](figures/17.en.svg)

### Measure once

Keep a receipt ID, real model, route, owner, beneficiary, attempt, tariff snapshot and raw counters. Separate input, cached reads, writes and output. Avoid counting included reasoning twice. Deduplicate repeated delivery. Count genuine retries, failures and supervision. Missing evidence stays unknown.

### Worked example in USD

In R9, calls C1 through C4 total 105,500 tokens. Lee supplies 0.120 equivalent times 0.4 and Jo supplies 0.030 times 0.5. Allocated expense is 0.048 + 0.015 = 0.063. The separate chat analysis T1 adds 2,250 tokens, 0.006 equivalent and 0.003 expense.

### Reconcile from either end

Start with a feature or a machine and time interval. Both routes lead to the same receipt. T1 and R9 together make five requests and 107,750 tokens. Show 0.156 equivalent alongside 0.066 expense. These illustrative rates cover just these activities. Labor and infrastructure have separate entries.

[Source: pricing.md, lines 7-90](../architecture/pricing.md#what-one-number-means) · [Source: example.md, lines 25-39](../example.md#the-team-discusses-a-direct-link) · [Source: example.md, lines 72-84](../example.md#follow-the-cost-back-to-the-calls)

[Requirement groups](../requirements.md) NS-19, NS-22, NS-23  /  [Exercises](../architecture/validation.md) V12, V13, V14, V49

## 18 · Quotas, holds and expenses

> Sharing a subscription changes who can use the remaining quota. The monthly expense depends on measured use and the available evidence.

![Quotas, holds and expenses](figures/18.en.svg)

### One account, multiple machines

Track one pool per account and reset window. Retail has 200 units of 1,000. With 140 consumed and 40 held, 20 remain across all machines. Protect personal and team reserves. Lend forecast surplus only with consent, including before reset. Uncertain balances cannot support a hard guarantee.

### Reserve before starting

Lock the account window, machine and budget in a stable order. Reserve a defensible upper bound. Against USD 0.050, only one of two USD 0.040 requests can start. Convert a hold to actual usage once. Reconcile an uncertain outcome before releasing the disputed balance.

### Allocate at period close

For a USD 100 invoice with 10 outside the platform, equivalents of 30 and 20 split the remaining 90 into 54 and 36. Exact provider evidence supersedes an estimate. Preserve prior allocations and unknown amounts. Full cost adds labor by participation, equipment, hosting and other recorded expenses.

[Source: routing.md, lines 53-113](../architecture/routing.md#account-limits-across-machines) · [Source: economics.md, lines 7-95](../architecture/economics.md#allocate-a-shared-expense-once) · [Source: pricing.md, lines 78-90](../architecture/pricing.md#budget-during-execution)

[Requirement groups](../requirements.md) NS-19, NS-23, NS-24  /  [Exercises](../architecture/validation.md) V13, V14, V23, V24, V25

## 19 · Testing a better workflow

> NightShift selects an experiment using risk, evidence, cost and expected savings. Running the test and adopting its result require separate authority.

![Testing a better workflow](figures/19.en.svg)

### Choose a method

Compare similar work against cost, time and quality limits. Replays need historical inputs and isolated effects. Live trials need bounded exposure and a reversal plan. Combine the two when only real tasks reveal reviewer effort and immediate exposure is too risky. Stop if replay fails.

### Check the economics again

For 120 future results at USD 4 saved each, gross savings are 480. Replay costs 60 and trial 120. Forecast net is 300. The smallest of three remaining allowances is 192. If gross falls to 400, a 40% limit leaves 100 after replay. The trial must pause with a 20 shortfall.

### Adopt and observe

Approving a revision grants no standing permission. An approved rule may target eligible new runs. Recheck permissions, monitor defects and revert the default on breach. In the separate successful case the observed estimate is 80 × 3.50 − 170 = USD 110 over 90 days.

[Source: improvement.md, lines 28-105](../architecture/improvement.md#set-priorities-and-tolerances) · [Source: improvement.md, lines 128-189](../architecture/improvement.md#two-independent-approvals) · [Source: decisions.md, lines 40-49](../decisions.md#product-direction)

[Requirement groups](../requirements.md) NS-25  /  [Exercises](../architecture/validation.md) V15, V41, V42, V43, V44

## 20 · Libraries of engineering work

> A permission rule, a test, a prompt or a design decision can be reused independently of the code that first implemented it.

![Libraries of engineering work](figures/20.en.svg)

### Find a candidate

Offer sharing when a second project is added. Enabling it creates a personal library project. A scheduled local agent or an explicit request identifies reusable work. Show the proposed material, excluded context, authors, permissions, dependencies, audience and cost. Require publication approval.

### Resolve a version

The example bundle retail@5 references report@4 and checks@3. Both require access@2. Resolve by origin, version and digest. Detect cycles, missing rights and incompatible parts. Keep a fork's lineage. Compare copying, adapting, using a package or service, and building anew on the same acceptance criteria.

### Exclusive projects

Import permitted versions and receive advisories. Block publication, automatic feedback and private evidence leaving the project. Previously published versions remain available under their original terms. Library sales and buyer entitlements are deferred. No payment service belongs in this release.

[Source: reuse.md, lines 7-107](../architecture/reuse.md#connect-libraries) · [Source: market.md, lines 5-48](../architecture/market.md#shared-library-sales-deferred) · [Source: decisions.md, lines 48-52](../decisions.md#product-direction)

[Requirement groups](../requirements.md) NS-26, NS-27, NS-28, NS-29  /  [Exercises](../architecture/validation.md) V16, V17, V29, V30, V31, V32, V33

## 21 · Recovery after a disconnect

> A disconnected machine may still be running. Decide separately whether to accept its result, record its cost or repeat an external action.

![Recovery after a disconnect](figures/21.en.svg)

### Failure sequence

An adapter pushes commit K and loses the acknowledgment. The service marks the operation unknown and blocks conflicting writers. A permitted adapter inspects the remote branch by operation key and expected revision. If K is present, record success. If evidence conflicts, require reconciliation.

### An old computer returns

Before replacement, establish that the previous writer cannot continue. Recheck grants and publish a new lease generation. Resume from a verified checkpoint. The previous attempt cannot advance the plan. A late verified receipt still counts. Pending cleanup stays visible until confirmed.

### Restoring a service

Proposed drill. Restore a snapshot with external writes disabled. Reapply revocations, recording deadlines and deletions. Compare the queue, pending writes, discussion sequence and ledger against durable references. Reopen dispatch only after reconciliation. Measure missing data and time to recovery.

[Source: storage.md, lines 74-102](../architecture/storage.md#a-possible-durable-service-model) · [Source: workers.md, lines 110-131](../architecture/workers.md#workspace-cleanup) · [Source: hosting.md, lines 23-34](../architecture/hosting.md#a-provider-accepted-the-change-but-its-reply-was-lost)

[Requirement groups](../requirements.md) NS-08, NS-17, NS-21  /  [Exercises](../architecture/validation.md) V09, V11, V19, V26, V27

## 22 · Operating the platform

> Operations proposal. Protect the shared service from noisy projects and recover from faults without moving AI execution to the server.

![Operating the platform](figures/22.en.svg)

### Isolation and access

Scope reads, events, caches and file links to the installation, audience and project or private owner. Recheck access before replay. Use short-lived machine grants and revocable sessions. Exclude credentials, message bodies and raw meeting media from diagnostic logs. Test denial across two unrelated projects.

### Scaling policy

Scale stateless API processes with connection count. Partition background work by queue and account contention. Keep authoritative reservations on the primary store. Serve reports from versioned projections with a freshness marker. A lagging projection must never approve spending.

### Operational signals

Correlate command, run, attempt and receipt. Alert on oldest dispatchable step, delayed events, duplicate starts, missing counters, failed deletions and cleanup backlog. Separate waiting for an offline owner from scheduler delay. Set alert thresholds and recovery objectives after load and restore tests.

[Source: engine.md, lines 27-46](../architecture/engine.md#self-hosting-nightshift) · [Source: storage.md, lines 80-102](../architecture/storage.md#failure-and-recovery-examples) · [Source: decisions.md, lines 63-73](../decisions.md#engineering-decisions)

[Requirement groups](../requirements.md) NS-08, NS-21, NS-22, NS-24  /  [Exercises](../architecture/validation.md) V09, V11, V45, V46

## 23 · Design review and open risks

> The documents establish the product direction. They contain no runtime evidence for third-party account use, isolation or recovery performance.

![Design review and open risks](figures/23.en.svg)

### High confidence in scope

The former factory model conflicts with the current decisions. A factory is now one possible team. Project invoicing and hosting are optional. The catalog keeps commercial library cases for later. The shared site and self-hosting are free. A phone can still run online steps when all executors are off.

### Low confidence until tested

D03, D04 and D09 carry the highest release risk. For each adapter, prove delegated identity, permitted provider use and workspace isolation on a disposable repository. Test revocation with the initiator offline. Until verified, exclude that route from delegated jobs and show why.

### Medium confidence in the proposal

A shared database should simplify reservations. Test concurrent claims and lost acknowledgments under D08. D10 and D11 need measured checkpoint and restore targets. D12 needs the OS and adapter matrix. D13 requires evidence thresholds. D15–D18 cover library detail, deferred sales and release depth.

[Source: decisions.md, lines 54-92](../decisions.md#product-direction) · [Source: coverage.md, lines 90-104](../coverage.md#where-the-earlier-design-conflicts) · [Source: validation.md, lines 133-137](../architecture/validation.md#what-would-justify-implementation-claims)

[Requirement groups](../requirements.md) NS-03, NS-06, NS-18, NS-25  /  [Exercises](../architecture/validation.md) V28, V35, V41

## 24 · The first complete release

> A proposed implementation sequence for F17. Acceptance starts with the user's observation and follows the evidence back to the original words.

![The first complete release](figures/24.en.svg)

### First build a small working path

Create a project and its repositories. Record a decision and submit a command with all executors offline. Connect one app, run a qualified adapter and verify the remote checkpoint and receipt. Repeat on the free shared site and an independent installation.

### Then exercise the difficult boundaries

Reproduce the three-member case. Require scoped delegation and cleanup. Add chat T1, Discovery D8 and Preview P3. Fail AC3 in P1, approve P2, verify independent review and test the merged build. Include a disconnect, a duplicate command, a withdrawn grant and an exhausted budget.

### Evidence of completion

Verify the intended version at the target and rerun all three role checks. Follow the result back to the messages, source decision and two repositories. Reconcile cost including failure. Repeat required OS, meeting and custom adapter exercises. These are acceptance criteria. No execution results are claimed.

[Source: first-release.md, lines 5-72](../first-release.md#the-first-nightshift-release) · [Source: validation.md, lines 5-29](../architecture/validation.md#how-to-test-the-design) · [Source: example.md, lines 86-102](../example.md#verify-release-and-revisit)

[Requirement groups](../requirements.md) NS-01, NS-20, NS-21, NS-30  /  [Exercises](../architecture/validation.md) V01, V10, V11, V18, V22, V49

## 25 · State transitions

> Proposed state machine for a local step. Separate the status of the step from its attempts, the expense and any external side effect.

![State transitions](figures/25.en.svg)

### Readiness and waiting

A dependency keeps a step pending. When all required inputs are available the step is ready. A ready step that needs a machine joins the queue. A missing approval blocks assignment. Store a reason, the event that can resolve it, and the original queue time. A blocked branch need not suspend siblings.

### A new attempt

Assignment creates an attempt and a lease generation. A local acknowledgment with the same invocation ID marks it started. Silence after dispatch leaves the outcome unknown. Inspect the journal and external operations before releasing reservations or scheduling another attempt.

### Acceptance condition

Advance the plan only if the result matches the current generation, input versions, approval scope and required evidence. A failed check stays attached to its attempt. A replacement gets a new ID. Cancellation preserves published work unless an authorized discard is requested.

[Source: engine.md, lines 72-100](../architecture/engine.md#starting-a-run-without-a-computer) · [Source: workflows.md, lines 105-139](../architecture/workflows.md#parallel-work-and-recovery) · [Source: storage.md, lines 80-94](../architecture/storage.md#failure-and-recovery-examples)

[Requirement groups](../requirements.md) NS-05, NS-08, NS-14, NS-15, NS-17  /  [Exercises](../architecture/validation.md) V07, V09, V26, V27

## 26 · Message contracts

> Proposed version 1. Command C7, invocation I8 and event E19 connect a user action to execution and usage even when messages arrive more than once.

![Message contracts](figures/26.en.svg)

### Command and dispatch

The service stores command C7 with an authenticated actor, project, payload digest and expected feature revision. An accepted C7 maps to R9. After scheduling, a dispatch names R9, P2, step API, attempt A2, generation 4, invocation I8, expiry and input references. Never send a provider credential.

### A gap in delivery

An event envelope carries schema version, stream ID, sequence, event ID, cause and timestamp. If sequence 18 arrives before 17, request replay after 16. Keep 18 pending and show incomplete progress. Persist the event and new cursor together. An incompatible schema blocks application with a diagnostic.

### A duplicate versus a retry

A duplicate event E19 with the same contents has no second effect. If the contents differ, isolate the conflict for reconciliation. A real provider retry has its own request ID and receipt even within I8. Recover a missing session from the journal or show a gap when the runtime cannot resume.

[Source: engine.md, lines 79-100](../architecture/engine.md#proposed-record-and-dispatch-protocol) · [Source: agent-adapters.md, lines 53-82](../architecture/agent-adapters.md#one-conversation-several-interfaces) · [Source: pricing.md, lines 30-47](../architecture/pricing.md#the-smallest-reliable-record)

[Requirement groups](../requirements.md) NS-05, NS-06, NS-08, NS-22  /  [Exercises](../architecture/validation.md) V09, V12, V35

## 27 · Competing reservations

> Proposed transaction. Two schedulers find available slots at the same instant. They must not spend a shared balance twice.

![Competing reservations](figures/27.en.svg)

### 1. Read under lock

Begin a short transaction. Lock the team priority cursor and the chosen step. Then lock the relevant account windows, budget rows and machine slots in stable key order. Recheck the revision, grant expiry and remaining balances. No network call belongs inside this transaction.

### 2. Commit or leave no trace of a hold

With 0.050 available and requests A and B each needing 0.040, A commits its attempt, generation, hold, queue turn and outgoing command. B then sees 0.010 and rolls back. Its step remains eligible for future review. No partial lock on its quota or slot survives.

### 3. Settle and retry

If A actually spends 0.025 and all calls are settled, convert that amount to usage and release 0.015. Available funds become 0.025. B still waits. Recheck on budget change. A lost completion leaves an unresolved hold until the outcome can be established.

[Source: engine.md, lines 79-100](../architecture/engine.md#proposed-record-and-dispatch-protocol) · [Source: routing.md, lines 41-74](../architecture/routing.md#default-team-queue) · [Source: pricing.md, lines 78-90](../architecture/pricing.md#budget-during-execution)

[Requirement groups](../requirements.md) NS-18, NS-19, NS-23  /  [Exercises](../architecture/validation.md) V09, V13, V14

## 28 · Data on a teammate's machine

> Proposed trust boundary. Resource consent and permission to disclose each source are separate decisions. Some tasks must stay on a private host.

![Data on a teammate's machine](figures/28.en.svg)

### What travels to the executor

Send a scoped task manifest with source IDs and revisions. Resolve only the permitted fragments at execution time. A guest checkout goes from GitHub to the isolated workspace. Keep general service logs free of code, prompts and message bodies. Restrict the model endpoint and any secondary tools.

### What the owner can observe

Show occupied slots, durations and authorized usage on the host dashboard. A machine owner receives no automatic right to read another person's transcript. A host administrator may still control the operating system. If that risk violates project policy, require an approved dedicated or personal machine.

### What returns and what disappears

Return permitted evidence, commit IDs and metering events. Recheck the audience before delivering summaries. On withdrawal, stop new privileged actions and reconcile effects. Remove task files, temporary grants and caches. Track media deletion independently until all managed copies are gone.

[Source: workers.md, lines 94-131](../architecture/workers.md#a-delegated-run) · [Source: collaboration.md, lines 38-62](../architecture/collaboration.md#channels-and-assistants) · [Source: storage.md, lines 24-55](../architecture/storage.md#conversation-history)

[Requirement groups](../requirements.md) NS-03, NS-10, NS-18  /  [Exercises](../architecture/validation.md) V28, V39, V49, V50

## How to verify coverage

Each NS number refers to the whole group in the requirements catalog. Use the source map for individual acceptance criteria. Exercises V31 to V33 and group NS-29 are deferred. The diagrams illustrate the design. No live integration results are implied.

[NS](../requirements.md) · [V](../architecture/validation.md) · [D](../decisions.md) · [Source map](../coverage.md)

To rebuild the diagrams and PDFs, run [render.py](render.py) from the repository root with `python3 docs/atlas/render.py`. Use Python 3, ReportLab and Arial or Liberation Sans with Cyrillic glyphs.
