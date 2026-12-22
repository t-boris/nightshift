# What the customer buys

[Architecture](../design.md) · [Usage and pricing](pricing.md) · [Order agreement](orders.md)

We operate NightShift as a development and operations business. We purchase eligible subscriptions, own or rent capacity, maintain the reusable library and run the delivery process. A customer can order a product without operating our cluster or buying an agent subscription. The repository's open-source license and the commercial terms for a customer project are separate decisions.

## Two agreements over one project

| Agreement | Customer decision | Evidence on the statement |
| --- | --- | --- |
| Development order | Approve scope, estimate, maximum spend, acceptance checks and target | Every attributable model call, including analysis after authorization, review, errors and retries, valued at the author's tariff |
| Ongoing service | Select hosting, maintenance, support and an allowance or arrangement for further changes | Period, responsibilities, recurring price, consumption, any included work and separately approved excess |

The customer can move the product away. Record the exit terms, support period, source and data export, remaining provider obligations and account ownership when agreeing on the target. A transfer of the application should not depend on continued access to our build system.

An estimate is a forecast. The limit is the authority to spend. A customer who approves a $30 limit and consumes $18 of eligible calls sees $18 of token charges. If a next attempt could exceed the remaining $12, the Engine stops before dispatch and offers a smaller plan, a new authorization or closure with the evidence collected so far. A failed task still has a cost.

Keep subscription revenue, development charges and pass-through hosting costs separate. Assign each call to one payer and one agreement. For example, a support fix covered by the subscription appears as included usage. If a feature falls outside coverage, open a linked order for approval. The exact allowances, overage terms, markup and prices remain open.

## Three amounts to preserve

| Amount | Inputs | Use |
| --- | --- | --- |
| Author-rate value | Measured token categories and a time-specific author tariff | Reproducible value of model usage, including local execution |
| Customer amount due | Chargeable usage, included credits, contracted service items, adjustments and any explicitly agreed fee | Invoice and remaining authorized spend |
| Factory cost | Provider charges, allocated subscriptions, machines, operator time, storage, network and operations | Profitability, capacity planning and decisions to invest in reuse |

Do not treat the difference between token value and an API bill as profit. Report per-order direct cost and fully allocated period cost separately. Show estimated, measured and unallocated expenses explicitly.

### Allocating shared capacity

1. Record the subscription invoice once for its billing period and account pool. Meter the eligible work on that pool, including internal qualification jobs.
2. Prefer a measured provider consumption unit. If unavailable, choose and label an allocation rule such as occupied agent minutes. Allocate the period cost in proportion to those units. A completely idle pool remains overhead. Keep unapportioned capacity and rounding differences visible.
3. For owned hardware, meter energy where possible, allocate machine depreciation and maintenance over available capacity, and attribute occupied device time to jobs. Charge idle capacity to overhead. Record the amortization rule and effective period.
4. Keep raw expenses distinct from allocated entries. Verify that allocations plus unallocated balances reconcile to the original expense. Never add the original invoice again to the allocated total.
5. Link human interventions to their order or internal job. Report both elapsed and active operator minutes. A low token bill can conceal costly manual rescue work.

For example, a fictional $100 subscription used for 1,000 occupied minutes allocates $4 to an order with 40 minutes. That allocation changes if the pool has different utilization next month. It cannot change an issued customer statement.

## Where savings appear

| Intervention | Customer effect | Factory effect |
| --- | --- | --- |
| Reuse a tested package | Fewer calls for generation and repair. No charge for hypothetical tokens saved. | More throughput after extraction and maintenance costs |
| Choose a less expensive capable model | Lower author-rate value if retries do not erase the difference | May change wall time, capacity and incident cost |
| Run the identical model locally | Same bill for identical usage and tariff | Different marginal cost, queueing and capital cost |
| Use a deterministic validator | No model tokens for that operation | Compute and maintenance still count |
| Improve a workflow | Fewer failed attempts or shorter lead time when validated | Fewer operator interventions and more available capacity |

The factory finances library extraction, model qualification, workflow experiments and infrastructure improvements. Separate budgets prevent failed experiments from entering customer orders. A component's estimated savings are an analytical comparison with similar work, never an invoice item.

## Test the promise against direct development

Use the same small portfolio of tasks, starting repositories, acceptance checks, export requirement and time horizon for both routes. Include an initial build, a change and a failed deployment. Record the direct user's prior experience and the manual work required to reach the same result. Include failed or abandoned tasks in completion rates.

- **Direct route.** Record the actual subscription price for the period, any extra capacity, tools, hosting and hours spent. Report a new subscriber and an existing subscriber with spare capacity as separate cases. For a portfolio, count the monthly fee once.
- **NightShift route.** Sum actual order charges, contracted subscription and comparable hosting over that period. Report customer time and factory intervention separately. Exclude experimental replays from customer totals.
- **Outcome.** Publish completion rate, total outlay, time to verified delivery, repeat change cost, defects during an equal observation window and export success. Show cash-only results before any monetized time estimate. Compare development-only and fully operated costs on matching scopes.

One useful break-even test is a fictional $20 monthly direct plan with enough capacity and two $6 NightShift orders. With equal hosting and no other charges, we would save the customer $8 that month. Four such orders cost $24. An existing subscriber may have zero additional cash cost. The claim is conditional on the workload and measured quality. There is no price advantage established yet.
