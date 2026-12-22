# NightShift Engine and durable state

[Architecture](../design.md) · [Workers](workers.md) · [Workflow](workflows.md) · [Ledger](pricing.md)

The central Engine is the authority for orders, permissions, budgets, accepted results and releases. Its ordinary scheduling and accounting logic runs without a model. An existing agent can take the role of planner, reviewer or analyst by receiving a bounded task. Its output is a proposal until validated by the Engine.

## Proposed first deployment

Use one modular server with an API, a scheduler and background reconcilers. A transactional database such as PostgreSQL can hold state, the ready queue, reservations and a durable event outbox. Store large immutable artifacts in separate durable storage indexed by digest. A Git revision identifies source, while the release manifest identifies the exact build and configuration. Keep secret material in a separate credential store.

| Module | Owns | Other modules ask it to |
| --- | --- | --- |
| Projects and orders | Membership, scope, participation, budgets authorized by the customer | Resolve the applicable agreement and baseline |
| Workflow | Templates, plan revisions, step dependencies, policy evaluations | Validate proposals and expose runnable steps |
| Dispatch | Worker inventory, capacity, leases, attempts and route decisions | Claim work, renew authority, record a result |
| Accounting | Rate snapshots, holds, measured usage, postings and corrections | Reserve, settle, reconcile and export |
| Evidence and releases | Candidate manifests, checks, approval records and active release history | Decide release eligibility and verify handoff |
| Hosting | Target bindings, external operations and recovery procedures | Reconcile and change a target |
| Learning and reuse | Qualified components, usage graph, evaluations and proposals | Search, compare and submit scoped changes |

A module changes its own records through validated commands. A background event can request work but carries no implicit right to spend, deploy or share another project's code. The Engine can grow into separate services later if queue delay, failure isolation or load measurements justify that complexity.

## Records and invariants

| Relationship | Invariant to enforce |
| --- | --- |
| Project → orders → scope revisions | One authorized scope revision per dispatched plan. Preserve earlier agreements. |
| Template version → plan revision → tasks | One pinned graph per revision. A repair can supersede tasks without erasing their lineage. |
| Task → attempts → calls | A new execution gets a new attempt ID. Each provider call has one billable identity. |
| Attempt → lease and holds | Only the current lease generation can submit an accepted result. Expiry leaves unresolved charges intact. |
| Candidate → checks → release decision | Evidence references the exact inputs. Authority cannot transfer to another artifact, target or configuration. |
| Release → deployment operations → live observations | Record requested and observed state separately. Only one promotion can mutate a project target at a time. |
| Release → component versions | Preserve source-copy ancestry, package pins and service/API versions for reverse lookup. |

Store project scope on each customer-facing record and artifact access grant. Internal jobs carry an explicit factory payer and only the eligible inputs. An event envelope contains an event ID, aggregate ID and revision, actor, timestamp, scope, correlation ID, cause and reference to its payload. Consumers deduplicate by event ID and reject stale writes by revision.

## A dispatch transaction

```mermaid
sequenceDiagram
    participant E as Engine
    participant D as State database
    participant W as Worker
    participant A as Agent adapter
    E->>D: Lock ready step, budget and capacity
    E->>D: Commit attempt, holds, lease and outbox
    W->>E: Request authorized work
    E-->>W: Attempt ID, generation, references and limits
    W->>A: Run in isolated workspace
    A-->>W: Outputs and usage checkpoints
    W->>E: Report evidence and usage IDs
    E->>D: Deduplicate usage and verify lease
    E->>D: Settle known spend and accept eligible output
    E->>D: Queue newly eligible work
```

Recheck dependency state, role separation, effective policy, resource capacity and spend before committing the claim. If any check fails, commit none of the reservations. Persist a stable dispatch command ID. A worker receiving a repeated command returns the original execution handle or requests reconciliation.

A worker uploads artifacts to an attempt-scoped staging area. The Engine checks their digests and records accepted references transactionally. A crash before acceptance may leave unlinked blobs. Retain them until the investigation window closes. A late worker can still supply valid usage evidence after losing authority to advance a plan.

## State transitions

| Entity | Normal path | Exceptions |
| --- | --- | --- |
| Order | Discovery → agreed → running → verifying → delivered → closed | Awaiting decision, budget pause, recovery, cancellation or reconciliation |
| Task | Pending → ready → leased → running → accepted | Blocked, failed, superseded or cancelled |
| Attempt | Reserved → dispatched → reporting → terminal | Lost worker, cancelled execution or outcome unknown |
| Money | Held → partially or fully posted → remainder released | Unresolved hold, dispute or linked correction |
| Target operation | Prepared → requested → observed → verified | Unknown, failed or compensated by a new operation |

An order can be technically delivered while its final usage is under reconciliation. Close it only after live and export evidence, customer-facing handoff and settlement or documented dispute disposition. Store execution, financial and service recovery status independently.

## Failure and restart

- **Server crash.** Resume from durable records, replay unsent outbox events and reconcile active leases, session usage and external operations before new dispatch. Stop accepting new work if authority cannot be established.
- **Lease expires.** Fence off the old generation. Find out whether a model session or deployment is still running. Reissue only safe work with a new attempt, and account separately for any real late calls.
- **Two merges race.** Compare the expected project baseline before accepting a merged candidate. Rebase and retest against the newer baseline if necessary.
- **Release result lost.** Query the provider using the saved request and operation IDs and inspect the destination. Avoid a duplicate deployment. Escalate to an operator if the outcome cannot be established.
- **Operator intervention.** Record identity, cause, action, affected scope and evidence. Require an explicit new authorization for changes to spend or release authority.

Back up state, source, artifact manifests, component registry and recovery configuration together. Restore into an isolated installation with external mutations disabled. Reconcile against observed targets before re-enabling dispatch. Test for missing artifacts, stale leases, duplicate charges and unfinished releases. Recovery time and acceptable data loss are operating targets to set before customer production.
