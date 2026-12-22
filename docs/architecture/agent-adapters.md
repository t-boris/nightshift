# Agent roles and adapters

[Architecture](../design.md) · [Workers](workers.md) · [Routing](routing.md) · [Metering](pricing.md)

NightShift integrates existing agent programs. The factory supplies orchestration, isolation, evidence capture and policies. Each adapter translates a bounded task into a supported invocation of an installed agent and translates the result back into common records.

## Five independent choices

| Dimension | Example | Why record it separately? |
| --- | --- | --- |
| Role | Analyst, planner, implementer, independent reviewer, tester, reuse analyst | Defines expected output, authority and separation of duties |
| Runtime | A particular build of Claude Code, Codex CLI or a compatible existing local-model client | Tool selection, context handling and reporting can differ |
| Model | Exact author, model revision and variant | Pricing, behavior and context limits can change independently |
| Access route | Authorized subscription, metered API or local inference endpoint | Eligibility, quotas, data handling and our costs differ |
| Worker | Machine and isolated environment | Determines available tools, platform and location |

These are candidate integrations. Validate supported combinations explicitly. An adapter must never imply that a particular tool supports arbitrary model substitution, unattended use, session resumption or exact accounting. Determine current provider permissions and account terms before enabling a route. Keep the evidence and renewal date with the route registration.

## Adapter contract

| Operation | Required result or fallback |
| --- | --- |
| `describe` | Runtime build, supported modes, tools, usage fidelity, enforced bounds, session features and isolation requirements |
| `probe` | Actual availability, account reference, known quota state, verified model set and last qualification |
| `start` | Stable invocation ID for one attempt, accepted limits and bound workspace. Repeated start with the same ID must reconcile first. |
| `observe` | Ordered status and usage checkpoints, actual model IDs, tool events and progress references |
| `pause / resume` | If unsupported, stop at a safe task boundary. Use a new recorded attempt when a session cannot be restored. |
| `cancel` | Acknowledged, still running or unknown. Confirm outstanding calls separately. |
| `collect` | Typed outputs, patch or artifact references, exit reason, diagnostics, usage evidence and unresolved items |
| `reconcile` | Recover the previous session's outcome and billable calls after interruption. Escalate an unknown result. |

A dispatch envelope contains the plan and step revision, role, input digests, scoped tool grants, approved access route, limits, deadline, output schema and acceptance checks. Supply just the applicable context. The adapter cannot expand its own tool permissions, send material to a new provider or alter the agreement.

Classify terminal results as success, failed check, tool failure, capacity exhausted, denied action, cancelled or unresolved. A successful runtime exit only establishes that the process finished. The [quality gates](quality.md) decide whether the output is usable.

## Admitting a subscription or local runtime

1. Register an operator-controlled account reference and its approved usage boundaries. Store the credential outside prompts, project files, usage reports and shared agent profiles.
2. Verify the exact runtime build and permitted invocation method in an isolated trial. Test unattended operation, retries, network paths, file scope and structured output. Disable unsupported actions.
3. Demonstrate measurement of all model calls, including tool-driven loops, automatic summaries, background calls and retries. Confirm actual model identity. Test how cache and reasoning counters are represented.
4. Demonstrate a hard upper bound for customer-funded invocation and a reliable way to stop further spending. A runtime exposing only a session estimate can run factory-funded evaluations but cannot produce an exact customer bill.
5. Register quota dimensions and reset behavior only when observable. If capacity is unknown, reduce concurrency or queue. An exhausted subscription cannot trigger a silent switch to paid API access.
6. Requalify after a runtime or model update. Quarantine routes that change counter semantics, supported settings or execution privileges until checked.

Ordinary compilation, checks, packaging and publishing should use deterministic tools where available. They still produce evidence and consume infrastructure. Only measured model calls contribute token charges.

## Example of independent verification

An implementer receives the baseline, requirements, permitted package and output path. A reviewer gets a clean checkout with the resulting patch, contract and regression fixtures. Give the reviewer a separate session and no ability to mark their own changes accepted. Where required, select a different eligible runtime or model.

If the reviewer finds a defect, return a reproducible case. A new authorized attempt repairs it. Keep both histories so routing can distinguish implementation errors from a faulty checker or a broken environment.
