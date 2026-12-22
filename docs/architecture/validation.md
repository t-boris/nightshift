# How to validate the architecture

[Architecture](../design.md) · [Bike shop scenario](../example.md) · [Economic comparison](economics.md)

This is an implementation and acceptance plan. No runtime, provider integration, cost advantage or production reliability has been demonstrated yet. Keep each experiment's input, expected behavior, actual result, evidence references and operator interventions. Label simulations, disposable deployments and real customer outcomes separately.

## Build in this order

| Milestone | Smallest useful scope | Evidence needed to advance |
| --- | --- | --- |
| 1. Deliver twice | Central server, durable queue, one worker, one eligible existing agent, static template, one hosting adapter, one price fixture | First site, changed hours, failed activation detected, recovery, successful retry, itemized attempts and disconnected rebuild |
| 2. Add capacity | Second worker, real accounting evidence, local and external routes, independent verification | Correct scheduling under contention, provider eligibility, accurate statements, worker loss and no duplicate settlement |
| 3. Reuse across projects | Two synthetic projects, one component version, automatic extraction and registry | Search before estimating, lower measured work where applicable, correct sharing restrictions, update impact and independent exit |
| 4. Operate a stateful product | Sign-in example, staging, customer-owned and factory targets, second hosting adapter | Verified migration, restoration and rollback limits, support incident, operator authority and subscription statement |
| 5. Improve the process | Comparable workflow history, evaluation fixtures, AI proposals for templates and rules | Reproducible comparison, operator discussion, automatic eligible change, stopped rollout and preserved live orders |
| 6. Test the business | Matched portfolio developed directly and through NightShift | Cash cost, time, delivery rate, defects and intervention effort on equivalent scope, including unsuccessful work |

The first milestone can use a fixture tariff and a disposable host. A billable production run needs confirmed provider terms, enforceable bounds, real usage evidence, an applicable author tariff, tested isolation and recovery. A test adapter demonstrates the protocol only.

## Acceptance tests for the first order

| ID | Exercise | Expected observable result |
| --- | --- | --- |
| F01 | Submit the [bike shop request](../example.md) with one missing business decision | The unanswered question is visible. No unauthorized paid work starts. |
| F02 | Authorize the scope and a spending limit. Submit a plan with a cycle, then one bypassing verification. | Both invalid plans are rejected with reasons before dispatch. |
| F03 | Run a valid plan and disconnect a worker during reporting | Recover the operation or identify it as unresolved. No stale worker can replace an accepted output. |
| F04 | Replay a usage event, then run a real retry | Deduplicate the event and preserve both actual attempts. Reproduce [the statement fixture](pricing.md) independently. |
| F05 | Exceed the remaining budget with a proposed next attempt | No dispatch. A new approved limit or a smaller authorized plan is necessary. |
| F06 | Change a file after the preview is approved | The old decision cannot promote the new candidate. |
| F07 | Lose the activation response after the provider applied it | Reconcile the original operation. Verify the actual release without duplicating deployment. |
| F08 | Serve an old page behind a successful HTTP response | Detect wrong release or behavior. Verify recovery. Keep the requested change open. |
| F09 | Export without a required dependency | The clean rebuild fails visibly. Delivery cannot be recorded until handoff works. |
| F10 | Complete the corrected release and restart the server | History includes accepted requirements, live evidence, attempts, actual spend, recovery, export and operator actions. |

## Adversarial cases for later milestones

| Boundary | Test | Pass condition |
| --- | --- | --- |
| Shared quota | Two workers reserve the final slot on one account | Only one lease receives the slot |
| Usage fidelity | A runtime silently changes model or omits final counters | Hold disputed work for reconciliation and disable the unreliable route |
| Reuse rights | Present a high-quality component with unknown sharing permission | Cross-project search and export cannot expose it |
| Dependency recall | Mark a component version affected by a defect | Locate pinned packages, known source forks and service consumers. No automatic project mutation. |
| Isolation | Run a fixture that requests an unrelated project artifact | Deny access and record the event |
| Rollout authority | An AI proposal inserts a new rule that approves its own workflow | The proposed rule has no authority over the pending change |
| Decision support | Operator asks AI to exclude one project class and repeat the analysis | New sample size, uncertainty, changed evidence and proposal revision remain visible |
| Automatic improvement | An approved rule matches a qualified check-only change | Apply to eligible new orders within exposure limits and retain the old plan on running orders |
| Ambiguous improvement | New checker needs outbound access or has no measured p95 | Pause for evidence or review. Never infer permission from an improved average. |
| Production regression | A trial causes a serious incident | Stop assignment, restore the earlier default and recover the affected product separately |
| Exit | Disconnect our factory and revoke its credentials after migration | The independently configured product still builds, runs and satisfies the accepted journeys |

## What to decide before implementation

The first engineering investigation should qualify one actual agent and account. Test whether model identity, complete token counts, bounded invocation, interruption and recovery are observable under permitted use. This can invalidate the proposed billing route even if coding quality is excellent.

In parallel, choose a disposable static hosting target and measure activation, readback and rollback. Confirm which project types and data may enter the initial factory. Keep commercial markup, missing author tariffs, support allowances, automatic rule authority and incident commitments visible in the [decision list](../design.md).

A minimal successful demonstration should end with a customer-readable delivery report and a separate operator report. The first explains what shipped and how the bill was calculated. The second explains where progress stopped, what it cost the factory and which improvement is worth testing next.
