# From workflow template to execution

[Architecture](../design.md) · [Orders](orders.md) · [Engine](engine.md) · [Improvement cycle](improvement.md)

A workflow describes the work needed to deliver a type of change. A plan is a specific order's adaptation of that workflow. A run records what actually happened, including retries, branches that were skipped, interventions and the version that reached customers.

## Choose a starting point

| Template family | Distinct steps | Evidence at the destination |
| --- | --- | --- |
| Static site or content edit | Content diff, links, layout, preview and export | Agreed text, behavior and release at the public address |
| Web feature or store | Interface and data contract, parallel client and server work, integration | User journey and existing customer data preserved |
| Existing service repair | Reproduce failure, baseline regression, smallest change, independent retest | Original failure resolved and service health verified |
| Mobile or desktop release | Platform build, signing authorization, device tests and distribution | Approved build available in the agreed channel and installable |
| Model-backed application | Evaluation fixtures, runtime cost limits and fallback behavior | Quality and latency checks on the agreed workload |

A template declares inputs, outputs, step types, dependencies, permissions, required checks, time and attempt limits, decision points and recovery hooks. Each published version is immutable. Keep a separate pointer to the default version for each eligible project group.

## Adapt and validate

1. Retrieve the approved scope, last verified baseline, permitted data destinations, release rules, reuse candidates, target capabilities and remaining budget.
2. Select a compatible template version. Save why it fits and which alternatives were ruled out. An existing agent acting as planner proposes an explicit diff, such as replacing a new identity module with a tested package and configuration step.
3. Derive the required checks from the agreed acceptance criteria and current project policy independently of the proposed plan. Validate input types, identifiers, dependencies, reachability, fan-in, resource bounds, credentials and recovery actions.
4. Reject a cycle, unbounded retry, missing mandatory check or path from a start to publication that bypasses a required gate. Check conditional branches as well as the main path. Require a qualified execution route for each step or identify the blocker.
5. Save the immutable plan revision and digest, template version, scope revision, decisions and effective policy. Check current prohibitions and remaining authority again at dispatch and release. A stricter restriction can block a pinned plan.

## Example of an adapted plan

A web shop wants existing shoppers to sign in with Google. A package already covers the protocol. Only the identity mapping, interface and integration are project-specific. The excerpt illustrates dependencies. Each named action resolves to a registered contract with its own inputs, time limits and privileges.

```yaml
template: web-feature@4
plan: shop-sign-in@2
order: order-18
baseline: release-17
scope: sign-in@3
components: [identity-package@2.3.1]
policies: [web-quality@3, shop-release@2]
defaults:
  max_attempts: 1
  on_failure: pause_for_review
steps:
  - {id: contract, action: agree_identity_mapping, needs: []}
  - {id: server, action: integrate_package, needs: [contract], max_attempts: 2}
  - {id: client, action: add_login_ui, needs: [contract]}
  - {id: tests, action: independent_fixtures, needs: [contract]}
  - {id: build, action: merge_and_build, needs: [server, client, tests]}
  - {id: review, action: independent_review, needs: [build]}
  - {id: stage, action: stage_artifact, needs: [review]}
  - {id: journey, action: verify_user_journey, needs: [stage]}
  - {id: export, action: clean_host_rebuild, needs: [build]}
  - {id: gate, action: evaluate_release_policy, needs: [journey, export]}
  - {id: deploy, action: activate_authorized_artifact, needs: [gate]}
  - {id: live, action: verify_live_identity_flow, needs: [deploy], on_failure: recover}
  - {id: deliver, action: record_delivery, needs: [live, export]}
```

The plan begins after order authorization. Discovery, reuse search and estimating have already occurred. A release policy may require customer interaction during the gate. The Engine saves the pending decision and releases the worker slot while waiting.

## Execution rules

| Situation | Engine action |
| --- | --- |
| Parallel work | Give each branch an isolated baseline and a declared output. Merge explicitly, rebuild and verify the combined result. |
| Task fails before producing an output | Preserve the failure, usage and diagnostic evidence. A bounded retry gets a new attempt ID and reservation. |
| Test reveals a design defect | Ask the planner for a new plan revision. Link the failed check and affected requirements. Invalidate downstream work whose inputs changed. |
| Customer changes scope | Compute the affected steps, cost, acceptance criteria and release risks. Obtain the necessary agreement before spending on the change. |
| Subscription quota expires | Re-evaluate permitted routes and estimate. Queue, switch with recorded authority or pause. Never silently change the model or data destination. |
| Side effect is uncertain | Reconcile with the provider before any retry. Use a separate recovery operation where necessary. |
| Customer cancels | Stop new dispatch, request cancellation, settle actual calls and reconcile live side effects. Record retained and removed artifacts. |

The dependency graph for one plan revision is acyclic. A retry is another attempt at the same step. A repair that adds tasks produces a new revision. A bounded recovery procedure has its own operation IDs. Keep an order-wide ceiling on retries, cost and elapsed time so a planner cannot reset the limits by revising the plan.

## Completion and reuse of evidence

Reuse a verified output across plan revisions only when its input digests, producing tool, applicable policy, environment and validity window still match. An accepted output from a failed branch cannot stand in for a test of the integrated candidate. Production approval always binds to the final release identity.

Every step emits its start and completion times, attempt, route, outputs, actual dependencies, failures and reasons for skipped optional work. Compare the planned graph with the actual trace to identify unexpected retries or bottlenecks. An order-specific revision is evidence for a [workflow proposal](improvement.md). Publishing a new default is a separate decision.
