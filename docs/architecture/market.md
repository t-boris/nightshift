# Shared Library sales (deferred)

[Architecture](../design.md) · [Sharing rules](reuse.md) · [Full cost](economics.md) · [Open decisions](../decisions.md)

**Deferred scope.** [Sharing and reusable packages](reuse.md#one-result-several-contributors) work independently of sales. This chapter preserves the decisions for a later marketplace. The same [publication rules](reuse.md#suggest-review-and-publish) apply to free and paid materials.

## Four ways to sell

The author chooses which offers to publish and sets the terms of each one. Buyers can compare the available options for the same material. The examples below use a fictional store reporting library and illustrative USD prices.

| Offer | What the buyer gets | Example | Total paid over 12 months (USD) |
| --- | --- | --- | ---: |
| One-time purchase of a version | The named release and its listed contents. A later release is a separate choice. | Buy `report@4` for USD 249 once. | 249 |
| One-time purchase with an update period | The named release plus eligible updates during a stated period. The purchase creates no recurring charge. | Pay USD 329 once for `report@4` and 12 months of updates. | 329 |
| Component subscription | Recurring access to one named component and the releases covered by its terms. | Subscribe to the Report API for USD 25 per month. | 300 |
| Whole-library subscription | Recurring access to the entire named library. Show how the terms cover future additions. | Subscribe to Store Reporting for USD 60 per month, including its rules, API, tests and guides. | 720 |

For the second offer, suppose updates are included through 31 December. An eligible release on 31 December is covered. A release on 1 January of the following year falls outside that purchase. Show the exact end time and time zone. Eligibility for an update and the consuming project's decision to [install it](reuse.md#before-implementing-anything-new) are separate.

## What the author sets and the buyer sees

Identify the author, included materials, release or library, price, currency and any billing interval. Specify who is buying, permitted uses, update window, support, required dependencies and any additional charges. For a subscription, show renewal and cancellation terms and the [platform rule for continued use](#when-a-subscription-ends). An author cannot limit retained versions to projects that existed on the expiry date.

Before purchase, show the amount due now, any recurring charge and the total over the buyer's chosen comparison period. State which rights the buyer already has through a library or another offer. Keep a record of the accepted offer version, its terms, the materials covered and the amount paid. The buyer should be able to reconstruct a purchase after the author edits a listing.

For example, a buyer with an active Store Reporting subscription can see that the Report API is already included. If the buyer already obtained `report@4`, explain that continued use of this version requires no additional purchase. Show any extra benefits of another offer before charging for it.

## When a subscription ends

**The buyer keeps the right to use every version received during the subscription in any existing or future project.** This applies to both component and whole-library subscriptions. It covers downloaded code, documentation, prompts, Compliance rules, workflows, tests and other delivered materials. The buyer can keep building and deploying those versions without renewal.

| Item at the end of the paid period | What happens next |
| --- | --- |
| A version already received | The buyer may keep using it indefinitely, including in a project started later. Keep its version, origin and acquisition record. |
| A subsequent release | The expired subscription provides no updates. Check for another active entitlement before offering renewal or a separate purchase. |
| A cloud service supplied through the subscription | Hosted access ends with the paid period. Show which features depend on that service. A downloaded client remains usable, but calls to the subscription-only endpoint require active coverage. |

For a mixed package, show the outcome for each part before purchase and at expiry. Record which versions the buyer actually received, including the release ID, date and applicable offer. Keep use in the buyer's projects separate from permission to redistribute or resell the materials. A buyer can download a previously received version again while the author maintains that component in the library. Once the author stops maintaining it there, repeat downloads are no longer guaranteed. Buyers can continue using their own copies. NightShift makes no commitment to a permanent download archive.

For [packages with multiple contributors](reuse.md#one-result-several-contributors), show separately priced dependencies and avoid charging twice for a version the buyer already has.

## Evidence for a buyer

Show purpose, limitations, implementations, version age, adoption, verified deployments, defect history by severity, unresolved problems, test outcomes, coverage, response times and maintenance history. Define the observation window, sample size and version for every figure. A long-lived component can have more resolved issues than an untested alternative. Surface active risks and the conditions in which they occur.

Distinguish platform measurements, derived estimates and author statements. Publish only evidence authorized for that audience. A private source may support a permitted aggregate while its raw logs, costs or customer identity remain hidden. Mark unsupported claims as unverified. The mechanism for independently verifiable private evidence remains open.

When a source project [switches to Exclusive](reuse.md#switching-an-existing-project-to-exclusive), previously published versions remain available under the same terms. For example, new eligible users can still obtain a bundle that depends on `access@2`. Keep its previously published evidence intact. Exclude subsequent private usage, costs, outcomes and findings from listings, testimonials and published aggregates.

## What is the solution worth here?

Compare the same required outcomes, maintenance horizon, currency and target stack. The following USD amounts are fictional.

| Perspective | Inputs | Amount |
| --- | --- | ---: |
| Author investment | Original development, extensions, repairs and service history | 4,200 |
| Buyer reproduction | Estimated cost to produce and verify the equivalent result locally | 1,300 |
| Offer | One-time purchase of the selected version | 249 |
| Additional buyer work | Adaptation, integration and testing | 170 |
| Acquisition total | 249 + 170, assuming no additional support charge in this window | 419 |
| Expected difference | 1,300 − 419 | 881 |

If additional support, updates, infrastructure or replacement costs arise, include them on the applicable side. A difference of USD 881 is a forecast relative to a path the buyer may never take. Record realized costs for the chosen path separately. A seller's USD 4,200 investment describes history and sets no automatic price floor.

Count the accepted offer once in [project expenses](economics.md#configure-the-project-calculation). A payment for a library belongs to acquisition costs. Keep it separate from subscriptions used to run AI models. Platform rules for redistribution, withdrawals, payments, disputes and sharing income among contributors remain [open](../decisions.md#business-and-library-decisions).
