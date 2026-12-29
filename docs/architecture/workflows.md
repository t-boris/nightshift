# Lifecycle, execution plans and supervision

[Architecture](../design.md) · [Engine](engine.md) · [Agents](agent-adapters.md) · [Quality](quality.md) · [Improvement](improvement.md)

A developer can begin from Discovery, a feature, a bug, a chat, a terminal or MCP. Work may be a single investigation or a coordinated set of changes across repositories. Keep these records distinct.

| Record | Question answered | Example |
| --- | --- | --- |
| Lifecycle Workflow | Which state is the item in, and what allows the next transition? | Draft → ready → in development → acceptance → released |
| Execution Workflow | Which reusable process should run for this kind of work? | API change with contract checks, implementation and integration |
| Plan revision | Which steps, resources, limits and outputs apply now? | Retail feature F17, plan P2, API and web in parallel |
| Run | What happened under those revisions? | Run R9, paused for an operator decision and later resumed |
| Step and attempt | Which unit of work ran, how often, where and why? | API attempt 1 failed, attempt 2 used a published checkpoint |

An item may have several processes in one status. Entry, in-state and exit rules may trigger a process, invite human selection or request a recommendation from a local agent based on type, complexity and risk. A UI change can require a Preview while a migration in the same status requires a restore rehearsal. A successful process supplies evidence for a transition. The lifecycle decides whether that transition is allowed, including any manual alternative.

Starting a run requires authorization. It can happen before any computer is available. In Cockpit, distinguish a **queued** step that is ready but needs a computer from a **pending** step whose inputs are incomplete. For example, a service-side cost comparison can finish while a parallel AI review waits. A join that needs both results remains pending. [Queue and resumption](engine.md#starting-a-run-without-a-computer)

## Build, adapt and validate

In the visual editor connect agent or human work, questions, approvals, conditions, bounded loops, parallel branches, joins, scripts, Git actions, integrations, checks, notifications, checkpoints and nested workflows. Each block declares its goal, inputs, prompt when needed, performer, tools, model, outputs, completion criteria, failure policy, limits and required rights. Reuse a review subworkflow in multiple templates. Publish versioned templates through Git. A text editor for YAML is a possible complement.

For each workflow, display the project's [cost, time and quality priorities](improvement.md#set-priorities-and-tolerances) alongside any workflow-specific settings. A developer can see which limits apply when comparing revisions. NightShift [selects a test method](improvement.md#choose-how-to-test-an-improvement) for a proposed revision and explains its expected cost, benefit and risk. Changing a tolerance leaves existing execution budgets, mandatory tests and approval requirements intact.

A local planning agent studies requirements, decisions, available solutions, actual dependencies and comparable history. It proposes a graph assembled from permitted blocks, with predicted requests, time, human effort and cost. The service validates reference versions, reachability, dependencies, joins, permissions, supported tools, budgets, required evidence and recovery on every branch. A nested process inherits the parent's restrictions.

Allow, request approval or forbid independently for planning, starting, revising architecture, changing a model or machine, merging and deploying. Authority to propose a plan conveys no right to start. For actions on someone's behalf, resolve [delegation by project, workflow and action](workers.md#delegation-by-project-workflow-and-action). Recheck effective restrictions before each sensitive operation.

## Assessing complexity and risk

Keep two assessments for each task. **Complexity** describes how difficult the change is to implement and verify. **Risk** describes how likely a failure is and what it could affect. A one-line permissions change can be simple and high risk. [Priority](#ai-and-task-priority) controls queue order separately.

| Participant | Responsibility |
| --- | --- |
| Local AI agent | Propose both assessments from the requirements, dependencies, affected data, uncertainty and comparable work. Explain the evidence and gaps. |
| Workflow | Apply versioned rules to the assessment and known facts. For example, a change to access controls can require independent review regardless of estimated difficulty. |
| Authorized person | Set or correct either assessment in Cockpit. Show the person's judgment alongside the AI proposal and the controls that still apply. |

Reassess during execution when new evidence changes the scope, such as a previously unknown dependency, a failing access test or a reusable component that removes work. Record the original and revised values, evidence, author, rule version and plan revision. A delayed AI response for an earlier revision cannot overwrite a human correction. With no eligible computer online, the service can apply rules to known facts and record human input. Queue AI assessment until a computer is available.

For a revised assessment, show the effect on the remaining steps, [review](#review-before-merge), [tests](quality.md#select-checks-by-risk), duration and [cost forecast](pricing.md#budget-during-execution). Apply only changes within existing authority. If more approval or funding is needed, pause the affected work and let independent steps continue. Prior expenses, required checks and budget limits survive the revision. See [the store access example](../example.md#the-plan-changes-overnight).

## AI and task priority

Each workflow sets how an AI assessment may affect [task priority](routing.md#who-sets-task-priority). An active manual decision takes precedence in every mode.

| Workflow setting | Effect on the queue |
| --- | --- |
| **Automatic within limits** (default) | The service applies a local agent's proposed change automatically if the workflow permits that change. A proposal outside the allowed range leaves the current priority unchanged. |
| **Recommend only** | Show the proposed priority and its rationale. Applying the recommendation requires an authorized person's approval. Workflow rules continue to operate independently. |
| **Off** | Skip AI priority assessment entirely. Manual decisions and workflow rules still apply. Other AI steps in the workflow are unaffected. |

For example, a workflow allows AI to raise a task from Normal to High. A local agent finds that five tasks depend on the fix and a deadline is approaching. In the default mode, High takes effect automatically. If the agent proposes Critical instead, the service keeps Normal and shows why the proposal exceeded the limit. These priority names and limits are illustrative.

## Example plan excerpt

A possible serialization uses an acyclic dependency graph for one iteration. Bounded loops expand into identifiable iterations with explicit exit conditions. A retry creates another attempt. New work changes the plan revision. The visual process can contain loops without admitting unrestricted cycles.

```yaml
feature: F17
run: R9
plan: P2
baseline: {api: api17, web: web23}
requires: [role-rule-v2, preview-P3]
template: web-feature-v4
limits: {attempts_per_step: 2, repair_iterations: 1, elapsed_minutes: 180}
on_failure: pause_for_decision
steps:
  - {id: contract, action: confirm_access_contract, needs: []}
  - {id: api, action: implement_server_check, needs: [contract]}
  - {id: web, action: implement_store_list, needs: [contract]}
  - {id: fixtures, action: prepare_two_store_cases, needs: [contract]}
  - {id: integrate, action: build_combined_candidate, needs: [api, web]}
  - {id: qa, action: verify_ui_and_api, needs: [integrate, fixtures]}
  - {id: review, action: independent_review, needs: [integrate]}
  - {id: accept, action: evaluate_criteria, needs: [qa, review]}
supervision:
  - {step: api, goal: verify_authorization_boundary, intervention: escalate}
```

The excerpt ends at acceptance. A project requiring deployment adds a separately authorized [release process](hosting.md). Bind each action to a qualified contract in the full plan. Time, iteration and spending limits persist across revisions and nested steps.

## Operate from Cockpit

Open the [online history](storage.md#online-workflow-history) of a current or past run. Select a plan version to see what was known then. Follow a question to its answers, the accepted decision, the next plan version and the Git revision when available. A decision can be saved online while synchronization is still pending.

Display the same graph during execution with completed, active, waiting, superseded and blocked steps. Show the actual machine, role, runtime, model, duration, cost, latest checkpoint and reason for waiting. A step opens its session, tool calls, changes, decisions and results. An operator with the relevant right can observe, comment, instruct, pause, resume, stop or take control regardless of who started it.

Scope an instruction to a project, feature, run, step or agent. “Show both screens before changing the API” pauses affected writes while an independent fixture branch may continue. Recompute dependencies, invalidated evidence, cost and time. Show the diff, reason, author and revision before any required approval. Conflicting instructions block the affected scope until resolved. Retain safe results only when inputs, environment, tool, policy and evidence window still match.

## Supervisor and Compliance

A Supervisor is a separate observing agent with a specific objective, model, context, intervention level and cost. Attach it to selected steps. It can inspect the permitted output stream, tool actions, patches and results in parallel. It can log, advise, request a fix, stop a controlled operation within authority or escalate. Automatic argument between agents is outside the basic supervision flow.

| Compliance mode | Effect for a regression-test rule |
| --- | --- |
| Instructions | Include the rule in the implementer's context. |
| Validation | Inspect whether a reproducer exists and report the result or a coverage gap. |
| Enforcement | Prevent the protected action or transition when required evidence is absent. |

Two projects may subscribe to the same rule library and choose different modes per rule. Identify the actual control point. An observed shell cannot guarantee prevention of an arbitrary operation inside it. Require a controllable tool, an isolated environment or a protected transition when enforcement is mandatory. Label observation-only channels.

Escalations appear on the dashboard with the affected feature, step, question, evidence, recommendation, reason the Supervisor could not act and consequences of waiting. Apply a phone answer only to the intended revision within that person's authority. Resume with updated constraints.

## Parallel work and recovery

Personal work can continue in a selected checkout. For independent edits use separate branches, directories or Git worktrees. For other people's work follow [delegated isolation](workers.md). Isolate ports, databases and mutable fixtures. Within one task preserve the workspace link across tools. Reconcile against current bases, integrate and retest all affected repositories together.

Configure wait, recommend replacement or automatic failover separately for machine, agent and model under each failure condition. Include planned handoffs between designer, implementer and reviewer. Confirm stop or fence stale writers, check external effects, revalidate delegation and reserve the new attempt. When safe recovery cannot be established, show what is uncertain and request a decision.

### Automatic checkpoints

For Git-backed work, keep a separate task branch in each affected repository. The authorized local app automatically saves progress at four points.

| Trigger | When to save |
| --- | --- |
| Stage complete | After each meaningful workflow stage, such as finishing an API change or writing its regression tests. |
| Handoff | Before another agent or computer takes over, even midway through a stage. |
| Orderly stop | Before pausing, stopping or cancelling normally. [Explicit discard](#stop-cancel-and-restore) skips the final save. |
| Long-running work | At a configurable interval while work continues between stages. A planned handoff or stop never waits for the timer. |

At each checkpoint, let active writes finish, commit only eligible task changes, push outstanding commits and verify the remote revisions. If two triggers coincide, save the same changes once. When files are unchanged, reuse the existing commit and update the workflow record. An unconfirmed push remains visible even if the next interval brings no edits.

Record the trigger, time, branch and confirmed commit ID per repository, graph position, completed results, decisions, [check results](quality.md#select-checks-by-risk), remaining blockers and any unsent changes. A checkpoint can contain unfinished work. Acceptance and merge still require their own checks and authority.

## Stop, cancel and restore

**Keep the work by default.** On an orderly interruption or ordinary cancellation, stop new work and let the local app finish the [automatic checkpoint](#automatic-checkpoints) under its existing authority. Keep the task branch and all its earlier commits. Verify delivery before [cleaning the workspace](workers.md#workspace-cleanup).

| Action or event | What happens to the work |
| --- | --- |
| Interruption | Keep the checkpoint available for handoff or resumption under the workflow's recovery policy. |
| Cancel | Stop the run and preserve its branch. Reconnecting a computer does not restart a cancelled run. |
| Restore | An authorized operator selects a saved checkpoint. A connected computer checks out the recorded commits and continues in a linked run with the previous context and usage history. |
| Cancel and discard changes | Explicitly abandon the task's changes without making a final checkpoint. Remove only the task's own unpublished changes and dedicated remote branches under the required rights. |

If a computer loses power or a push fails, show the last confirmed remote checkpoint and any gap in coverage. Until all required repositories are confirmed, keep the previous complete checkpoint available. A disconnected computer may still hold newer changes. Never report those changes as recoverable elsewhere until verified.

For explicit discard, show which task branches and commits are affected. The proposed safeguard is to check branch ownership and the expected remote tip before removal. If another contributor has advanced the branch or deletion rights are missing, report the unresolved branch. Leave shared history, merged work and unrelated files intact. Retain the cancellation decision and measured usage even after discarding the work.

## Merging a task

### Review before merge

Each workflow specifies when the implementing agent may rely on the required checks and when a separate review is necessary. The rule uses the current [complexity and risk assessment](#assessing-complexity-and-risk), the expected cost of the work and the additional cost of review.

| Workflow choice | What qualifies | Example use |
| --- | --- | --- |
| No additional reviewer | The implementing agent can make the decision in Automatic mode if it has authority and all required checks and approvals are satisfied. | Correct a spelling error without a separate AI review call. |
| Different agent | An agent that did not implement the change reviews the candidate in a separate session. The same model is allowed. | Check a refactoring that touches several modules. |
| Different model | An independent reviewer uses a model distinct from the one that produced the change. Verify the [actual model identities](agent-adapters.md#describe-the-real-invocation). Changing the machine, account or tool alone proves no model difference. | Review a change to which stores a manager can access. |

These examples illustrate possible workflow rules. The project sets its own thresholds. The [merge mode](#who-decides-to-merge) determines who acts on the review. A favorable review grants no merge rights. Repository and project requirements apply even when the workflow adds no reviewer.

Show the selected rule, reason and estimated review cost in Cockpit. Reassess the rule if the scope changes. Bind the verdict and findings to the actual reviewer, model when applicable and exact candidate revisions. Track each review attempt and its [usage](pricing.md) separately from implementation and supervision.

If no eligible reviewer is online, queue the required review. A replacement must meet the same independence rule. If the model identity cannot be verified for a different-model review or the [budget](pricing.md#budget-during-execution) cannot cover it, show the blocker and permitted alternatives. Keep the merge pending until the requirement is satisfied.

### Who decides to merge

New projects default to **Automatic**. A project can change this default and set a different mode for a task type. A task without a matching rule inherits the project setting. Cockpit shows the effective mode and the rule that selected it.

| Mode | How the decision is made |
| --- | --- |
| **Automatic** (default) | A local agent evaluates the change and the evidence. It can decide to merge without asking a person, request a correction or escalate uncertainty. Passing checks alone does not compel the agent to merge. |
| **Conditional** | The service evaluates explicit project conditions against the current revision. When all are satisfied, it schedules the merge. For example, a project might require passing tests, a favorable AI review and evidence of Compliance checks. Show each missing or failed condition. |
| **Manual** | Wait for an authorized person to approve the specific revision. An agent can summarize the change and recommend a decision. |

Every mode respects [workflow permissions](#build-adapt-and-validate), repository rules, required reviews and [mandatory checks](quality.md#select-checks-by-risk). A project can prohibit merging altogether. A grant to open a pull request cannot authorize a merge. Deployment has its own policy.

The service records the decision, the deciding agent, rule or person, the applicable policy version, revision and evidence. Record AI usage against the task. Only an authorized local app executes the merge. If no eligible computer is online, [queue the local work](engine.md#starting-a-run-without-a-computer). Before execution, recheck authority, current policy, candidate and base revisions, checks and approvals. Reassess changed inputs before proceeding. Show a blocker if a required permission or check is missing.

### How Git records the result

**Squash merge is the default method** in all three modes. Keep intermediate commits on the task branch. When the task is ready, combine its changes into one commit on the main branch of each affected repository. Describe the outcome in the commit message and link it to the task. For example, twelve checkpoints for a single API fix become one commit titled “Restrict store reports to the manager's assigned store (F17)”. The twelve checkpoints remain available on the task branch.

An authorized project member can select another merge method supported by the repositories. The choice applies to that project alone. If a repository disallows the chosen method or would remove the required task history, show the conflict before merging. Never silently switch methods or change repository settings.

For each repository, link the task branch, reviewed commit, pull request, merge method and resulting main-branch commit. When a task spans repositories, report each outcome independently. If the API change merges while the web change is blocked, show the partial result and verify the API commit before retrying the remaining work. The task still needs the combined verification required by the project.
