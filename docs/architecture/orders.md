# Projects, work items and source history

[Architecture](../design.md) · [Client decisions](collaboration.md) · [Storage](storage.md) · [Plans](workflows.md)

A project represents a product over time. It can begin with an idea, adopt existing code, involve multiple teams or remain personal. A client engagement may group work into orders for commercial purposes. Ordinary development requires no order, customer or production target.

## Start with the people and the project

Membership of a team and access to a project are independent relationships. A person may join several teams. A project can invite people and teams directly. Team membership alone cannot reveal the other projects of its members. A team needs no mandatory administrator. Keep individual resource ownership outside project permissions.

| Decision | Person or policy that controls it |
| --- | --- |
| Edit project types, fields, statuses and processes | Participants under the selected permissions template |
| Authorize [automatic workflow improvements](improvement.md#who-can-authorize-automatic-changes) | Project settings and the permissions template define eligible approvers and the number of approvals. Approval of a single revision is separate. |
| See finance, a private conversation or session output | Separate grants for the object and data class |
| Offer or withdraw a machine, tool, time window or quota | Its owner. A team offer applies equally to all members. |
| Admit a new team member | The team's [admission rule](#admitting-a-team-member) requires unanimous approval by default. |
| Choose queue order and compare contributions | The team sets common scheduling rules within the offers it has. Project permissions remain separate. |
| Start, pause, take over or deploy | The operator authorized for that action, even if someone else started the run |
| Decide whether to merge | A local agent by default. The [project or task type](workflows.md#who-decides-to-merge) can assign the decision to explicit conditions or an authorized person. |
| See and approve a client deliverable | The grant for the material and its revision |
| Publish a solution | Project disclosure policy, contributor authority and applicable source rights |

## Admitting a team member

Each team sets its own admission rule. **By default, every current member must approve the candidate.** Each member has one vote, including people who contribute no machines or subscriptions. A team can choose a different rule. For example, a three-person team could require a majority of two.

1. **Invite.** Identify the team, the candidate and the applicable rule. The candidate can accept or decline. A direct invitation to a project or meeting grants no team membership.
2. **Collect approvals.** Show members how many distinct approvals the invitation has received and how many are required. Count the inviter's approval once. A duplicate response, silence or the candidate's own acceptance adds no member vote. Under unanimity, one objection prevents admission.
3. **Activate membership.** The service checks the candidate's acceptance and the required approvals before admitting the person. These decisions can be made through a browser with all agent computers offline. A pending invitation conveys no team access.
4. **Apply existing permissions.** The new member can use the [same team share](routing.md#equal-access-to-a-team-share) under the same limits as everyone else. Existing grants to the team apply within their scope. Private projects, individual credentials and unrelated machines stay private. Each operation still requires project permission and any necessary delegation.

For example, Lee and Jo approve Sam. Maya has no subscription and has yet to answer. The default rule leaves Sam at two of three approvals even if Sam has accepted. When Maya approves, Sam joins the team. If 10 of the team's 30 machine-hours remain, all four members share those 10 hours.

**Proposed handling of changes.** Keep the rule version, roster, responses and outcome with the invitation. Recheck membership before activation. If membership or the rule changed during review, flag the invitation for a fresh decision before granting access. The team still needs a rule for approving changes to its admission policy.

## Compose the template

Choose object hierarchy, relationships, fields, statuses, lifecycle, execution workflows, permissions, prompts and automation independently. Save the resulting combination as a reusable version. Democratic gives equal project control by default. Alternatives can reserve decisions to an owner, use roles, include clients or specify custom rules. Changing templates previews mappings, unmapped work, open decisions and effects on running work. Preserve IDs and past versions. Allow reviewed restoration of settings.

| Structure | Example |
| --- | --- |
| Simple | Feature with subtasks, independent bugs |
| Agile | Epic, stories and tasks |
| Extended | Epic, features, stories, tasks, investigations and defects |
| Specification first, inspired by MarkView | Feature, Bug or Research with linked evidence |
| Custom | Project-defined levels and allowed edges |

A goal and its success measure may live on a project or epic. A bug can start independently. A feature links its description, sources, research, prior decisions, requirements, questions, comments, answers, architecture, Preview, acceptance criteria, plans, costs and evidence. An epic decision can apply to several features. Preserve one underlying decision and identify the applicable revision at each use.

## A central repository with multiple codebases

Choose an existing code repository or a separate, potentially private Project Repository. Git holds the engineering history. The service retains the full workflow history and [synchronizes accepted engineering decisions](storage.md#from-a-phone-answer-to-git) through a local app. The following sketch illustrates one layout. Project discovery and activity screens never depend on these directory names.

```yaml
project: retail
repositories:
  - {id: product, role: project, ref: retail-project}
  - {id: api, role: service, ref: sales-api}
  - {id: web, role: client, ref: sales-web}
  - {id: mobile, role: client, ref: store-mobile}
documentation: docs
workflows: workflows
```

Version the manifest, specifications, architecture, decisions, prototypes, bugs, research, templates, prompts, policies, checks, archived records and approved summaries. Let an API contract remain in its service repository and link it by repository, path and revision. Keep operational counters and credentials out of the manifest. Bind a feature to all its branches, pull requests, base revisions and integration evidence. Multiple repositories require an explicit compatible set of revisions.

## Connect an existing project

Before the first analysis, let the developer compare how much each option will cover, how long it may take and what it may cost. The developer chooses the scope. The suggested starting point is the current revision with additional history available on request.

Maya connects a five-year-old application. She wants to find where the server checks access to a store. She selects the API and web repositories, their documentation and tests, and one Jira epic. She can change the selection and compare the revised forecasts before launching anything.

| Proposed scope | What Maya can learn | Run time | Requests | API equivalent USD | Estimated AI expense USD |
| --- | --- | ---: | ---: | ---: | ---: |
| Current state | Where the check runs today and which tests cover it | 4–7 min | 10 | 0.480 | 0.192 |
| Current state and the last 90 days | Which recent changes affected the check and what the selected epic records | 16–28 min | 40 | 1.920 | 0.768 |
| All available history in the selection | When the rule first appears in the available evidence and how it evolved | 80–140 min | 200 | 9.600 | 3.840 |

These are alternative forecasts for one fictional project. Each assumes 20,000 ordinary input tokens and 1,000 output tokens per request, no caching, the [illustrative A-7 rate](pricing.md#reproducible-feature-ledger) and a projected subscription allocation of 40% of API equivalent. A request has an expected API equivalent of USD 0.048. Show queue delay separately. The example assumes an immediately available machine.

### Estimate before doing the work

1. Use permitted inventory such as revision identifiers, file sizes, commit counts and selected issue counts. A local adapter collects fresh metadata. The service can calculate a preliminary forecast from dated inventory while computers are offline. Queue missing reads and identify unknown estimates. Comparing options must never trigger the full analysis.
2. Show included sources, revisions, time range, exclusions, machine and model assumptions, expected requests and tokens, waiting and execution time, both cost measures and uncertainty. If a better estimate itself requires paid work, disclose that work and its cost before requesting authorization.
3. Record the chosen scope, forecast and [budget](pricing.md#budget-during-execution). Only an eligible computer may read project sources or run AI. Reading evidence from a Jira issue leaves the [import and synchronization choices](#github-and-jira-through-local-adapters) unchanged.
4. Report examined revisions, deployed version when known, build instructions, tests, behavior and known failures. Distinguish examined material, exclusions, unavailable sources and unfinished work. Compare measured time and usage with the chosen forecast.
5. When a later question needs older evidence, quote the additional work against what is already covered. Reuse valid results and ask the developer to choose the expansion. Keep the original forecast and spending visible. Never charge a reused observation as another model call.

An earlier commit may establish when a check appeared. Only supporting evidence can establish who requested it and why. [X-Ray](exploration.md#build-a-map-from-evidence) preserves unresolved questions and conflicting sources. Report the date reliable measurements begin for each source. Record today's retrospective analysis as today's expense. Earlier engineering costs remain unknown wherever the historical records cannot establish them.

## GitHub and Jira through local adapters

GitHub is the first intended repository integration. The local app performs clone, checkout, file reads and writes, checkpoint commits, pushes, pull requests and authorized merges. Check for external changes before writing. Compare base revisions, resolve conflicts and retest affected combinations. A published checkpoint permits recovery without implying review or merge approval. The [project merge method](workflows.md#merging-a-task) defaults to squash merge and can be changed independently of merge permissions.

Jira is optional. A user selects an Epic, Issue or Bug to import and confirms the mapping of types, fields and statuses. Preserve the external key, original revision, operation history and internal ID. Where enabled, an eligible new internal item generates a linked Jira item. Later internal changes queue automatic outbound updates. Inbound refresh is explicit for a selected item.

A proposed synchronizer compares the last synchronized version with both current versions. A concurrent edit to a mapped field produces a visible diff before any overwrite. Reconcile missing acknowledgments against the original operation to avoid duplicate tickets. When no authorized machine is online, show the pending sync. Avoid broad inbound polling and echoing the same edit back to its origin.

## Change scope with evidence

Retain the previous requirement, decision maker and applicable approvals. A change to the store role invalidates the particular checks and downstream work relying on that rule. Show impacted contracts, cost, schedule and unresolved decisions. Reuse unaffected evidence only when the inputs and policy still match. [Worked example](../example.md)
