# How NightShift would deliver a change

[Project overview](../README.md) · [Worked example](example.md)

The design separates the lifetime of a **project** from the lifetime of an **order**. A project keeps its requirements, components and release history across many orders. Each order sets the scope and cost limit for one delivery.

## From request to release

1. **Agree on the outcome.** Turn the request into observable checks. Record the approved scope, estimate, spending limit and target environment before paid work begins.
2. **Validate the plan.** An AI planner proposes tasks and their dependencies. The server checks that the graph has no cycles, the selected workers have the right permissions and the plan includes the required checks.
3. **Run isolated tasks.** The server reserves a budget for each attempt. An adapter gives the worker the inputs and tools it needs. The worker returns the candidate and evidence for review.
4. **Verify independently.** Run checks against the agreed outcome. A failed check can lead to another attempt, a different worker or an operator decision. Every retry goes through the same controls. If the remaining budget cannot cover it, pause.
5. **Approve and publish.** Show the owner the exact candidate. Approval applies to that version. After activation, check the live address and the agreed behavior. If verification fails, record the failure and follow the recovery plan.
6. **Hand off the result.** Provide a delivery report and an export with build instructions and dependencies. Test that the product can run without the factory.

## What survives a restart?

If a worker stops while a provider is publishing a release, the server needs to find out what the provider actually did before trying again. It keeps the operation identifier and the budget reservation until the outcome is known. An operator can resolve an uncertain outcome, and the project history records that action.

## What carries forward?

A later order starts from the last verified release. A component registry records which version each project uses. When a shared component needs a fix, the registry identifies affected releases. Each project still goes through its own checks and release approval.

A delivery report answers two separate questions. Did the customer get the agreed result? How often did an operator have to step in? Recording both makes it possible to improve the process without hiding manual work.
