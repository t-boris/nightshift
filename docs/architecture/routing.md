# Adaptive choice of agents and models

[Architecture](../design.md) · [Adapter contract](agent-adapters.md) · [Pricing](pricing.md) · [Workflow learning](improvement.md)

The scheduler chooses an execution route for a particular step, at a particular time, under a particular agreement. Its first question is whether a verified artifact or ordinary tool can satisfy the step. The next question is which eligible combination of role, runtime, model, account and worker is likely to deliver an accepted result economically.

## Filter before comparing prices

1. Match required platform, toolchain, data location, privacy, role independence, model context, deadlines, language and artifact type.
2. Enforce account permissions, model qualification, exact tariff availability, measurable usage and hard spend bounds. Apply project exclusions and current incidents.
3. Check current capacity across worker slots, inference devices, provider quotas and spend holds. Consider queue delay before choosing a nominally fast model.
4. Require the applicable quality floor, with conservative estimates for small samples. If no route qualifies, return the reasons and possible remedies. Do not lower mandatory checks to obtain a match.

Save candidates and exclusions with the decision. A local model may be the only permitted option for private data. A paid model may be cheaper for the customer if it avoids repeated failures.

## Compare whole strategies

A proposed default ranks eligible strategies by expected customer charges through independent acceptance, subject to quality and delivery constraints. Use time and factory cost as secondary criteria within agreed tolerances. Record the weights or ordering in an explicit policy. A higher internal margin cannot silently override a customer's cost preference.

For one fallback, expected customer charge is the initial attempt and verification cost plus the probability of needing fallback times the expected remaining cost **given that failure**. Estimate the fallback from comparable failed cases where possible. Carry prior context, repeated checks and escalation overhead into that estimate. A hard reservation always uses the authorized bound for the next attempt.

| Fictional strategy | First try including checks | Probability of escalation | Cost after escalation | Expected charge |
| --- | ---: | ---: | ---: | ---: |
| Local first, then stronger agent | $0.12 | 20% | $0.90 | $0.30 |
| Stronger agent first | $0.60 | 5% | $0.80 | $0.64 |
| Local first on a difficult migration | $0.12 | 80% | $0.90 | $0.84 |

For illustration each fallback finishes the task. If the stronger strategy still costs $0.64 on that migration and both satisfy quality and time constraints, choose it directly. In production also estimate final failure probability and cost per accepted result. Do not reward a route for stopping cheaply before success.

## Learn from the right evidence

A route observation links task class, complexity assessed before work, language, framework, context size, baseline quality, reuse mode, exact adapter and model versions, hardware class, queue time, active time, measured categories, actual spend, reviewer findings, interventions and later incidents.

- Report first-pass acceptance and eventual completion, including abandoned work. Count related attempts under the same task so a retry cannot appear as a new easy success.
- Classify causes. A provider outage informs availability. A missing requirement informs planning. A regression attributable to the patch informs implementation quality. Preserve unknown causes.
- Compare similar tasks over consistent follow-up windows. Use qualified defaults when confidence is low. Separate simulations, controlled experiments and real deliveries. Store the evidence window and confidence with each decision.
- Track the performance of a runtime and model together. Recheck when either changes. Detect deterioration by comparing recent outcomes with the qualified baseline and disable unsafe combinations.
- Track estimated versus actual spend and time. When estimates drift, adjust forecasts and restrict routes with unreliable bounds. Recompute scores from structured observations without requiring a model call for each assignment.

## Qualify a new model

The factory funds a suite of representative, authorized tasks with hidden evaluation fixtures. Include implementation, review, tests, failure repair, long-context work and tasks requiring tool use. Pin datasets, release criteria, worker characteristics and evaluation versions. Include negative cases where an agent should stop and ask for clarification.

Run candidates and baselines on matched cases. Compare outcome quality, serious failures, latency distribution, customer-equivalent usage, measured factory costs and reporting fidelity. Reject a cheap model that fails required safety or accounting checks. Publish eligibility by task class, with conditions, evidence, expiry and a fallback route. Re-evaluate actual outcomes after adoption.

When a real task fails, retain the diagnostic evidence, classify whether a retry can help and recompute available authority. Retry, escalate, request clarification or stop. Never repeatedly send the same input to a failing route without a reason and a bound. A new attempt still consumes the customer's authorized budget. A comparison run intended solely to improve routing uses factory funds.

## Explain each decision

An operator should be able to answer why a route won, why a less expensive alternative was excluded, whether the next attempt followed the escalation policy and how later outcomes changed future choices. A customer can see the chosen model, purpose, cost and reason for any change without access to another customer's work or our provider credentials.
