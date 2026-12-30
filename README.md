![NightShift](docs/nightshift.svg)

# Give Codex a task. Get back a branch, a diff and a test result.

NightShift is an [MIT-licensed](LICENSE) web app for running coding tasks on your own computer. It uses your installed Codex and gives each task a separate Git worktree. **You can keep editing while the agent works. You decide what to merge.**

[Try it locally](#try-it-locally) · [Pick a contribution](#help-build-nightshift) · [Where this is going](#where-this-is-going) · [Roadmap](docs/backlog.md) · [Architecture](#under-the-hood)

Imagine you’re halfway through a refactor when someone reports a bug on `main`. In NightShift, pick `main` as the base, describe the bug and enter the failing test command. Leave your uncommitted changes right where they are.

| Approve a command in the browser | Review the change on the task branch |
| --- | --- |
| [![Cockpit asking whether Codex may run node --test, with Allow once and Decline controls](docs/cockpit-approval.png)](docs/cockpit-approval.png) | [![Cockpit showing the one-line fix in sum.mjs, changing subtraction to addition](docs/cockpit-diff.png)](docs/cockpit-diff.png) |

*The NightShift Cockpit in a local demo. A [stand-in for Codex](test/fake-codex.mjs) makes the edit. Git creates the branch and Node runs the actual test.*

Close the tab and come back later. The Cockpit keeps the instructions, approvals, commits and test output together. If the check fails, send a follow-up on the same branch. You can compare both attempts and see exactly what changed.

**Available today** · The local MVP runs one task at a time on one paired computer. Stop the local executor and new tasks wait without calling a model. Start it again and the queue resumes. The web app runs locally. Codex may still send inputs to its model provider.

**Help us build what comes next** · What if you could give one agent the implementation, ask another to review it, and see how much the fix cost, retries included? [Pick a piece of that workflow](#help-build-nightshift).

## Try it locally

You need Git, Node.js 22 and Docker with Compose. For live tasks, sign in to the Codex CLI on the same computer.

```sh
git clone https://github.com/t-boris/nightshift.git
cd nightshift
npm ci
```

**Try the workflow without an AI account.** Run `npm test -- test/acceptance.test.mjs` to exercise the queue, approvals and recovery in your terminal. The tests use a disposable repository and PostgreSQL container and make no model calls.

**To use the Cockpit with your own Codex**, start the service and find the one-time setup secret in the local log. Keep it private.

```sh
docker compose up -d --build --wait
docker compose logs web
```

Open [the Cockpit](http://127.0.0.1:4317), create the first account with the secret, then pair your computer. Compare the code in the terminal with the one in the browser before approving.

```sh
npm run executor -- pair http://127.0.0.1:4317
```

For the example above, [create the tiny demo repository](docs/local-mvp.md#try-it-on-a-disposable-repository) in a second terminal. Back in the NightShift directory, permit that folder and start the executor in the foreground.

```sh
npm run executor -- repo add /tmp/ns-demo
npm run executor -- start
```

In **New task**, select `ns-demo`, enter **“Fix sum() so it adds two numbers. Leave the test unchanged.”**, set **Test command** to `node --test` and choose **Launch**. Look for a one-line diff, exit status `0` and a local `nightshift/task-…` branch.

> Use trusted repositories and review command requests. A worktree separates edits. The sandbox restricts writes, but the agent can still read files outside the repository.

[Set up another computer](docs/install-a-computer.md) · [macOS menu bar app](docs/local-mvp.md#menu-bar-app-macos) · [CLI controls](docs/local-mvp.md#pair-from-the-command-line) · [Recovery and limits](docs/local-mvp.md#what-happens-when-something-fails)

## Help build NightShift

Our next milestone is to **develop NightShift inside NightShift**. We want to take a real feature from its acceptance criteria through implementation, a failing test, a fix and a reviewed merge. If you’ve lost a decision in a chat or wondered which change made a test pass, help us make that history easy to follow.

The [78 feature briefs](docs/backlog.md) are Markdown files in this repository. Each has a stable ID, dependencies and acceptance checks. You can read them without installing MarkView.

| If you like… | A small contribution to start with |
| --- | --- |
| Agent integrations | [F26 · Claude Code](docs/features/f26-additional-agent-integrations-and-compatibility-matrix/overview.md) — write a fixture that shows whether an adapter actually stops a turn after cancellation. |
| Git internals | [F36 · Repository tracking](docs/features/f36-project-repository-and-multi-repository-map/overview.md) — reproduce a branch moving between task creation and review, then show which commit was tested. |
| Developer interfaces | [F35 · Work items](docs/features/f35-work-items-and-evidence-links/overview.md) — sketch the shortest path from a failed test to the criterion it was meant to prove. |
| Data and cost accounting | [F27 · Usage ledger](docs/features/f27-usage-ledger-and-cost-drill-down/overview.md) — replay an attempt twice and prove that usage is counted once. Keep missing readings distinct from zero. |

[Check open issues](https://github.com/t-boris/nightshift/issues) or [propose a change](https://github.com/t-boris/nightshift/issues/new). Mention the feature ID and the behavior you want to improve so others can coordinate. For a pull request, include a focused test or reproduction and a screenshot for UI changes. Run `npm test` for the full local suite.

## Where this is going

**Next, one developer with several agents.** The [personal platform](docs/backlog.md#p1--personal-platform) will let you choose an agent for each step, set approval points and spending limits, and compare actual expenses with API-equivalent costs. A hosted service on Vercel and Neon would let you start work from your phone while execution stays on a paired computer.

**Later, three developers with two subscriptions.** Imagine Maya queues a fix, Lee offers 30% of a workstation to the team, and Jo’s machine runs the checks. Everyone has equal access to the offered share, with priority and rotation deciding who goes next. Each owner can withdraw capacity. Delegation depends on provider permissions and project access. [How sharing would work](docs/architecture/routing.md).

**Keep the reasoning with the code.** We want a teammate to open a failing test, find the [conversation that led to it](docs/example.md#the-team-discusses-a-direct-link), and reuse the approved rule in a [shared library](docs/architecture/reuse.md). Prompts, test scenarios and compliance rules can be useful across projects too.

## Under the hood

The [browser](web/) talks to a [Node.js service](server/) backed by PostgreSQL. The [native executor](executor/) opens an outbound WebSocket and can fall back to HTTP requests. It launches Codex locally and reports progress to the service. The [macOS menu bar app](desktop/) controls the same executor as the CLI.

| Illustrated architecture | Read online | Download |
| --- | --- | --- |
| English | [28 chapters](docs/atlas/architecture.en.md) · [System map](docs/atlas/figures/map.en.svg) | [Book](output/pdf/NightShift-Architecture-EN.pdf) · [A3 map](output/pdf/NightShift-Map-EN.pdf) |
| Русский | [28 разделов](docs/atlas/architecture.ru.md) · [Схема системы](docs/atlas/figures/map.ru.svg) | [Книга](output/pdf/NightShift-Architecture-RU.pdf) · [Карта A3](output/pdf/NightShift-Map-RU.pdf) |

[Product guide](docs/product.md) · [Requirements](docs/requirements.md) · [Design decisions](docs/decisions.md) · [Validation scenarios](docs/architecture/validation.md) · [MIT license](LICENSE)
