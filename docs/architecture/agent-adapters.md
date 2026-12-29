# Agents, MCP and persistent sessions

[Architecture](../design.md) · [Local app](workers.md) · [Usage](pricing.md) · [Workflow](workflows.md)

The [first release](../first-release.md) lets developers write and connect their own adapters for locally installed AI agents. A common interface lets the same workflow use a bundled adapter or one written by a developer. Codex and Claude Code are proposed first integrations. Other candidates include Cline, GitHub Copilot and Antigravity. Each configuration needs its own evidence of supported operations and permitted account use.

## Create and connect an adapter

Suppose Lee's team has written a reviewer that reads a proposed change and returns findings. Lee wants to use it in the review step of an existing workflow. The team should be able to connect it without changing the NightShift service, rebuilding the local app or waiting for a new NightShift release.

1. **Describe the agent.** Use the documented, versioned interface and a small reference adapter. Declare the adapter identity and version, compatible interface and runtime versions, requested access, supported operations and available usage data.
2. **Map the operations.** Translate the [session operations](#adapter-operations) to the agent's own controls. Map output, questions, errors, artifacts and usage back to NightShift. Report unsupported operations explicitly. A reviewer that only accepts a complete task can still perform a review that needs no follow-up input.
3. **Test locally.** Use a disposable project and a reference task with a known finding. Compare declared capabilities with observed behavior. Test cancellation, duplicate starts, missing counters and interrupted output. Show the developer which checks passed and what limits remain.
4. **Enable on one computer.** The machine owner inspects the requested access, selects the installed agent and enables the tested version in the local app. The service receives its capability record. The adapter and agent run locally. Enabling an adapter grants no team access, project rights or permission to use a particular account.
5. **Select it in a workflow.** Offer the verified configuration for eligible work. The browser explains why an agent qualifies or which capability is missing. Apply the same owner limits, delegation, project rules and accounting to every adapter.

### A reviewer with limited capabilities

This sample shows what the local app could report after testing the reviewer. The field names and interface version are proposals. Keep the test evidence separate from the author's declarations.

```yaml
adapter: retail-review
adapter_version: "1.0"
interface_version: "1"
runtime: "reviewer 2.1"
workspace: read-only
mode: unattended
operations: [describe, probe, start, observe, cancel, collect, reconcile]
unsupported: [input, pause, resume]
usage:
  tokens: session-total
  requests: unknown
  enforceable_spend_limit: false
```

Lee's adapter can review a change in a read-only workspace if the project accepts session totals and all other requirements hold. It cannot run an interactive interview. It also lacks a way to enforce a mandatory spend ceiling. If the reviewer reports 8,000 tokens for one session, record that total once. Leave the request count unknown. A second delivery of the same result adds no usage. [Measurement rules](pricing.md#the-smallest-reliable-record)

Keep the adapter and runtime versions on each attempt. A changed version needs fresh checks for the capabilities it affects. Explain an incompatible interface before starting work. Disabling an adapter removes it from new assignments, preserves earlier evidence and exposes any running or unresolved attempts for [reconciliation](storage.md).

## Describe the real invocation

| Dimension | What it answers |
| --- | --- |
| Role | Is this a planner, implementer, reviewer, tester, Supervisor, interviewer or reuse analyst? |
| Runtime | Which installed program, build, adapter and invocation mode will run? |
| Model | Which author, model identity, revision and variant actually handled each call? |
| Access route | Local inference, metered API or a permitted subscription? Which provider and data destinations? |
| Account | Who owns the authorization and which shared quota pool is affected? |
| Machine | Where do the agent and tools run? Which isolated environment and inference device are involved? |

A local program may contact an external model. An offline-only project must exclude any route that cannot enforce that constraint, including secondary tools. The online service can render a prompt template with permitted variables. Interpretation, generation, transcription, supervision, semantic search and AI planning run through an authorized connected computer.

## One conversation, several interfaces

The local app owns a managed session independently of terminal windows and browser tabs. Start with an investigation, an existing step or a blank conversation. The proposed protocol assigns a session ID, ordered event numbers and an input ID to each instruction. Reconnect from the last acknowledged event. A phone answer appears once on every authorized screen. Permission to observe, send input, interrupt and inspect retained output is checked separately.

Closing a view detaches it. Pausing, cancelling and shutting down the machine have separate outcomes. If only the view disappears, the same live process can continue. If the process is lost, use verified runtime resumption or start a new attempt from a checkpoint. Identify the gap in the transcript and any lost context. Turning an investigation into a bug links the conversation and prior expenses once.

## Adapter operations

The proposed interface gives the local app a common way to control an agent. The app checks each workflow step against the [verified capabilities](#prove-capabilities-before-selection) of the chosen configuration.

| Proposed adapter operation | Evidence or fallback |
| --- | --- |
| `describe` and `probe` | Runtime, modes, models, tool control, version, quota evidence, telemetry fidelity, session capabilities and last qualification |
| `start` | Stable invocation key, approved workspace, context references, output contract, granted tools, limits and handle. Resolve a repeated key before starting again. |
| `observe` and `input` | Ordered output, progress, actual model changes, tool attempts, questions, counters and acknowledged instructions |
| `pause` and `resume` | Supported acknowledgment or a safe boundary. Use a replacement attempt if the runtime cannot resume. |
| `cancel` | Stopped, still active or unknown. Check outstanding model calls and integrations separately. |
| `collect` | Artifacts, changes, measurements, exit reason, failed checks, missing evidence and next decision |
| `reconcile` | Prior invocation, external operation and usage status after interruption. Expose unresolved effects. |

Distinguish completed execution, failed validation, tool error, denied access, exhausted capacity, cancellation and unknown outcome. Only independent evidence can satisfy a required acceptance check.

## MCP and work outside NightShift

Install a local Model Context Protocol server with the app. An authorized IDE or agent can look up specifications, follow connected bugs, create a requirement, request a workflow or query statistics. Resolve the caller and project on every operation. Apply the same permissions, workflow guards, confirmation requirements, budgets and audit as in the browser. A tool result or a document cannot grant additional privileges.

For example, an editor requests a change to requirement R7 based on revision 3. If a colleague already published revision 4, show a diff and require reconciliation. If the editor has read-only access, decline the write. The local adapter writes approved changes to the correct workspace.

File watching also detects edits from a plain terminal or independent agent. Mark the changed revision and affected views, distinguish known writers from unknown sources and recheck stale analysis. File observation cannot reconstruct an unseen conversation. MCP calls reveal the calls made through MCP. Show a telemetry gap for the rest.

## Prove capabilities before selection

Qualify each adapter in the [operating system and mode](workers.md#check-the-actual-execution-environment) where the local app will run it. A headless test starts without a graphical login and must complete without a hidden prompt on the host. Record any interaction the operator can handle through the browser.

Try disposable fixtures for interactive and unattended use, permitted account scope, model switches, interruption, secret boundaries, resumability and scoped tool access. Check whether background calls, retries and context summaries appear in counters. Record the finest reliable granularity, any hard limit the adapter can enforce, evidence date and when to recheck. Repeat after an adapter, runtime, model, account mode or reporting change.

Exclude uncontrolled tools from steps requiring prevention, incomplete usage from steps requiring exact metering and unbounded execution from hard-capped work. Other eligible tasks may explicitly accept estimates with visible coverage. Ordinary compilers and deterministic tests can run directly as tools. Their time and infrastructure still count.
