# One shop, two orders and a failed update

[Project overview](../README.md) · [Design](design.md)

This is a fictional acceptance scenario. It describes what a future implementation should demonstrate.

## Order 1 · Publish the shop’s first site

> “Customers keep calling to ask when we’re open. Can we put our hours online and make it easy to call for repairs?”

The owner approves a one-page site for North Loop Cycles. The shop takes bookings by phone. The site needs no form or customer accounts.

| The owner expects | How to verify it |
| --- | --- |
| The name and hours are easy to find on a phone. | Open the page at a narrow width. Check the shop name and the agreed hours, including Saturday from 9 am to 2 pm. |
| The call button reaches the shop. | Check that its telephone link contains the number the owner approved. |
| The public site matches the preview. | After approval, check the release identifier and repeat the content checks at the target address. |
| The owner can move the site. | Rebuild the export on a clean host with the factory disconnected. Repeat the same checks. |

Save the verified release as **r1**. Record the attempts, cost, elapsed time and operator interventions.

## Order 2 · Extend Saturday hours

> “We’re staying open until 4 pm on Saturdays. Everything else stays the same.”

Start from **r1**. Change Saturday’s closing time and check the other days, the phone link and the layout for regressions. Ask the owner to approve the new candidate.

### Recovery test

In a test environment, simulate a deployment that leaves the old hours visible. The live check must catch the mismatch. Restore and verify **r1**, record the failed attempt and keep the second order open. A successful rollback restores service. The customer still needs the new hours.

After correcting the problem, repeat the checks and approval for the corrected candidate. Verify the new hours at the target address before marking the order delivered.

## What to measure

Compare the total cost of the two orders, including failed attempts. Record whether the change was cheaper than the first build, whether the export worked independently and which steps needed a person. Report simulated runs separately from real deliveries.
