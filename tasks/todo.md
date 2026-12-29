# P0 local MVP implementation plan

Source of scope: `docs/backlog.md` (P0.01–P0.11) and the "Build at this stage" / "Pass this stage" text of each feature. The owner's goal ("implement all of P0, do not stop") approves this plan.

## Constraints

- Keep the documented architecture: Node 22 ESM, PostgreSQL 18, Docker Compose for web and database, a native executor outside the containers, outbound WebSocket, managed `codex app-server`.
- No new libraries. `pg` stays the only dependency. The WebSocket server side is a small module.
- `api/health.js` (the Vercel handler) stays unchanged.

## Steps

- [x] F02 Schema and migrations (`db/migrations`, `server/db.mjs`)
- [x] F01 Compose service, readiness, one-time setup secret, owner session (`server/`, `scripts/`)
- [x] F12 Pairing, device identity, revocation
- [x] F08 Idempotent task submission and durable dispatch
- [x] F13 Command outbox, lease, renewal, cancellation
- [x] F14 Durable local journal, contiguous event cursor, gap replay
- [x] F76 Authenticated WebSocket, cursor resume, refuse remote plaintext
- [x] F11 Native executor CLI: one slot, visible running/stopped state
- [x] F58 Permitted repositories and task worktrees
- [x] F25 Codex app-server bridge: prompt, approvals, sandboxed test, interrupt, final status
- [x] F55 Cockpit: one browser screen
- [x] Automated tests (migrations, protocol, end to end with a fake app-server)
- [x] Run the five-step MVP acceptance on Compose with the real installed Codex
- [x] Documentation: local run guide, deployment notes

## Outside P0 (not built here)

Native tray menu, HTTPS poll fallback, multi-instance routing, guest clones, replanning, teams, pricing.

## Review

All P0 steps are implemented. Evidence, 2026-12-29:

- `npm test`: 23 passed (protocol, migrations, acceptance with a stand-in for Codex, failure cases).
- MVP acceptance with Codex CLI 0.180.0 on an isolated Compose project: offline queue with a repeated request ID, service restart during an approval, one attempt, real diff and `node --test` exit 0, unchanged owner checkout, cancellation with a preserved file, revocation.
- Independent code review found eight defects (unsandboxed Git filter through a nested repository, truncated approval text, event stream stall, two stuck task states, lock PID reuse, stop races, a bad repository entry). All fixed; tests cover the first five and the lock.
- The acceptance run was repeated after the fixes through the API.

Not verified: Linux and Windows executors, Vercel deployment (no change to its handler).

# Re-prioritization: P1 becomes the personal platform (2026-12-29)

Owner decision: the second phase covers accounts with GitHub and Google sign-in, the menu app, all agents, workflow distribution, monitoring, spending, the Vercel-hosted service and requirements from microphone and recorded Zoom or Meet calls. No teams. Stage order approved.

- [x] Reorder the backlog: P0 11, P1 33 in four stages, P2 34 (`docs/backlog.md`, `docs/gallery.html`, `.nightshift/plan/order.json`)
- [x] Stage scope, passing check and later scope on the 17 cards promoted from P2
- [x] MarkView titles and priorities for 67 cards; F04 REQ-004 sign-in with GitHub or Google (draft)
- [x] `scripts/check-backlog.mjs` passes (78 features, 1044 links)
- [x] D07 wording in `docs/decisions.md`, `README.md`, `docs/first-release.md`
- [x] P0 cards moved to `in-progress` in MarkView
- [ ] Owner confirms the stage 1 picture before implementation starts

# Finish the four partial P0 cards (2026-12-29)

Owner decision: complete F11, F58, F55 and F76 inside P0 in the proposed scope, keep statuses current, deliver as one pull request and close the cards before P1.

- [x] F76 HTTPS fallback: `/api/executor/poll` and `/api/executor/events` with the socket's frames, automatic switch after refused upgrades
- [x] F76 several instances on one database: presence and availability in `device`, revocation noticed by the instance holding the connection
- [x] F11 pause and resume, `status --json --tools`, menu bar app for macOS in `desktop/` (Tauri 2)
- [x] F58 folder selection in the app, `worktree list` and `worktree remove` with verified cleanup, `worktree_removed` reported to the site
- [x] F55 live "Running now" view with step, last output, open question and stop
- [x] Tests: `test/transport.test.mjs`, HTTPS exchange in `test/protocol.test.mjs`
- [x] Real check: app-started executor ran a Codex task on an isolated Compose project; pause, resume, worktree removal and stop from the window; live view in a browser
- [x] Independent code review and fixes
- [ ] One pull request, merge, close the eleven P0 cards in MarkView

## Review

- `npm test`: 30 of 30 pass. `node scripts/check-backlog.mjs` passes. The Tauri bundle builds without warnings.
- Real check on an isolated Compose project (port 4318): the executor started from the app's window ran a Codex task to `succeeded`; pause, resume, removal of the finished worktree and stop were clicked in the window; the live view showed the step, last output and question in a browser, and its Stop ended a second task as `cancelled`.
- Review found no broken invariant. Fixed: an oversized HTTPS request is refused instead of shortened, and the sender splits at the same limit; cleanup no longer prunes the owner's other worktrees; a short report no longer shortens presence; a stopping executor withdraws its slot first; the app forwards only named subcommands; the credential is checked before the exchange body is read.
- Known and left: pairing was typed by command in the real check, because scripted keystrokes into the window were unreliable; the form itself returned the service's errors correctly. A stale socket closing on one instance can show a device offline for one ping interval after it reconnected to another. Ignored files are deleted with a removed worktree, which the app and the guide state.
- Not built in this stage: Windows and Linux menu apps, start at login, a signed build, guest clones and parallel slots, plan revisions, Vercel deployment and the 100-machine transport measurement.
