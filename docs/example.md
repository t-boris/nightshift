# One store report, from a conversation to a reusable rule

[Product guide](product.md) · [Requirements](requirements.md) · [Architecture](design.md) · [Acceptance scenarios](architecture/validation.md)

This fictional walkthrough is a proposed demonstration for the [first NightShift release](first-release.md). The identifiers, machines, measurements and amounts are illustrative.

## Before a project exists

The retail owner wants to compare branches without joining spreadsheets by hand. Maya opens a [built-in video meeting](architecture/collaboration.md#a-meeting-in-progress) for Discovery D8. With the participants' consent, a connected computer transcribes the conversation. The owner says, “A manager should only see their own store.” At minute 12 another participant suggests comparison across the whole region.

The local interview assistant flags the two statements privately while the call is still in progress. Maya opens the earlier passage and asks the owner who may compare stores. A second assistant drafts a store selector. Maya shares just that panel. The client sees the proposed screen and hears the question. The private suggestion and running cost stay on Maya's side.

The owner confirms network-wide access for the owner and exactly one store per manager. The team defers a regional role. When the final transcript is saved, NightShift immediately deletes the meeting recording. Maya turns D8 into the Retail project. The specification links the selected decision to the permitted transcript passage at minute 12 and the owner's subsequent clarification. Discovery expenses remain traceable once. A private pricing conversation remains private.

## Agree on the actual change

Feature F17 links the API and web repositories. X-Ray shows an existing store list filter in the browser. The team cannot establish an equivalent server check. Maya shows two prototypes. The client selects the store-first flow and approves Preview P3. That approval covers navigation and behavior. A release still requires technical evidence.

| Criterion at role rule v2 | Required observation |
| --- | --- |
| AC1. The owner compares stores | Two test stores with different totals appear and both reports open. |
| AC2. A manager sees the assigned store | Only that store appears. Empty, loading and failure states match the agreed behavior. |
| AC3. Direct access respects the same boundary | An authorized test manager requesting the other store receives a denial and no foreign sales. |

## The team discusses a direct link

Here is how AC3 entered the specification. With the agent computers off, Lee and Jo open the [F17 discussion](architecture/collaboration.md#team-communication-inside-nightshift) in NightShift.

| Entry | What the team sees |
| --- | --- |
| M41 · Lee | “The selector only lists the manager's store. Is that enough?” |
| M42 · Jo | “What happens if I open a saved link to the other store's report?” |
| Service | Both messages are saved. Analysis is waiting for an eligible computer. |
| T1 · Team assistant | After Jo's computer reconnects, the assistant links M41, M42 and the approved role rule. It proposes a test that requests store B directly as the manager of store A. |
| Maya | Maya confirms the test as AC3. The thread links to the criterion. The criterion points back to both messages and Maya's decision. |

The team can open this history from the failed test later. The client can see the approved criterion under the project's sharing rules. A separate direct message between Jo and Maya stays outside the team assistant's context and the client view.

T1 makes one illustrative request on Jo's subscription J using [A-7](architecture/pricing.md#reproducible-feature-ledger). With 2,000 ordinary input tokens, no cache reads and 250 output tokens, the API equivalent is USD 0.006. The example allocation factor of 0.5 gives USD 0.003 in estimated AI expense. Linking the finding to AC3 and its test adds no requests.

## Starting from a phone

In a solo project Maya could choose her desktop for the build and her laptop for tests. Here she has no AI subscription, her laptop is off and she is using the team's resources.

- Lee has offered an isolated coding slot and a permitted AI route to Retail. Jo has offered a separate eligible account for supervision and a test environment. Both can withdraw their offers.
- Maya's [Retail delegation rules](architecture/workers.md#delegation-by-project-workflow-and-action) allow the feature workflow to read both repositories, create task branches and push checkpoints. On her phone she approves opening pull requests for this run. The grant excludes merge and release. Each executor checks its own scoped grant while Maya's laptop is off.
- All three teammates already have GitHub access to the API and web repositories. The service validates Maya's launch and budget. Lee's app checks the grant, clones both repositories from GitHub into a new task workspace and records both starting commits. Jo's app fetches the specific candidate for review in a separate workspace.

## The plan changes overnight

Run R9 begins with plan P1. The planner treats server enforcement as unverified and schedules a direct API test. While the web change is underway, the test returns another store's data. The Supervisor reports the failed criterion and [reassesses the task](architecture/workflows.md#assessing-complexity-and-risk). A server contract change needs a human decision under this project's rules.

> **Waiting for Maya · F17 · API access**
> The screen hides store B, but the test manager can still retrieve its report. Add a server-side check and rerun both role tests? The independent fixtures can continue. The current plan cannot change the public contract without approval.

Maya inspects the response and asks to see the two screen states. The Supervisor expects a new authorization component. Maya points to an existing check that the report endpoint can reuse. She corrects the complexity estimate and approves the repair without widening the role.

| Decision point | Complexity | Risk | Effect on the plan |
| --- | --- | --- | --- |
| P1 at launch | Medium | Uncertain | Verify server behavior and test the store selector. |
| Failed API test | High | High | The Supervisor proposes new server logic. Project rules require independent review for access changes. |
| P2 after Maya's correction | Medium | High | Reuse the existing check, rerun both role tests and retain independent review. |

The forecast for the implementation run rises from USD 0.130 to 0.170 in API equivalent and from USD 0.055 to 0.071 in estimated AI expense. Both forecasts include work already done. The USD 0.200 equivalent limit stays fixed. The [actual usage below](#follow-the-cost-back-to-the-calls) includes the initial assessment in C1 and the Supervisor's reassessment in C4. The maintainer's independent review is human work.

The [revised plan P2](architecture/workflows.md#example-plan-excerpt) preserves the failed attempt, refreshes affected tests and keeps work still valid. A permitted local app pushes a checkpoint to a working branch. It cannot merge from that authorization.

Suppose Lee's machine now disconnects. If another approved host qualifies, NightShift checks the prior writer, reauthorizes the transfer and restores the published revisions. It identifies any unconfirmed local edits. If the policy prohibits changing the selected model or no host qualifies, Maya sees the blocked step and alternatives. The history distinguishes a new attempt from simply reopening a terminal.

When the task ends, the local apps confirm that the team can retrieve both branch commits and the review evidence. Each app removes its own task workspace. Maya can still open the pull requests, and Lee's unfinished edits in a personal checkout are intact. If Lee's machine is still off, its cleanup remains pending until it reconnects.

## Follow the cost back to the calls

The following is the **implementation run's AI subtotal** for a path with one failed attempt and a successful correction. The optional disconnect above is a separate failure exercise. Discovery, team discussion T1, prototype work, ordinary tests, hosting and labor have their own records.

| Resource owner | Activity | Requests | Tokens | API equivalent USD | Allocated AI USD |
| --- | --- | ---: | ---: | ---: | ---: |
| Lee | Plan, failed implementation and repair | 3 | 90,500 | 0.120 | 0.048 |
| Jo | Supervision | 1 | 15,000 | 0.030 | 0.015 |
| Retail total | Run R9 | 4 | 105,500 | 0.150 | 0.063 |

Maya initiated the run. Her personal consumption for this project work is zero. Click the [four underlying receipts](architecture/pricing.md#reproducible-feature-ledger) to see the rates, categories and allocation. The project has USD 0.050 left under its illustrative USD 0.200 equivalent limit. The two AI columns are alternative valuations. The project can add actual expenses to labor and infrastructure in its [full cost view](architecture/economics.md).

Selecting just T1 and R9 gives five requests, 107,750 tokens, USD 0.156 equivalent and USD 0.066 allocated AI expense. The discussion took place before R9 and has its own budget. The full feature total also includes other activities.

## Verify, release and revisit

The integrated API and web revisions pass AC1–AC3 with controlled data. The original reproduction becomes a regression test. Repository checks took eleven minutes including seven in the queue. The ten-minute objective was missed.

Retail uses [Automatic](architecture/workflows.md#who-decides-to-merge) by default and **Manual** for changes to public contracts. F17 falls under that exception. Maya's earlier approval covered the plan. A maintainer with merge rights reviews and approves the two final revisions. The local app uses the project's default [squash merge](architecture/workflows.md#how-git-records-the-result) under the maintainer's authority. The API repository gets one commit restricting report access. The web repository gets one commit updating the store selector. F17 links both results to their working branches, where the team can still inspect the intermediate commits.

After verifying the combined build from those two revisions, the release operator authorizes this specific build under a separate grant. At the destination, the team checks the running build identity and repeats AC1–AC3 with test accounts. The owner opens both reports. The manager sees one store and receives no sales data when requesting the other directly. F17 closes with those observations attached. If the destination still exposes the previous version, verify recovery and leave F17 open until the correct version and behavior are observed.

A month later, the owner asks why a regional manager cannot see two branches. Follow the running version to the check for AC3, authorization component, two repository changes, revised plan, P3 and the decision from D8. Access across a region is new scope. A store manager suddenly seeing another store is a regression. Cost and evidence for the extension stay separate from the original feature.

## Make the useful part available again

A local reuse analyst proposes a generic rule for limiting access to a set of objects. The author selects the approved principle, contract and synthetic negative cases, leaving out customer data and private discussions. If Retail permits sharing, authorized contributors can publish the selected parts to their libraries.

If Retail is [Exclusive](architecture/reuse.md#one-way-sharing-for-exclusive-projects), Maya can still import a team rule for checking object ownership. The adaptation for store managers, the failed API test and the lesson learned from F17 stay in Retail. A library update can reach Maya. Her private fix cannot travel back through the update channel.

A Python team finds the contract, a Node.js service and the tests. It can take the behavioral package alone, compare integration against rebuilding and measure its own results. A future defect can lead back to the permitted versions without disclosing the client who discovered it. [Package choices](architecture/reuse.md#one-result-several-contributors)
