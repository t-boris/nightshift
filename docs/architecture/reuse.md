# Reuse before generation and after delivery

[Architecture](../design.md) · [Order discovery](orders.md) · [Quality](quality.md) · [Hosting](hosting.md)

NightShift searches for reusable work before estimating an order and again when a plan changes. After completed tasks, an existing agent in the Reuse Analyst role looks for additions and improvements automatically. Extraction, generalization, qualification and library maintenance use the factory's own budget.

## One catalog, different kinds of assets

| Asset | Example | Evidence needed for reuse |
| --- | --- | --- |
| Code or UI component | Identity integration, input validation, product card | Supported interfaces, tests, dependencies and allowed use |
| Application template | Storefront, administration app | Clean build, supported configurations and upgrade path |
| Infrastructure module | Container, deployment recipe, monitoring setup | Tested targets, permissions, recovery and teardown |
| Verification asset | Browser journey, performance fixture, regression test | Synthetic inputs, repeatability and defined assertions |
| Knowledge or agent instruction | Migration strategy, diagnosis, implementation guide | Scope, source rights, positive and negative examples, review date |
| Workflow pattern | Earlier contract validation | Evidence submitted to [workflow governance](improvement.md) before adoption |

Each catalog version carries a stable asset ID, version, digest, publisher, provenance, eligibility scope, license and obligations, compatible environments, configuration schema, dependencies, supported integration modes, validation evidence, maintenance owner and lifecycle status. Preserve predecessor and replacement links. Deprecation stops new selection without silently changing existing releases.

## Find and decide

Filter by project eligibility and rights **before** retrieval or presentation to an agent. Search permitted entries by requested behavior, stack, dependencies, environment and deployment constraints. Combine structured matching with text search and optional similarity ranking. A name match alone is insufficient.

Compare total cost to integrate, adapt, test, maintain, host and eventually transfer each candidate against a new implementation. Run a small compatibility test if uncertainty matters and the work is authorized. Return an explicit decision with version, expected benefit, limitations and rejection reasons. Search can return no suitable component.

| Mode | Use when | Delivery obligations |
| --- | --- | --- |
| Copy and adapt source | The project needs a durable fork or substantial customization | Record source digest and local changes. Include notices, tests and an update comparison procedure. |
| Pin a package | Several projects need a stable interface and maintained fixes | Lock version and integrity. Provide a transferable dependency source or authorized package archive, plus upgrade tests. |
| Consume a shared service | Running a common function is worth the data, availability and operations obligations | Isolate tenants, version the API, define export and provide a tested standalone deployment or agreed portable replacement. |

A project can combine modes. A service that cannot meet independence or data requirements is ineligible for that contract. Do not count historical development tokens as usage on the new order.

## Automatic extraction

```mermaid
flowchart TD
    Done["Completed task"] --> Rights{"Allowed scope?"}
    Rights -->|Restricted| Local["Keep project-local or exclude"]
    Rights -->|Eligible| Match["Find similar assets"]
    Match --> Change["Propose a new asset or version"]
    Change --> Clean["Extract generic behavior and synthetic fixtures"]
    Clean --> Verify{"Independent qualification passed?"}
    Verify -->|Yes| Publish["Publish automatically in allowed scope"]
    Verify -->|No| Hold["Quarantine with reasons"]
    Publish --> Track["Record adoption and later defects"]
```

1. Consume a completed-task event once per artifact digest, eligibility scope and extraction version. Prioritize repeated needs and expensive failures. A local extraction queue can run when qualified capacity is idle.
2. Check sharing rights for the source, generated code, dependencies, documentation and fixtures. Use an allowlist of permitted inputs. Unknown rights, client-specific rules or sensitive content keep work private or excluded. Redaction alone cannot grant permission to share.
3. Compare with existing versions. Prefer extending a compatible asset over duplicating it. Isolate configuration and remove tenant details, credentials, identifiers and customer examples. Build fresh synthetic fixtures.
4. Run independent checks for secret and data leakage, dependency obligations, interface compatibility, clean build, behavior and transferability. Verify a proposed update against its supported consumers' contracts without disclosing their code.
5. Publish qualifying assets automatically to their permitted scope. Failed or ambiguous candidates remain unavailable with diagnostics. A later correction repeats validation. No manual approval is required on the normal passing path.

## Worked example and recall

The shop needs Google sign-in. The catalog has `identity-package@2.3.1`. Its generic sign-in flow and error handling fit. Customer-specific account linking, callback configuration and purchase history remain in the shop project. Count only the calls needed for discovery under the agreement, configuration, adaptation, review and verification.

The release manifest links the exact package version to the deployed release. Later, a defect in cancellation handling affects that version. Query reverse dependencies across packages, copied source descendants and service clients. Flag uncertain matches for inspection. Block affected versions for new integrations, prepare a tested correction and create project-specific upgrade proposals. Each goes through that project's spend authority, regression tests and release policy.

If a shared service needs urgent repair, use its own release and incident policy. Identify affected clients, verify compatibility and confirm recovery per target. A registry update alone cannot change a deployed customer product.

## Measure net benefit

Track search hits, actual adoption, rejection reasons, integration effort, failure and incident rates, uses by independent projects and time to patch affected releases. Estimate avoided work against comparable builds. Deduct extraction, maintenance, adaptation, hosting and incident costs. Report uncertainty and separate realized costs from hypothetical savings. Retire assets whose support burden exceeds their value.
