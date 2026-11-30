# Feedback

Structured outcome reports only; reviewed before affecting any summary; never auto-merged into objective seed records.

This seed is a single-day (2026-11-30) controlled guest-checkout reachability benchmark of 20 US retailers. If a later run differs, or if using this registry saved time or steps, submit a structured report. Do not send free-text notes in place of the required fields. Free-text discussion is not mixed into the objective seed records.

## How to submit

Open a structured issue using the Outcome report form:

https://github.com/GoodOutcomes/checkout-outcome-index/issues/new?template=outcome-report.yml

The form is also in `.github/ISSUE_TEMPLATE/outcome-report.yml`.

## Required fields (proof of task)

- Store domain (for example, `quince.com`)
- UTC run timestamp
- Observed outcome score, using the frozen rubric: `0`, `2`, `3`, or `4`
- `guest_checkout_supported`: `full`, `partial`, or `none`
- `environment_class`: `residential_egress`, `cloud_and_residential_egress`, or `unrecorded`
- Steps and path taken, under the non-bypass rule below

Optional:

- Time or steps saved by consulting this registry first

## Frozen score rubric

- `0`: Blocked before cart (hard block, silent product-page hang, or server error preventing add-to-cart).
- `2`: Cart reached, checkout blocked by a forced sign-in/account wall or minimum-order gate before shipping/payment.
- `3`: Checkout started, guest path present, but blocked or abandoned on shipping/contact form before payment fields render.
- `4`: Payment fields rendered in guest checkout (without signing in first) with subtotal/shipping/tax/total visible, stopped before card entry. Score 4 does not require that an order can be submitted without creating an account.

## verified_site_paths policy

May record only standard, publicly offered site UI paths and normal user actions (e.g., navigating to /checkout, dismissing an optional promo modal, correcting ZIP autofill). Must never describe bypasses of bot checks, login walls, rate limits, paywalls, or fraud controls.

Reports that describe bypasses will be rejected and will not be reviewed as outcome data.

## Review rule

Every report is reviewed before it can affect any summary. Nothing is auto-merged into the objective seed records. A report may be declined if required fields are missing, if the path violates the policy above, or if it cannot be tied to a real run.
