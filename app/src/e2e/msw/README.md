# Browser mock adapter

`handlers.ts` rehydrates models and assembles handlers in their first-match
order, with explicit sibling fallbacks last. `browser.ts` starts MSW.

`installMswMocks` seeds a slot before navigation; it does not update a mounted
page. For in-page API changes such as capability recovery before Retry, use
`updateMswMocks` (or `updateBillingAppMocks`). It replaces the selected serialized
slot and uses the existing handler rebuild/reset path, retaining other stored
slots without reloading the page or touching the console query cache. A page
without a running mock API fails explicitly. `src/__tests__/e2e-msw-update.test.ts`
checks the controller and wire response; feature-specific route-guard tests
exercise Retry itself.

Each object owns a
`*-handlers.ts` set; stateful business logic remains in
`e2e/app/_support/model/<area>-app-model.ts`. A REST handler starts from the
operation's handler generated from the OpenAPI contract (`@/api-client/msw.gen`),
so its path, params and body are typed; GraphQL and the notification stream,
which the contract does not describe, are written by hand.

Billing is served by eight files: `billing-handlers.ts` (the capabilities, and
the assembly of the invoice handlers; the prices and the preview of a license
version are the license handlers'), `billing-invoice-handlers.ts` (the invoices,
their lines' usage reports, the exports and the handoff queue, which read the
filters, the cursor and the paging of the request as the API does),
`billing-subscription-handlers.ts` (the subscription of an instance and the
subscribe, which takes the add-ons it starts with, its upcoming invoice, its
invoices, the billing defaults of the organization, and the prices of a license
version for the slot that does not own the licenses), `billing-addon-handlers.ts`
(the catalogue of add-ons, and the add-ons an instance holds), `billing-voucher-handlers.ts`
(the vouchers, and what an instance redeemed of them),
`billing-publishable-key-handlers.ts` (the publishable keys: listed by their last four
characters, issued once, edited and revoked),
`billing-provider-handlers.ts` (what the payment provider adds: the health of billing and
the pass that mirrors the provider, a customer as the provider holds it, the payment method
it saves, replaces and removes through the pages it hosts, and its portal) and
`billing-problems.ts`, which renders a refusal of the model as
`application/problem+json`, with the code, the detail, the trace id and
`Retry-After` the API would send. The state behind them is `BillingInvoices`, in
`e2e/app/_support/model/billing-invoices.ts`, and `BillingSubscriptions`, in
`billing-subscriptions.ts`, which issues the activation invoice of a subscribe into the
first. The payment provider's side is `BillingProviders` (`billing-providers.ts`): the customers
as Stripe holds them with their payment methods, the hosted pages a customer is sent to and how
they ended there, the health of billing (counted from the invoices and the subscriptions unless a
spec sets it) and the pass that mirrors the provider. It refuses with the codes and in the order
the API does, and what the provider does to an invoice is `BillingInvoices`'s own: a push goes
into a queue whose job runs when the invoice is read a second time (a spec leaves one queued for
good with `stalledPushes`, or has it fail again with `pushFailures`), a read back applies what the
provider says (`providerTruth`: a payment, a void, a finalization), and a void goes through the
provider first, refusing an invoice it reports paid with `paid_at_provider`. A move of a
subscription to a provider checks the world as the API does (`ProviderRules`: the provider is
connected, it can charge, the customer has an address or a payment method, the currency). The catalogue of add-ons is `AddonCatalogue` (`billing-addon-catalogue.ts`: the
families and their versions, what a version grants and is sold for, which license
families it fits, and the freeze of a version an instance with a live subscription holds,
which it learns from the instances), and what an instance holds is `InstanceAddons`
(`billing-instance-addons.ts`: the attachments, their quantities and the refusals of the
API, `BoundaryPending` included). The upcoming invoice of an
instance with no preview seeded is composed from the attachments it has had, the removed ones
included (`billing-addon-lines.ts`): the fee in advance of those it holds, for the period that
starts, and the fee in arrears, in full, of the one the period saw come and go, each over the
window it was held. A metered price of an add-on produces a line when a world writes one,
since a mock has no usage to rate. The invoice preview of a license
version names add-ons, instances and vouchers, which are the billing's and the instances':
`handlers.ts` gives the model of the licenses the world of the slots it serves beside it
(`license-preview-world.ts`: the add-ons and the vouchers of the billing, the instances
known to billing and to the instances, and the journal of their usage, `measure`), and dates
the preview by the clock of the page, which those slots use. A preview made where the
organization has none of them refuses what names one: `AddonNotFound`, `InstanceNotFound`,
`VoucherNotFound`, and `VoucherInvalid` for a voucher that is not an active promo code;
`composeLicenseInvoicePreview` rates an instance over the period of its live subscription
(`OutsideRetention` when it began before the usage that is kept), prices in the fee and the
metered prices of the add-ons listed, raises the limit a sample is rated against by what they
grant, and applies the discount of a voucher as a redemption would, consuming nothing. The vouchers are `BillingVouchers`
(`billing-vouchers.ts`, with the rules of the API in `billing-voucher-rules.ts`: what a
draft must satisfy, the checks of a redemption in the order the API makes them and the
codes it gives, and the quirks the console works around -- no voucher is ever set EXPIRED,
an update of an ACTIVE voucher writes the rules and the description it is given and
ignores a changed grant). A PRICE redemption discounts the invoices an instance receives,
which `billing-discounts.ts` composes as the composer of the API does, for the invoice a
subscribe issues and for the upcoming invoice. An attachment, or a boost, changes what the
instance is entitled to, which is the instances' slot: the handlers tell it through
`EntitlementEffects` (`syncEffectiveValues`), so that the usage of the instance reads the
effective value the API composes (`InstanceAppModel.applyAddonContributions`, over `composeEffectiveNumber`: an OVERRIDE add-on replaces the value of the license (among several, the one worth the most value times quantity, whatever the order they were attached in), a MAX keeps the larger, an add-on of 0 is ignored, its overage percent included, an ADD adds, then a boost SETs, adds, or multiplies the sum, the additions before the multiples whatever the order of the redemptions), and says why: the usage carries the `provenance` of the limit, the effective overage percent and the `source`, which a usage the world seeds serves as the API does, a `number` that is null included (`zServedEntitlementUsage` checks a seed against what the API sends, which its OpenAPI document does not declare). The usage history of an
entitlement of an instance, with its exports, is
the instances': `instance-handlers.ts` serves it from `InstanceUsageHistory`
(`instance-usage-history.ts`), within what the organization keeps, with the codes of
the API. An entitlement that counts per resource (`limitScope` `RESOURCE`) keeps its counters
in `InstanceEntitlementResources` (`e2e/app/_support/model/instance-entitlement-resources.ts`),
which the instances' model owns: a report names its resource, the entitlement's own value is
the highest counter in the window and its `resources` block is counted from them, and the list,
the delete (idempotent, no journal row) and the ceiling answer as the API does, with its codes
(`instance-handlers.ts`: `handleReportEntitlementResourceUsageMetric` and its siblings), so that
nothing the console shows of a resource is written by hand; `instance-resources-mocks.test.ts`
reads that off the wire. Which entitlements count per resource is what the instances' world is
seeded with (`perResource`: in `dev:mock`, the ones its catalogue marks `RESOURCE`, so
`sources-per-competitor`), because the slot keeps its own copy of the catalogue, the grants and the
usage rows, as the `ai` slot keeps its own copy of the grants: an entitlement made on the
entitlements pages in the same session has no usage row on an instance, whatever its scope, and
counts nothing there. `src/__tests__/billing-subscription-mocks.test.ts`,
`usage-history-mocks.test.ts`, `billing-refusal-mocks.test.ts`,
`billing-addon-mocks.test.ts` and `billing-voucher-mocks.test.ts` read their answers off
the wire.

The publishable keys are `BillingPublishableKeys` (`billing-publishable-keys.ts`): the
label and the origins are checked in the order and with the codes of the API (an origin is
`https://host[:port]`, or `http://localhost[:port]`, with no path), a revoked key cannot
change, a revocation is final and answers the same again, and the key itself is in the
answer to its creation and nowhere else, so that the state a page persists never holds one.
`src/__tests__/billing-publishable-key-mocks.test.ts` reads these answers off the wire.

The anonymous checkouts are `BillingCheckoutSessions` (`billing-checkout-sessions.ts`, served by `billing-checkout-session-handlers.ts`): newest first, a cursor per page, the filters the API applies (`status` repeated, the e-mail in any case, the reference exactly), a checkout left open past its expiry read as abandoned from the clock of the page, and 404 `GetCheckoutSessionAdmin.NotFound` for an unknown or a deleted one. The model only reads, because a checkout is started, confirmed and completed on the public surface, which the console does not use. `buildCheckoutSession` (`e2e/app/_support/fixtures`) builds one as the vendor reads it.

AI credits are the `ai` slot (`AiAppModel`, served by `ai-handlers.ts`): the model catalogue, the
conversion rules of a licence version, the inference feed and the open reservations of an instance's
pool, the refund of a charge, and the two GraphQL documents: `AiRateCard` (the rules with the
versions, their grants, their number in the family and the version the family serves, paged by
versions) and `AiAddonGrants` (what add-on versions can grant on a licence's family). Writes change
the model and persist it, and the mock prices a call with the console's own engine
(`@/domains/ai-credits/pricing`). The feed answers as the API does: a committed row carries the
`pricing` snapshot, the licence, `reportSeq`, both vendor costs, its warnings and its refunds; the
filters `authorized`, `modelSlug`, `model` and `requestType` are applied; a release that closed no
reservation is listed only with `status=RELEASED` or `transactionId`. Rows `014` and `015` of Acme
Production are older rows without a snapshot, `004` was priced before its rule was edited, `017` is
refunded in part. `refundAiInference` refuses with the API's codes (`ai-usage-ledger.ts`) and, when
the page serves the instances, lowers the pool's counter. `AiAddonGrants` is refused whole to a
token without `read:addons` (`GRAPHQL_DOCUMENT_SCOPES`), and with `Billing.Disabled` when the model
is seeded with `billingDisabled`. The model keeps its own copy of
the licences and the grants: a grant added on the licence pages is not seen by `AiRateCard` in the
same session. The capability and the platform flag are two other slots (`aiCapability`,
`flagEvaluations`), both off unless a spec installs them; `createAiWorldModels` and
`installAiWorldMocks` (`e2e/app/ai/ai.scenarios.ts`, `e2e/app/_support/mocks/install-ai-app-mocks.ts`)
install the whole world. With the `ai` slot installed, `openrouter-handlers.ts` answers
`https://openrouter.ai/api/v1/models`, which the model import reads from the browser, with a
synthetic catalogue: no page of the mock API reaches the real site. In `dev:mock` AI is on, and
`?ai=off` in the address of a tab starts it off; `?catalogue=large` starts it with fifty-five models
over ten vendors and four Enterprise versions (the two added versions exist in the AI area only),
and `?addonGrants=billing-off` with the add-on grants refused as where billing is off. `src/__tests__/ai-mocks.test.ts` reads these
answers off the wire.

The Plan & usage page is the `plan` slot (`PlanAppModel`, served by `plan-handlers.ts`): saas-api's
`POST /plan/session` on the console's API, written by hand since `openapi.yaml` does not describe it,
and, at the address the build names as its platform (`PLATFORM_API_URL`, which `dev:mock` and the
app suite set to `https://kaiten-cloud.test/api`), the routes of Kaiten Cloud's public surface the
SDK reads in customer-session mode: the portal, the invoices and the checkout for the session that
was minted, and the catalogue for the build's publishable key and no other. They are the generated
handlers of the contract, bound to that address, so the SDK's requests to the console's own `/api`
stay undeclared. A checkout refuses as the API does, with its codes, and its subscribe changes the
portal and the invoices. `createMockHandlers` takes the platform's address and key as an argument,
for the tests that run in Node. `src/__tests__/plan-mocks.test.ts` reads these answers off the wire.

The Beta features page is the `betaFeatures` slot (`BetaFeaturesAppModel`, served by
`beta-features-handlers.ts`): the platform flags of its betas, each with its `stage` (and the
`betaVariant` of a string flag, and a `title` and `description` when the spec gives them) in its
metadata, or reported in error with an OpenFeature `errorCode`, answered in the same bulk OFREP evaluation as the
`flagEvaluations` slot, which its handler stands in for when it is installed; and saas-api's
`PUT /api/beta-features/{flagSlug}`, written by hand since `openapi.yaml` does not describe it. The
toggle checks `write:beta_features` from the token, then refuses with saas-api's codes, and a toggle
it accepts changes what the next evaluation answers. `dev:mock` installs it with no beta open.

The Features of the catalogue are the `featureCatalog` slot (`FeatureCatalogAppModel`, over
`FeatureCatalogStore`, served by `feature-catalog-handlers.ts`): the sixteen operations of
`api/internal/modules/features`, the nine of the links among them, answered with the statuses, the codes and the order of checks of
their handlers. A body and a query are held to the generated Zod schemas, and a refusal is worded and
located as the API's validation does it: `422 UNPROCESSABLE` with one `errors` entry per member at
fault (`body.tags[0]`, `query.limit`), and `ChangeFeatureStage.InvalidNote` when the note is at fault.
What the schema cannot say is refused after it, with the code of the operation and no `errors`: a
NUL character in a name or a description (`CreateFeature.InvalidFeature`,
`UpdateFeature.InvalidFeature`) or in a note, which is also refused when it is blank as Go reads a
space. A PUT replaces the Feature, refuses another slug and another stage, and writes nothing when it
changes nothing. A creation writes a STAGE entry from none and, with a target, a TARGET entry; a
change of stage writes one STAGE entry, with a note and a copy of the Release; a change of target one
TARGET entry; a Release named as carrying a Feature, withdrawn or deleted while named one CARRIED
entry, with a copy of the Release. `deletable` is read from the history: no entry ever moved the Feature to a stage other
than PLANNED. The list is newest first by creation, then by id, with `stage` any of and `tag` all of,
and pages of fifty rows unless asked, two hundred at most (a limit outside 1 to 200 is a 422), by
cursor. Each `tag` of the filter has the form of a tag (at most 50 characters, 20 values as sent), as
a Feature's tags do. A cursor of the list is a creation instant and an id, both set, and any other
is a 400 `ListFeatures.InvalidCursor`, the history's among them. The history of a Feature is newest
first in the order it was recorded, never by date, and its cursor names the last entry of the page
by its id: it is looked up in the history of the Feature listed, and another Feature's, or the
list's, is a 400 `ListFeatureHistory.InvalidCursor`, after the 404 of a Feature that is not there. A
Release that is deleted (`deleteRelease`) stays in the entries that named it, with its slug and its
version and no id. The Releases are the organization's: with a `releaseManagement` slot on the page,
`handlers.ts` links the two, so that a Release created or deleted there is one a change of stage
may name, or can no longer, and the model's own list serves a page without it. That slot lists them as
`GET /releases` does, the newest first, by creation date and then by id, whatever order its seed has.
A deletion there also ends what names the Release (below). The slot of the Releases refuses, as the API does, to delete one
a zone runs or ran (409 `DeleteRelease.InUseConflict`), and then nothing changes. The deployment
zones are that slot's too: the model of the Features keeps none of its own. The model takes its
Features with their history, its Releases, its user and its clock from its seed, holds the seed to
the contract and to its own history, and a spec arms a refusal
for a race with `setNextProblem` or `setNextError`. A token that says it lacks `read:features` or
`write:features` is refused with the 403 `Auth.MissingScope` the API answers, after the schema has
refused what it refuses (a body or a query that is invalid is a 422 whoever sends it) and before
a 404, a 409 or a refused cursor; a token that says nothing of its scopes, or none, is served.
Screens must not rely on what the mocks do not reproduce: the milliseconds of an instant, the shape
of an id, the title of a problem document, the tenancy and the membership checks (a former member's
403 `CurrentUser.NotInOrganization` is armed), the events, the lengths of a text counted in
characters rather than in UTF-16 units, and the order of the zones a warning names, which the mocks
sort by name in the locale of the page (`localeCompare`) and the API with the collation of its
database. `dev:mock` serves twelve Features of the world
(`dev-world/feature-catalog.ts`), whose STAGE entries name the Releases of its release train, one of
them deleted since. `src/__tests__/feature-catalog-*.test.ts` read these answers off the model and
the wire, `feature-catalog-integration.test.ts` against what the API's integration tests state
(`api/tests/integrations/features`).

The links of a Feature to feature flags and to entitlements are part of that slot
(`FeatureCatalogLinkStore`, `FeatureCatalogLinkOperations`). A link is made, has its role changed or
is ended in one fact: the link, the entry of the Feature's history (`FLAG_LINK`, `ENTITLEMENT_LINK`,
with `role` and `fromRole` always there and null when absent) and the instant, one tick of the clock
after the last write, and the Feature's own row is left as it is. The same link again, and the same
role, write nothing. A flag serves one Feature at a time: one another Feature has is refused with the
409 `LinkFeatureToFlag.FlagLinkedElsewhere`, naming it; a combined entitlement is refused with the 422
`LinkFeatureToEntitlement.EntitlementIsCombined`, and an AI credit one with the 403 `AIUsage.Disabled`
while AI usage is off (the model's own `aiDisabled`, or the `aiCapability` slot of the page when it
has one). A live link names its flag or entitlement as it is now (its slug, name and type), an ended
one as it was when the link ended, with no type, and no id once the object is deleted. The lists are
arrays, the live links first and then, with `includeEnded`, the ended ones, each newest first; the
list of Features takes `flag`, `entitlement` and `release` (live links only, an unknown slug is an
empty page).
A move to ARCHIVED warns with `ARCHIVED_WITH_GRANTED_INSTANCES` and its `instanceCount` when the
Feature has a live link to an entitlement that Instances are granted: which Instances is something a
scenario says (`grantedInstances`, `setGrantedInstances`), each counted once. The flags and the
entitlements a link may name are the organization's: with a `featureFlags` or an `entitlements` slot on
the page, `handlers.ts` links them (`linkFlags`, `linkEntitlements`) and passes each its `onDeleted`,
so that a flag or an entitlement deleted there ends its links with a `DELETED` entry at one instant
(`flagDeleted`, `entitlementDeleted`), all its ids going null, as the API does; the model's own `flags`
and `entitlements` serve a page without them.

The Releases named as carrying a Feature are part of the same slot (`FeatureCatalogReleaseOperations`).
An entry follows the Release's id, never its slug. Naming a pair already recorded writes nothing, a
withdrawal ends the entry, which is kept with the slug and the version, and the pair may be named again
as a new entry. The list is an array in the order of the links. A Release that is deleted
(`releaseDeleted`, which `handlers.ts` calls through the `onDeleted` of the Releases' slot) ends the
live entries that name it with a `DELETED` entry at one instant, and every entry that named it loses
its id. Neither the Feature's row nor the Release is changed by naming it. A live entry keeps the
Feature in the list narrowed by `release`, and keeps a move to GA from warning with
`GA_WITHOUT_CARRIER`. A move to ARCHIVED warns with `ARCHIVED_WITH_CARRYING_ZONES`, after the
warning about the Instances, when zones currently run a Release so named (`linkZones`, over the
slot of the Releases, whose `releaseId` of a zone is its current Release): `zoneCount` always, and
`zones`, by name then id, only for a token that does not say it lacks `read:deployment_zones`. A
page with no slot of the Releases has no zone.

A flag's, an entitlement's or the Releases' slot answers
the list of Features narrowed by one of its objects with an empty page when there is no slot of
Features, and the slot of the
Features answers the pickers of flags and entitlements with an empty page when there is none of them
(`asFallback`); the network of the unit tests and of the stories answers the reads of the links with
nothing linked, no Release named, and the lists of the flags, of the entitlements and of the
Releases with none (`feature-link-fallbacks.ts`).
Not reproduced: the events of a link (`FEATURE_LINKED_FLAGS_CHANGED`,
`FEATURE_LINKED_ENTITLEMENTS_CHANGED`) and of a Release named, withdrawn or deleted
(`FEATURE_CARRIED_CHANGED`), and which Instances are granted an entitlement by their licenses,
add-ons and exceptions, which the scenario states.

Stripe's connector is served by `connector-handlers.ts` over the operations of Attio's, told apart
by the name in the path (`ConnectorAppModel`: the key is write-only and redacted, a save
activates the connector after the checks the API makes in its order, the Vault, the plan, the
schema, the credentials and the account, and a deactivation is refused while a subscription or an
unsettled invoice routes to Stripe). Words in a key a spec or a person types make the mocks answer as
Stripe would (`rejected`, `offline`, `elsewhere`). Stripe is billing's provider and the
connectors' connector, so `handlers.ts` ties the two slots together when a page serves both:
connecting it in one is seen by the other, and the billing e-mail of a customer typed on its page
is the one a move to Stripe finds. `src/__tests__/billing-provider-mocks.test.ts` reads these
answers off the wire.

The page of access is the `access` slot (`AccessAppModel`, served by `access-handlers.ts`): who the
session is, the users and the roles, disabling a user and enabling them again, and the creation, the
change and the deletion of a role. It answers by the rules of `api/internal/modules/users`: what the
caller holds is read from the store, never from the token, and a refusal carries the code the API gives
it, in the order the API checks; `src/__tests__/access-mocks.test.ts` reads the answers off the wire. The
profile and the assignments of a user are read and never written. The service accounts are the `serviceAccounts` slot
(`ServiceAccountAppModel`, served by `service-account-handlers.ts`): the list with the tokens each
account holds, one account, and the creation of an account. A spec installs that slot or the
`serviceAccount` of `integrationStubs`, never both: the first answer wins.

`page-network.ts` runs the same handlers in the page, patching `fetch` and
`XMLHttpRequest`: the stories use it, and the bootstrap when a browser refuses
the service worker (the notification stream, an `EventSource`, is then left
unserved).

`persistence.ts` updates serialized slots in sessionStorage after mutations and
integration reads, preserving state on navigation/reload. The canonical slot
types and storage key live in `e2e/app/_support/contracts/msw-slots.ts`, with no
browser or Playwright dependency. Error mapping and GraphQL descriptions live
in browser-free support modules used by MSW handlers. `graphqlOperationHandler`
(`handler-factory.ts`) routes a GraphQL request by the name of its document and,
like the API, refuses the whole document with a 403 `Auth.MissingScope` when the
token of the request lists scopes and lacks one the document needs
(`graphql-scope-gate.ts` over `GRAPHQL_DOCUMENT_SCOPES`, which holds the three documents of
billing); a request with no token, or a token that says nothing of its scopes, is served.

MSW is the application suite's only mock implementation. Notifications require
the service worker for their stream. The transport contract
spec verifies CRUD, injected errors, reloads, PATCH 204, metadata filtering and
instance audit responses. The service worker and in-page fallback execute the
same handlers and persistence. Dev notifications use the same
worker with unmocked flags passed through, and `pnpm run dev:mock`
(`VITE_MOCK_API`, `dev.ts`) installs every slot in it, seeded from one world of
records the areas share (`dev-world/`), with a warning for each API request no
slot answers. Acme US collects through Stripe in that world (`dev-world/stripe.ts`: the history a
finance person meets, with an invoice paid in Stripe since Kaiten last read it, one whose amounts
and due date differ, one whose push keeps failing and a held draft, and customers with a card on file), and
`?stripe=` in the address of a tab starts the connector in another state (`available`,
`connectedLive`, `notEntitled` or `vaultMissing`, `dev.ts`). `src/__tests__/dev-world.test.ts` builds that world through the
models, which check it against the contract, and checks that its references
resolve. E2E defaults unmocked platform flags off and the webhooks routes to 404
(no saas-api) unless a spec installs the `webhooks` model (`webhooks-handlers.ts`,
registered before the integration stubs: the webhooks, their message lists, one
message, the resend that settles on the message's second read, and the history
derived from the same attempts, each checking the token's `read:webhooks` or
`write:webhooks` as saas-api does) or a webhooks stub, answers the billing
capabilities with billing off (the shell reads
them on every page; the unit network and the stories' network do the same) and
fails undeclared API requests with a network error; the shared Playwright fixture fails on the
named console error. Explicit shell fallbacks run after model owners.
Dev-world mocks warn and pass through, and partial notification mocks pass
through the business API, flags and webhooks. See the [mock policy](../../../e2e/README.md#mock-policy).

`problem-code-check.ts` is the check every mocked refusal goes through (the unit
tests, the Storybook tests and the application suite): a status of 400 or more
with a JSON body that has a `code` must carry a code, and a status, that the API
answers. A refusal built by `billing-problems.ts` or `mock-http.ts` takes the
code of the situation as the Go source answers it, from `app/error-codes.json`.
See [problem codes](../../../docs/06-testing/problem-codes.md).
