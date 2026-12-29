# Learning from outcomes

[Architecture](../design.md) · [Workflow](workflows.md) · [Cost](economics.md) · [Routing](routing.md)

Each project and workflow can prioritize cost, delivery time or quality and set acceptable changes in all three. The service calculates statistics. At a scheduled time, after a sample threshold or following an incident, an authorized local agent examines the permitted evidence. It proposes a hypothesis, explains alternatives and estimates the cost of testing it. The analysis has its own beneficiary and budget.

## Start with two paths to an event

Follow an epic, feature or criterion to a run, step, attempt, session, decision and measured calls. Or select a computer and time interval to reconstruct the session, actions, Supervisor intervention, pause and outcome. The same event powers both views. Access to a numerical aggregate does not grant access to the underlying session.

Combine filters for period, project, team, initiator, supplier, machine, feature, requirement, activity, technology, complexity, outcome, workflow version, stage, runtime and model. For each selection show sample size, total, mean, median, spread, trend, unusual values and missing observations. Keep links to authorized evidence for as long as the retention policy permits. Separate simulation, controlled trial and production results.

| Area | Questions worth asking |
| --- | --- |
| Workflows and supervision | Which failures trigger repeated visits to the same step? Does extra review prevent more work than it consumes? |
| Agents and prompts | Which combinations deliver comparable repairs with fewer retries? Which instructions do people keep repeating? |
| Knowledge and communication | Which requirements repeatedly cause conflicting interpretations? What decision should the specification preserve? |
| Architecture | Where do incidents, technical debt and maintenance cost concentrate? |
| QA and CI | Which suites are flaky? Which incident escaped a selective run? What delayed the critical path? |
| Resources and economics | Which quota, wait, manual intervention or integration cost explains the change? |

Group comparable runs by task class, complexity and risk known before execution. Preserve [later assessments](workflows.md#assessing-complexity-and-risk) separately to study which dependencies were missed and whether the revised estimates improved. A difficult outcome cannot retroactively move a run into a different starting group.

Use [team discussions](collaboration.md#from-a-message-to-a-decision) to find recurring gaps. For example, if several reviews ask whether a hidden button can still be reached through the API, a local agent can propose a direct authorization test in the workflow template. Cite the permitted decisions and resulting rework, identify missing evidence and include the cost of analysis. Apply the same approval and experiment rules as for any other change.

Compare equivalent technologies, codebase maturity, reuse opportunities, roles, policies and follow-up windows. Count failed and abandoned starts. Track first-pass success, accepted results, actual and equivalent cost per success, median and p95 elapsed time, operator minutes, interventions, missed checks, rework, later defects and rollback. Report unknown follow-up separately. A correlation suggests a test.

## Set priorities and tolerances

The project defines its priorities, metrics and tolerances. A workflow can set its own values where project policy allows. Show the effective settings and the source of each value before comparing versions. Preserve them with the baseline, candidate and decision so a later policy edit leaves the original comparison reproducible.

One proposed approach is to specify a primary goal, the minimum useful improvement and limits on the other outcomes. Choose the measures explicitly. For example, [full cost per accepted result](economics.md#configure-the-project-calculation) includes failures and human effort. Elapsed time can include the entire wait from submission through acceptance. Quality can include the share of accepted changes that regress within a stated follow-up period.

### One change, two decisions

Suppose a project tries a less expensive agent. In two separate comparisons against similar work, each workflow happens to show the same changes. The figures and limits below are illustrative.

| Measure | Baseline | Candidate | Change |
| --- | ---: | ---: | ---: |
| Full cost per accepted result | USD 50 | USD 40 | 20% lower |
| Median minutes from submission to acceptance | 30 | 33 | 10% longer |
| Accepted changes with a regression within 14 days | 2 of 100 | 2 of 100 | 0 percentage points |

| Workflow | Primary goal | Other limits | Decision on these measures |
| --- | --- | --- | --- |
| Overnight maintenance | Cut cost by at least 10% | Allow up to 15% longer elapsed time and no rise in the regression rate | Meets the targets. The 33-minute median is below the 34.5-minute limit. |
| Urgent repair | Cut elapsed time by at least 5% | Allow up to 10% higher cost and no rise in the regression rate | Misses the target. The median must be at most 28.5 minutes. |

Display the observed value next to each threshold. A cost saving cannot offset a breached limit. If only 10 of the 14 follow-up days have elapsed, show that the quality comparison is pending. If three of 100 changes regress, the rate rises by one percentage point and both workflows fail their quality condition.

Meeting the targets makes the candidate eligible for consideration. Automatic use also requires [an approved rule](#two-independent-approvals), sufficient evidence and all mandatory checks. Apply the same comparison to observed trial results before expanding the change. Keep task [queue priority](routing.md#who-sets-task-priority) independent of these improvement goals.

## Choose how to test an improvement

NightShift automatically chooses between a historical replay, a limited trial on new tasks and a replay followed by a trial. The choice depends on the risk of the change, the cost of each experiment and the expected savings. Show the chosen method, alternatives, assumptions and reasons before spending the experiment budget. Selecting a method grants no authority to start it or adopt the change.

| Method | When it can answer the question | What to check |
| --- | --- | --- |
| Replay historical tasks | Comparable snapshots exist and the effect can be observed in isolation. | Compare both versions on the same inputs. Prevent external writes. Identify effects the replay cannot measure, such as later production incidents. |
| Run a limited live trial | The change is reversible, exposure is permitted and the relevant evidence depends on real traffic or human behavior. | Compare eligible new tasks against the current workflow. Limit exposure, preserve running plans and monitor the agreed stop conditions. |
| Replay, then run a limited trial | Early tests can catch costly regressions, but the final decision also needs live evidence. | Set separate budgets and pass criteria for both stages. Reassess the remaining cost and risk before opening the trial. Stop after an unsuccessful replay. |

The following selection procedure is a proposal.

1. Define the baseline, candidate, eligible tasks, [target measures](#set-priorities-and-tolerances) and observation period. Identify what could go wrong, who would be affected and whether the change can be reversed.
2. Exclude methods that cannot answer the question or would violate access, exposure, [experiment budget](#budget-for-workflow-improvements) or quality limits. A high potential saving cannot authorize a live trial. If the remaining methods are inadequate, explain what evidence or authority is missing.
3. For each viable method, estimate the additional cost of analysis, model calls, compute, human review, monitoring, rework and recovery. Include both versions in a replay. For a live trial, count the extra work attributable to the experiment once. Keep ordinary task expenses in the project ledger.
4. Compare this cost with expected savings over a stated horizon. Prefer the least expensive method that provides the required evidence at acceptable risk. If the estimates cannot justify a savings experiment, defer it or request a decision. A quality or delivery objective can justify a separately authorized test even when monetary savings are unknown.
5. Record the choice and [check authority](#two-independent-approvals) before each stage. The service can compare stored estimates with policy. AI assessment, replay and project tools require an eligible connected computer. Recheck assumptions after waiting. Report observed expenses separately from forecasts.

### Is the experiment worth running?

In this independent example, Retail expects 120 eligible accepted results in the 90 days after rollout. The projected reduction in [full cost per accepted result](economics.md#configure-the-project-calculation) is USD 4, including ongoing review costs. Expected gross savings are USD 480. These figures are illustrative and exclude trial tasks from the future volume.

| Method | Extra experiment cost | Net savings if the forecast holds | Evidence for this change |
| --- | ---: | ---: | --- |
| Replay | USD 60 | USD 420 | Cannot measure how often reviewers intervene on live tasks. |
| Limited trial | USD 120 | USD 360 | Direct exposure exceeds the approved risk limit until a replay passes. |
| Replay followed by trial | USD 180 | USD 300 | Covers both requirements if the replay passes and the live trial remains authorized. |

NightShift chooses the staged experiment. It can spend USD 60 on the authorized replay first. If the replay fails, the USD 120 trial never starts. At USD 4 per result, the complete experiment breaks even at 45 accepted results. If the forecast falls to 12 results before launch, the projected USD 48 falls short of even the cheapest method. Defer the savings experiment and show why.

### Compare the forecast with the outcome

Suppose the trial succeeds and the team approves rollout. After 90 days, Retail has 80 eligible accepted results. Their measured full cost averages USD 3.50 less per result than the comparable baseline. Actual experiment expenses total USD 170. The estimated net saving is `80 × 3.50 − 170 = USD 110`. Show that estimate beside the original USD 300 forecast, with the smaller workload, lower saving per result and actual test expense. Keep the quality and delivery measures visible. If the baseline is no longer comparable, report the observed costs and explain why savings remain uncertain.

## Budget for workflow improvements

Each project can combine a fixed monthly budget, a percentage of development costs and a limit tied to expected savings. Show which limits apply, the figures behind them, what has been spent or reserved and how much the next stage can use. Choosing an experiment and approving a workflow change remain separate decisions.

One proposed calculation uses the smallest remaining allowance across enabled limits. The first two limits apply to all experiments in the project that month. The third applies to one experiment across all its stages. Use a consistent currency and cost measure. The figures below illustrate Retail's [90-day forecast](#is-the-experiment-worth-running), with USD 30 spent and USD 20 reserved for other experiments this month.

| Limit | Illustrative calculation | Available before replay |
| --- | --- | ---: |
| Monthly budget | USD 300 less USD 30 spent and USD 20 reserved | USD 250 |
| Share of development cost | 5% of USD 5,000 in the previous closed month, less the same USD 50 | USD 200 |
| Share of expected gross savings | 40% of USD 480 for this experiment | USD 192 |

The USD 180 plan fits within USD 192. Retail reserves the USD 60 replay first. If it spends exactly USD 60, the hold becomes an expense. The remaining allowances are USD 190, USD 140 and USD 132. The USD 120 trial still fits if the replay passes and the other conditions hold.

If expected gross savings fall to USD 400 before the trial, the experiment limit drops to USD 160. After the replay, only USD 100 remains under that limit. Pause the USD 120 trial and show the USD 20 shortfall. Preserve the replay result and expense. An authorized person can consider a smaller valid trial, change the budget policy or stop the experiment.

### Applying the limits

- Show the selected development cost categories and reference period. Exclude improvement experiments from the percentage base so spending on tests cannot increase their own budget. Keep API equivalent separate from full cost.
- Include analysis, retries, unsuccessful tests and monitoring. Reserve each stage against all applicable limits in one operation. Record each expense once in the project ledger. A new month refreshes monthly limits while previous stages still count toward the experiment's savings limit.
- Recheck the forecast, outstanding reservations and authority before each stage. If a required input is unknown, explain the gap and pause automatic spending under that rule. A separately funded estimate can establish the missing evidence. Estimated savings never add funds to the project.
- Apply the [execution budget rules](pricing.md#budget-during-execution) to actual work. A forecast alone cannot guarantee a hard cap. Keep prior estimates and policy revisions so the team can explain a decision after costs change.

## Worked investigation

Quick Fix often triggers a second repair when an agent crosses a component boundary. One possible change attaches a narrowly scoped architectural Supervisor. Another runs a deterministic check on an existing contract before parallel implementation. Compare the options independently. Include the Supervisor's own calls and any extra time resolving its warnings.

For the second option, suppose 12 of 40 comparable cases needed integration repair. Nine involved different interpretations of an optional field. Replay old and proposed workflows on authorized snapshots under the same routes and tests. Keep the later fixes hidden from both versions and reserve cases the proposer did not use.

| Fictional replay | Existing v4 | Candidate v5 |
| --- | ---: | ---: |
| Started | 40 | 40 |
| Accepted in simulation | 36 | 38 |
| Integration repairs | 12 | 5 |
| Total API-equivalent USD, including failures | 72.00 | 68.40 |
| Equivalent USD per accepted result | 2.00 | 1.80 |
| Median elapsed minutes | 31 | 28 |
| Production incidents | Unknown | Unknown |

The simulated equivalent per success fell 10%. Actual expense, p95, CPU use and incident rates remain unknown. Ask the agent to exclude generated clients or test a smaller change. Show the revised denominator, exclusions and uncertainty. The team may approve one revision while declining a standing rule.

## Two independent approvals

A **workflow revision** changes work. An **automation rule** determines which future revisions can take effect automatically. A local agent can propose either. Store the exact diff, evidence set, alternatives, decision, scope, expiry and rollback history for each. A proposal cannot authorize itself.

### Who can authorize automatic changes

The project's settings and active [permissions template](orders.md#compose-the-template) determine who can approve an automation rule and how many approvals it needs. Show the effective requirement beside the proposal. A participant can see which project and workflow it covers, which version is under review, who has approved it and what is still missing. Contributing a computer or subscription gives no extra approval rights.

For example, Maya and Jo work on both Retail and Atlas. Both projects use Quick Fix. The following settings illustrate two possible project choices.

| Decision | Retail | Atlas |
| --- | --- | --- |
| Accept Quick Fix v5 for this project | One authorized participant | One authorized participant |
| Allow future low-risk revisions that meet a standing rule | Two distinct authorized participants | One authorized participant |

Maya can approve v5 for Retail and leave future revisions subject to review. If she also approves the proposed rule, Retail shows one of two approvals. Jo can complete the decision. The same rule in Atlas requires a separate decision there. Both projects can use the same template without sharing approval records.

Keep the project, template version, rule revision and each person's decision together. Count each eligible person once. Recheck authority before activating the rule and before using it for a new assignment. If a permission change invalidates an approval, show the missing approval and suspend automatic use. Preserve the earlier decision and running plans. A broader rule requires approval of its own revision.

An approved rule can authorize only matching changes within its scope. Required checks, machine offers, spending limits, merge rights and release authority still apply. The evidence for each candidate must independently satisfy the rule.

### Example of a rule for low-risk changes

The following optional rule illustrates one mechanism. These thresholds are fictional. The replay table alone provides too little evidence to satisfy it.

```yaml
rule: early-contract-check
revision: 2
status: proposed
scope:
  project: retail
  workflow: quick-fix
  template: web-feature
  risk: [low]
  operations: [insert_read_only_check]
  tools: [schema-check-v3]
requires:
  unchanged: [scope, permissions, data_destinations, required_checks,
              budget, model_routes, release_policy, target]
  extra_model_calls: 0
  max_extra_cpu_seconds: 30
  minimum_paired_cases: 40
  minimum_equivalent_improvement: 0.05
  maximum_failure_rate_increase: 0
  maximum_p95_increase: 0.05
  required_check_regressions: 0
action:
  trial_share_limit: 0.10
  minimum_mature_runs_per_arm: 50
  follow_up_days: 14
  expansion: repeat_checks_and_compare_incidents
  stop_on: [missed_required_check, serious_incident, budget_violation]
  expiry_days: 60
```

Evaluate the actual tool effects and semantic changes independently of the proposed description. Reject forbidden actions. Refer missing evidence, competing rules, additional model calls, expanded access, expired approvals and unmatched changes for review where allowed. A new external destination cannot slip through as a read-only check. Test a proposed rule against past approvals and counterexamples before activating it under the designated authority.

## Limited adoption and reversal

Suppose Maya and Jo approve the rule before a decision on v5. A later complete comparison shows 12 extra CPU seconds, 3% lower p95, unchanged required controls and all other conditions satisfied. The service can then assign v5 automatically to at most one in ten eligible new runs. Keep stable assignments, count exposure atomically and leave running plans intact. Compare the qualifying groups again after the specified follow-up. Expansion needs explicit authority in the rule or a separate decision.

Stop new assignments if monitoring fails or a stop condition fires. Restore the previous default, identify affected runs and freeze unsafe steps for explicit replanning. Restore a deployed product separately through [release recovery](hosting.md). Keep the signal, discussion, proposal, rule evaluation, activation, affected assignments, measured result and reversal connected. Apply the same process to project, team, permitted portfolio or platform operations within each audience.
