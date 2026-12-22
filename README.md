![NightShift Software Factory](docs/nightshift.svg)

# NightShift Software Factory

*You sleep. We ship.*

NightShift is an open-source project for teams that want to run their own software factory. The goal is to take a request from a customer, agree on what success looks like, and deliver a working product that the customer can take with them.

**Status** · Design stage. This repository contains the design and a worked example. There is no installable release yet.

## What counts as shipped?

A bike shop asks for a mobile site with opening hours and a button to call the shop. An agent writes the page. The tests pass. The owner approves the preview. Then the public address still shows the old page.

In NightShift, that order stays open. The factory has to check the approved release at the shop’s own address and show which requirements passed. The owner should also be able to rebuild the site outside NightShift.

[Follow the bike shop example](docs/example.md) · [Explore the design](docs/design.md)

## Who makes each decision?

| Who | Responsibility |
| --- | --- |
| Customer | Agree on the outcome and spending limit. Review the preview and authorize a specific release. |
| AI planner | Propose a sequence of tasks and revise it when a check fails. |
| Server | Enforce permissions, spending limits, isolation and required checks on every attempt. |
| Workers | Build and test a candidate using reusable components, tools or coding agents. |
| Operator | Resolve exceptions. Record each intervention so a successful release can be distinguished from a hands-off run. |

## First milestone

The first test is deliberately small. Deliver one static site, change a single detail, and recover from a failed update. Compare the cost of the two orders and verify that the exported site works on a clean host.

A studio should be able to run this workflow on its own infrastructure, with its own providers and release policies.

## License

[MIT](LICENSE)
