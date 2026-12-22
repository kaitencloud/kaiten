# Kaiten's Stripe App

The app Stripe users install to connect their account to Kaiten Cloud (CR-003,
kaitencloud/brain#130). It has no Dashboard interface and runs no code: it
declares how Kaiten reaches an account (`stripe_api_access_type: oauth`),
what Kaiten may do there, and where Stripe sends the user back. Everything
that runs is in Kaiten:

- `api/ee/internal/stripeapp`: the two tenant routes
  (`POST /api/connectors/{connectorName}/oauth/authorization` and
  `.../oauth/exchange`, `routes.go`), the authorization and the exchange
  (`connect.go`), and the token store that refreshes the access token
  (`tokens.go`, `store.go`).
- `app/ee/features/stripe-app`: the console's connect card, the reconnect
  action of a lost connection, and the callback where Stripe sends the user
  back (`app/ee/README.md`).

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

## Install links

Each mode has an install link, `KAITEN_EE_STRIPE_APP_INSTALL_URL_LIVE` and
`KAITEN_EE_STRIPE_APP_INSTALL_URL_TEST`, to which the authorization adds
`redirect_uri` and `state`.

- **Until publication**, every deployment, `app.kaiten.sh` included, runs on
  the links of the app's **External test** tab.
- **Once published**, the links are the public ones of the app's
  **Settings** tab (`https://marketplace.stripe.com/oauth/v2/authorize?client_id=…`).
  Stripe does not take the External test link for a published app, and the
  public link opens to nobody but its reviewers before publication. The
  switch is a change of `KAITEN_EE_STRIPE_APP_INSTALL_URL_*` on each
  deployment, with no new app version (see [Publishing](#publishing)).

## External test (done 2026-12-22)

Version 0.1.0 was uploaded on 2026-12-16 from Kaiten's live account. That
upload registered the id `sh.kaiten.billing-connector`, and gave the app an
OAuth client in each of live mode, test mode and sandboxes.

App ids are global across Stripe. Editing the manifest's `id` changes
nothing now: `stripe apps update-public-id` does, at most five times, and
an id once used stays reserved.

The external test, on `npd.kaiten.cloud`, established:

- **The access token is a restricted key** (`rk_test_…`, `rk_live_…`), and
  every call the adapter makes works on it with the manifest's permissions
  as they are: no `_read` permission to add, and `customer_portal_write`
  covers the portal session.
- **Connecting again works.** Authorizing an account that already installed
  the app answers a new code. The console's Connect again relies on it.
- **Lifetimes.** Stripe's code lives five minutes; Kaiten's state, ten. A code
  exchanged after five minutes is refused (`CodeRejected`), though its state
  still holds.
- **The state first.** The callback's exchange checks the state before it
  calls Stripe: a code with a state Kaiten does not hold never reaches
  Stripe (`StateInvalid`).
- **A decline** sends the user back with `error=access_denied` and no code.

Still open: checks 3 to 6 and 8 of CR-003 §14 (revocation and uninstall,
the previous access token after a refresh, a rotated refresh token, two
organizations on one account, the account id across modes).

## Publishing

Stripe's guide is docs.stripe.com/stripe-apps/publish-app, and its rules for
new versions docs.stripe.com/stripe-apps/versions-and-releases. For this app:

1. **Upload the version to publish** from the live account
   (`stripe apps upload --live`, see [Uploading](#uploading)), with
   `distribution_type: public`, which the manifest already has, and select
   that version on the Dashboard's **Apps** page.
2. **Write the listing** on that page. The name is the manifest's
   (`Kaiten`: a listing's name may not say "Stripe" or "app"), the icon the
   manifest's. The testing instructions walk through Connect with Stripe,
   Connect again and a lost connection, with the credentials of a test
   account (never a live one, and no second factor). The install link the
   listing gives is the public one of the **Settings** tab, never the
   External test one.
3. **Submit it for review.** Stripe answers by e-mail within about four
   business days, with an approval or comments to address and submit again.
4. **Publish.** Once approved, **Review and publish** on the **Apps** page,
   then **Publish**. Any later change to the app or the listing is a new
   submission and a new review.
5. **Switch the install links**, npd first: set
   `KAITEN_EE_STRIPE_APP_INSTALL_URL_*` to the Settings links on
   `npd.kaiten.cloud`, connect, reconnect and decline there, then do the same
   on the production deployments.

## After publication

- **Versions are fixed forward.** A published build is neither edited nor
  rolled back. A fix is a new `version` in the manifest, uploaded, built
  ("Create new build" on the app's page) and reviewed; once approved, every
  installed account moves to it. A version uploaded after the active one is
  the only one that can be built.
- **A permission change needs every account's consent again.** A build with
  other permissions asks each installed account to re-authorize the app, and
  Stripe answers a call that needs a permission not yet granted with an
  invalid request error. So the Kaiten code that works with both the old and
  the new set ships first, then the build; the code for the old set goes
  once the accounts have re-authorized. `manifest_test.go` holds the
  permissions to the adapter's calls.
- **A redirect URI is a new version too**, and `allowedRedirectURIs` in
  `internal/stripeapp/config.go` changes with it (see
  [Redirect URIs](#redirect-uris)).
- **Removal needs notice.** Taking the app or a version off the Marketplace
  goes through Stripe (App Marketplace Agreement, "Removals"), and the
  installed accounts are told beforehand: once the app is gone, Stripe
  refuses its refreshes, and their connections are lost.
- **Rotating a publishing key.** Each mode's restricted key, with only
  "Connect OAuth: write", is the file `KAITEN_EE_STRIPE_APP_KEY_LIVE_FILE` or
  `KAITEN_EE_STRIPE_APP_KEY_TEST_FILE` names, read at each exchange and
  refresh: create the new key in the publishing account, replace the secret
  the file is mounted from, check an exchange or a refresh on that
  deployment once the mount shows it, then roll the old key in Stripe. No
  restart is needed. A key of the other mode in a file (`rk_test_` where
  live is expected, or the reverse) is refused at startup and at each use as
  a configuration error: the connections stay as they are, and none is
  marked lost.
- **A pod stopped during a refresh.** Once a refresh is sent, Stripe
  rotates the pair whatever happens to the caller, so the token store
  finishes on contexts of its own, under the refresh lock: the call to
  Stripe, the save of the pair and a loss it records are each bounded by
  `KAITEN_BILLING_PROVIDER_TIMEOUT` (30 s by default). That covers a request
  that leaves, not a pod killed at the end of its grace period
  (`terminationGracePeriodSeconds`, 30 s in the chart), which the
  listeners' drain, up to 30 s, already takes from. A pod killed between
  Stripe's answer and the save loses the only refresh token that works: the
  next refresh is refused, the connection is lost, and the organization
  connects again. Keep the provider timeout well under the grace period, or
  raise the grace period with the timeout.
- **A failed re-authorization keeps the new pair.** An exchange that fails
  once it wrote puts back what was there, in its transaction, under the
  refresh lock. Over a connection still ACTIVE on the same account and
  mode, it keeps the pair Stripe just issued, since Stripe retires the old
  one, and writes it if it failed before it did (Stripe unreachable for the
  credential check, the database failing): the connection keeps working.
  After a commit that fails, nothing is put back, since the commit may have
  reached PostgreSQL; the connection then reads as connected, or as not
  connected and mended by connecting again.
- **An exchange finishes once its code is sent.** From the call to Stripe
  on, the exchange no longer stops with its request: its transaction runs
  on a context of its own, bounded at 5 minutes, so that a statement is not
  cut short, which would end the database session and release the locks
  the put-back is under. A pod killed in that window (the grace period
  again) rolls the transaction back without putting back what it wrote in
  Vault: the organization may read as not connected (its settings
  replaced, no record), or, over a connection ACTIVE on the same account
  and mode, keeps working if the new pair was written and is lost at its
  next refresh if not. Connecting again mends either.
- **Closing an organization** deletes its connector settings and the app's
  tokens from Vault, once the deletion is committed. The admin CLI's
  `organization delete` says which secrets it could not reach.
