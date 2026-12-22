![NightShift Software Factory](docs/nightshift.svg)

# NightShift Software Factory

*You sleep. We ship.*

NightShift is an open-source design for a software factory we plan to operate for customers. We manage the agents, machines and delivery process. Customers agree on the outcome and budget, decide where they want to participate and receive a working product they can take with them.

**Status** · Design stage. This repository contains the [architecture](docs/design.md), a [worked example](docs/example.md) and a [validation plan](docs/architecture/validation.md). There is no installable release yet.

## Why it could cost less

Before asking a model to generate code, the factory looks for a tested component. It can run ordinary tools, use a local model or assign a difficult task to an existing coding agent. The customer can inspect every billed attempt at the model author's published API rates. We track our own computing costs separately.

The claim to test is whether a customer gets an equivalent, verified result for less than developing it directly with a subscription. [How we would measure that](docs/architecture/economics.md) · [How a bill is calculated](docs/architecture/pricing.md)

## What counts as shipped?

A bike shop asks for a mobile site with opening hours and a button to call the shop. An agent writes the page. The tests pass. The owner approves the preview. Then the public address still shows the old page.

In NightShift, that order stays open. The factory has to check the approved release at the shop’s own address and show which requirements passed. The owner should also be able to rebuild the site outside NightShift.

[Follow the bike shop example](docs/example.md) · [Explore the design](docs/design.md)

## Who makes each decision?

| Who | Responsibility |
| --- | --- |
| Customer | Agree on outcomes, spending limits, participation and release policy. Review specific releases when required. |
| AI planner | Adapt a workflow template to the order and propose revisions when checks fail. |
| Engine | Enforce permissions, spending limits, isolation and required checks on every attempt. |
| Workers | Build and test a candidate using reusable components, tools or coding agents. |
| Operator | Resolve exceptions. Record each intervention so a successful release can be distinguished from a hands-off run. |

## First milestone

The first test is deliberately small. Deliver one static site, change a single detail, and recover from a failed update. Compare the cost of the two orders and verify that the exported site works on a clean host.

Later milestones test reuse across projects, adaptive model selection, [improvements to the workflow itself](docs/architecture/improvement.md) and portability across hosting providers.

## License

[MIT](LICENSE)
