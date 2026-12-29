# QA, continuous integration and acceptance

[Architecture](../design.md) · [Preview](exploration.md) · [Workflows](workflows.md) · [Release](hosting.md)

A verified result links a specific requirement revision to an observable behavior on a known candidate. A passing build alone cannot establish the store manager's access boundary.

## Design executable scenarios

A person or local agent can create a scenario from requirements and an approved Preview. The visual editor records applications, participant roles, starting data, environment, steps, alternatives, conditions, expected outcomes and values passed between steps. Keep expected results and required fixtures independent of the implementation under test.

| Criterion | Exercise | Evidence |
| --- | --- | --- |
| Owner can compare stores | Sign in as the owner, select each store and compare totals with fixture values | Screen state, selected identity, expected and actual totals |
| Manager sees their own store | Run the same view as a manager, including empty, error and loading states | UI Studio comparison with the approved revision and tolerances |
| Manager cannot read another store | Use the test manager identity to request the other store's report through the test API | Expected denial and absence of foreign data, observed status and sanitized response |
| Workflow remains usable | Repeat on the agreed viewport and with the required accessibility checks | Missing elements, navigation, excess actions and screenshots |

Choose local, test or production environments explicitly. Use isolated test identities and approved operations. Parallelize independent cases across machines. Serialize shared mutable fixtures or allocate private copies. Let a reviewer watch which window, actor and step are active. Collect available screenshots, recordings, assertions, timing, API exchanges, transferred values and attributed agent assessments under the storage policy.

Record passed, failed, blocked by environment, interrupted, skipped and untested outcomes separately. A failed environment cannot establish a product defect. Link a confirmed bug to reproduction steps, evidence and the affected feature. Retest after a fix. Promote stable reproductions to automated regression, for example a Playwright scenario. Track requirements coverage independently of line coverage.

## Select checks by risk

Consider proven dependencies, touched contracts, related requirements, coverage, criticality, previous regressions, data changes and suite duration. Include unit, integration, API, end-to-end, visual, performance, load, accessibility and security checks where applicable. A shared access rule may affect unchanged consumers. Broaden the suite up to full regression when evidence is weak. Record selected, deferred and excluded checks, the reason, and where each will run.

| Example trigger | Verification scope |
| --- | --- |
| Working checkpoint | Fast local checks. Avoid unnecessary duplicate runs where repository policy permits. |
| Step or feature completion | Affected checks and acceptance cases on the integrated revisions |
| Pull request or merge | Required repository checks and approvals, the [workflow's review rule](workflows.md#review-before-merge) and compatibility with the current base |
| Nightly or release | Broad regression, all mandatory release checks and applicable recovery evidence |

## Control CI and measure elapsed time

GitHub Actions is the first intended integration. The local app reads status, proposes configuration changes via pull request or maintains configuration under separate grants. Local machines, allowed team hosts or the external CI provider may run jobs. The service coordinates through local adapters. External runners consume their own capacity and costs.

Show the full timeline from run creation to final result, including queue, preparation, execution, retries and finalization. If a job waits seven minutes and runs for four, it misses a ten-minute objective by one minute. Identify the critical path of parallel jobs. Adding all job durations gives total occupied time. Report it separately from elapsed delivery time.

Require distinct authority for triggers, cache changes, test distribution, required checks and deployment. Version each change with its reason, original configuration, measured effect, regression risk and rollback. A faster pipeline that omitted a required check fails the policy.

## Decide what evidence is sufficient

For an independent review, verify that the reviewer meets the workflow's separation requirement and assessed the proposed revisions. An earlier Supervisor observation alone cannot establish that the final change was reviewed. If the candidate changes after review, identify which findings and checks need reassessment before merging.

Record candidate identity, input revisions, environment, tool version, actor or independent reviewer, criterion version, evidence reference, time and validity window. Show unavailable or expired evidence to the decision maker. A revised criterion needs an authorized scope decision. A new build or changed shared contract requires new affected checks. Passing branches separately cannot certify the integrated build.

The lifecycle can require a client decision on a visual choice, independent technical review or a particular release observation. Evaluate all applicable controls. An unresolved mandatory failure blocks acceptance. If safe exceptions are explicitly supported, record their exact author, scope, expiry and rationale. Use [delivery verification](hosting.md) for projects with deployment obligations.
