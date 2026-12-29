![NightShift](docs/nightshift.svg)

# NightShift

**Run development from a browser. Use the agents and computers you already have. See what each result cost.**

Open a feature on your phone, choose your desktop at home, and put a second computer to work on tests. When an agent needs a decision, the question comes back to you with the affected step, its recommendation and the cost so far. You can close the browser while the work continues.

NightShift is open source. The plan includes [two free ways to use it](docs/architecture/engine.md#two-free-ways-to-use-nightshift). **Register on the shared NightShift website** without setting up a server, or **self-host the website and coordination service** without a shared-site account. In both cases, you control the computers that run your agents. [Infrastructure and AI expenses](docs/architecture/economics.md#the-cost-of-running-nightshift) are tracked separately.

With the service online, you can start a workflow even when every computer that runs agents is off. The service performs the steps it can, such as checking permissions and comparing stored costs. A step that needs an agent or local tool waits in the queue and starts automatically when an eligible computer becomes available.

The service keeps the [full workflow history](docs/architecture/storage.md#online-workflow-history). From your phone you can compare plan versions, read earlier questions and answers, and make a decision. An authorized computer syncs accepted engineering decisions to Git when it connects. Code and engineering documents stay in Git.

This repository contains the **product design** and the **local MVP** (P0): one owner, one paired computer with a macOS menu bar app, and an installed Codex working in a separate worktree. [Run it locally](docs/local-mvp.md). The design previews are in the [local gallery](http://127.0.0.1:4317/gallery.html). The rest of the product remains under design. See [78 MarkView features](docs/backlog.md), [Docker and Vercel setup](docs/deployment.md) and the executor protocol in [English](docs/executor-protocol.md) or [Russian](docs/executor-protocol.ru.md).

The [implementation order](docs/backlog.md) starts with a local MVP for one developer, one repository and one installed Codex. Next comes the personal platform for one person: accounts, several agents, an editable workflow, spending, hosting on Vercel and requirements from recorded conversations. Teams, shared capacity and measured improvement follow in the third priority. The [first full product release](docs/first-release.md) covers the broader path from an idea to a verified release.

The local app targets **macOS, Windows and Linux** from the first release. Use a desktop menu or [connect a headless server](docs/architecture/workers.md#connect-a-server-from-a-phone) and manage it from a phone. One NightShift server can coordinate many computers. [Each computer pairs with just one server](docs/architecture/workers.md#one-nightshift-server-per-computer).

[Read the product guide](docs/product.md) · [Follow a feature from interview to release](docs/example.md) · [Explore the architecture](docs/design.md)

## Illustrated software architecture

| Edition | Read in the repository | Illustrated book | System map |
| --- | --- | --- | --- |
| English | [28 chapters](docs/atlas/architecture.en.md) | [PDF](output/pdf/NightShift-Architecture-EN.pdf) | [A3](output/pdf/NightShift-Map-EN.pdf) · [SVG](docs/atlas/figures/map.en.svg) |
| Русский | [28 разделов](docs/atlas/architecture.ru.md) | [PDF](output/pdf/NightShift-Architecture-RU.pdf) | [A3](output/pdf/NightShift-Map-RU.pdf) · [SVG](docs/atlas/figures/map.ru.svg) |

The [source chapters](docs/design.md#read-by-engineering-question) describe the intended behavior. The illustrated editions add a proposed implementation, a review of unresolved risks and a cross-reference to requirements and acceptance exercises.

## Three people, two subscriptions

Maya has no AI subscription. Her teammates Lee and Jo each offer some capacity to their shared project. Maya starts work from her phone. Lee's computer runs an eligible coding agent in a separate workspace. Jo's machine checks the result. Each owner sets limits and can withdraw their offer.

If Lee offers the team 30% of a machine's capacity, everyone draws from that same share on equal terms. The team chooses [how new members join](docs/architecture/orders.md#admitting-a-team-member). By default, every current member must approve. Lee can also choose to lend idle capacity. The machine automatically reclaims the extra capacity when Lee needs it.

Maya remains the initiator. The project receives the work. Lee and Jo see their contributions. An allowed AI account stays with its owner. GitHub and Jira actions require Maya's own delegated authority. If that combination is unavailable, NightShift explains what is missing. [See how selection works](docs/architecture/routing.md).

## What the platform keeps together

- **Decisions and evidence.** Start before a repository exists. Carry the original conversation into a requirement, a versioned preview, a plan, code changes and a test that proves what shipped.
- **Team communication.** [Discuss work inside NightShift](docs/architecture/collaboration.md#team-communication-inside-nightshift) in team and project channels, direct messages, task threads and calls. Search the conversation log. Local AI finds contradictions, decisions and follow-up tasks and links them to the messages that prompted them.
- **Client conversations.** [Upload a recording, use an external call or host a meeting](docs/architecture/collaboration.md#three-ways-to-bring-a-conversation-into-nightshift). A local assistant can flag conflicting requirements and link the answer to the transcript. NightShift deletes the recording immediately after successful transcription or when the project's time limit expires, whichever comes first.
- **Control and execution.** The online service runs workflow rules, coordinates work and calculates statistics. A local app runs agents, tools and repository integrations. Each agent may use an allowed remote model or local inference.
- **Your own agents.** [Write and test an adapter](docs/architecture/agent-adapters.md#create-and-connect-an-adapter) for an installed agent. The browser shows the tasks it can perform and the usage it can measure.
- **Cost and quality.** Follow requests, tokens, retries, waiting and human effort down to individual attempts. Compare official API-equivalent value with estimated actual AI expense, then include labor and infrastructure. Missing readings stay visible.
- **Shared knowledge.** Connect personal and team libraries. A useful contribution can be a compliance rule, a prompt, an architectural decision, a QA scenario or an entire service. The author and project control publication. Teams can reuse selected parts and trace each one to its source.

## Where to start

| I want to… | Open |
| --- | --- |
| Understand a developer's day and the client experience | [Product guide](docs/product.md) |
| Decide where the service runs and what stays on a developer's computer | [Shared website and self-hosting](docs/architecture/engine.md#two-free-ways-to-use-nightshift) |
| Turn the design into features with observable acceptance criteria | [Requirements](docs/requirements.md) |
| Understand the boundary between the service and a computer | [Architecture map](docs/design.md) |
| Reproduce a cost calculation | [Usage ledger](docs/architecture/pricing.md) and [full cost](docs/architecture/economics.md) |
| Decide whether a workflow change is worth testing | [Experiment selection and expected savings](docs/architecture/improvement.md#choose-how-to-test-an-improvement) |
| Connect a library or reuse part of a solution | [Sharing](docs/architecture/reuse.md) and [packages](docs/architecture/reuse.md#one-result-several-contributors) |
| Test the design and challenge its assumptions | [Validation scenarios](docs/architecture/validation.md) and [open decisions](docs/decisions.md) |
| Trace the revision to the original product brief | [Coverage and changes](docs/coverage.md) |

A solo developer, a product team and a software factory can use the same platform. Each project decides where to run the software it delivers and how to handle customer agreements and invoicing.

[MIT license](LICENSE)
