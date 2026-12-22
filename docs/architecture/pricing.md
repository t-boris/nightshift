# Usage ledger and model pricing registry

[Architecture](../design.md) · [Economics](economics.md) · [Agent evidence](agent-adapters.md) · [Engine](engine.md)

Every billable model call needs three independently inspectable facts. Which model actually ran? How much did it consume? Which official tariff from its author applied at the time? These facts apply equally to local, API and subscription execution.

## Register a tariff before offering a route

Proposed records for the pricing registry follow.

| Record | Fields |
| --- | --- |
| Model identity | Author, exact model ID, revision, variant, local artifact identity where applicable, evidence of mapping to the billed model |
| Price source | Official author URL, captured source reference and digest, fetched time, effective interval, approval status |
| Tariff version | Currency, unit size, exclusive categories, context tiers, cache rules, applicable service class, calculation rule version |
| Runtime mapping | Adapter build, reported ID, alias resolution history, supported categories and bounds, qualification evidence |

Collect and compare changes to the author's published API tariff. Review ambiguous changes. Preserve the original source and close the prior effective interval instead of overwriting it. Select the exact tariff effective at each call's start, in UTC. A later retry may use a different tariff. A quote stores its forecast rates separately.

An aggregator's offer, the cost of electricity and the price of a similar model cannot fill a missing author price. A local variant or quantization needs a documented, accepted mapping. Pricing a model without an official rate is an open business decision. Keep unmatched routes out of customer billing and allow separately funded qualification.

## Capture actual usage

The raw source may be one event per model call, cumulative session reports or a final summary. Each adapter must declare what it can prove. Preserve the source reference and normalization version. Do not retain customer prompts merely to calculate a bill.

| Field group | Minimum evidence |
| --- | --- |
| Attribution | Tenant, project, order or internal job, agreement, payer, plan revision, task, attempt, worker, role, runtime and version |
| Identity | Provider account reference, session, invocation, call ID or durable sequence, actual model revision, start and end times |
| Units | Native counters, mutually exclusive normalized units, cache reads and writes, reasoning inclusion rule, applicable tier and context size |
| Reliability | Source ID, evidence reference, observed or unresolved status, adapter version, duplicate key |
| Valuation | Tariff ID, rule version, currency, amount at full precision, reservation, posting or correction ID |

For cumulative reports, retain the last accepted checkpoint per invocation and model. Convert monotonic increments only once. A reset or conflicting report requires reconciliation. Never sum both a final session total and its constituent events. A replayed event has no financial effect. A genuine second model call on a failed task has a new identity and counts.

If input includes cached input, subtract cache reads before pricing ordinary input. If reasoning is included in output, avoid billing those units twice. Where a provider applies a tier to the entire request, evaluate the tier before pricing categories. Preserve the original unit definition for each tariff.

## Budget protocol

1. Estimate each candidate's plausible cost for planning. For dispatch require an enforceable **upper bound** on the authorized call or batch. Reserve that amount in the same transaction as the attempt. A forecast alone cannot enforce a hard cap.
2. Check available funds as authorized limit less settled charges and all active or unresolved holds. Concurrent workers contend on the same budget. Account quotas and local capacity require separate reservations.
3. Constrain agent calls, retries, model substitutions and context to the authorized envelope. Before a new call or tariff change, recheck coverage. If a runtime cannot enforce the bound, use a bounded mode or exclude it from capped orders.
4. On verified usage, move the corresponding amount from hold to posted charges and release any unused amount once the attempt is reconciled. Failures, cancellations and timeouts do not erase calls already made.
5. If final usage is missing, preserve the unresolved hold and pause dependent spend as necessary. Recover the provider/session record. Keep estimates and disputed charges out of finalized invoices. An operator can record a documented factory write-off for unrecoverable evidence.
6. A limit increase requires a new authorization record. A budget stop cannot prevent essential recovery of an already active production incident. Use a separate prearranged operations allowance or factory emergency budget.

Maintain append-only entries for holds, releases, debits, reversals and credits. Corrections reference their originals. Store decimal amounts and integer counters. Aggregate in the agreement currency before rounding once for presentation. If conversion is necessary, persist the agreed source, time and rate. Do not silently mix currencies.

## Worked statement

The following **fictional** author rates are in USD per million tokens. All input columns below exclude cache reads. No markup or allowance is assumed.

| Tariff | Input | Cache read | Output |
| --- | ---: | ---: | ---: |
| A-7 | 2.00 | 0.50 | 8.00 |
| B-3 | 1.00 | 0.25 | 4.00 |

| Task and attempt | Model tariff | Route | Input | Cache read | Output | USD |
| --- | --- | --- | ---: | ---: | ---: | ---: |
| Plan 1 | A-7 | Subscription | 20,000 | 4,000 | 1,000 | 0.050 |
| Implement 1, failed | B-3 | Local | 32,000 | 8,000 | 4,000 | 0.050 |
| Implement 2 | B-3 | Local | 12,000 | 8,000 | 1,500 | 0.020 |
| Review 1 | A-7 | API | 10,000 | 4,000 | 1,000 | 0.030 |

For the failed attempt, the customer can reproduce `(32,000 × 1 + 8,000 × 0.25 + 4,000 × 4) / 1,000,000 = $0.050`. Model A totals $0.080 and model B totals $0.070. The order totals **$0.15**, including the failed attempt. A $0.20 limit leaves $0.05. A proposed next attempt with a $0.06 bound must wait.

The customer can expand any row to see the task, reason for retry, timestamps, actual model, rate source, units, arithmetic, result and remaining budget. Provide machine-readable usage and tariff exports with stable IDs. Internal subscription allocations and credentials stay outside this export.

## Reconciliation tests

- Deliver the same usage event twice, then a final cumulative summary. Expect one charge.
- Crash after a call, before receipt. Recover the original record while the hold is live.
- Change the tariff between attempts. Reproduce both charges from their own snapshots.
- Run an internal evaluation on identical input. Its customer amount is zero.
- Submit two $0.04 reservations against the final $0.05 concurrently. At most one succeeds.
- Ask a runtime to switch to an unpriced model. Reject the switch or isolate the result for reconciliation before any charge.
