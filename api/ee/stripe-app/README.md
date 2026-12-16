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
| `package.json`, `package-lock.json` | No dependencies. `stripe apps upload` refuses to package an app without a lockfile (`pnpm-lock.yaml`, `yarn.lock` or `package-lock.json`). |
| `.gitignore` | Ignores `.build/`, which the CLI writes at each upload. |

## Uploading

Run this from this directory, with the Stripe CLI and its `apps` plugin
logged into the account that publishes the app (CR-003 §17, point 1):

```bash
stripe apps upload --live
```

- **`--live`.** Without it the upload goes to the account's test mode, a
  sandbox. An app uploaded there installs only in other sandboxes, and
  Stripe's docs start publication from a live upload, which records the
  app's developer account.
- **The manifest is rewritten.** The CLI writes `stripe-app.json` in its
  own form: it adds `$schema`, and writes an empty `ui_extension` as `{}`.
- **The version.** A new upload takes a new `version`, set in the manifest
  or with `--app-version`.

## Permissions

The connector's restricted key has seven rows (Customers, Invoices, Coupons,
Payment methods, Checkout Sessions and Customer portal in write, Events in
read). The manifest asks for the same, plus `setup_intent_read`: Stripe's
permission reference gives the SetupIntent read to `checkout_session_read`,
not to the write the app asks for, and the adapter reads a setup session's
SetupIntent.

Changing a permission is a new app version, a new review, and a new consent
from every installed account.

## Redirect URIs

`allowed_redirect_uris` holds the console callback of every Kaiten Cloud
deployment. Each deployment sets its own in
`KAITEN_EE_STRIPE_APP_REDIRECT_URI`. Stripe matches that URI exactly, and
both install links share one list.

| Console | Deployment |
| --- | --- |
| `app.kaiten.sh` | production |
| `demo.kaiten.sh` | production, demo |
| `kaiten-by.kaiten.sh` | production, Kaiten by Kaiten |
| `npd.kaiten.cloud` | non-production |
| `npd-kaiten-by.kaiten.cloud` | non-production, Kaiten by Kaiten |

- **Startup check.** The list is also `allowedRedirectURIs` in
  `internal/stripeapp/config.go`. A deployment whose redirect URI is not in
  it fails startup, so a wrong value never reaches Stripe.
  `TestManifestRedirectURIsAreTheConfigOnes` keeps the two lists equal.
- **No local callback.** Stripe refuses `localhost` and placeholder URLs in
  an uploaded manifest, so the flow is tried on `npd.kaiten.cloud`.
- **Changes after publication.** Adding a deployment then means a new app
  version and a new review. A deployment that never configures the app
  leaves its entry unused, which costs nothing.

## Open until the external test

Version 0.1.0 was uploaded on 2026-12-16 from Kaiten's live account. That
upload registered the id `sh.kaiten.billing-connector`, and gave the app an
OAuth client in each of live mode, test mode and sandboxes.

App ids are global across Stripe. Editing the manifest's `id` changes
nothing now: `stripe apps update-public-id` does, at most five times, and
an id once used stays reserved.

Check 1 of CR-003 §14 settles the rest:

- **Whether a write permission implies its read.** Stripe's reference does
  not say. Check 1 runs every call the adapter makes on an access token;
  a refused read adds its `_read` permission here.
- **`customer_portal_write`** is described as the portal's settings. Check 1
  also tells whether it covers creating a portal session.
