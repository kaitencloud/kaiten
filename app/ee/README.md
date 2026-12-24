# The Cloud edition of the console

`app/ee` is what the Kaiten Cloud console adds to the Community one. It is
source-available under `app/ee/LICENSE`, and a Community source export leaves
it out. The console is built as the Cloud edition with
`KAITEN_CONSOLE_EDITION=cloud`; how the two editions are built and checked is in
[console edition inputs](../docs/01-architecture/console-editions.md).

## Layout

```txt
app/ee/
├── edition.ts       # what the edition puts in the places the shared screens leave
├── locales/         # the Cloud's own text (en, fr), under `Cloud.*`
├── routes/          # Cloud-only routes, merged into the shared route tree
└── features/
    ├── demo-activation/  # asking for a demo organization, from Settings
    └── stripe-app/  # connecting Stripe through Kaiten's Stripe App
```

The code follows the rules of `app/src` ([AI_CONTEXT](../docs/AI_CONTEXT.md)):
a route is a thin assembler of one feature, a feature imports the shared layers
(`@/components`, `@/domains`, `@/functionals`, `@/hooks`, `@/lib`, the generated
client) and never a shared feature, and its own files relatively. The shared
code never imports `app/ee`: it renders the places of `@/lib/edition`, which
`edition.ts` fills. `pnpm run check:architecture` reads `app/src` only, so
those rules are kept here by review.

User-visible text goes through i18n like the rest of the console. Text only the
Cloud shows lives here, in `locales/en.ts` and `fr.ts`, under the `Cloud` root
(`Cloud.StripeApp.*`), so that a Community build ships none of it; the console
merges it into the shared text when i18n starts (`@edition-locales`, see
[an edition's own text](../docs/01-architecture/console-editions.md#an-editions-own-text)).
A Cloud screen also reads the shared text (`Pages.Integrations.Connectors.Stripe.Mode.*`).
`check:i18n-parity` keeps the two languages in step and refuses a root the
shared locales use; `check:i18n-keys` checks the keys `ee/` uses against both
texts, and those of `src/` against the shared text only.

## Demo organization (`features/demo-activation`)

`settings.OrganizationCards` (`DemoActivationCard`) adds a card to Settings, at the
end of the organization's own. It lets any signed-in person ask for their
customer's demo organization, of which there is one, and says where it stands:
nothing yet, being created (read again every five seconds), or there, with its
name, how to open it and a link to the tour of the demo data. The console has no
address for an organization, so the card sends to the organization switcher. It
renders nothing in an organization that is a demo itself, where the shared
`features/demo-sandbox` card is, nor where the API does not offer it.

`GET` and `POST /demo/activation` are Cloud routes
(`api/ee/internal/saas/modules/demo/demoactivation`, on with
`demo.activation_enabled`), called through the shared client with local types.
Their problem codes, `DemoActivation.*`, are in `app/error-codes.saas-api.json`;
the card says any failure in its own words. The demo data loads at the first
opening of that organization: see `seed_on_open` in the shared feature.

## Stripe App (`features/stripe-app`)

Kaiten Cloud connects Stripe through Kaiten's Stripe App, where the person picks
the account and allows Kaiten's access at Stripe, with no key to create. The
change request is CR-003 of the billing specification; the API side is
`api/ee/internal/stripeapp`.

| Place or route | What it does |
| --- | --- |
| `stripeConnector.Connect` (`StripeAppConnect`) | Above the key on the Stripe connector's page: a card that connects through the app, in a test or a live account where the deployment offers both (`capabilities.providers[].oauth`). Recommended where Stripe is not connected; offered, with a secondary button, to replace a key that connects it. Nothing once the app connects Stripe, while it is lost, where no mode is offered, or for a session that may not write the settings. |
| `stripeConnector.Reconnect` (`StripeAppReconnect`) | In the notice of a lost connection: connects again in the mode the lost connection reached. A refusal is a toast, since the button sits in a notice. |
| `stripeConnector.oauthWording` | What the Stripe page says of a connection made through OAuth, which on Kaiten Cloud is the app's: the description of the connection, the key's placeholder, the toast once a key replaces it, the disconnect dialog and the notice once it is lost, in `Cloud.StripeApp.Connection.*`. The Community edition shows the page's own neutral words. |
| `/integrations/connectors/stripe/callback` | Where Stripe sends the person back. Stripe sends a `code` only once the app is installed in the account chosen. With a `code` and a `state`, it exchanges them once, then opens the connector's page with a toast, which also asks to delete the key the app replaced. A `code` alone (an install started from the Stripe App Marketplace, or a tab whose state is gone) is not sent, since the state binds it to the person and the organization: the page says the app is installed and not connected, and offers Connect again (`StripeAppConnectAgain`), a new authorization in a mode the person picks where both are offered. Where Stripe already stands connected through the app (the billing capabilities the connector's page reads: connected, `connectionKind` `OAUTH`), the page says so instead and links to the connector (`StripeAppConnected`): a new authorization would only re-authorize a working connection. A lost connection, or a key, still gets Connect again. `error=access_denied` is a decline, anything else says nothing came back; neither sends anything. A refused exchange stays on the page in the API's words: Retry, with the same code, only for `ProviderUnavailable`; Connect again for the codes only a new code mends (`StateInvalid`, `CodeRejected`, `StorageUnavailable`, `CredentialsUnverified`, the licence check unread, `ActivationFailed`), for any other server failure, Kaiten's own 500 included (once Stripe took the code it spends the state all the same), and for an answer that never came, unless Stripe stands connected through the app, which the page then says, with the link to the connector; the refusals once Stripe issued the code (`AccountChanged`, `AccountInUse`, `CredentialsRejected`, and the licence, the limit or the mode checked again as the exchange starts: `NotEntitled`, `EntitlementLimitReached`, `OAuthNotOffered`) say the app stays installed (`utils/stripe-app-failure.ts`). |

The two operations, `POST /connectors/{connectorName}/oauth/authorization` and
`.../oauth/exchange`, are Cloud routes that the public OpenAPI does not describe:
`stripe-app.api.ts` calls them through the shared client, with local types. A
state is good for one exchange, so the callback sends it once, not when React
runs the effect again. The link to Stripe is followed only when it is an https
address.

Their problem codes are listed below, not in `app/error-codes.json`: the Go
generator reads Core, and Core answers none of them. Where the exchange reuses
a Core rule, the check of the credential Stripe issued, Core refuses with no
code and the exchange answers under its own. The tests stand in for the two
calls (`vi.mock('../stripe-app.api')`) rather than answer them through Mock
Service Worker, whose check knows only the listed codes. `pnpm run dev:mock` does
not answer them either; `?stripe=appOffered`, `appConnected`,
`keyConnectedAppOffered` and `appLost` open the connector's page in each standing
of the app.

### Problem codes

The source of truth is `api/ee/internal/stripeapp`: the refusals of
`connect.go` and `routes.go`, and those of Core's activation (`ActivateConnector.*`)
that `underOperation` answers under each operation's own prefix, pinned by
`connect_test.go` and `routes_test.go`.

| Operation | Codes |
| --- | --- |
| `CreateConnectorAuthorization` | `InvalidPayload` 400, `InvalidConnectorName` 400, `OAuthNotOffered` 422; from the activation's check: `NotRegistered` 404, `NotEntitled` 403, `EntitlementLimitReached` 409, `EntitlementVerificationUnavailable` 503, `VaultNotConfigured` 422, and Core's `Entitlement.VerificationUnavailable` 503 when the active-connector limit could not be read |
| `ExchangeConnectorAuthorization` | Before the code is used: `InvalidPayload` 400, `InvalidConnectorName` 400, `OAuthNotOffered` 422, the activation's check again (as above), `StateInvalid` 422, `ProviderUnavailable` 503 (`Retry-After` 30 s), and `StorageUnavailable` 503 when the refresh lock or what the connection replaces could not be had. Once Stripe answered: `CodeRejected` 422, `AccountChanged` 409, `AccountInUse` 409, `CredentialsRejected` 422, `CredentialsUnverified` 503, `StorageUnavailable` 503 again, for a write, and the activation's refusals, which can come again (those of the check, and `ActivationFailed` 500) |

The exchange takes the token store's refresh lock, then reads the settings
and the token set it replaces, before it sends the code to Stripe: a refusal
before the code is used spends neither the state nor the code.
`ProviderUnavailable` is answered only then, so the console's Retry sends the
same exchange again for it. `StorageUnavailable` is answered before the code
is used (the lock or the reads) and after it (a write), so the console offers
Connect again for it, which is always safe. Once Stripe accepted the code it
is spent, and so is the state, whatever the answer; an exchange refused after
it wrote the tokens and the settings puts back what was there. Connecting
again, for a new code, is then the way on: Stripe answers a new authorization
of an account that already installed the app with a new code.
`CredentialsUnverified` is Stripe unreachable once it accepted the code, so it
carries no `Retry-After`.

The redirect URI the callback answers is one of the app manifest's
`allowed_redirect_uris` (`api/ee/stripe-app/stripe-app.json`), and the API's
`KAITEN_EE_STRIPE_APP_REDIRECT_URI`. Stripe refuses `localhost`, so the whole
flow runs only on a deployment the manifest lists.

## Tests

`features/stripe-app/utils/stripe-app-utils.test.ts` (the modes offered, what the
app offers, what the redirect brought back, what a failed exchange offers),
`components/stripe-app-connect.test.tsx` (the card and the reconnect action),
`components/stripe-app-callback.test.tsx` (one exchange under `StrictMode`, the
toasts, a decline, nothing back, the refusals, a retry only where the same code
can work, and Connect again: after a code with no state, a refusal only a new
code mends or a failure of Kaiten's own, in either mode, refused, and not for a
session that may not write; an organization already connected through the app
told so, with the link to the connector, and a lost one or a key still offered
Connect again) and `edition.test.ts` (the words `oauthWording` gives, in English
and French, as the page always said them).
Run them from `app/` with
`KAITEN_CONSOLE_EDITION=cloud pnpm exec vp test run --project=unit ee/`.
