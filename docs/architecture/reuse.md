# Sharing solutions across projects

[Architecture](../design.md) · [Packages](#one-result-several-contributors) · [X-Ray](exploration.md) · [Validation](validation.md)

A developer can contribute a rule, a prompt or the reasoning behind a design even when someone else implements it. The valuable part may be the unusual case discovered after a year of repairs. Retain that history inside every project, including private components that will never be published.

## Connect libraries

When the developer adds a second project, offer Sharing. On first enablement create a personal library as a separate project. Allow the developer to attach existing Shared Repositories with independent read, contribute and publish permissions. A working project can search a personal GitHub library, its team's catalog and an authorized collection from another team simultaneously.

A **library** is a collection with its own audience. A **solution** is an identifiable piece of knowledge or behavior. A **version** records a particular contribution and its evidence. A **package** groups compatible parts, possibly from multiple libraries. Offering a computer to someone grants no right to move their work into any library.

| Possible contribution | What makes it useful |
| --- | --- |
| Requirements, research, design record, architecture or API contract | Scope, alternatives, assumptions and known exceptions |
| Compliance rule, prompt, instructions, agent configuration or Supervisor | Intended task, minimum permissions, positive and negative examples, supported enforcement level |
| Workflow or QA scenario | Inputs, expected results, fixtures, applicable environments and recovery behavior |
| Function, screen, component, service or group of features | Interfaces, dependencies, tests, version history, operational experience and known defects |
| Deployment, monitoring or recovery material | Environment assumptions, required grants, verification, limitations and handoff procedure |

## One result, several contributors

For a store reporting service, one author publishes the permission model, another the Node.js implementation and a third the acceptance scenarios and deployment guide. A team can reuse the rules alone, rules and tests, or the deployable set if each part permits that use.

| Part | Release | Requires | What the team needs to check |
| --- | --- | --- | --- |
| Permission model | access@2 | None | Author, scope, allowed adaptations and decisions |
| Report API | report@4 | access@2, an identity contract and a store data source | Runtime, API version, open defects and dependencies |
| Acceptance suite | checks@3 | access@2 and fixtures | Tested roles, limitations and reproduction procedure |
| Service bundle | retail@5 | report@4, checks@3 and an operations guide | Included versions, compatible alternatives, missing parts and combined terms |

An example manifest would identify each part by stable origin, version and content digest. Track contributors, publisher authority, rights, compatible versions, prerequisites, validation evidence, distribution scope, support contact and predecessor links. Record who directed relevant agent work separately from the supplier of the machine. Do not infer ownership from commit counts, tokens or equipment.

Proposed assembly rules follow.

- Resolve nested packages to the concrete parts requested. Detect cycles, incompatible constraints, inaccessible required parts and missing rights before importing a package.
- Distinguish included dependencies, links to an accessible version, contracts to satisfy and components to replace in the target. Identify who supplies each one. A team importing just the specification can omit the runtime.
- Keep references to the same origin and version in two libraries under one identity. Check access to each part and avoid duplicate imports. An independently evolving fork has its own lineage. Equal names provide no basis for merging.
- Present the final selection with included, optional, externally supplied and unavailable parts. Confirm compatibility and disclosure permissions again when the selection changes.

## Suggest, review and publish

```mermaid
flowchart TB
    Change["Change or Make Shared"] --> Policy{"Sharing allowed?"}
    Policy -->|No| Keep["Keep private"]
    Policy -->|Yes| Draft["Local agent prepares candidate"]
    Draft --> Review["Choose parts, library and audience"]
    Review --> Checks{"Cleared and approved?"}
    Checks -->|Missing| Hold["Hold with reasons"]
    Checks -->|Confirmed| Release["Publish a specific version"]
    Release --> Track["Track permitted use and corrections"]
```

1. With Sharing enabled, a scheduled **local** agent reviews permitted changes, repeated solutions and improvements to known versions. Record its usage separately. Distinguish architecture, writing and engineering work, including work produced through agents directed by contributors. Resource supply alone establishes no publication rights.
2. A person can also invoke **Make Shared** from a feature, X-Ray component, document, file or directory, or describe the desired material to an agent. Compare existing versions before proposing a new identity. File selection is a starting point for review.
3. Show exactly what will leave, what stays private, who will see it, dependency and contributor obligations, retained history, metadata and intended use. A candidate remains private until the project, author and relevant rights allow publication. The discovery job cannot publish by itself.
4. Rebuild examples with synthetic data. Check source permissions, restricted inferences, client names, credentials, transcripts, hidden attachments, diagnostics, tests and dependencies. Removing identifiers cannot create rights to export. Verify the package in a clean environment appropriate to its type.
5. Publish the selected, approved version with origin, immutable identity, checks, license or usage conditions, compatibility, audience and maintenance contact. A change to audience or contents needs renewed evaluation. Record a failed or incomplete review without exposing it to other projects.

## One-way sharing for Exclusive projects

An **Exclusive** project can import materials from any connected library it has permission to use. It cannot export project material to any library or other project. This direction applies to personal, team and third-party libraries alike. Write access to the source library gives no exception. Contributors can still save decisions, patches and tests in the project's own repositories.

| Activity | What the project can receive | What stays inside the project |
| --- | --- | --- |
| Find a solution | Authorized catalog entries, versions, terms and examples | Private search text, source snippets, similarity results and AI findings |
| Reuse a component | Code, documentation, prompts, Compliance rules, workflows and tests under their applicable terms | Project changes, adapted prompts, derived rules, integration tests and the record of use |
| Maintain a dependency | Advisories, fixes and newer versions | Defect reports, reproductions, patches, adoption status and test results |

Compare private requirements with permitted library entries inside the project. For example, a local app can retrieve an authorized catalog and match entries against the project's requirements locally. Keep the mapping from an imported version to its consumers inside the project. If an integration requires disclosing private project information to use a component, explain the conflict before connecting it.

Apply the same rule to **Make Shared**, scheduled analysis, nested packages, marketplace listings and automatic feedback. A local agent can identify a useful pattern for internal use. It cannot publish the pattern, even as a rewritten summary or a synthetic example derived from the project. Recheck the current project mode before any pending publication leaves the project.

### Switching an existing project to Exclusive

The switch takes effect for new publications. **Every version already published remains available to existing and new eligible users** under its original access rules and terms. The library serves the published version from its own history. A user who downloads it gains no access to the project's current files, private history or later changes.

| State when Exclusive takes effect | Result |
| --- | --- |
| Published version | Keep the same version, contents, audience and terms. Existing references and pinned dependencies continue to resolve. |
| Draft, approved candidate or queued release | Keep it private. Prior approval alone cannot authorize delivery after the switch. |
| Delivery started but confirmation is missing | Check the library's publication record. Preserve a release already published before the switch. Do not retry an unconfirmed publication while Exclusive is active. |

For example, a library already offers `access@2` when Retail becomes Exclusive. A new team can still use that release and an existing service can rebuild against it. Retail's queued `access@3` stays private. Later fixes, measurements and implementation notes from Retail cannot update the public record for `access@2`. Retail can still import authorized updates from other sources.

## Before implementing anything new

Look in the project and permitted libraries during feature preparation and when the plan changes. Check eligibility before retrieving content or sending it to an agent. Compare required behavior, stack, versions, dependencies, operational restrictions, defect history, available evidence, adaptation effort, licensing, support and remaining gaps. Show reasons for rejected candidates, including when nothing fits, without revealing restricted entries.

Consider using the service as supplied, adapting part of it or implementing the behavior anew. Forecast input, output, integration, verification, time and cost for each route. Record which version contributed and what the target changed. Keep the original development cost separate from the receiving project's adaptation, integration and validation costs.

| Relationship chosen by the consumer | Subsequent behavior |
| --- | --- |
| Copy | Develop independently. Retain origin and local changes so a later advisory can be investigated. |
| Reference | Track the source and present changes, risks and new versions. The consumer decides what to adopt. |
| Managed Dependency | Monitor compatibility and prepare an update within policy. Normal review, spending and release checks still apply. |

These relationships are independent of delivery form. A source copy, pinned package or hosted service has different build, data, availability, migration and exit needs. A service may require a versioned API, operational owner and a replacement plan.

## A transfer that preserves the difficult part

A Node.js report once assigned late sales to the wrong trading day after a store changed time zones. The Python team needs the corrected day-boundary rule and regression cases. It can select the specification, decisions, contracts and synthetic fixtures without selecting the implementation. Verify the new stack, measure coverage anew and compare actual effort with the forecast. Success on Node.js is historical evidence about that version.

On a newly discovered defect, locate affected versions, known copies, forks, service clients and nested packages within the permitted scope. Label uncertain matches. Offer the source author a correction and regression case only where outgoing sharing is permitted. Each consumer evaluates applicability to its installed version. Prevent automatic selection of a known-bad version under policy, preserve past use and propose a tested upgrade.

In an [Exclusive project](#one-way-sharing-for-exclusive-projects), the Python team can receive a later advisory about the trading-day rule, compare it with its private adaptation and run regression tests. If the team discovers another time-zone bug, it keeps the finding, fix and new test inside the project. The library receives no project feedback.
