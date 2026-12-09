# Kaiten's Stripe App

The app Stripe users install to connect their account to Kaiten Cloud (CR-003,
kaitencloud/brain#130). It has no Dashboard interface and runs no code: it
declares how Kaiten reaches an account (`stripe_api_access_type: oauth`),
what Kaiten may do there, and where Stripe sends the user back. Everything
that runs is in Kaiten: the token store in `api/ee/internal/stripeapp`, and,
next, the authorization and exchange routes and the console's "Connect
Stripe".

| File | What it is |
| --- | --- |
| `stripe-app.json` | The manifest. `internal/stripeapp/manifest_test.go` holds its permissions to the calls the Stripe adapter makes. |
| `icon.png` | 300 × 300 PNG, made from `app/public/images/logo-icon-color.svg`. A stand-in until design gives one. |

## Permissions

The connector's restricted key has seven rows (Customers, Invoices, Coupons,
Payment methods, Checkout Sessions and Customer portal in write, Events in
read). The manifest asks for the same, plus `setup_intent_read`: Stripe's
permission reference gives the SetupIntent read to `checkout_session_read`,
not to the write the app asks for, and the adapter reads a setup session's
SetupIntent.

Changing a permission is a new app version, a new review, and a new consent
from every installed account.

## Before the first upload

These are settled by uploading for external testing (CR-003 §14), with the
Stripe CLI logged into the account that publishes the app (CR-003 §17,
point 1):

- **`id` is permanent.** `sh.kaiten.billing-connector` is a proposal.
- **The redirect URIs** list one console callback per environment that
  uses the app. Only production's is here. The non-production consoles
  connect through the test-mode link, so their callbacks are added too.
- **`ui_extension`.** Stripe's publishing guide writes an app with no
  interface as `"ui_extension": []`, and its manifest reference types the
  member as an object. The object form is used; the upload says which is
  right.
- **Whether a write permission implies its read.** Stripe's reference does
  not say. Check 1 of CR-003 §14 runs every call the adapter makes on an
  access token; a refused read adds its `_read` permission here.
- **`customer_portal_write`** is described as the portal's settings. Check 1
  also tells whether it covers creating a portal session.
- **What `stripe apps upload` needs besides the manifest** (a `package.json`,
  for instance) for an app without an interface.
