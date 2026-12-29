# What it costs to develop and operate a product

[Architecture](../design.md) · [AI ledger](pricing.md) · [Analysis](improvement.md) · [Reuse or build](reuse.md#before-implementing-anything-new)

The decision is whether a particular way of delivering a verified result uses fewer resources at acceptable quality and speed. Compare real alternatives for the same outcomes over the same window. Avoid inventing a baseline for what a human without AI might have done.

## Allocate a shared expense once

Register each AI provider invoice once by source, account, billing period and currency, even when several computers or teams use the account. Attribute direct metered API charges to the work that incurred them. For an AI subscription, distinguish usage through NightShift from outside activity, then split the attributable expense among projects, personal work and other beneficiaries.

1. **Estimate automatically where possible.** An authorized local adapter obtains available provider statistics. The service compares them with deduplicated NightShift usage for the same account, period and units. Use a reliable breakdown or comparable consumption totals. An unused quota, a reset timer or a team capacity reservation cannot establish a share of the invoice.
2. **Allow an owner estimate.** While the provider's breakdown is incomplete, the owner can enter or correct an estimate for the period. Show the effect before applying a percentage or amount. Keep the readings, correction, basis, author and time. Reject overlapping allocations and totals above the invoice. [Exact provider data](#when-provider-data-replaces-an-estimate) takes precedence once available.
3. **Keep unknown amounts visible.** Unmatched activity might be outside use or missing NightShift reports. Only classify outside use when supported by evidence or an explicit estimate. Leave the rest unallocated. If there is no reliable denominator, no usage or no comparable basis, do not divide by zero or distribute the full invoice across the visible projects.
4. **Split the attributable expense by API equivalent.** Use the [model rates for each request](pricing.md#official-rate-snapshots) to calculate each project's share. The same rule applies across all computers using the subscription. Splitting an allocation into features never adds to the original expense.

Reconcile the account after each update. NightShift allocations, outside use, explicitly assigned overhead and the unallocated balance must sum to the invoice, including rounding adjustments. Show provisional amounts while the period is open. Preserve previous calculations and explain any changes when new evidence arrives. Keep private activity and invoice details within the owner's permitted audience. A project sees its own allocation, method and uncertainty.

### When provider data replaces an estimate

If a provider report establishes the exact outside share for the same subscription and billing period, the service automatically replaces the owner's estimate and recalculates the affected allocations without waiting for approval. An account total alone cannot identify outside use. Partial data, a different period or an older report cannot displace a better-supported value.

Keep the original estimate and add a revision with the provider source, reporting period, time, previous and new shares and changes to project expenses. Notify the owner once about the correction and link to that history. Replaying the same report leaves the calculation and notification count unchanged. The correction changes how the invoice is distributed. Existing requests, token counts and their API equivalents remain intact.

### Project shares by API equivalent

For each subscription and billing period, sum the API-equivalent value of the requests funded by that subscription for each beneficiary. Include personal work and shared analysis in the denominator when they consume the same subscription through NightShift. Exclude other subscriptions, direct API charges and local inference funded separately.

`Project expense = attributable NightShift expense × project API equivalent ÷ total NightShift API equivalent on this subscription`

Price each request using its own model, token categories and applicable rate snapshot. Request counts, raw token counts, provider quota units and reserved percentages cannot substitute for API equivalent. If missing rates or a zero denominator prevent a reliable split, show the affected amount as unallocated until the calculation is supported. An unpriced call remains visible.

For example, suppose Retail and Atlas are the only two beneficiaries. Each sends 100 requests with 100,000 ordinary input tokens and 25,000 output tokens per request, with no caching. At the [fictional ledger rates](pricing.md#reproducible-feature-ledger), an A-7 request costs USD 0.40 in API equivalent and a B-3 request costs USD 0.20.

| Project | A-7 calls | B-3 calls | Total tokens | API equivalent USD | Share | Expense from USD 80 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Retail | 50 | 50 | 12,500,000 | 30 | 60% | 48 |
| Atlas | 0 | 100 | 12,500,000 | 20 | 40% | 32 |

Retail's share is `30 ÷ (30 + 20) = 60%`. Both projects used the same number of requests and tokens. Their model choices explain the difference in expense.

### One subscription as evidence arrives

Lee pays USD 100 for one month. Both computers report to the same account. Provider data helps determine how much of that invoice belongs to NightShift. The [60/40 split](#project-shares-by-api-equivalent) then applies to that amount. Each row replaces the previous calculation for the same invoice. All amounts are USD.

| Evidence available | Retail | Atlas | Outside NightShift | Unallocated | Total |
| --- | ---: | ---: | ---: | ---: | ---: |
| Only project receipts are available. Total account usage is unknown. | 0 | 0 | 0 | 100 | 100 |
| Provider reports 1,000 units. NightShift can match 800 to recorded activity. | 48 | 32 | 0 | 20 | 100 |
| Lee estimates that 15% of the month's total went to outside work. | 48 | 32 | 15 | 5 | 100 |
| A later breakdown links another 50 units to the same recorded NightShift requests. | 51 | 34 | 15 | 0 | 100 |
| The provider confirms that 900 units belong to NightShift and 100 to outside work. | 54 | 36 | 10 | 0 | 100 |

Zero in the first row means no expense has been assigned yet. Observed tokens, requests and API equivalents remain visible. The exact breakdown in the last row replaces Lee's estimate. The same requests still account for USD 30 and USD 20 in API equivalent. The additional USD 5 therefore splits into USD 3 for Retail and USD 2 for Atlas.

An example notification for Lee follows.

> **December subscription updated**
>
> Your provider confirmed 10% outside use for December, replacing your 15% estimate. NightShift's share rose from USD 85 to USD 90. Retail rose from USD 51 to USD 54 and Atlas from USD 34 to USD 36. Your total invoice remains USD 100. View allocation history.

## Value human attention

Estimate participation by person and step. The Human Involvement Factor (HIF) is the expected share of a step during which a person is reading, deciding, editing or intervening. A long unattended run can have zero attention. The factor is an estimate, with a method, author and revision. A team can use timers, manual entries and corrections instead, or record review time separately.

| Sequential example | Duration in minutes | HIF | Attention in minutes |
| --- | ---: | ---: | ---: |
| Discuss requirements | 15 | 100% | 15 |
| Analyze architecture | 60 | 30% | 18 |
| Repair code | 120 | 5% | 6 |
| Overnight checks | 180 | 0% | 0 |
| Total | 375 | | 39 |

At USD 100 per hour, `39 / 60 × 100 = 65`. With USD 8 of estimated actual AI expense and USD 2 of infrastructure, this independent example costs USD 75. The equivalent value of model work is reported alongside it. The 375 minutes describe elapsed sequential work, while the human contributes 39 minutes.

For overlapping work, split time at interval boundaries and cap attention per person at available minutes. Two simultaneous ten-minute reviews each claiming 80% cannot produce sixteen attended minutes for one developer. A proposed proportional correction assigns five to each if there is no better evidence. Show the original estimates and allow correction. Count separate people independently. A confirmed time entry replaces overlapping estimates. The platform needs no continuous surveillance of other applications.

## Configure the project calculation

Include selected categories such as AI, labor at project-specific rates, occupied compute, device depreciation and energy, hosting, databases, CI, storage, third-party services, contractors, marketing and custom items. Support recurring and one-time entries, shared resources, rate history and reusable templates. Keep direct incremental cash, allocated period expense and monetized labor available separately. Identify assumptions and missing categories behind any total.

Measure cost per accepted result as total comparable work including failures divided by accepted results. With none accepted, display spend and zero completions with an undefined ratio. Pair the figure with follow-up defects, elapsed time, waiting, confidence and intervention. A lower token count can conceal expensive manual repair.

For [workflow experiments](improvement.md#is-the-experiment-worth-running), separate the one-time cost of testing from the recurring cost of the proposed workflow. Estimate gross savings from the expected number of eligible future results and the reduction in full cost per result. Deduct experiment costs once. Show the break-even volume when the reduction is positive. Reconcile forecasts against observed results over the same period, including abandoned experiments and later repairs.

## The cost of running NightShift

The [shared website and self-hosting](engine.md#two-free-ways-to-use-nightshift) are both free of NightShift fees. The operator bears the cost of running the service. A participant may still incur AI provider charges or use a teammate's permitted capacity. Keep three views separate.

- **Developer or team.** Compare routes, subscription use, donated capacity, workflow changes and library maintenance with similar work. A project quota contribution by a teammate is a resource record. Settling money requires a separate agreement.
- **A customer engagement.** A software factory is an ordinary team. It may offer a fixed quote, a token-based contract, support or hosted operation. Track scope, version, payer, included services, ceiling, approvals and actual invoice terms if applicable. The project can also omit invoicing and hosting entirely.
- **Operating the installation.** Track servers, storage, backups, traffic and maintenance per period. NightShift covers the shared website's operating costs. Keep those expenses in the operator's records without adding them to a participant's spending. A self-hosting team can allocate its own expenses to projects. Count each expense once across direct and allocated totals.

For example, a self-hosting team pays USD 24 for a server and USD 6 for backups in one month. If the team allocates 60% to Retail and 40% to Atlas, the projects receive USD 18 and USD 12 in overhead. Those two entries account for the original USD 30 once. The NightShift fee is zero. AI provider charges and hosting the team's delivered applications have separate records.

Record client revenue only from actual agreements. The gap between API equivalent and expense alone cannot demonstrate savings. Compare completed outcomes on the same basis, including maintenance, unsuccessful work and the overhead of NightShift itself.
