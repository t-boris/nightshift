# Running the local MVP

[Implementation order](backlog.md#p0--local-mvp) · [Executor protocol](executor-protocol.md) · [Deployment](deployment.md)

One owner, one paired computer, one installed Codex and a Git repository you choose. The web service and PostgreSQL run in Docker Compose. The executor runs directly on your computer with your own `git` and `codex`. Control it from the NightShift menu bar app on macOS or from the command line.

## What you need

- Docker with Compose.
- Node.js 22.
- Git.
- [Codex CLI](https://developers.openai.com/codex/), signed in (`codex login status`). Verified with 0.180.0.

## Start

```sh
docker compose up -d --build --wait
docker compose logs web        # shows the one-time setup secret
```

Open <http://127.0.0.1:4317>, enter the secret and create the first account with your name, email and a password of at least ten characters. The secret works once, expires after an hour and only ever creates the first account. For another one before that:

```sh
docker compose exec web node scripts/setup-secret.mjs
```

Forgot the password? Whoever controls the database can set a new one:

```sh
docker compose exec web node scripts/setup-secret.mjs reset-password you@example.com
```

Under **Account** you can change your profile, revoke other browser sessions and invite another person. Each account has its own computers and tasks.

### Sign in with GitHub or Google

Optional. Without the variables below the buttons are absent and email sign-in works without any cloud credential.

1. Register an OAuth app with the provider. The callback address is `<site>/api/auth/github/callback` or `<site>/api/auth/google/callback`, for example `http://127.0.0.1:4317/api/auth/github/callback`.
2. Put the values in an ignored `.env` file next to `compose.yaml`: `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`.
3. Restart with `docker compose up -d --wait`, sign in and choose **Link GitHub** or **Link Google** under Account.

NightShift asks a provider for your identity only. A provider login reaches an account after you link it while signed in; a matching email address is never enough.

## Menu bar app (macOS)

Build it once. It needs the Rust toolchain in addition to Node.js:

```sh
cd desktop && npm install && npm run build
cp -R src-tauri/target/release/bundle/macos/NightShift.app /Applications/
open /Applications/NightShift.app
```

A crescent appears in the menu bar. The first start opens **Settings**:

1. Enter the site address and choose **Sign in and pair**. The browser opens; sign in, compare the code and **Approve**. A code from **Create pairing code** also works.
2. **Working folder → Choose…** and pick the folder that holds your repositories. Every Git repository directly inside it is offered to the site, and so is every repository directly inside one of its other folders (a project folder): `<working folder>/<repository>` and `<working folder>/<project>/<repository>`, the second shown as `<project>/<repository>`. A repository is never entered, and nothing goes deeper than that. Group them into projects on the site under **Projects**, where you can also clone a Git address or start a new repository: it goes into the folder of the project, named like the project (made safe: other characters become dashes, any language), created when needed and removed again if the clone fails. A repository started without a project still goes straight into the working folder. A folder that is itself a repository cannot hold a project: rename one of them. Repositories already in the working folder stay where they are.
3. **Start executor**.

The menu shows the state and offers **Start** or **Stop executor**, **Pause new work**, **Open Cockpit** and **Settings…**. Pausing lets a running task finish and keeps new ones waiting. Settings also lists the installed Codex and the task worktrees kept on the computer, with **Remove** for finished ones.

**Working now** is the same control centre as on the site, for this computer: the measurements, a card for every agent
working here (agent, model, mode, skills, how long it has run, its last lines), icons to stop one or open it as a terminal
that fills the window (Escape goes back), and a field to tell it something. The microphone next to a field listens with
this computer's own microphone and writes what it heard with the local speech model (`record model`) into the field to
read before sending; nothing is queued or sent to the site, and the sound is erased. The first time, macOS asks to allow
the microphone for the app NightShift was started from. Launching an agent stays on the site (Computers, plus icon). From
a terminal: `npm run executor -- dictate start`, then `dictate stop` prints the words.

The app is a shell over the command-line program below and shares its state in `~/.nightshift`, so you can mix both. The executor keeps running when you quit the menu app; stop it from the menu first if you want it off. The build is unsigned and for this computer only.

## Pair from the command line

In the repository root, `npm run executor -- pair http://127.0.0.1:4317` opens the browser for your approval. On a computer without a browser, open the printed address elsewhere, or select **Create pairing code** in the Cockpit and pass the code:

```sh
npm run executor -- pair http://127.0.0.1:4317 <code>
npm run executor -- workspace set /path/to/your/working/folder
npm run executor -- repo add /path/to/your/repository   # or permit one repository outside it
npm run executor -- start
```

`start` runs in the foreground with one slot. In another terminal:

| Command | Effect |
| --- | --- |
| `npm run executor -- status` | Running, connected, paused, active task, permitted folders, kept worktrees. `--json` for programs, `--tools` to probe Codex |
| `npm run executor -- pause` and `resume` | Keep new tasks waiting, or accept them again. A running task continues |
| `npm run executor -- stop` | Stop the executor |
| `npm run executor -- worktree list` | Task worktrees kept on this computer |
| `npm run executor -- worktree remove --finished` | Remove finished worktrees. Task branches stay in your repository |

## Run a task

Pick the repository, describe the task, give the test command and select **Launch**. When the computer is offline the task waits, and nothing is sent to a model.

NightShift then:

1. Creates a branch `nightshift/task-…` in a separate worktree at the current `HEAD` (or the base ref you give). Your checkout and uncommitted files stay as they are.
2. Runs one Codex turn in that worktree. Commands Codex does not consider safe appear in the Cockpit with **Allow once** and **Decline**.
3. Runs your test command in a sandbox, without network access: Seatbelt on macOS, and on Linux bubblewrap, a program of your system that NightShift never installs (`sudo apt install bubblewrap`). A test writes only in its task worktree and in a private temporary folder, and its network is off unless you allow it. A Linux computer that cannot make that sandbox (no bubblewrap, or a system that does not let a user make namespaces) refuses the test and says why: the task fails with "The test was not run", and nothing is run without isolation.
4. Commits the result on the task branch and shows the changed files, diff, test output, exit status and branch.

When a task has ended you can write a **follow-up**. It runs as a new attempt on the same branch, told about the previous failed check. **History** shows every instruction, attempt, answer and check result in order. You can search tasks and **Export the whole history** as JSON. A computer that is offline is named as such, and its task status is only the last one it confirmed.

While a task runs, **Running now** at the top of the Cockpit shows its step, the last output, any open question and **Stop**.

Review and merge the branch yourself. Remove finished worktrees from the menu app or with `worktree remove`. A worktree that holds anything not yet on its task branch is kept and reported. Files your repository ignores, such as build output and installed dependencies, are deleted with the worktree.

## Try it on a disposable repository

```sh
mkdir /tmp/ns-demo && cd /tmp/ns-demo && git init
printf 'export const sum = (a, b) => a - b\n' > sum.mjs
printf "import test from 'node:test'\nimport assert from 'node:assert'\nimport { sum } from './sum.mjs'\ntest('adds', () => assert.equal(sum(2, 2), 4))\n" > sum.test.mjs
git add -A && git commit -m fixture
```

Permit `/tmp/ns-demo`, then launch `Fix the failing test in sum.test.mjs` with the test command `node --test`.

## Settings

| Variable | Applies to | Effect |
| --- | --- | --- |
| `NIGHTSHIFT_PORT` | Compose | Local port, default 4317 |
| `NIGHTSHIFT_HOME` | executor | State and worktrees, default `~/.nightshift` |
| `NIGHTSHIFT_TRANSPORT` | executor | `websocket` or `https` to force one transport. By default the executor tries the WebSocket and switches by itself |
| `NIGHTSHIFT_NODE`, `NIGHTSHIFT_CLI` | menu app | Path to Node.js and to `executor/cli.mjs` when the app cannot find them |
| `NIGHTSHIFT_CODEX_MODEL`, `NIGHTSHIFT_CODEX_EFFORT` | executor | Override the model or reasoning effort from your Codex configuration |
| `NIGHTSHIFT_TEST_NETWORK=1` | executor | Let the test command use the network, for example to listen on a local port |
| `NIGHTSHIFT_TEST_TIMEOUT_MS` | executor | Test time limit, default 10 minutes |

## Verify the code

```sh
npm test
```

This starts a throwaway PostgreSQL container and runs the protocol, migration and acceptance tests with a stand-in for Codex. It makes no model calls.

## What happens when something fails

| Event | Outcome |
| --- | --- |
| The service restarts or the connection drops | The same attempt continues. Unacknowledged events are sent again |
| The network refuses the WebSocket upgrade twice | The executor carries the same messages over HTTPS requests and tries the socket again after five minutes |
| The service stays unreachable past the 60-second lease | The executor interrupts Codex. The task becomes `interrupted` and its changes stay on the branch |
| The executor is killed | On the next start it reports the run as `interrupted`. It does not launch it again |
| You cancel | The task shows `cancelling` until the executor confirms the stop |
| You revoke the device | The executor stops. Pair again with a new code |

## Limits of this stage

- The menu bar app is built and verified on macOS only. Windows and Linux use the command line. `nightshift service install` starts the executor at login (macOS LaunchAgent, Linux user service with lingering, so that it also starts at boot). Computers shows the operating system of each computer; on Linux, call capture, noticing calls and dictation are marked unavailable, because they need macOS programs. Adding a recording file works on Linux.
- The sandbox restricts where Codex and tests can write. It does not hide the rest of your disk from reading. Use repositories and tasks you trust. On Linux the sandbox of a test is bubblewrap (a new network, user, pid and mount namespace, the disk read-only, memory as the temporary folder); Codex's own sandbox is not used for tests there.
- The installation is for one computer over loopback. Remote and plaintext access are refused.
- Several service instances can share one database, which is tested locally. Deployment on Vercel is not part of this stage.
- One task runs at a time.
- The live view shows and stops agents. Changing a plan while it runs is not built.

## Agents

NightShift drives Codex, Claude Code, GitHub Copilot, Antigravity and Cline through one interface. Install each agent and sign in to it yourself. Codex is ready as installed. Every other agent is offered only after a check of its installed version on your computer:

```sh
npm run executor -- agent list
npm run executor -- agent check claude
```

The check makes two short real runs, which use a little of your quota: a refused command must not run, and a cancelled run must end. When the program is replaced, check it again.

| Agent | Interface | Where material goes |
|---|---|---|
| `codex` | `codex app-server` | from `~/.codex/config.toml`, normally `openai` |
| `claude` | `claude -p` with stream-JSON permission questions | `anthropic` |
| `copilot` | Agent Client Protocol | `github` |
| `antigravity` | Agent Client Protocol | `google` |
| `cline` | Agent Client Protocol | unknown unless you set `NIGHTSHIFT_CLINE_DESTINATION` |

Each folder names the destinations it permits (`openai` by default). A task whose agent sends elsewhere stays queued and says so:

```sh
npm run executor -- repo allow /path/to/repository openai,anthropic
```

What the check proves is limited: the agent asks before shell commands and obeys a refusal. File edits inside the task worktree may happen without a question, depending on the agent, and agent processes other than Codex are not confined by an operating-system sandbox. The test command always runs sandboxed: it writes only in the worktree and temporary directories and has no network unless `NIGHTSHIFT_TEST_NETWORK=1`.

## Using NightShift from an IDE

`executor/cli.mjs mcp` is a local MCP server on stdio. An IDE can list permitted folders, start a task, follow it and cancel it, under the same checks as the Cockpit. It offers no shell and cannot answer approvals.

```json
{ "mcpServers": { "nightshift": { "command": "node", "args": ["/path/to/nightshift/executor/cli.mjs", "mcp"] } } }
```

## From a work item to a merged change

1. **Work items** → create a feature or bug with acceptance criteria. A criterion may declare a check command. **Mark ready**.
2. **Start an implementation task**. Answer the agent's questions. The result of the test command becomes evidence for every criterion of the item.
3. If the check fails, write a follow-up in the task. The first failure stays in the item.
4. In the task, **Review and merge** shows the exact revision, its base and a risk level with reasons. Approving needs a passing check and an unmoved base. A high risk change needs a note.
5. **Squash and merge** writes one commit with exactly the reviewed files onto your default branch. NightShift fast-forwards your checkout and refuses when that would overwrite uncommitted work.
6. Move the item through **checking**, **review** and **done**. Each step says what is still missing. A finished command never moves an item by itself.

If the base moved, **Refresh from the base** merges it into the task branch, runs the check again and requires a new review. A conflict is reported and changes nothing.

Other operations:

- **Run check** runs a criterion's command on an exact revision without an agent. A command that cannot start or times out is recorded as blocked, not failed. **Make a bug** turns a failed check into a bug whose criterion is that check.
- **Investigate only** in the launch form asks a question without a test. Link the task to a work item later.
- An accepted **decision** is committed to `docs/decisions/` by the computer, at once or when it next connects. It is shown as saved until the commit exists. Different content already at that path is never overwritten.
- **Usage** shows tokens, run time and time waiting for you per project, work item, task, agent or computer, down to single attempts. A missing reading is shown as unknown, never as zero.

## Checkpoints and pushing

The task branch is committed after the agent's edit and at the end. During a long edit the files are also saved every five minutes (`NIGHTSHIFT_CHECKPOINT_SECONDS`) under `refs/nightshift/checkpoints/<attempt>`. Nothing is pushed unless you authorize one remote for the folder:

```sh
npm run executor -- repo push /path/to/repository origin
```

Task branches, checkpoints, merges and decisions then go there, and each push is confirmed by reading the remote. A remote of that name that later points elsewhere is not written to. `worktree discard <attempt> --yes` is the only command that deletes a task branch.

## Computers, the queue and workflows

- **Limits** of a computer (on the site under the computer, in the menu app, or `npm run executor -- limits`): tasks at once, working hours and allowed agents. **Pause new work** lets running work finish. A tightened limit applies before the next assignment.
- The queue starts higher **priority** first and keeps submission order within a priority. A waiting task says why it waits; an attempt says why it went to its agent and computer.
- **Workflows**: steps are agent work (plan, implement, review), checks and approvals. A check or a review may send the change back to an implement step at most five times. Publishing is refused for a cycle, an unbounded repair, a step no connected agent can take, or a path around a check or approval. A run keeps the version it started with. A review step passes only when the agent ends with `VERDICT: approve`.

## Cost, limits and subscriptions

- Each attempt is priced at the official API rate in force on its day, and keeps that rate and its source. A model without a rate has no estimate.
- **Refresh prices** reads the official OpenAI and Anthropic price pages, shows what is new or changed and stores it only when you apply it. Prices do not update by themselves. If a page changes its form, nothing is stored and the button says so. Long-prompt, batch and fast tiers are not priced.
- **Limits** hold a share for each step before it starts: money, tokens, requests, time or repair attempts, per task, run, day or folder. Use that an agent did not report stays held. A run stopped by a limit names it.
- **Subscriptions** split a monthly price over folders in proportion to their API equivalents, after the share you say was used elsewhere. The result is an estimate, not a bill.

## Required CI checks

`npm run executor -- repo ci <path> unit,lint` makes a merge wait for those checks of your repository's own CI. The computer reads them with your `gh` sign-in, on the pushed commit of the task, so `repo push` must be on. A check that is missing, running, failed or cannot be read blocks the merge, and the computer reads them once more before it writes. The site can only read unless you add `--allow-rerun`, which lets it start failed runs again. It never edits a workflow.

## Health

The **Health** view lists what is stuck: a computer that is offline or paused with work waiting, a lost lease, an unconfirmed command, missing or conflicting reports, a failed push and usage still held on a limit. Each entry has a reference to search for and the step that recovers it. A request that fails unexpectedly answers with a `correlationId`, and the service log has one line with it. Logs carry error messages only, never bodies, headers or instructions. There are no external alerts yet.

## Operating expenses

Under **Limits and costs**, enter what hosting or other services cost in a month and share it between projects. **Cost per project** shows the API equivalent of the AI work, the subscription share and the infrastructure share side by side. They are not added up: the first two are estimates. What is not shared stays unallocated, and sharing changes no AI figure. Human time and client invoicing are not recorded.

## Discovery and recordings

**Discovery** on the site holds notes, transcripts and candidate requirements before a project exists. Approve the lines you want and promote them into a work item of one folder; each keeps the passages it came from. Rejected, deferred and unexplored lines and the sources stay in the space.

Recordings are made or added on the computer, from the menu under **Recordings** or with:

```sh
npm run executor -- record model <path to a ggml whisper model> [--vad <silero model>]
npm run executor -- record start --space <title>                    # dictate
npm run executor -- record start --space <title> --call --consent   # your voice and the computer's sound
npm run executor -- record stop
npm run executor -- record add <audio or video file> --space <title>
```

Needs on the computer: `ffmpeg`, whisper.cpp (`whisper-cli`) and a ggml model; on macOS the Xcode command line tools, which build the capture program on first use. A call needs **Screen & System Audio Recording** and **Microphone** permission for the app that starts NightShift. It captures the sound of the whole computer, so close what should not be heard. The two sides become the speakers "Me" and "Others".

The model can be downloaded from the app (**Recordings → Download**) or with `npm run executor -- record model download`. It is `ggml-large-v3-turbo-q5_0.bin` (574 MB) from [ggerganov/whisper.cpp](https://huggingface.co/ggerganov/whisper.cpp), kept in `~/.nightshift/models/`, resumed after an interruption and used only when its SHA-256 matches.

**A call is noticed.** With *watch* on (`npm run executor -- record watch on`) the computer looks at which program holds the
microphone. A call program (Zoom, Teams, a browser with a call, and so on) held for a few seconds makes the computer ask
whether to record it: on the site, in the menu app (the title shows `● CALL?`; choose *Record* or *Not this call*) and
with a note on the screen. Only a yes records, and everyone is told. The same answers work from a terminal:
`record answer record` and `record answer decline`. A program that is not a call but holds the microphone (a dictation or
a screen recorder) is taken off with `record watch ignore <name>` (`--clear` forgets them); `record watch` shows what
holds the microphone now, what is asked about and what is ignored.

When something cannot be reached, the message says which part failed: the device is offline, the site does not answer,
it timed out, its database cannot be reached or took too long, a migration is pending, or the page itself failed to draw.
The site, the menu app (`Not connected: …`) and `npm run executor -- status` use the same wording.

A recording and every converted copy stay in one directory under the NightShift state directory, excluded from Time Machine. It is removed as soon as its transcript is stored on the site, or at the deadline of its space if that never happens. Removal counts only after the directory is found gone; a failure stays visible and is retried. The running executor enforces this: while it is stopped, nothing is transcribed and nothing is removed until it starts again. A file you add is copied; your own file is not touched.

**Propose requirements** has an agent on a computer read a transcript or note. The text is sent to that agent's provider. One revision of a source is read once; asking again returns the same result. A corrected passage marks what cited it as stale, and a withdrawn source is not sent. The usage appears under **Usage** as "Discovery: <space>". Spending limits of tasks do not cover these readings.

## Computers, the concierge and speaking to agents

**Computers** on the site is a control centre. The left column lists your computers. Choose one and you see, at once:

- the **measurements** the computer takes of itself about every 30 seconds (processor load, memory, free disk, uptime,
  the tools installed) and, under them, the **concierge's comment** on those numbers; the refresh icon asks for a new one;
- **every agent** on it as a card: state (working, idle, needs you, done, failed, stopped), model and mode, how long it
  runs or ran, steps, what it returned, its last lines of output, and a field to say something to it;
- icons for the computer: launch an agent (`+`), comment, pause, stop all, defaults and permissions.

Launching asks for the agent, its model, its mode, its skills and the first message; several agents can run on one
computer, each as launched. The expand icon opens an agent as a terminal on the whole screen (commands, their output,
its answers, your messages); the icon at its top right, or Escape, goes back to all the agents. A message to a working
agent reaches it during the run (Codex and Claude Code; agents connected over ACP cannot be spoken to while they work).

**Mode.** Every agent works with full access and does not ask: the concierge, a project manager, the agent of an ordinary
task and each step of a workflow. That is the default everywhere, by the owner's decision, so anyone signed in to the
site can have a command run on a paired computer without an approval. What you choose in the launch form or under
defaults and permissions wins (Ask, Auto), and the card shows the mode the agent really works in. A computer can forbid
full access for one agent on the computer itself (NightShift app → This computer, or
`npm run executor -- concierge full-access <agent> off`): that agent then asks, and the conversation says why.

**Skills.** A skill is a folder with a `SKILL.md` that teaches an agent a capability. NightShift ships some (`skills/`:
`computer-check`, `computer-cleanup`; they are part of the Mac app), and Claude Code and Codex have their own on the
computer. The launch form shows ours as chips and the agent's own behind a search field; the ones you tick are handed
to the agent when it starts and stay with the conversation. Claude Code gets a folder with exactly those skills and the
Skill tool; Codex is told them by name and finds ours in `.agents/skills` of its working folder. The list of skills of a
computer is fetched when you open the launch form, and is cached on the computer for five minutes.

**Deleting.** An agent that is not working has a delete icon on its card, and the computer has one for all stopped
agents (failed, stopped, interrupted), which asks to be pressed twice. Nothing is deleted automatically. Deleting takes
the agent off the list; its log and costs stay.

**Speaking.** Every message field has a microphone. Press it, talk, press it again: the text appears in the field to read
and send. A phrase can be as long as you like. The browser sends the sound in pieces of about three seconds while you
talk, and the computer the agent works on takes them and turns them into text with its own speech model (the one
under `record model`; `npm run executor -- record model download` fetches one). The service keeps a piece only until
that computer has taken it and sweeps anything left after an hour; the computer erases the sound once the text is
back; the text itself is kept for 15 minutes in case the page was closed. A computer that is offline, or has no speech
model, `ffmpeg` or `whisper-cli`, shows the microphone dimmed with the reason.

The **concierge** is an agent that looks after one computer: it reports resources, checks what is installed and signed
in, and installs or changes things when you agree. A paired computer offers it, and it starts when you launch it with the `+` icon or write to one that is idle. To forbid it on a computer:

```sh
npm run executor -- concierge off   # or the checkbox under "This computer" in the menu bar app
```

It works in `~/.nightshift/concierge`, takes no task slot and answers outside working hours; pausing the computer stops
it. Commands and file changes that need permission are shown on the site first. Like any agent task, it can read files
on the computer.

**How much it asks** is set under *Concierge settings* on the site or under *This computer* in the app: which agent is
the concierge and, for each agent, its model and mode. **Ask** asks about every command and change, **Auto** only about
risky ones, **Full access** about nothing, which is what every agent does unless you choose otherwise. A computer can
forbid it for an agent (`npm run executor -- concierge full-access codex off`); only the computer can, the site cannot.
An installation can bring the questions back for everything nobody chose with `NIGHTSHIFT_DEFAULT_PERMISSION=ask`
(or `auto`) on the service.

**Project managers.** A project can have a manager: choose *Project manager* as the role when you launch an agent with the
`+` icon, then the project, the agent, the model and the mode (full access by default, like every agent). It runs on that computer in the folder of the project
(`<working folder>/<project>/`, made when needed; the computer needs a working folder), and a project has one live
manager. Every repository of the project on that computer must allow the manager's agent to see project material.

When an agent working on a repository of the project asks a question, or asks to run a plain command or change files,
the request goes to the manager first, in a message that names it. *Plain* is read from the request itself, because
agents do not all say what they need: one command without pipes, redirections, substitutions or lists, that is not a
program which runs anything (`node`, `bash`, `curl`, `rm`, …) and does not use the network (`git push`, `npm install`,
…); or changes of files inside the agent's own folder, not in `.git`, `.github` or `.env` files. At most five requests
wait with a manager at a time.

The manager decides by writing lines that NightShift reads, each at the beginning of a line: `ANSWER [#id] q1: …`,
`ACCEPT [#id]`, `DECLINE [#id]: why` or `ESCALATE [#id]: why`. Different decisions for one request decide nothing. A
decision is applied exactly as your own click would be (an `ACCEPT` allows that one request, never a standing rule), and
the record shows who decided. While the manager has a request you are not counted or notified; the agent's card says
*asked the manager* and you can still answer it yourself at any time. A request goes to you, with the manager's reason
and a notification, when the manager passes it on, finishes its turn without deciding, is stopped, paused or
unreachable, or has not decided in 5 minutes (`NIGHTSHIFT_MANAGER_SECONDS` on the service). Requests that need network
access or write access outside the agent's folder, and requests of the concierge and of the manager itself, always go
straight to you.

**Always allow** on a request makes a rule for that computer: the program and what it was asked to do (`brew install`),
or, for compound commands and programs that run anything, that exact command. Rules are listed with the settings and can
be removed.

**What leaves the computer:** everything an agent says and does, including what its commands print and the files it
reads (up to 64 KB for each step), goes to the site and is kept there. It can contain secrets.

On the computer itself, the app's **Working now** page (or `npm run executor -- live list | log | say | stop`) follows
the agents at work, speaks to them and stops them without the site.
