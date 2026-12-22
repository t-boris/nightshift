# Independent verification and release authority

[Architecture](../design.md) · [Workflow](workflows.md) · [Hosting](hosting.md) · [Acceptance scenario](../example.md)

A passing build answers a narrow question. For delivery, the factory must also demonstrate the agreed behavior on the approved artifact, at the intended destination, with a viable handoff. Each order carries a required evidence matrix derived from its scope, product type, risk, environment and project policy.

## Select the checks

| Layer | Typical evidence | When to add depth |
| --- | --- | --- |
| Source and build | Clean build, review, static checks, dependency and secret checks | New dependency, permission change or build system modification |
| Component and integration | Unit tests, interface contracts, migrations and regression fixtures | Persistent data, shared APIs, identity or payment behavior |
| Staging | Immutable artifact identity, browser or device journeys, visual and accessibility checks | Customer-visible design, platform-specific behavior or multiple languages |
| Acceptance | Requirement ID mapped to reproducible evidence and any requested human judgment | Subjective design decisions and explicit customer approvals |
| Operations | Target readiness, backup evidence, recovery rehearsal and independent export | First deployment, provider change, stateful upgrade or service dependency |
| Live | External identity and behavior checks, health and error observations | Every release, using safe checks appropriate to the actual destination |

A static hours edit can check the agreed text, phone link, mobile layout, unchanged content, build, deployment and export. A login change additionally needs identity isolation, cancellation, existing account continuity, session handling, data recovery and a safe live test account. Mark any inapplicable check with a policy reason. Record missing evidence as unknown.

The verification role receives an independent workspace and the agreed requirements. Protect fixtures and policy from modification by the implementation step. A reviewer can suggest an additional test. Changing the expected outcome requires a traceable requirement decision. Keep failed attempts and reruns, including intermittent test failures.

## What the release decision binds

Create a candidate manifest with the source revision, dependency lock, component versions, build artifact digest, configuration and secret-version references, migration plan, target, required evidence and recovery reference. Store actual secrets elsewhere. A check records the candidate digest, requirement revision, verifier, result, tool version, environment, time, expiry and evidence reference.

The release decision binds that manifest, target and environment, policy version, actor or automatic rule, evidence snapshot and validity window. A changed bundle, materially changed configuration, migration, target or scope invalidates the previous decision. Refresh affected checks and re-evaluate authority. A mutable tag alone cannot identify an approved release.

### Example policy for a web project

| Change | Required decision after checks pass |
| --- | --- |
| First public release | Owner previews and approves the exact candidate |
| Approved text correction without a change to business terms | Engine may approve within the project's automatic rule |
| Account-linking behavior or data migration | Technical operator verifies recovery and customer approves behavior |
| Emergency restoration of a previously verified version | Follow the preauthorized recovery policy and record the incident |

This is one possible policy. Configure each project separately. Resolve multiple matches by satisfying all applicable requirements. An explicit denial blocks execution. An unknown classification or missing rule pauses for a decision. Automatic release still produces a recorded authorization.

## Gate sequence

1. Resolve the actual change against the deployed baseline, including dependency, configuration, infrastructure and data changes. Derive risk from the diff and declared behavior. Escalate contradictory information.
2. Check required evidence, independent verifier identities, unresolved findings, test validity and recovery readiness. A customer can decide on a design preference. Technical failures still require a remedy or a policy-authorized documented exception.
3. Present the preview with requirement evidence, changed behavior, outstanding limitations and expected service impact. Collect only the decisions required by policy.
4. Immediately before activation compare the current target baseline, candidate digest, policy and decision validity again. Serialize competing releases. Promote the verified artifact without silently rebuilding it.
5. Verify release identity and customer-visible acceptance at the real address. A response indicating success can still contain the previous version. Check both identity and behavior.
6. Record live observations, delivery report and clean-host export result. A failed export keeps delivery incomplete even if production is healthy. Choose recovery according to actual service risk.

A failed live check enters the [hosting recovery procedure](hosting.md). A restored old release is a successful recovery and a failed delivery attempt. Attach later defects and reopenings to the original release and route. A change to a workflow template cannot waive this project's checks.
