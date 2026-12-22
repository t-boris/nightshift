# Improving the production workflow

[Architecture](../design.md) · [Workflow execution](workflows.md) · [Routing](routing.md) · [Validation](validation.md)

**Decision.** NightShift should examine the results of real orders and suggest improvements to how the factory works. AI also proposes rules for which improvements can take effect automatically. Some changes should go live without waiting for an operator. Others need a decision, with the option to discuss the evidence and alternatives with AI.

This document proposes a way to enforce that distinction. In the initial design an operator approves the boundaries of automation. The Engine then applies qualifying changes within those boundaries. A new suggestion cannot give itself permission to run.

## Two different things can change

| Object | Example | Effect of adoption |
| --- | --- | --- |
| Workflow revision | Run a deterministic interface check before launching two implementation tasks | New matching orders can use the revised sequence |
| Automation rule revision | Allow insertion of a bounded, read-only check on an existing artifact under specified conditions | Future proposals matching the approved rule can advance automatically |

Both have an author, exact diff, rationale, evidence set, scope, version, decision and reversal history. Each can be reviewed independently. A new workflow version cannot rewrite the rule evaluating it. A new rule cannot retroactively validate a deployment.

```mermaid
flowchart TD
    History["Orders, retries and later incidents"] --> Analysis["Find repeated failure or delay"]
    Analysis --> Proposal["AI proposes a revision and evidence plan"]
    Analysis --> Rule["AI proposes or revises an automation rule"]
    Rule --> Replay["Test rule against historical decisions"]
    Replay --> Owner["Operator reviews scope and exceptions"]
    Owner --> Rules["Active versioned rules"]
    Proposal --> Test["Factory-funded comparison"]
    Test --> Gate{"Evidence sufficient and required checks intact?"}
    Gate -->|No| Hold["Reject, revise or collect more evidence"]
    Gate -->|Yes| Match{"Eligible under active rules?"}
    Rules --> Match
    Match -->|Yes| Trial["Automatically activate within allowed scope"]
    Match -->|Review| Discussion["Operator decision with optional AI discussion"]
    Discussion -->|Revise| Proposal
    Discussion -->|Approve exact revision| Trial
    Discussion -->|Decline| Hold
    Trial --> Watch{"Outcomes within limits?"}
    Watch -->|Yes| Expand["Expand as authorized"]
    Watch -->|No| Restore["Restore previous default and open investigation"]
```

## Measure the complete result

Record template family and version, adapted plan digest, step IDs, actual edges, policy versions, task types, complexity known at intake, route, reuse mode, queue delay, active time, checks, failure category, operator actions, posted usage, final outcome and release ID. Associate later incidents with the affected release and attribution confidence. Retain the original observation window and sample definition.

| Question | Measure | Avoid a misleading improvement |
| --- | --- | --- |
| How much work reaches production? | Verified and independently exportable orders divided by all eligible started orders | Show pauses, abandoned orders and failed releases separately |
| What does success cost? | Total paid work across the cohort divided by verified deliveries, computed for both customer value and factory cost | Include failed attempts and orders with zero deliveries in the numerator. Mark a zero denominator undefined. |
| Where does time go? | Median and p95 time to verified delivery, critical path, queue, processing and customer wait | Report incomplete work, sample sizes and wait time separately |
| Is quality preserved? | First-pass acceptance, reopenings, rollback rate, escaped defects by severity during a fixed follow-up period | Compare only mature follow-up windows and show missing observations |
| Did automation help? | Operator minutes, number of interventions and exception reasons per start | Count manual rescue, skipped work and policy exceptions |
| Did the change shift work elsewhere? | Rework on downstream steps, missed checks, hosting incidents and library maintenance | Evaluate the whole workflow alongside local step savings |

Stratify by product type, risk, task size, codebase maturity, reuse availability and runtime changes. Do not compare a month of simple static edits to a month of new applications. Distinguish a model upgrade from a workflow improvement. Retain sample counts, uncertainty and alternative explanations. A correlation is a reason to test a change.

## Worked investigation

In a fictional set of 40 comparable feature orders, 12 required integration rework. Nine of those involved the client and server interpreting an optional field differently. An AI analyst links those nine failures to the step where both branches received the same draft contract. The analyst proposes two alternatives.

1. **Check the contract earlier.** Run the existing read-only schema checker against the approved interface before parallel work starts. Preserve existing integration tests. This is eligible for automatic adoption if an active rule covers the exact change.
2. **Generate a new interface with an agent.** Add a model call, give the agent a write permission and change what both branches receive. That changes cost, authority and semantics. Send it for review.

Replay the first alternative on authorized snapshots with the same route versions, baseline, tools, test fixtures and evaluation criteria. Hide later fixes from both runs. Use a reserved set of cases that the proposal author did not tune against. Record reruns for variable model outputs. The factory pays for both arms, including unsuccessful trials.

| Illustrative paired trial | Existing v4 | Candidate v5 |
| --- | ---: | ---: |
| Cases started | 40 | 40 |
| Passed simulated delivery and export | 36 | 38 |
| Integration repairs | 12 | 5 |
| Author-rate value of all replay calls | $72 | $68.40 |
| Value per simulated success | $2.00 | $1.80 |
| Median elapsed time | 31 min | 28 min |
| Post-release incidents | Unknown | Unknown |

These invented results support a limited trial if policy permits. A replay cannot establish production reliability. A missing incident history cannot be counted as zero defects. Report replay, staging and live outcomes separately.

## Rules proposed by AI

Look for families of similar decisions with consistent outcomes. For example, an analyst might find repeated operator acceptance of early read-only checks, plus a counterexample where a new checker sent data off the machine. Propose a narrow permission, show the counterexample, estimate avoided review time and replay the predicate over prior proposals. Show false approvals, false referrals and the records behind each.

Run the analysis after a configured number of comparable completed orders, on a scheduled review, or when an incident exposes a bad decision. Deduplicate proposals by template, change type and evidence window. The analyst can propose tightening, suspending or retiring a rule as well as introducing one. A proposed relaxation still follows the existing approval process.

| Change observed by the Engine | Example action under an approved policy |
| --- | --- |
| Insert an already qualified read-only check before expensive work | Automatically try the new order of steps and expand under measured limits |
| Run two independent, read-only checks in parallel with unchanged resources and outputs | Apply automatically to the allowed scope if tests demonstrate equivalent results and shorter elapsed time |
| Skip a required check, change the scope of an approval or send data to a forbidden destination | Block the proposed plan |
| Add a paid model call, raise concurrency limits or use a newly permitted host | Require an operator decision and any affected project authorization |

A proposed rule includes its exact match criteria, protected properties, comparison method, evidence threshold, maximum scope, expiry and rollback triggers. This example is a design fixture. Its numerical thresholds are provisional.

```yaml
rule: early-contract-check
revision: 2
status: proposed
scope:
  template: web-feature
  project_risk: [low]
  operations: [insert_read_only_check]
  approved_tools: [schema-check-v3]
requires:
  unchanged: [customer_scope, permissions, data_destinations, release_policy,
              required_checks, spend_limit, hosting_target, model_routes]
  extra_model_calls: 0
  max_extra_cpu_seconds_per_run: 30
  minimum_paired_cases: 40
  required_check_regressions: 0
  minimum_relative_value_per_success_improvement: 0.05
  maximum_failure_rate_increase: 0
  maximum_p95_time_increase: 0.05
action:
  eligible: auto_limited_trial
  maximum_share_of_new_eligible_orders: 0.10
  expansion:
    eligible: auto_default_for_matching_scope
    minimum_mature_orders_per_arm: 50
    follow_up_days: 14
    maximum_escaped_defect_rate_increase: 0
    require_comparison_thresholds_again: true
  otherwise: review
  stop_on: [required_check_bypassed, serious_incident, budget_violation]
  expiry_days_after_activation: 60
```

The illustrative table omits p95, CPU and other required evidence. It cannot by itself pass this rule. For approval, bind the exact rule digest to an operator identity and scope. Test it against an allowed early check, a checker with a new network destination, a removed test and an incomplete comparison. Render the rule in ordinary language alongside the machine-readable form.

### One rule, two outcomes

Suppose the operator has activated this exact rule. A subsequent report on the paired cases confirms that the qualified checker used at most 12 extra CPU seconds, p95 fell by 3%, all protected properties were unchanged and no mandatory check regressed. The simulated value per success fell 10%. The Engine automatically assigns v5 to at most one in ten eligible new orders.

After 500 eligible starts, suppose 50 trial orders and 450 baseline orders have complete 14-day follow-up. In this fictional example the live comparison again clears every threshold, including cost per delivery, latency and failures. Neither group has an escaped defect. No stop condition fired and the rule is still active. The Engine makes v5 the default for the low-risk projects covered by that rule without asking the operator again. It records the matched rule, evidence and previous default.

If the next proposal also enables external reporting in the checker, the data destination has changed. Even with identical savings the rule does not apply. The operator can ask AI to produce a local-only alternative. If the proposed destination is forbidden by the project, the Engine blocks it outright.

## Decision order and discussion

1. Calculate the semantic changes between the current and proposed templates. Derive permissions, tool effects, dependencies and budget bounds from registered capabilities. Never rely solely on the author's classification.
2. Block invalid plans, weaker mandatory protections or forbidden data access. A discussion cannot override a project restriction. Missing evidence keeps the candidate out of automatic activation.
3. Evaluate the current rules at decision time. An explicit prohibition wins. Ambiguity, expiry, a changed baseline, competing rules or an unmatched change sends the case to review. A matching active rule with complete evidence starts the permitted rollout automatically.
4. Present the diff, trigger cases, alternatives, benefits, risks, unknowns and projected impact on current customers. The operator can ask the AI to explain a failure, exclude one project category, test a smaller edit or propose a new standing rule.
5. Retain the discussion with the proposal. Record accept, reject, request evidence, narrow scope or defer as structured decisions. A material revision creates a new digest and repeats affected checks. A conversational suggestion alone never changes the active version.

**Example discussion.** An operator asks, “Would the gain survive if we excluded projects with generated clients?” The analyst reruns both comparisons on that subset, reports the new denominator and lists excluded cases. If there are too few cases, the analyst can propose a narrower trial or gather more examples. The operator may approve the exact workflow once and decline the proposed standing rule.

## Activation, observation and reversal

Assign eligible **new** orders to the trial using a stable order assignment and an atomic exposure limit. Record which rule or decision selected each version. An order runs one production workflow. Keep parallel experiments isolated from billing and live side effects. Preserve the baseline for comparison. Never move in-flight orders just because a new default exists.

Compare live outcomes at agreed intervals, including later incidents. Expansion requires the evidence, maturity window and authority specified for that rollout. A trial-only rule cannot authorize expansion. If sampling or monitoring cannot enforce its limits, stop assigning new cases. Rule expiry stops new automatic decisions. Existing versions retain their recorded authority unless a safety stop or explicit withdrawal applies.

On a stop condition, suspend the rule or revision as appropriate, set the previous approved template as the default, identify affected orders and evaluate their safety individually. Freeze unsafe steps and replan explicitly. Reverting a template cannot undo an already deployed product. Use [release recovery](hosting.md) for a live incident.

Keep an audit trail from signal to evidence, proposal, rule evaluation, decision, activation, assignment, outcome and reversal. The operator can disable automatic adoption without interrupting ordinary delivery.
