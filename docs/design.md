# NightShift architecture

[Overview](../README.md) · [Product guide](product.md) · [Requirements](requirements.md) · [Decisions](decisions.md) · [Validation](architecture/validation.md) · [Illustrated architecture](atlas/architecture.en.md) · [Архитектура на русском](atlas/architecture.ru.md)

The product has three places to do work. **The browser** is where people direct it. **The online service** decides what the rules permit and what should run next. **A connected computer** runs the agents and tools that read, reason about and change a project. One person can own several computers. Several people can contribute different resources to one project.

The diagram applies to [both free options](architecture/engine.md#two-free-ways-to-use-nightshift). Anyone can register on the shared NightShift website. A developer or team can also self-host an independent installation. [Each computer pairs with one NightShift server](architecture/workers.md#one-nightshift-server-per-computer). The operator of the selected site maintains its service and data. Machine owners retain control of local tools, accounts and capacity.

This is a target architecture. Component boundaries and user controls describe the intended behavior. Protocols, schema examples, storage technology, thresholds and rollout procedures are proposals. No adapter, provider permission or performance claim has been validated by this repository.

For the [first release](first-release.md), follow one feature across these boundaries. Link its original decision to each plan, execution attempt, test, build and release observation. Preserve project membership, authority, resource ownership and usage at each handoff so the same history explains both solo and team work.

## One system, two independently controlled computers

```mermaid
flowchart TB
    B["Browser on a phone or computer"]
    S["Online service<br/>Workflow rules, access, queue and accounting"]
    D[("Workflow history, decisions, queue and statistics")]
    L["Owner's local app<br/>Tray or headless"]
    R["Colleague's local app<br/>Isolated workspace"]
    T["Local agents, MCP and project tools"]
    M["Local or permitted remote models"]
    G["Git, GitHub, Jira and external CI"]
    B <--> S
    S --- D
    S <--> L
    S <--> R
    L --> T
    R --> T
    T --> M
    T --> G
```

The lower boxes represent capabilities available separately on each eligible machine. The machines do not share a filesystem, process or credential store. External providers may execute inference, builds or deployments in their own environments. The initiating adapter runs locally.

A [headless server](architecture/workers.md#desktop-and-headless-operation) occupies the same place in this diagram as a workstation. On macOS, Windows and Linux, it runs the local app under its owner's control. A phone can direct it through the service without a graphical login on the server.

**When all eligible computers are off**, a manual or scheduled workflow can start. The service advances each branch as far as its online data and business rules allow. Steps that need AI or local tools queue for automatic dispatch when a suitable computer becomes available. The service never calls a model itself. [Availability by data source](architecture/storage.md#different-kinds-of-state)

| Request | Online service | Connected computer |
| --- | --- | --- |
| Inspect [workflow history](architecture/storage.md#online-workflow-history) | Show all authorized runs, plan versions, questions, answers and decisions, including superseded versions | Needed only to fetch referenced repository content |
| [Answer a question from a phone](architecture/storage.md#from-a-phone-answer-to-git) | Save the answer, record the decision and queue any required Git update | Sync accepted engineering decisions to Git and report the verified revision |
| Open a project file | Check the viewer, select an eligible app, relay the permitted result | Read the requested working copy or Git revision |
| Identify a contradiction | Supply authorized references and a prompt template, track budget | Load the sources, run a local agent, return a proposal with evidence |
| Enter a workflow status | Evaluate rules, required evidence and current approvals | Execute any resulting scripts, model calls or project actions |
| Ask for a detailed cost report | Aggregate available measurements, allocations, reservations and gaps | Supply new usage receipts or perform requested AI analysis |
| Change an external system | Validate the proposed operation, record command and outcome | Use scoped authorization to act and inspect the observed result |
| Publish a library version | Check audience, rights, approvals and traceability | Inspect, prepare, validate and write authorized source materials |

## Four independent questions for every run

1. **Who asked, and for whom?** Record the initiating person or scheduled authority, any later operator, and the personal, team or project beneficiary.
2. **Who provided the resource?** Resolve the specific machine, environment, owner, runtime, model, account pool and available limits. An owner can withdraw permission.
3. **What can this attempt do?** Intersect project rights, source permissions, owner restrictions, provider eligibility, delegation, workflow policy, isolation and budget. Recheck at the point of action.
4. **What counts as success?** Identify the requirement revision, expected outcome, evidence, decision maker and target if relevant. Retain failures, unknowns and cost regardless of acceptance.

## Records that connect the system

| Relationship | What remains true across changes |
| --- | --- |
| Discovery → sources → decisions → requirements | An interpretation, a confirmed decision and a later revision remain distinguishable. A project can start later. |
| Team discussion → source revision → AI finding → decision → work item | The service logs messages and queues permitted analysis. Local agents cite the source. A link preserves the original audience and counts usage once. |
| Project ↔ people, teams and repositories | No requirement for one team, one repository, one client or an administrator. |
| Work item → lifecycle → runs | The lifecycle may remain in one status across several execution workflows. |
| Template → plan versions → steps → attempts | Revisions preserve earlier choices, invalidated results and consumption. |
| Attempt ↔ session → requests and tool actions | An attempt can involve many calls. A session can begin outside a feature. Count each measured event once. |
| Candidate → checks → approvals → delivery | Evidence binds to the chosen artifact, environment, criterion and revision. |
| Component → solution version → library packages → consumers | Publishing needs separate authorization. Retain the provenance of every selected part. |
| Observations → proposal → authorized change → measured follow-up | A proposed plan, an adopted default and a production release have separate authority. |

## Read by engineering question

| Area | Detailed design |
| --- | --- |
| Who owns a project and where do its durable records live? | [People, templates, Git and Jira](architecture/orders.md) |
| How much history should we analyze and what will it cost? | [Connecting an existing project](architecture/orders.md#connect-an-existing-project) |
| How can a team trace a test or decision back to its conversation? | [Team channels, conversation logs and AI analysis](architecture/collaboration.md#team-communication-inside-nightshift) |
| How do discovery and conversations produce a client decision? | [Interviews, meetings, assistants and portal](architecture/collaboration.md) |
| What can we prove about the application and its screens? | [X-Ray, Prototype Studio, Preview and UI Studio](architecture/exploration.md) |
| How do we handle repeated commands from a phone? | [Service, leases and reconciliation](architecture/engine.md) |
| What remains accessible after a disconnect? | [Storage and recovery](architecture/storage.md) |
| What can the owner safely offer to a colleague? | [Desktop, headless, delegation and isolation](architecture/workers.md) |
| Which agent runs and how can a person reattach? | [Adapters, sessions, telemetry and MCP](architecture/agent-adapters.md) |
| How can a developer connect an agent independently? | [Writing and testing an adapter](architecture/agent-adapters.md#create-and-connect-an-adapter) |
| Who gets the next slot? | [Queue, subscriptions and routing](architecture/routing.md) |
| Can an operator or Supervisor change a running plan? | [Workflow, Compliance and intervention](architecture/workflows.md) |
| What demonstrates correctness? | [QA and CI](architecture/quality.md) |
| Who can deliver or recover an application? | [Project-specific hosting, release and handoff](architecture/hosting.md) |
| Can another person reproduce the numbers? | [Usage and rate calculations](architecture/pricing.md) |
| Is development becoming less expensive? | [Human attention, full cost and platform economics](architecture/economics.md) |
| How can evidence improve future work? | [Analysis, proposals, automation and reversal](architecture/improvement.md) |
| What can move from one project to another? | [Libraries, extraction, transfer and feedback](architecture/reuse.md) |
| How can several authors contribute to one solution? | [Packages, dependencies and contributors](architecture/reuse.md#one-result-several-contributors) |
| How should these claims be tested? | [Validation scenarios](architecture/validation.md) |

The [coverage map](coverage.md) traces the product brief to the specifications and records how the earlier factory design changed.
