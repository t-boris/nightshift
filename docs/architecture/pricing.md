# Requests, tokens and the two AI cost measures

[Architecture](../design.md) · [Full cost](economics.md) · [Capacity](routing.md) · [Worked feature](../example.md)

Every project header shows **tokens, model requests, API Equivalent Cost and Estimated Actual Cost** over the selected period. Include coverage and freshness. A click opens the activities, features, roles, models and individual attempts behind the total. Even a cancelled step can consume resources.

## What one number means

| Measure | Calculation | Interpretation |
| --- | --- | --- |
| API Equivalent Cost | Sum normalized usage categories at the model author's applicable official API rates | Comparable value for API, subscription and local inference when a valid rate exists |
| Estimated Actual Cost | Direct metered AI expenses plus the share of paid subscriptions attributable to the work | Split each subscription's attributable expense by [API equivalent](economics.md#project-shares-by-api-equivalent). Display settled and provisional components separately. |
| Full development cost | Estimated actual AI expense plus allocated human work, infrastructure and selected additional costs | [Project economics](economics.md) over a stated scope and period |

The first two are parallel views of the same work. Never add them. Hardware and energy for local inference belong in the infrastructure breakdown unless already included in a metered fee. A missing API comparison does not erase known expenses. No measure automatically determines a customer price or a debt to another developer.

## What the developer sees when data is incomplete

| Evidence available for a run | API equivalent | Estimated actual AI expense |
| --- | --- | --- |
| Metered API with measured calls and a discounted provider receipt | Official author rates for the calls | Attributable provider charge after the documented discount |
| Two computers using one subscription | Sum of measured calls across both | One allocation from the shared account for the period |
| Subscription also used outside NightShift | Price each observed project call where possible | [Reconcile provider data and owner corrections](economics.md#allocate-a-shared-expense-once). Show the unknown balance separately. |
| Local inference with a matching published model and no metered fee | Official rate for the identified model | Zero direct model fee if confirmed. Show machine costs separately. |
| Local variant with no valid price mapping | Unpriced, with known request and token counts retained | Report known expenses independently |
| External edit with no agent telemetry | Unknown | Unknown unless separately documented |

Keep the coverage of requests, tokens and each valuation independent. A developer might know the period invoice while lacking enough information to allocate it to a feature. A report should identify the missing evidence, allow inspection of the available receipts and show when a later correction changes a subtotal. Do not expose another person's private invoices or session contents through the drill-down.

## The smallest reliable record

A **model request** is one invocation of a model. A user's prompt can trigger multiple requests, tool executions, summaries and retries. Record these categories separately. An attempt is one effort to complete a step. A session can span several steps. A call made by a Supervisor belongs to its own activity and the same beneficiary as the supervised work unless explicitly funded separately.

| Record group | Fields to retain when observable |
| --- | --- |
| Scope | Personal, team, Discovery or project beneficiary, activity, conversation and source range, work item, requirement, run, plan version, step, attempt and role |
| People and equipment | Initiator, resource owner, operator interventions, machine, runtime build, route and account reference |
| Identity | Session, invocation, provider request ID or stable sequence, event ID, actual model, variant, timestamps and outcome |
| Usage | Native counters, exclusive normalized categories, cached reads and writes, reasoning inclusion, tool calls and relevant context tier |
| Provenance | Source reference, precision, counter scope, normalization version, diagnostic gap, coverage interval and correction lineage |
| Money | Rate snapshot, currency, units, expense reference, allocation method, budget measure, reservations, postings and corrections |

Preserve the finest verified granularity. A summary for an entire session cannot prove a price per request. Mark unknown counts, estimates, unpriced usage and pending reconciliation distinctly. A known zero requires evidence. Show a partial total such as “17 observed requests, 2 sessions missing counts” and identify the missing intervals.

Aggregate an event once by its stable identity. A second delivery changes nothing. A real retry has a different request ID and counts. For cumulative data track the accepted watermark per invocation, model and counter type. Reports of 100, 160 and 160 units add 100, 60 and 0. A counter reset or contradictory final total requires reconciliation. Never combine a session summary with its already counted details. Keep raw evidence separate from derived values so corrections can reference the originals.

For [team communication](collaboration.md#from-a-message-to-a-decision), distinguish sending a message, analyzing a group of messages and linking the result to a feature. Only the analysis makes model requests. Count their usage once across the conversation and work item. A financial report can show the authorized expense without exposing private message text, participants or restricted thread titles.

## Official rate snapshots

Store model author, exact identity, variant mapping, service class, official source URL, captured evidence, effective interval, currency, unit size, tiers and calculation rule. A proposed convention selects the tariff at request start in UTC. A retry can cross a price change. Preserve both snapshots as well as the earlier forecast. Evaluate context tiers on the applicable request size before multiplying disjoint categories.

If reported input includes cache reads, remove that subset before charging ordinary input. Do the same for any included cache writes. If reasoning tokens are part of output, count them once. Preserve vendor-specific units where normalization has no reliable equivalent. For local variants, require a defensible mapping to a published rate. With no match, show unpriced usage and measured quantities. Do not substitute a similar model. A hard API-equivalent ceiling requires a bounded, priceable route.

## Reproducible feature ledger

All values below are invented. Each row represents one actual model request. Input excludes cache reads. Output includes reasoning. There are no cache writes in this example.

| Tariff | Ordinary input USD per million | Cache read | Output |
| --- | ---: | ---: | ---: |
| A-7 | 2.00 | 0.50 | 8.00 |
| B-3 | 1.00 | 0.25 | 4.00 |

| Request | Work | Supplier | Access | Tariff | Input | Cache read | Output | API USD | Actual AI USD |
| --- | --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| C1 | Plan | Lee | Subscription L | A-7 | 20000 | 4000 | 1000 | 0.050 | 0.020 |
| C2 | Implement, failed | Lee | Subscription L | B-3 | 32000 | 8000 | 4000 | 0.050 | 0.020 |
| C3 | Repair | Lee | Subscription L | B-3 | 12000 | 8000 | 1500 | 0.020 | 0.008 |
| C4 | Supervisor | Jo | Subscription J | A-7 | 10000 | 4000 | 1000 | 0.030 | 0.015 |
| Total | Four requests | | | | 74000 | 24000 | 7500 | 0.150 | 0.063 |

The failed request contributes `(32000 × 1 + 8000 × 0.25 + 4000 × 4) / 1000000 = 0.050`. A-7 accounts for USD 0.080 and B-3 for USD 0.070. The four requests total **105,500 tokens**, USD **0.150** equivalent and USD **0.063** allocated AI expense.

For this closed-period example, L cost USD 100 across USD 250 of measured equivalent work and J cost USD 60 across USD 120. Complete coverage and proportional allocation give factors 0.4 and 0.5 respectively. Thus L contributes `0.120 × 0.4 = 0.048` and J contributes `0.030 × 0.5 = 0.015` in estimated actual AI expense. The invoices are included only through allocation. Their totals must never be charged again to this feature.

With [partial coverage](economics.md#one-subscription-as-evidence-arrives), divide the attributable expense by the corresponding API-equivalent total for that account and period when the split is supported. [Exact provider data automatically replaces the owner's estimate](economics.md#when-provider-data-replaces-an-estimate) of outside use. Recalculate the attributable expense and keep the same project weights when the underlying calls are unchanged.

## Budget during execution

1. Before launch, estimate requests, input and output, time, likely retries, attention, uncertainty and both costs. Let a user select the measure, currency, warning behavior and whether a limit is hard. Token, request, duration and iteration limits can coexist.
2. For each hard limit, compute available authority as limit less known consumption and remaining active or unresolved reservations. Reserve enforceable upper bounds alongside capacity before dispatch. An estimate that may change at month end cannot enforce a hard cap. Use a provable conservative bound or offer a separately authorized advisory budget.
3. Meter while running. Convert the consumed part of a hold to actual usage once. Do not subtract the same amount twice. Recheck rates, model substitutions, account permissions and remaining limits before further calls. Recalculate forecasts when the plan changes.
4. Release the unused balance only after reconciliation. Keep unresolved holds for missing receipts. Cancelled and failed attempts retain their real consumption. Record adjustments as linked entries. An increase in authorized spend needs a separate decision.
5. Show the reason for a stop, remaining budget, eligible smaller plan, permitted alternative or request to raise the limit. Replanning cannot erase earlier expenses or mandatory quality checks.

With a USD 0.200 **API-equivalent** limit, the fixture has USD 0.050 remaining. A new step bounded at USD 0.060 must wait. If two machines each ask for USD 0.040 concurrently, at most one gets a reservation. An actual-expense budget would have different inputs.

For [workflow experiments](improvement.md#budget-for-workflow-improvements), check the project's monthly allowance, its development spending limit and the experiment's savings limit wherever enabled. A single reservation can reduce the available amount under several limits. Settling it creates one expense. Report the limiting condition and the shortfall before starting a stage.

Keep integer counts and decimal money. Sum before display rounding. Retain original currency and dated conversion evidence if a report converts it. Export permitted usage, rates, calculations, corrections and coverage with stable IDs, excluding secrets and unnecessary prompt text.
