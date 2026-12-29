# X-Ray, prototypes and UI verification

[Architecture](../design.md) · [Project history](orders.md) · [QA](quality.md) · [Libraries](reuse.md)

Explore starts with a question about the product. To answer “Where do we enforce the store boundary?”, a developer needs a path from behavior to evidence, including evidence that is missing.

On [first connection](orders.md#connect-an-existing-project), show the developer the time and cost of different analysis depths. Carry the selected revisions, dates and actual coverage into each view. If a check first appears in the oldest revision examined, label it “Present at the start of the selected period.” Offer to estimate an earlier search before identifying when it was introduced.

## Build a map from evidence

Connected computers analyze the exact permitted versions of code, documents, API contracts and build and deployment inputs. Keep repository, revision, locator, observation method and confidence with each claim. A developer can inspect the original function, type, call, endpoint or passage. The reverse direction leads to requirements, changes and tests.

| View | Evidence that supports it |
| --- | --- |
| Folder structure | The actual file and directory tree for a revision |
| Logical architecture | Definitions, entry points, calls, imports, contracts, runtime bindings and explicit build or deployment relationships |
| Behavior | A traceable chain from a user action through calls and checks to data or effects |
| Component history | Linked requirements, decisions, revisions, fixes, tests, environment changes and attributed expense |

Use directory names and proximity only to navigate the folder view. They cannot prove a component, service boundary or call. A symbol named StoreGuard alone cannot prove it runs before a report query. A dynamic dependency without a resolvable target stays unresolved. Mark contradictory evidence and stale analysis. Refresh affected edges after changes.

A useful answer can say “The screen hides other stores, and this endpoint loads a report. We have no evidence of an authorization check on this path.” That result warrants investigation and a direct API test. It does not justify inventing an implementation or asserting that an unseen control is absent.

## Read code and documents together

Explore supports searching source, specifications, Markdown, PDF, books and diagrams, following references and comparing versions. A local assistant answers with reproducible locations, flags inconsistent or outdated statements and can save a finding as research for a specification. A portfolio query searches only permitted sources. Distinguish where an idea was encountered from whether it may be imported.

Maintain component history even for private, internal solutions. One feature can change several components and one component can serve many features. Linking a cost to multiple components does not multiply the project total. Attribute it explicitly for additive reports. Show gaps in retrospective history and the start of reliable telemetry. [Sharing a selected solution](reuse.md) requires its own authorization.

## Three artifacts in Design

| Artifact | Purpose | Version evidence |
| --- | --- | --- |
| Prototype Studio | Try an interactive flow based on research, sketches or a client's examples before implementation | Source decisions, alternatives and selected path |
| Feature Preview | Show the proposed change for a specific feature. Generate locally or attach an existing version. | Revision presented, comments, approver and agreed fidelity |
| UI Studio | Exercise real application code against controlled dependencies and fixtures | Code and build identity, role, test data, viewport and environment |

A template can hold a feature in draft until a required Preview exists. Deciding whether to present it to a client is separate. A published preview may remain available while a local build needs a connected computer.

## Compare the same state

For the report, select the existing screen, approved Preview P3 and the implemented candidate. Fix viewport, language, data, clock, role, theme and simulated dependencies as applicable. Test loading, empty results, failure, a store selection and denied access. A reviewer points to an element, comments, requests a revision and compares the next version against the same case.

Specify the acceptance standard per feature or element. One area may require only the agreed navigation. Another may require the same hierarchy, exact content and visual tolerance. Record the actual tolerance and the comparison method before judging a candidate. A local agent can derive checks from the approved states. Store expected and actual behavior, screenshots, differences and human decisions alongside the criterion. A changed Preview keeps prior acceptance history and reopens only the affected checks.
