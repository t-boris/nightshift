# Capacity, queues and assignment

[Architecture](../design.md) · [Machine offers](workers.md) · [Agent capabilities](agent-adapters.md) · [Accounting](pricing.md)

The service selects an executor for one step from [computers paired to that server](workers.md#one-nightshift-server-per-computer). The developer can specify a machine, select a preferred agent or leave a choice to the workflow. Each restriction is visible. A plan that names a machine still needs current permission and capacity at dispatch.

All offers from one computer, including idle capacity, apply within its paired service. Several teams on that service can share the computer under the owner's limits. A job on another service waits for an executor of its own.

## Separate the resources

A build may need a slot and a device with no AI quota. A coding step might need a machine slot, a model endpoint, a particular software license, a provider allowance and a project budget simultaneously. A meeting assistant can use the same account pool. Track each constraint in its own units and time window.

## Equal access to a team share

The owner sets one limit for the team. For example, offering 30% of 100 machine-hours in a window creates a single pool of 30 machine-hours. If tasks submitted by Maya use 12 hours and tasks submitted by Jo use 8, the team has 10 hours left before any further reservations. Adding a member leaves that balance unchanged. The owner cannot assign individual slices or choose who may use the remaining hours.

Check [active membership](orders.md#admitting-a-team-member) before reserving team capacity and again at dispatch. A pending invitation grants no claim on the team's machine time or AI quota. Check each operation's permissions separately. Two members with the same relevant rights submitting equivalent work face the same resource rules. A person's own subscription, equipment or recorded contribution gives no preference within the team share. An urgent bug can still outrank routine work.

## Lending idle machine capacity

Idle sharing is off until the machine owner enables it. The regular team share stays in force. While the owner's remaining capacity is idle, the team can use the available surplus under the same project, schedule, tool, isolation, budget and queue rules. All team members have equal access to this temporary capacity.

For example, on a machine with ten execution slots, Lee offers three to the team. With idle sharing enabled and no personal demand, the team can use up to seven additional slots. When Lee needs four slots, the team can continue using up to six in total. Turning off idle sharing leaves the original three team slots.

The proposed scheduler marks each temporary assignment and uses those slots only for work that can yield safely. When the local app reports personal demand, stop new assignments on the slots being reclaimed. Checkpoint affected steps at a safe boundary, confirm release before reassigning the slots and return paused work to the queue with its original waiting history. Show any delay while a step reaches a safe point. Record actual usage once, including work done before the pause.

Sharing idle compute leaves subscription quotas and spending limits unchanged. A released slot can be used again immediately. Already consumed requests, tokens and machine-hours stay in the ledger. Sharing unused subscription quota requires a separate [owner setting](#sharing-unused-quota-before-reset).

## Who sets task priority

| Source | How it works |
| --- | --- |
| Manual decision | An authorized person sets the task's priority. While that choice is active, it takes precedence over both workflow rules and AI assessments, even when the person lowers the priority. |
| Workflow rule | The service applies configured conditions to available facts. For example, a confirmed production outage can raise the priority of a repair. |
| AI assessment | When enabled, a local agent evaluates context, dependencies and deadlines. The [workflow setting](workflows.md#ai-and-task-priority) determines whether the result is advisory or can automatically change priority within limits. |

Show the effective priority and its source in the queue. Keep the author or rule, reason, time and task revision with each change. Recheck the current decision before dispatch. A late AI response or a rule recalculation cannot replace an active manual choice. If the person clears that choice, evaluate the current inputs again.

The service can apply manual decisions and workflow rules while all computers are off. If an enabled AI assessment is requested, queue it like other agent work and account for its usage. Keep the current priority while waiting. Before applying the result, recheck the task revision, manual decision, effective workflow mode and allowed change. A stale assessment cannot change the queue. A priority change affects queue order only. All access, budget and preemption checks still apply.

## Default team queue

By default, the service takes **task priority first** and gives team members **round-robin turns within each priority**. Each turn assigns one ready step to a compatible free slot. Priority belongs to the task. Submitting a hundred tasks gives a member the same place in the rotation as submitting one.

1. For the available slot, consider only ready steps that pass the current access, resource and budget checks. Select the highest priority with eligible work.
2. At that priority, give the next turn to a different eligible initiator if one is waiting. Rotate through all eligible initiators before repeating one. Skip members with no matching work. If only one member qualifies, keep using available capacity.
3. Assign the selected member's oldest eligible step at that priority. Advance the turn when the assignment succeeds. A second free slot uses the updated order.

For example, Maya submits 100 normal tasks. While M1 runs on the only slot, Jo submits J1 and J2 at normal priority. The next assignments are **J1 → M2 → J2 → M3**. If Lee adds urgent L1 before M1 finishes, the sequence becomes **L1 → J1 → M2 → J2 → M3**. Serving urgent work preserves the next normal turn. Interrupting M1 requires a separate [preemption policy](#two-machines-and-an-interruption).

One possible implementation stores the last successful turn per team pool and priority alongside the assignment. Use the initiating member across workflows, agents and machines so creating another run cannot earn an extra turn. A turn measures an assignment. Actual time and cost can differ across steps.

## Account limits across machines

Suppose Lee connects a desktop and a laptop to one subscription. For a fictional 1,000-unit window Lee reserves 70% for personal use, offers 20% to Retail and 10% to Atlas. With extra sharing disabled, both machines together can consume at most 200 of these units for Retail. After 140 units of usage and 40 still reserved, 20 remain available for new Retail work. A request for 30 waits or finds another permitted route. Moving it to the laptop cannot create another 200 units.

Use exact provider units and reset times when available. Show estimated balance, last observation and uncertainty otherwise. Some providers may expose several overlapping limits. Check each applicable window. Uncertain capacity cannot support a promised hard quota. A provider allowance is distinct from the monetary share of a subscription invoice.

## One subscription across several teams

The owner chooses a personal share and a separate share for each team on the same eligible subscription. The sum cannot exceed the subscription limit. Each team's allocation is available equally to its members. The owner separately decides which teams, if any, can use one another's surplus.

| Allocation | Share | Units in a 1,000-unit window |
| --- | ---: | ---: |
| Lee, personal | 50% | 500 |
| Retail | 25% | 250 |
| Atlas | 15% | 150 |
| Studio | 10% | 100 |

Suppose Retail has used its 250 units. Atlas has used 90 and reserved 20 for work in progress. That leaves 40 uncommitted. If Lee authorizes sharing between Atlas and Retail and all 40 qualify as surplus, Retail may draw 30. Once consumed, 10 remain free in Atlas. Lee's 500 personal units and Studio's 100 are untouched. The original percentages apply again at the next reset.

The proposed scheduler uses a team's own share first. For extra usage it checks the owner's sharing rule and reserves against the source team's available balance and the common account in one operation. Release any unused reservation back to its source. Record the source allocation, consuming team and actual beneficiary on a single usage record. Consumed units cannot be recalled. Disabling sharing stops new transfers.

Cross-team sharing grants no access to another team's projects, credentials or session contents. It cannot expand provider permissions or project budgets. The separate pre-reset rule below must exclude quota already committed to a team or reserved by any machine. The same units cannot be offered twice.

## Forecasting a team's surplus

Before sharing quota across teams, estimate what the source team will need before the next reset. The subscription owner can set a protected reserve separately for each team. Only the source team can spend its reserve. An empty queue alone does not establish a surplus.

The proposed calculation keeps an extra buffer for unexpected work **in addition to** forecast demand. Use the same quota units and reset window throughout.

1. Start with the team's allocation. Subtract usage and outstanding commitments against that allocation across all machines, including any transfers. Count each unit once.
2. Estimate the remaining cost in quota units of queued work and scheduled jobs due before reset. Count a scheduled job that has entered the queue once. Exclude the portion already covered by reservations.
3. Use consumption history for comparable periods and the time left until reset to estimate additional demand from work that has yet to arrive. Exclude work already represented in the forecast.
4. Subtract both forecast demand and the owner's protected reserve from the uncommitted balance. Offer at most the positive difference, subject to the owner's sharing permissions and actual account availability.

For example, consider the same Atlas allocation with a busy afternoon ahead.

| Atlas quota before reset | Units |
| --- | ---: |
| Allocation | 150 |
| Already consumed | 90 |
| Reserved for work in progress | 20 |
| Uncommitted balance | 40 |
| Queued work without reservations | 8 |
| Additional scheduled work | 7 |
| Expected new arrivals based on history | 5 |
| Protected team reserve | 10 |
| Available to other teams | 10 |

Atlas expects to need 20 more units. With a 10-unit reserve the offer is capped at `max(0, 40 − 20 − 10) = 10`. If an additional 12-unit job becomes due before reset, the offer drops to zero. Moving a job from scheduled to queued or from queued to reserved must preserve the result when its estimate is unchanged.

Recalculate when the queue, schedule, usage, time to reset or owner settings change. Check again when reserving units for another team. A lower forecast cannot override the protected reserve. A higher forecast reduces future offers but cannot recover consumed units. Show authorized viewers the forecast inputs, uncertainty and last update. Other teams see only the permitted offer. If evidence is too weak to establish a surplus, the proposed fallback is to withhold automatic transfers and show the reason.

## Sharing unused quota before reset

The owner can enable automatic sharing separately for each eligible subscription. The owner chooses the team, how soon before a reset the rule starts and how much quota to keep for personal use. The setting follows the subscription across computers. Other subscriptions and idle machine sharing keep their own settings.

For example, Lee enables the rule for the final two hours of a 1,000-unit window and protects 10% of the full allowance. With 400 units left and no other commitments, the team can use up to 300 units before reset. If 50 of the 400 are already reserved for running work, only 250 are available for new assignments. These numbers illustrate one owner's settings.

The proposed calculation uses the latest reliable remaining balance. Deduct the protected personal reserve, outstanding reservations and unspent allocations already promised elsewhere. Count each commitment once, excluding any deduction already reflected in the balance. Never offer a negative amount. Recalculate on changes and reserve against one shared account pool at dispatch. If the reset time or usable surplus cannot be established reliably, withhold the extra offer and show why.

The usual team queue, provider permissions, project restrictions and budgets still apply. The offer serves eligible queued work. It creates no jobs just to use up quota. At reset or opt-out, close the temporary offer. Recheck new calls against the current window and keep actual usage attributed to the window in which it occurred. An unused offer cannot authorize spending the next window's quota.

## Select and explain

1. Resolve the purpose, responsible principal, project, current policy and scope. Check whether a verified existing artifact or ordinary tool can satisfy the step. Ask an eligible local analyst for any judgment that requires AI.
2. Filter machine, runtime, model, account and environment combinations by owner offers, permitted use, delegation, data destination, isolation, independence, toolchain, required measurement, enforceable caps and quality. Apply explicit user choices. Preserve exclusion reasons within the viewer's permissions.
3. Apply the [default team queue](#default-team-queue) unless the team has configured another common policy. Alternatives include FIFO or a combination of deadlines, project and feature priority, expected duration, waiting time and emergency reserve. Show which rule caused a task to move. A team cannot redirect a member's personal reserve.
4. Rank eligible strategies for economy, speed, quality, balance or selected weights. Include waiting, expected rework, verification and remaining risk. Use a documented fallback for sparse history. A forecast cannot substitute for a hard reservation.
5. Reserve the chosen slots, quota and budget [together](engine.md). Recheck locally. On contention release unused holds and retry selection. If nothing qualifies, show the blocker, earliest known availability and permitted alternatives. Never silently turn subscription exhaustion into paid API use.

## Why a cheap call can lose

Fictional estimated actual AI expenses in USD. In this illustration one escalation always completes the step and both strategies pass the same checks.

| Strategy | Initial work and checks | Probability of escalation | Additional cost if needed | Expected cost |
| --- | ---: | ---: | ---: | ---: |
| Local first on a routine repair | 0.12 | 20% | 0.90 | 0.30 |
| Stronger agent first | 0.60 | 5% | 0.80 | 0.64 |
| Local first on a difficult migration | 0.12 | 80% | 0.90 | 0.84 |

The first row costs `0.12 + 0.20 × 0.90 = 0.30`. The migration reverses the preference if the stronger agent still costs 0.64. Real comparisons include the chance of terminal failure, acceptance, queue time, human intervention and later defects. A route that repeatedly stops early cannot win solely on low spend.

## Two machines and an interruption

Maya pins a build to her desktop, leaves tests eligible on both computers and declines automatic model substitution. A critical bug arrives. If the queue permits preemption, checkpoint the lower-priority work, confirm it stopped, reconcile reservations and make its slot available. A noninterruptible migration must reach a safe point first. Keep the original queue age and resume from recorded progress. A missing checkpoint can require a new decision.

Host loss, a stuck session, exhausted quota, unavailable model, repeated failure and overspend have independent recovery rules. A machine change can be automatic while changing agent requires approval and changing model is forbidden. Re-evaluate permissions, context transfer, forecast and holds for every replacement. Record what was ruled out.

## Contribution follows the work

Record supplier, initiating person, beneficiary and activity separately. In one example three people supply USD 40, 35 and 25 of API-equivalent work on a project. The project consumes USD 100. Starting the job creates zero personal consumption for its initiator. For a personal investigation or team-wide analysis, select the appropriate beneficiary directly. Do the same for scheduled work. One contribution can be viewed from either side without posting it twice.

Use contribution reports to plan team capacity and identify bottlenecks. Keep compute time, measured quota and comparable API value distinguishable. Missing model rates reduce the coverage of a value comparison. A contribution creates no automatic debt between people.

## Update the evidence

Learn by task type, complexity assessed before starting, runtime and model version, technology, hardware, baseline, reuse and independent outcome. Separate provider outages, missing requirements, tool failures and implementation defects. Include abandoned runs and later regressions. Qualify new combinations against authorized examples and held-out checks. Track cost and latency drift. Revert to a qualified alternative within policy if evidence deteriorates. Charge evaluation to its declared beneficiary. [Improvement process](improvement.md)
