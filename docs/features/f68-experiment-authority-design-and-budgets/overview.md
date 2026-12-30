---
type: feature
id: f68-experiment-authority-design-and-budgets
title: P4.05 · F68 Try a workflow version on past work
status: backlog
owner: Boris Tsekinovsky
created: 2026-12-29
provenance: Created by an AI agent through MarkView from NS-25C · NS-25E · NS-25F · V41 · V43 · V44 · docs/architecture/improvement.md
understanding:
  Problem: known
  Target Users: known
  Primary Workflow: known
  Permissions: partial
  Failure Scenarios: known
  Data Model: partial
  Notifications: partial
  Security: partial
  Analytics: partial
  Dependencies: known
  Acceptance Criteria: known
schema: 1
ui_change: yes
priority: low
updated: 2026-12-30
---

# P4.05 · F68 Try a workflow version on past work

## Idea

**Delivery**  P4.05 · Knowledge, reuse and people outside · Stage 1 · Knowledge and reuse

**Requires**  [F67](../f67-measured-improvement-suggestions/overview.md) · [F29](../f29-budget-limits-and-atomic-reservations/overview.md)

**Build at this stage**  Try a version on past work, from the project's Workflows: pick up to N finished runs and a draft or an older version of a workflow. Each is run again from its recorded base commit on a branch that can never be merged and opens no pull request, under a limit set for this trial. The result is a table of old against candidate per run: succeeded, repairs, cost, time. The trial stops by itself at its limit and says so.

**Pass this stage**  Replay three past runs of v4 with a draft v5 under a limit of 2 USD: three runs marked "experiment" on branches named so, merge refused on them, their cost shown under the experiment. With a limit of 0.10 USD the second replay is refused, naming the limit.

**Later**  Choosing the method automatically, forecasts and savings, trials on a share of live runs, approval by several people.

The full specification below was written before the product existed and spans multiple releases. Where it speaks of teams, roles or libraries in other words than the stage above, the stage above holds. Leave later criteria open when the stage passes.

[Ordered backlog and stage checks](../../backlog.md)

### Product context

Teams need permission-scoped experiments selected by risk and expected benefit, within all applicable project and workflow spending limits.

### Expected behavior

- **NS-25C** Use project settings and the permissions template to determine who may authorize automatic workflow improvements. Show required approvals, recorded decisions and the exact rule revision.
- **NS-25E** Choose the experiment automatically using risk, test cost and expected savings. Explain the choice among historical replay, limited live trial and both in sequence. Show the forecast period, assumptions, exclusions and required authority.
- **NS-25F** Let projects combine experiment spending limits based on a monthly amount, development spending and expected savings. Show spending, reservations, remaining allowances and the reason for a pause.

Check policy owner → Choose trial design → Reserve experiment budget.

Reject a proposal that grants itself authority. A breached absolute or relative limit blocks the trial without consuming another workflow's allowance.

### Design view

```mermaid
flowchart TD
    A["Check policy owner"] --> B["Choose trial design"]
    B -->|Normal path| C["Reserve experiment budget"]
    B -->|Exception| D["No authority for self-approval"]
```

#### Example in the preview

- **Evaluation** · 90-day horizon
- **Trial** · Shadow comparison
- **Spend cap** · USD 5.00

![Architecture context for F68](../../atlas/figures/19.en.svg)

[Component contract](../../architecture/improvement.md) · [Acceptance exercises](../../architecture/validation.md) · [Release scope](../../first-release.md)

### Demonstration

Compare a 90-day projection against a short trial. Submit two competing reservations and attempt activation as a user lacking the relevant template grant.

#### Related integration exercises

These checks span several features. Use the requirements below the overview to assess this feature independently.

**V41**  Use the Retail and Atlas example. Accept v5 in Retail. Approve the rule in Atlas, then submit Maya's Retail approval twice. Add Jo's approval, test a matching candidate and revoke Jo's approval rights before the next assignment.

Retail stays at one of two approvals until Jo agrees. Only a candidate that also satisfies the evidence requirements can enter the trial. Revocation suspends new automatic assignments in Retail. Atlas and existing plans remain unchanged. Past decisions retain their project, rule and template versions.

**V43**  Reproduce the 90-day estimate. First require only historical evidence. Then require live evidence with direct exposure permitted. Finally require a successful replay before exposure. Try a failed replay, a revoked trial grant and a forecast of 12 future results separately. Follow a successful rollout for 90 days.

The three choices are replay, limited trial and both in sequence. Failure or revocation prevents the live stage. At 12 results the savings case is deferred. After rollout the outcome report shows the original USD 300 net forecast, USD 170 spent and USD 110 in estimated net savings.

**V44**  Reproduce the Retail experiment budget. Settle the USD 60 replay. Compare the trial with savings forecasts of USD 480, USD 400 and an unknown amount. Reset the fixture and have two experiments each request USD 120 concurrently.

The initial allowance is USD 192. After the replay, USD 132 remains at the original forecast. At USD 400 the trial is USD 20 short. Missing savings data pauses automatic spending under that limit. Only one concurrent request can reserve from the USD 200 shared balance. Count each expense once.

## Problem

## Scope

## Preview

[Open the HTML preview](preview/index.html)
