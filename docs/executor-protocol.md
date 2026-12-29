# Executor protocol v1

[Русский](executor-protocol.ru.md) · [Feature map](backlog.md) · [Deployment](deployment.md) · [Dispatch rules](architecture/engine.md#proposed-record-and-dispatch-protocol)

**Proposed for F13, F14, F16, F25 and F76.** The local Codex handshake is reproducible today. The network endpoints and examples below describe the implementation contract. The [local MVP](local-mvp.md) implements the WebSocket channel, the HTTPS fallback, cursors, leases, approvals and cancellation for one device on loopback, with presence and delivery shared by all service instances through the database. Budgets and the measurements below are not implemented. Frames as built are in [protocol.mjs](../shared/protocol.mjs) and [channel.mjs](../server/channel.mjs).

![NightShift service, queue, local app and agent](executor-en.svg)

## Boundaries

| Path | Transport | Authority and content |
| --- | --- | --- |
| Browser to site | HTTPS with a user session, scoped WSS notifications | Start with an idempotency key, approve a precise revision, view filtered updates |
| Device to site | Outbound `wss://<site>/api/executor/ws` on 443 | Bidirectional authenticated JSON frames, one device per connection. No inbound listener on the computer |
| Service to storage | PostgreSQL transactions, pooled Neon over TLS in production | Installation-scoped state, ordered outbox, lease, cost holds and durable receipts |
| Local app to managed Codex | Child process, JSON lines over stdin and stdout | Sessions, turns, interactive requests, cancellation and observations. Keep stderr local |
| Adapter to provider | Tool-specific local or permitted outbound API | Model inference, Git, CI or release actions under distinct grants |

Pair one device with one installation using a single-use code. Store its credential in a protected local store and obtain short-lived credentials for the WebSocket upgrade via the authorization header. Bind tenant and device to verified identity. Recheck grants on each privileged operation, replay and reconnect. Exclude secrets from URLs, frames, previews and logs. A different installation requires explicit unpairing and enrollment. A local loopback setup can use cleartext on the same computer. Remote clients require a protected site address.

## Frames

Illustrative messages from both directions. Sequence numbers are local to their stream. The scope is authenticated at connection time. The two receive cursors are independent. Times and limits here are test parameters.

```jsonl
{"type":"hello","version":1,"device":"D2","commandsThrough":41,"eventsAckedThrough":85,"slotsFree":1}
{"type":"command","seq":42,"id":"C42","run":"R9","step":"check","attempt":"A7","generation":3,"ttlSeconds":60,"op":"review","inputRef":"F17@7","grantRef":"G8","budgetRef":"H3"}
{"type":"ack","stream":"commands","through":42}
{"type":"event","id":"E86","seq":86,"attempt":"A7","generation":3,"kind":"started","invocation":"I5"}
{"type":"event","id":"E87","seq":87,"attempt":"A7","generation":3,"kind":"approval_requested","question":"Q5","revision":1,"operation":"run-role-tests"}
{"type":"command","seq":43,"id":"C43","attempt":"A7","generation":3,"op":"answer","question":"Q5","revision":1,"decision":"allow_once"}
{"type":"ack","stream":"commands","through":43}
{"type":"event","id":"E88","seq":88,"attempt":"A7","generation":3,"kind":"finished","status":"succeeded","evidenceRef":"test-7","usageRef":"receipt-2"}
{"type":"ack","stream":"events","through":88}
```

1. Persist the browser operation under its actor, scope, revision and request key. A duplicate payload returns the existing run. Reject key reuse with different contents. Run service rules even with all devices offline. Wait at the first local action with no usage, attempt or slot charged.
2. Check priority, member rotation, current grants, destination, owner policy, account capacity, quota and budget. In a single transaction create the attempt, lease generation, reservations and device outbox entry. No partial holds survive failure.
3. Check the lease locally. Save command C42 and a unique invocation handle before acknowledging. An acknowledgment means durable receipt. Report actual start separately. On replay resolve the recorded handle. Reconcile any uncertain process state before relaunching.
4. Persist events locally before sending in bounded batches. Upsert by installation, device, stream and immutable event ID. Reject a different payload under the same ID. If 88 arrives before 87, retain 88, acknowledge through 86 and request the gap. Advance to 88 only after 87 is durable. Prune the local journal through the acknowledged sequence.
5. Only the current generation may advance a step. Ingest genuine delayed usage independently once, compare external identities before retry, reconcile holds and confirm cleanup separately. An agent's final answer alone cannot authorize merge or delivery.

## Reconnect and fan-out

The browser command may land on instance B while instance A owns the socket. Persist first. Each instance with live devices reads their indexed outbox rows together, initially targeting a one-second active check and a slower idle interval. Use a shared wake-up channel later if measurements justify it. Recover by cursor even if a wake-up disappears. Avoid one database session per socket and dependence on process-local routing tables. Preserve unacknowledged commands until reconciliation. When a retained cursor is too old, send a fresh authorized snapshot with explicit open assignments before resuming.

[Vercel WebSockets on Fluid Compute](https://vercel.com/docs/functions/websockets) close at the function duration limit. Reconnect with jitter, present the last contiguous cursors, and bind the replacement connection before retiring its predecessor. A connection change does not transfer task authority. If a proxy rejects the upgrade, use `POST /api/executor/poll` for outstanding commands and `POST /api/executor/events` for reports, acknowledgments and renewals. Both use the same envelope and access checks. Never downgrade on an authentication failure.

As built: the envelope is `{"version":1,"commandsThrough":41,"frames":[…]}` with the device credential in the `Authorization` header, and the reply is `{"frames":[…]}` holding the same frames a socket would carry. `hello: true` asks for a `welcome` frame. `wait` on the poll, up to 25 seconds, holds the request until a command arrives. `eventsFrom` in `hello` and in each envelope is the oldest event the computer still holds; together with `commandsThrough` it lets a service restored from a backup move its counters forward instead of stalling. A `bye` frame marks a polling device as gone. The executor switches after two refused upgrades and tries the socket again after five minutes.

Test a 15-second renewal against a 60-second lease, using the server deadline and conservative local monotonic timing. A reconnect must not extend the lease by itself. Revoke new work immediately, signal stop and show unknown status until the host confirms. On expiry stop new privileged effects, interrupt or safely pause within policy and preserve unsettled evidence. Verify the remote commit, CI run or deployment before any retry. A disconnected host cannot guarantee immediate termination.

Measure command-to-ack latency, SQL reads, warm socket duration, connection churn, duplicate counts and compute cost under idle and busy loads. For comparison, 100 idle machines polling every 15 seconds produce 576,000 requests per day. Test HTTPS at 15–30 seconds idle and 2–3 seconds active, with an independent renewal deadline. WebSocket costs include running instances and shared outbox reads. Use separately authorized transfers for artifacts and a media path for calls.

## Managed Codex

Follow the [Codex app-server contract](https://developers.openai.com/codex/app-server/). Spawn `codex app-server --listen stdio://` locally. Send `initialize` and then `initialized`. Start or resume an authorized thread and map `threadId` plus `turnId` to an invocation. Use `turn/start` for a new turn and `turn/steer` with the expected turn ID for live clarification. Forward filtered progress and normalize `thread/tokenUsage/updated` without adding cumulative totals repeatedly.

For `item/commandExecution/requestApproval`, bind Q5 to the original local request ID, operation, thread, turn and generation. Resolve it only once after a fresh authority check. Return the decision over stdin using the same local request ID. Treat missing, unsupported and expired approvals as blocked. A stop uses `turn/interrupt`. Inspect `turn/completed` for success, failure or interruption. Recover uncertain turns by inspecting their recorded state. A local adapter owns the sessions it started. Existing interactive user sessions are outside this grant.

Run [the local probe](../scripts/probe-codex.mjs) with `npm run probe:codex`. Codex CLI 0.180.0 passed initialization and ephemeral thread creation with an isolated home and working directory. No model turn, agent action or remote control was exercised. Test every supported adapter version independently.
