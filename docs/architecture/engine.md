# The online service and execution authority

[Architecture](../design.md) · [State and recovery](storage.md) · [Computers](workers.md) · [Workflows](workflows.md) · [Budget](pricing.md)

The service runs business logic. It verifies rights, evaluates transitions, fills prompt templates with permitted values, schedules work, records decisions and calculates statistics. A step that needs judgment becomes a request to a local agent. A step that needs a repository, AI provider, Jira, CI control or deployment uses a connected computer's adapter. The browser issues authorized commands and displays the resulting state.

## Two free ways to use NightShift

The [first release](../first-release.md#choose-a-free-service) targets both options. Neither requires payment to NightShift. A paid offering is outside the current plan.

| Choice | How to join | Who runs the website, coordination service and backups |
| --- | --- | --- |
| Shared NightShift website | Anyone can register and create a project from a browser. Joining a team follows its [admission rule](orders.md#admitting-a-team-member). | NightShift operates the shared service. Participants need no server of their own. |
| [Self-hosting](#self-hosting-nightshift) | Open the independent installation at the operator's address and sign in there. | A developer or team operates the open-source distribution on infrastructure they control. |

Each service can coordinate many computers. [Each computer pairs with one NightShift server](workers.md#one-nightshift-server-per-computer) across both app modes. Registration alone grants no access to another person's projects or computers. A participant can direct work from a phone using a teammate's eligible offer. The service supplies no AI capacity. The same project permissions, queue rules, owner limits and [usage accounting](economics.md) apply on both sites.

[Project migration between the shared website and a self-hosted installation](../first-release.md#project-migration) is outside the first release.

**Proposed isolation between installations.** Keep accounts, grants, workflow history and queues scoped to the selected installation. An identical email or Git repository on another site gives no automatic access.

### Availability on either site

- **Service reachable, all executors off.** The browser shows saved history. The service accepts decisions, starts scheduled or manual workflows and runs available business rules. It queues each step requiring AI or a local tool. When an eligible computer connects, the service rechecks access, budget and queue order and dispatches automatically.
- **Service unreachable.** The browser cannot confirm a new command or display fresh service data. Mark unconfirmed commands and [reconcile them on recovery](storage.md#failure-and-recovery-examples) before retrying. An executor must respect the limits of its existing authority and remain paired to its server. An outage cannot redirect work or capacity to a different installation.

## Self-hosting NightShift

The operator provides a reachable address, persistent storage for [workflow history and statistics](storage.md#different-kinds-of-state), and a way to back up and restore the installation. Setup and operation require no account on the shared website or connection to its service. The operator chooses how participants reach the site from their browsers and can track [operating expenses](economics.md#the-cost-of-running-nightshift).

For example, a team can keep the service on a small server and run agents on workstations. If a solo developer runs both roles on one computer, shutting it down also takes the website offline. Hosting the team's [delivered application](hosting.md) is a separate project decision.

## Proposed implementation boundary

The service must preserve the [complete workflow history](storage.md#online-workflow-history) and pending actions across restarts. How to store these records, deliver commands and back up each data class remains an [engineering decision](../decisions.md#engineering-decisions).

| Responsibility | Decisions and records |
| --- | --- |
| Access | People, teams, invitations, admission rules and votes, active memberships, [delegation rules for each project, workflow and action](workers.md#delegation-by-project-workflow-and-action), grants, revocations and audience checks |
| Workflow | All runs, rule versions, plan revisions, step and attempt history, questions, answers, decisions, conflicts and Git synchronization status |
| Dispatch | Available machines, owner offers, queue, attempt authority, resource reservations and replacement policy |
| Accounting | Usage observations, cost snapshots, holds, adjustments and allocation history |
| Coordination | [Conversation history](storage.md#conversation-history), threads, audience checks, session references, per-assistant analysis progress, event subscriptions, authorized material versions and notification delivery |
| Evidence | References to checkpoints, observed checks, releases and proposed sharing or improvement decisions |

A modular service with a transactional store, durable outbound message log and background reconciliation is one candidate. Keep large published materials in authorized storage. The service may evaluate a narrow versioned representation of a Git workflow supplied by a trusted local adapter. Updating that source file remains a local operation.

## One command from a phone

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Service
    participant L as Local app
    participant A as Agent or tool
    B->>S: Run feature F17
    S->>S: Check and reserve
    S-->>L: Assign attempt
    L->>L: Recheck locally
    L->>A: Start by ID
    A-->>L: Ask and report
    L-->>S: Send events
    S-->>B: Show decision
    B->>S: Send answer
    S-->>L: Resume if allowed
    L-->>S: Return evidence and usage
    S->>S: Reconcile and advance
```

The diagram shows a computer available at dispatch. A live document read uses a local app without starting a model. Asking an agent to find contradictions requires a measured AI step.

## Starting a run without a computer

1. Accept an authorized launch from the browser or a schedule and return a run ID. Evaluate rules, prepare available inputs and perform calculations using online data. A workflow made entirely of service steps can finish here.
2. When a ready step needs an agent or local tool and no eligible computer is available, persist the step in the queue. Show the reason and time waiting. If planning itself requires AI, the planning step waits. Dependent steps remain pending while independent branches continue.
3. Closing the browser leaves the run in place. Record queue time separately. Waiting for a machine creates no local attempt, model request, token usage or occupied machine slot.
4. When capacity becomes available, apply the [queue policy](routing.md). Recheck the current revision, authorization, owner offer, machine and model constraints, quota and budget. Dispatch automatically under the original launch authority if still valid. An expired grant, cancellation or required approval prevents dispatch. Keep completed work and resume from the waiting step.

## Proposed record and dispatch protocol

Give each command a unique ID, actor, scope, expected revision, action, reason, correlation ID and references to permitted inputs. Associate events with an event ID, entity, sequence, cause, time and revision. Check current access on delivery and replay. Carry secrets through the authorized local credential mechanism, never as event content.

1. Compare the expected feature, plan and step revisions. Resolve the responsible principal, data policy, current scope, offer, eligible route, checks and funding. A dependency becoming ready carries no additional authority.
2. In one transaction claim a ready step, create an attempt, assign a time-limited lease with an increasing generation, reserve machine, quota and monetary bounds and append an outbound command. If a constraint fails, leave no partial reservation.
3. The local app validates the lease, device restrictions, grants and inputs. Persist the invocation ID before starting work. For a repeated command, return the existing handle or reconcile the unknown state. If the local check declines, record the reason and release unused capacity.
4. During execution, renew authority, send ordered measurements and report checkpoints. An operator instruction must identify the current question or graph revision. [Save the answer online](storage.md#from-a-phone-answer-to-git) even if the executor has disconnected. Duplicate answers have one effect. Conflicting instructions block the affected branch for resolution.
5. At completion, validate output identity, required checks and authority. Accept only the current generation's eligible result. Independently ingest valid late receipts. Reconcile unused holds and schedule newly eligible work. The service may retain an evidence reference without retaining the underlying file.

## State changes stay separate

| Object | Ordinary path | Exception requiring attention |
| --- | --- | --- |
| Service step | Pending → ready → running → accepted | Missing input, policy block, failed or cancelled |
| Local step | Pending → ready → queued → assigned → running → accepted | Policy block, failed, superseded or cancelled |
| Attempt | Reserved → started → reporting → finished | Unacknowledged start, lost authority or unknown outcome |
| Expense | Reserved → partly posted → reconciled | Missing counters, conflicting receipt or correction |
| External operation | Prepared → requested → observed → verified | Result unknown, conflicting target or recovery required |
| Work item | As defined by its lifecycle | Missing approval, stale evidence or denied transition |

Completing an attempt alone does not authorize a feature transition. A feature may pass QA while some usage remains unresolved. Report both states. On service restart restore the queue, check leases and replay unsent events. Reconcile external effects before repeating an operation. A lease check protects the service's acceptance of a result. A separate target-side check or reconciliation is needed to prevent competing writes outside the service.
