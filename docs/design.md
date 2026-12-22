# NightShift architecture

[Overview](../README.md) · [Worked delivery](example.md) · [Validation plan](architecture/validation.md)

NightShift is the software factory we plan to operate for customers. We run the machines, choose the agents, manage capacity and take responsibility for delivery. The customer can bring a sentence, a set of designs or a live application. They can take the finished product elsewhere.

**Design status.** The operating decisions below describe the intended product. The linked documents propose how to implement them. Schemas, adapter operations, deployment choices, example prices and test results are illustrative. There is no running service in this repository.

## A change through the factory

A shop asks for Google sign-in. The analyst first finds out whether an existing shopper must keep their order history. That answer changes the acceptance tests, the choice of reusable code and the recovery plan. A login screen alone would tell us very little about whether we delivered the change.

1. **Agree on an outcome.** Establish the baseline, the customer's involvement, observable checks, data boundaries and hosting constraints. Search the component library before estimating the work. Agree on the spending limit before customer-funded model calls.
2. **Plan the work.** A planner adapts a versioned workflow template. The Engine checks dependencies, permissions, costs and required evidence. It saves the exact plan for this order.
3. **Run each attempt.** The Engine selects an eligible worker, existing agent program and model. It reserves spend and capacity. A worker runs the task in isolation and returns artifacts, usage and evidence, including failures.
4. **Establish that it works.** Independent checks exercise sign-in, account continuity and failure paths in staging. The project's policy decides who can authorize this exact release.
5. **Deliver and verify.** A hosting adapter activates the release. A separate check exercises the agreed behavior at the real destination. Verify the export on a clean host. If a rollback is necessary, recovery restores service and the order stays open.
6. **Learn from the result.** Link later incidents to the release. Use comparable attempts to improve routing, extract eligible components and propose better workflows. The factory pays for that work.

## System boundaries

```mermaid
flowchart TB
    UI["Customer and operator workspace"] --> Engine["NightShift Engine"]
    Engine --- State[("Orders and ledger")]
    Engine -->|Authorized tasks| Pool["Worker pool"]
    Engine -->|Approved release| Adapter["Hosting adapters"]
    Engine <-->|Outcomes and proposals| Learn["Factory analysis"]
    Pool --> Run["Existing agents and tools"]
    Run --> Models["Local or remote models"]
    Run --> Evidence[("Artifacts and evidence")]
    Evidence --> Engine
    Adapter --> Target["Customer production"]
    Target --> Observe["Live verification"]
    Observe --> Engine
    Learn --> Library["Components and workflows"]
    Library --> Engine
```

The Engine owns decisions with consequences for money, access or production. Agents suggest actions and produce artifacts. Workers run authorized tasks. A hosting adapter has a separate deployment identity. A build machine can be busy, disconnected or replaced without taking a customer's running product down.

## Read by question

| Question | Design document |
| --- | --- |
| What do we sell and how do we test the claim that it costs less? | [Business model and economics](architecture/economics.md) |
| How does an idea become something the customer can accept? | [Requirements, orders and handoff](architecture/orders.md) |
| Which records survive a crash and who can change them? | [Engine and durable state](architecture/engine.md) |
| How do a home cluster and additional computers participate? | [Worker deployment and isolation](architecture/workers.md) |
| How can existing agents work with subscriptions and local models? | [Agent adapters](architecture/agent-adapters.md) |
| How does the factory select a capable, economical executor? | [Model selection and qualification](architecture/routing.md) |
| How can a customer reproduce the bill, including retries? | [Usage ledger and author tariffs](architecture/pricing.md) |
| How do we find, extract, maintain and share components? | [Reuse across projects](architecture/reuse.md) |
| How does a template become an executable plan? | [Workflow execution](architecture/workflows.md) |
| How does the factory detect a weak step and propose a change? | [Workflow improvement](architecture/improvement.md) |
| What evidence and whose authorization permit a release? | [Quality and release policy](architecture/quality.md) |
| How do we add a host, recover and move a product? | [Hosting and operations](architecture/hosting.md) |
| What would demonstrate that this design works? | [Milestones and failure tests](architecture/validation.md) |

## Decisions from the design discussion

| Area | Agreed direction |
| --- | --- |
| Business | We operate the factory. Development is charged separately from ongoing hosting, support and evolution under subscription. |
| Customer control | Involvement can vary by topic and change over time. Release rules vary by project, risk, environment and change type. |
| Execution | A central server schedules distributed workers. Use existing agent programs through adapters. AI proposes plans and revisions. The Engine enforces rules. |
| Economics | Count all customer-order model usage, including failed attempts. Use the model author's official API tariff for the exact model, including local runs. Pause at the approved limit. Keep internal costs separate. |
| Reuse | Automatically analyze completed work and publish qualifying reusable assets. Support source copies, packages and independently deployable services. Preserve the customer's ability to leave. |
| Learning | Route adaptively and qualify new models. AI proposes workflow improvements and rules for automatic adoption. Apply eligible changes automatically. Operators decide other cases and can discuss alternatives with AI. The factory funds experiments. |
| Operations | Support customer accounts, factory cloud accounts and our own physical hosting. Verify the live result, recovery and independent handoff. |

## Implementation proposals and open decisions

Begin with a modular server, one transactional database, durable artifact storage and a native worker. Docker Compose can package the server for a home installation. The protocol permits additional computers and remote capacity. The [first milestone](architecture/validation.md) exercises a real release boundary with a small static site.

| Still open | Safe behavior while unresolved |
| --- | --- |
| Additional markup and subscription allowances | Show the token subtotal separately. Include only explicitly contracted items. |
| Who can activate or broaden an automation rule | Start with operator approval of the rule itself. Let the Engine apply changes covered by that active rule. |
| No official tariff or a missing exact model match | Exclude that route from customer-funded work. Preserve usage evidence for investigation. |
| First agent versions, hardware, account permissions and hosting providers | Test each proposed combination before advertising it. Keep unsupported capabilities disabled. |
| Concrete quality thresholds, experiment sample sizes and incident response commitments | Record these in versioned policies before using them. Treat numbers in examples as fixtures. |
| Retention periods, customer data permissions and rights to share code | Default to project isolation. Require an explicit allowed scope before sharing or retaining training examples. |

Changes to a workflow, an individual order plan and a production release have different approval histories. A faster workflow cannot authorize a deployment or change a customer's contract.
