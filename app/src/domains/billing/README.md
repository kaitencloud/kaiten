# Billing

What the billing screens share: whether billing exists on this deployment, what
a session may do about it, how amounts, periods and statuses read, and how a
refusal of the API is shown. The domain owns no page and no route: the screens
stay in their features, and the routes under `routes/invoices/` use it for the gate
(`routes/invoices/route.tsx`) and for what an invoice page reads
(`BillingRouteError`, the line types), together with the side navigation, which
reads the capabilities to decide whether to list billing at all.

The domain is built ahead of the screens that use it, on purpose. The invoices,
the prices of a license version, the instance and customer pages, the settings,
the add-ons and the vouchers all show money and statuses and need the same gate,
so the base is written once, before the first of them, instead of being
extracted from the first screen and reworked by each one that follows. Part of
what `index.ts` exports may therefore have no caller yet: it is the contract the
screens still to come are built against. The prices of a license version and the
preview of its invoice (`features/licenses`) and the invoices of the organization
(`features/billing`) use it today: the gate, the scopes, the problem alert, the
invoice preview, the table of invoices, the rules of the actions of an invoice
and the way a refusal is shown. The generic parts live where any feature can
reach them: `lib/money.ts`, `lib/decimal.ts`,
`components/form/fields/money-field.tsx`, `lib/download-blob.ts` and the billing
icons of `lib/data-model-icons.ts`: an invoice, a subscription, a price, and `billing`,
the glyph of the area itself, which the screens
that stand for billing as a whole (its settings, the explanation of a closed gate) draw
instead of an invoice's.

The screens that came next use it the same way. The billing tab of an instance reads
the same capabilities and refusals, lists its invoices in the same card as the page of
a customer (`InvoicesCard`), and shows its upcoming invoice, an `InvoicePreview` made
of the same lines as an invoice (`LineFingerprint`, `OverageLimits`,
`InvoiceLinesTable`); the usage history of an entitlement and the reports behind an
invoice line are drawn with the same columns (`useUsageReportColumns`) and filtered by
the same period (`PeriodFilter`); the export offered before an organization is deleted,
in the settings, is the download of the list (`downloadInvoiceExport`) through the same
menu (`ExportInvoicesMenu`); the dialog that says what keeps a record from being deleted
(`DeletionRefusalDialog`) is shared by the instances, the customers and the
entitlements; `RetryableProblem` and `BillingRouteError` are for each route that reads
one record. Three things have only `features/billing` as their caller today, and sit
here beside the statuses they read: `getInvoiceActions` with
`useInvoiceActionAccess` (what an invoice allows), `isHandoffLeased` and
`readRecomposeRefusal`. They move to the feature if no other screen needs them.

## Structure

```txt
app/src/domains/billing/
├── components/       # Money, ServicePeriod, the status, provider and line-type badges,
│                     # ProblemAlert, BoundaryClosingNotice, RetryableProblem, MissingScopeBanner,
│                     # BillingUnavailable, BillingActionDialog and ReasonDialog (the dialogs that
│                     # ask the API for an audited action: a release of a hold, the void of an
│                     # invoice, the revocation of a redemption),
│                     # BillingNotFound, BillingRouteError, InvoicesTable (its columns in
│                     # invoices-table-columns) and its cells, the
│                     # fingerprint and the arithmetic of a metered line (LineFingerprint,
│                     # OverageLimits), the invoice preview: InvoiceLinesTable,
│                     # InvoiceTotals, InvoicePreviewResult, InvoicePreviewDialog, what a
│                     # feed the server pages is drawn with (paged-list/: the skeleton, the empty
│                     # state, the foot), the invoices of one subject in a card (InvoicesCard),
│                     # the period of a list (PeriodFilter), the columns of a table of usage
│                     # reports (useUsageReportColumns, with the resource column of a
│                     # per-resource entitlement on request), the menu of the export of the invoices
│                     # (ExportInvoicesMenu, which says which filters of its screen the file
│                     # leaves out), the dialog of a refusal to delete
│                     # (DeletionRefusalDialog), the amount of a price (PriceAmount), what a metered price
│                     # measures and how a form offers to measure it (the picker of the entitlement,
│                     # PriceMeterField, and the hint on where a stock is sold; the shape and meter
│                     # cells of a table of prices), and what
│                     # the versions of a license and those of an add-on share: the confirmed
│                     # lifecycle action, the deletion of a draft, the badge of the state and
│                     # the looks of a row's actions (VersionLifecycleAction,
│                     # VersionDraftDeleteAction, VersionLifecycleBadge, ROW_ACTION_LOOKS), and
│                     # what the screens of the vouchers and of the instances share: the badges
│                     # of a voucher and of a redemption (voucher-badges), the redemptions of a
│                     # voucher or of an instance as a table and as a card (RedemptionsTable,
│                     # RedemptionsCard), the dialog that revokes one (RevokeRedemptionDialog), the
│                     # explanation of a DISCOUNT line (InvoiceLineDiscount), the add-on a line
│                     # bills (InvoiceLineAddon) and what a table says
│                     # when it has no row (TableEmptyMessage), and the state of a subscription
│                     # in a list of instances (InstanceBillingBadge, InstanceBillingCell), and
│                     # how a license version is sold (LicensePriceSummaryText), and the frame of
│                     # the warning that a grant of an add-on or a voucher would lower what a
│                     # license grants (LicenseGrantWarning)
├── hooks/            # useCanPerform and useActionAccess, over the scopes of the session;
│                     # useBillingScreenOffered, whether a link to a screen of billing is offered (billing,
│                     # the feature of the release and the scope of its action; `readBillingScreenOffered`, in
│                     # queries/, answers the same to a route that must know before it draws), and
│                     # useCheckoutSessionsOffered,
│                     # that for the anonymous checkouts, which the tabs of the Customers section
│                     # (`useCustomersSectionTabs`, in `@/domains/customer-management`) take as a flag;
│                     # useLeaveRestrictedDialog, what a dialog does for a session that may not
│                     # (useGrantedScopes reads them, for a screen that filters on several);
│                     # useInvoiceActionAccess, the same for the eight actions on an invoice;
│                     # useAlertFocus, which puts the focus on a refusal or a confirmation; useDeletionRefusal,
│                     # which explains a deletion billing refused; useBillingActionForm, the form of an
│                     # audited action; useBoundaryRetry, which waits
│                     # out a period being closed; useExportInvoices;
│                     # useUsageReports, over the pages of a list of usage reports;
│                     # useInstancesBilling, the subscriptions of the lists of instances;
│                     # useLicensesWithPrices, the license versions and their prices;
│                     # useInvoiceLineAddon, the attachment an invoice line bills;
│                     # useLicenseFamilyHeads and useLicenseGrants, what the license versions
│                     # of some families grant, over REST
├── logic/            # actions and their scopes, availability, problems, the placing of a
│                     # refusal on the fields of a form (problem-field-errors), the reason an
│                     # audited action takes (reason), statuses,
│                     # invoice kinds, line types, whose price a line bills (invoice-line-source),
│                     # invoice actions, the refusals of a
│                     # recompose and of a deletion, handoff, export, retention, usage reports,
│                     # what the health of billing counts, where each count leads and how the
│                     # last pass of a provider went (billing-health),
│                     # subscription actions, whether a subscription is live (isSubscriptionLive),
│                     # billing periods, the trial of a subscription, the state of a voucher and of a
│                     # redemption read from their window and their count (voucher-status), and what a
│                     # voucher does in plain language (voucher-offer),
│                     # and what a price is called and how its amount is written
│                     # (price-types, price-labels, price-display), the subscription of an
│                     # instance as a list reads it (instance-billing-summary), the license
│                     # versions with their prices (license-catalogue) and how one is sold
│                     # (license-price-summary), every license and add-on version with all its
│                     # prices, deprecated ones included (catalog-prices), what a license grants
│                     # of a number and whether a grant of an add-on or a voucher would lower it
│                     # (license-grants), and the words of a cancellation Kaiten made itself
│                     # (cancellation-reason)
├── queries/          # the capabilities, the billing settings, the route guard, invalidation
│                     # helpers (those of the vouchers and of an instance's redemptions included),
│                     # the pages of the invoices of a subject, the pages of usage reports, the
│                     # export of the invoices, the attachments of an instance with the removed
│                     # ones (instance-addons-query-options), and the prices of every version
│                     # of the catalog in one document (catalog-prices-query-options), and what
│                     # a license version and an add-on version grant (addon-query-options)
├── types/
├── __tests__/
└── index.ts
```

`lib/money.ts` formats and converts amounts, with the minor-unit exponents of
`lib/currency-exponents.ts` (the table of the API), and
`components/form/fields/money-field.tsx` types them: the helpers are generic and
`hooks/form.ts` may not import a domain. `lib/decimal.ts` writes and adds the
decimal strings the API carries quantities in, digit for digit. `lib/granted-scopes.ts`
reads the scopes of the session's token. `lib/download-blob.ts` saves a file the
page holds, or an export the API streams.

## Data

- `billingCapabilitiesQueryOptions` is `GET /billing/capabilities` under its
  generated key, with a 10 second timeout and no retry. `useBillingCapabilities()`
  reads it without suspending; `requireBillingCapability()` reads it in a route's
  `beforeLoad`. The read does not take the query's own abort signal: a query whose
  signal is read is cancelled when its last observer goes, which strict mode does
  on every mount, and a guard waiting on it would take that for a failure.
- `invoicesQueryOptions(filters)` reads every invoice the filters select (none: every
  invoice of the organization), 200 at a time by the cursor the API returns until it
  says there is no more, through `allInvoicesOptions` of `lib/api`: the table sorts and
  pages what was read, like every list of the console. It keeps the generated key of
  the list with the filters in it, so that a helper that invalidates the invoices
  reaches every list by prefix, whatever it was read for (the page of the
  organization, the card of a customer). It is not retried, and a refusal that the
  route's loader met is the answer, not asked again when the screen mounts. The card
  of an instance reads its own operation the same way
  (`allInstanceInvoicesOptions`, in `features/instances`).
  `billingSettingsQueryOptions` is `GET /billing/settings` (the defaults a subscription
  takes), read by the settings page and by the dialog that subscribes an instance.
- `useInstancesBilling()` reads the subscription of each instance for the Billing column
  of the lists of instances (`features/instances`, `features/customers`). It is a GraphQL
  document of its own, `GetInstancesBilling` (`queries/instances-billing.queries.ts`):
  `Instance.billing` needs `read:billing`, and the API checks the scopes of a document
  once and refuses the whole of it when one is missing, so selecting it in
  `GetInstancesWithRelations` would take the list from every session that lacks it. The
  hook asks only when the capabilities say billing is on and the session holds the scope
  of `subscription.read`; it walks the pages of the list with the same page variables
  (`limit` 200 and the cursor the API returned), so that one request answers one page and
  the number of requests follows the pages and never the instances. It answers whether
  the column exists (`available`), whether the cells are still being filled
  (`isPending`) and the summary of an instance by slug (`summaryOf`: `null` for one never
  subscribed, which a list shows as a dash). A refusal or a failure is the answer, not
  retried, and the lists drop the column: they never depend on it. A token that does not
  say which scopes it carries asks anyway, as every action does. The enums of the
  document are plain strings there (`status`, `providerKind`), so `toInstanceBillingSummary`
  checks them against the REST schema of a subscription (`zInstanceBilling`) before the
  console reads them: a state it does not know keeps what was sent (`rawStatus`) and shows
  as written, neutral (`InstanceBillingBadge`). `invalidateInstanceBillingQueries`
  refreshes it with the rest of a subscription.
- `useLicensesWithPrices({ enabled })` reads every license version with the prices it is
  sold at now, in a GraphQL document of its own, `GetLicensesWithPrices`
  (`queries/licenses-prices.queries.ts`): `licenses { prices(status: ACTIVE) }`, a page
  of versions per request, where the REST API would take a read of the licenses and then
  one read of the prices of every version (it has no list of the prices of an
  organization). The list of licenses reads the summary of each family from it, and the
  plans a subscription can move to (`features/instances`) are its flat fees. It is sent
  only once the capabilities say billing is on; it checks no scope of the session, since
  the screens that read the licenses already need `read:licenses`, all the document asks
  for, and one that lacks it is shown the refusal of the API. The enums are strings in the
  document, so `toLicenseWithPrices` checks each against the REST schema (`zLicense`,
  `zPrice`) and hands the screens `LicenseWithPrices` and `CatalogPrice`: a price is the
  contract's `Price` without its stamps, and one with a model, timing, period or status
  the console does not know is dropped, a state or a pricing type it does not know is
  `undefined`, so that no screen meets a value it has no label for.
  `getLicensePriceSummary` says from the pricing type and the active prices how a version
  is sold (`free`, `custom` or `priced`: the flat fee of each period, the default one, and
  whether usage is billed on top; `unpriced` when it is sold and has no active price), and
  `LicensePriceSummaryText` draws it. Amounts are the price's own, written from its decimal
  string by `PriceAmount`; nothing is added up and no monthly equivalent is worked out, and
  a free or custom version states no amount.
- `catalogPricesQueryOptions` reads every license version and every add-on version with
  all its prices, ACTIVE or DEPRECATED, in a GraphQL document of its own, `GetCatalogPrices`
  (`queries/catalog-prices.queries.ts`): `licenses { items { prices } }` and
  `addons { items { prices } }` together, where the REST API would take a read of each
  version's prices, one request for every version (15 in the dev world), because it gives a
  price no owner. It is what the price picker of a voucher is drawn from
  (`features/vouchers`). The two lists are paged apart, each by a cursor of its own, and
  `withLicenses` and `withAddons` (an `@include` each) leave out the one already read to its
  end, so an organization with fewer versions than a page (200) of either reads the catalog
  in one request, and a longer list adds one request per page of it and never one per
  version (`startPageWalk` and `takePage`, of `lib/api/pagination.ts`, check each list's
  envelope as `fetchAllPages` checks a single one). The API checks the scopes of a whole
  document at once, so it needs read:licenses and read:addons together and refuses the whole
  of it, naming the first it finds missing, to a session that holds only one: the screen
  shows that refusal with a way to ask again. It is not retried, and it checks no scope of
  the session itself. A deprecated price is asked for on purpose: a voucher may still name
  it and a subscription may still be billed by it. The enums are strings in the document, so
  `toVersionsWithPrices` checks each against the REST schemas (`zLicense`, `zAddon`, and
  `toCatalogPrice` for a price) and hands the screens `VersionWithPrices`: a state it does
  not know is `undefined` and a price it cannot read is dropped. Every mutation of a
  license version, an add-on version or a price of either invalidates
  `catalogPricesBaseQueryKey` with the rest.
- `usageReportPagesQueryOptions({ fetchPage, queryKey })` reads usage reports a page at a
  time by report number (`afterSeq`: the API answers with the number to read after, and
  none on the last page), under the generated key of the operation with an `_infinite`
  marker, never retried: the reports behind an invoice line and the usage history of an
  entitlement of an instance are read through it, and `useUsageReports(query)` gives
  what a screen reads off the pages (the reports, the ones where the limit moved, and
  whether the period reaches before what is kept, which is an answer and not a failure).
- `downloadInvoiceExport(variant, filters)` exports the invoices a list selects (a
  call of the generated SDK with `parseAs: 'blob'`, handed to `downloadBlob`); the
  query of each variant and the name of its file are `toInvoiceExportQuery` and
  `invoiceExportFilename`. A screen that filters in the browser gives
  `ExportInvoicesMenu` the filters the API has too, and the names of the ones it has
  not (`unapplied`): the menu says so above its choices, since the file would hold
  invoices the screen does not show.
- `billingHealthQueryOptions` (`GET /billing/health`) and `customerBillingQueryOptions`
  (`GET /customers/{customerSlug}/billing`) are the reads of the provider's side that two
  features share: the health is the settings' (the figures, the sync line of Stripe), and
  what a customer holds in Stripe is the customer page's (its payment method) and the
  dialog of the provider of a contract's. `getStripePaymentMethod`,
  `hasUsablePaymentMethod` and `getPaymentMethodStanding` (none, active, soon to expire in
  the thirty days before the end of its expiry month, expired, failed) read the payment
  method the way the API sends it, `null` for a customer with none though the contract
  declares it always there. `getSafeProviderUrl` keeps an address of a page the provider
  hosts (the invoice, its PDF, the customer in its dashboard) only when it is https, so
  that a link to it cannot be anything else. `getStripeInvoiceDashboardUrl(livemode,
  invoiceId, accountId?)` is the page of an invoice in the dashboard of Stripe, where a
  credit note is made: in the mode the connection reaches, since a link to the wrong one
  finds nothing, so it is none while that mode is not known, and none for an identifier
  that is not an invoice's. `getStripeDashboardUrl(path, accountId?)` builds any address
  of the dashboard: one Dashboard login may reach several accounts, and a path alone opens
  in whichever is current, so given the account an OAuth connection reaches it goes
  through that account's own entry, `/b/<account>?destination=<path>`, as the API's
  links to a customer do. `useStripeOAuthAccount(throughOAuth)` reads that account from
  the connector's settings (`stripeSettingsQueryOptions`, which the connector's page
  reads too, and `readStripeOAuthConnection`), only for a connection the capabilities
  say was made through OAuth and for a session that may read them; otherwise the link
  is the path alone.
- `invalidateInstanceBillingQueries`, `invalidateInstanceAddonQueries`,
  `invalidateInvoiceQueries`, `invalidateLicensePriceQueries`,
  `invalidateBillingSettingsQueries`, `invalidateBillingProviderQueries` (a provider was
  connected or disconnected), `invalidateCustomerBillingQueries` (a payment method
  changed) and `invalidateProviderSyncQueries` (a pass of the provider read what changed
  there: the invoices, their pages, the subscriptions, what each customer holds and the
  health) refresh what a billing mutation changed, with the generated keys. The add-ons an instance holds apply to its entitlements at once, so
  changing them (`invalidateInstanceAddonQueries`) refreshes the add-ons of the
  instance, the effective values its entitlements show and the invoice its next
  boundary will issue. A mutation of billing
  calls the helper of the thing it changed; none uses the optimistic helpers of
  `lib/optimistic-mutations.ts`, because a refusal must never show as a success.
- `OPERATION_SCOPES` (`lib/api/operation-scopes.gen.ts`) is generated from the
  `security` of each operation of `app/openapi.yaml`; `BILLING_ACTIONS` names the
  operation each action calls, and its scope is read from there. It lists what the
  screens offer on a subscription (`subscription.cancel`, `.reactivate`,
  `.schedulePlanChange`, `.cancelPlanChange`, `.updateTerms`), the operations of an
  instance on the add-ons it holds (`instance.addons.list`, `.attach`, `.setQuantity`,
  `.detach`, and `instance.update` beside a cancellation: the scopes of the instances,
  not of billing), the catalogue of add-ons (`addons.*`, `addonFamily.setPublic`,
  `addonGrants.*`, `addonPrices.*`, `addonCompatibility.*`, whose scopes are the add-ons'),
  what the screens of the catalogue read of the licenses and the entitlements
  (`licenseFamilies.list`, `licenseGrants.list`, `entitlements.list`, `instances.list`)
  the public listing of a family of licenses (`licenseFamily.setPublic`) and its settings (`licenseFamily.updateSettings`), and the
  publishable keys a web page reads that catalogue with (`publishableKeys.list`,
  `.create`, `.update`, `.revoke`: scopes of their own, `read:publishable_keys` and
  `write:publishable_keys`, which `features/publishable-keys` follows) and the anonymous
  checkouts the keys started, which the console only reads (`checkoutSessions.list`,
  `.read`: `read:billing`, which `features/customers` follows), and the resources an
  entitlement that counts per resource holds on an instance (`entitlementResources.list`:
  `read:instances`, which `features/instances` follows).

## Behaviour

- **Billing fails closed.** It is on only when the capabilities answer
  `enabled: true`. A 403, a 404 (an API older than billing), a 503, a timeout or a
  network failure all hide billing, with no error page and no toast; what differs
  is the explanation a link to a billing screen shows (`BillingUnavailable`).
  `features.*` hides capabilities the deployment or organization's plan does not
  offer. `features.addons` and `features.vouchers` follow their independent plan
  grants; denied or unknown grants block expansion, not catalogue reads or retirement.
  Optional top-level `featureCheckUnavailable` names checks that failed; feature-specific
  gates use `UNREACHABLE` and Retry for those slugs, and recheck unknown answers instead
  of caching a permanent denial. Baseline billing still gates all billing reads.
- **A member with no value is absent or null, and the console reads both the same.**
  The API leaves an optional member out of an answer or, on the members it lists in its
  contract as required and nullable, says `null`. Whether a member is there is therefore
  asked with `== null` (and `!= null`), never `=== undefined`, and a stored member that is
  restated in a request body goes as `?? undefined`, since a body leaves a member out and
  does not null it.
- **One guard per billing route**, in `beforeLoad`. Where billing is there, it
  lets the route load. Where it is not, it throws `notFound({ data })` with the
  closed gate, and the route's `notFoundComponent`, `BillingNotFound`, shows the
  explanation in place of the screen:

  ```tsx
  notFoundComponent: BillingNotFound,
  beforeLoad: async ({ context }) => {
    await requireBillingCapability(context.queryClient, 'addons');
  },
  ```

  The guard throws, and does not return the gate in the route context, because a
  `beforeLoad` that returns lets the `beforeLoad` and the `loader` of every route
  below it run: a screen under a closed gate would ask the API for invoices
  billing does not have. A throw stops them all, so nothing billing-related is
  requested but the capabilities. `routes/invoices/route.tsx` is the first guard.
  It also answers for a path under `/invoices` that is no page, so that billing
  being off never reads as a missing page. The side navigation reads the same
  capabilities: the Invoices entry and each billing entry of a section (the add-ons and the vouchers of the Catalog, the publishable keys of Integrations) carry a `capability`, which
  names a feature of the release when it needs one (`side-nav.constants.ts`), and
  an entry that asked for nothing is still hidden where billing is off. An entry may
  also name an `action`, and is then listed only to a session whose scopes cover it
  (the add-ons are not offered to a session that may not read them), once the token has
  been read. Load
  billing data in the route of a tab, never in the loader of the instance or the
  customer: a 403 there would blank the whole page.
- **Actions follow the scopes of the session.** `useCanPerform('invoice.markPaid')`
  is false when the token's `scopes` claim does not cover the scope the contract
  gives the operation, and false while the token is still being read.
  `useActionAccess` answers the same with `isPending`, for the screen that must
  tell "not allowed" from "not known yet": a link that is dropped when it cannot
  be followed must not be dropped before the token has been read. A token that says nothing about scopes (a session token
  whose template predates billing) offers every action: the API answers
  403 `Auth.MissingScope` to one it refuses, and `ProblemAlert` shows a banner that
  names the scope. The token is decoded for display, never verified: the API
  verifies it on every request. Reading the `scopes` claim is deliberate, and not
  at odds with `lib/feature-flags.ts`, which takes the identity of the user from
  the token table and not from its claims: that rule is about who the user is, so
  that it cannot drift when a claim is renamed, whereas the scopes exist only in
  the claim, and a wrong reading costs one refused action. The controls that lead to
  a form are hidden the same way, and so is the form: the address of a dialog or a
  page that writes can be opened by hand, so a route wraps it in `ActionGate`, which
  draws nothing for a dialog and the restricted state for a page (a card titled
  "Restricted access", the heading of the page, that names the missing scope in the
  language of the interface). A dialog that is opened from its address by a session that
  may not use it says so in a toast and leaves, which takes the address back to the page
  it was opened from, or to the page behind it (`useLeaveRestrictedDialog`). The catalogue of the
  licenses, the customers and the instances follow the same actions
  (`license.create`, `customers.update`, `instances.delete` and the others of
  `BILLING_ACTIONS`), down to the Actions column of their tables, which is not drawn when
  no row has an action to offer, and the grants of a license, which a session that may not
  write the licenses reads without add, edit or remove.
- **A subscription that lives takes add-ons.** `isSubscriptionLive` says whether a
  subscription is in a trial, active or past due: the states in which an add-on can be
  attached to an instance and is billed from the next boundary. An instance nobody
  bills, or whose subscription ended, takes none beside the dialog that starts one.
- **Money is the API's.** An amount is an integer in minor units next to a
  currency, written from its ISO 4217 exponent through BigInt, with the exponent
  the API uses for that currency; a price is a decimal string and is never
  rounded. The console adds nothing up: totals are fields of the invoice. A test
  refuses `.reduce(` in the billing code.
- **Time is UTC and half-open.** A period reads `Mar 1 – Apr 1, 2027 (UTC)`: the
  end is the instant that closes it, not the last day it covers. A boundary that
  is a day reads `Mar 1, 2027 (UTC)`, and the time of day is added only when a
  boundary is not at midnight. A cell that gives the day on one line writes the
  time under it with `formatUtcTime` (`10:00 AM (UTC)`), and a screen that sets the
  zone in smaller type beside a figure, as the strip of an invoice does, takes the
  marker off with `splitUtcMarker`.
- **A refusal shows the `detail` of the API's problem document as written.**
  There is no translation per code (`check:api-error-i18n` covers only the generic
  client categories): a problem with no `detail` falls back to a generic message
  and the `code`. What a gateway answered with, a plain text or an HTML page, is
  never shown, only the message of its status. `handleBillingProblem` recognises
  the few codes that change what a screen does: missing scope, billing off, a 503
  (nothing was changed, retry), a boundary being closed (`Retry-After`, a minute
  when absent, see below), a limit on the requests (a 429, or a code that ends in
  `.RateLimited`: `rate-limited`, which `ProblemAlert` says is temporary, with a retry, after
  the API's words) and usage outside the retention. The API sends `Retry-After` on a
  boundary being closed (a minute), on a limit on the requests and on a 503 for a payment
  provider that could not be reached (thirty seconds), and the gateway exposes it to the
  browser, so `ProblemAlert` says how long to wait as the API told it ("Try again in 30
  seconds"), `retryAfterMs` of the problem carries it, and a minute stands in for a
  boundary or a limit whose answer has none. A 503 says a wait only when the API named one. `applyProblemFieldErrors` puts the
  field errors of a 422 on the fields of a form, and the problem's `detail` goes
  in a banner when one finds no field.
- **An invoice preview is shown as it came.** `InvoicePreviewDialog` is the
  shell every preview opens in: a banner that says it is a preview and not an
  invoice (`Features.Billing.InvoicePreview`), whatever the caller puts above the
  result, and a Close button, with no Save since a preview writes nothing.
  `InvoicePreviewResult` shows the invoice (its kind and when it was composed,
  `InvoiceLinesTable`, `InvoiceTotals`): the lines with their service periods,
  the arithmetic of each in the API's own words, the `capped` mark, and the
  totals, all fields of the API. A preview that disagrees with the invoice it
  predicts is a defect of the API, never something to fix up here. The caller
  brings the data: the preview of a license version is a mutation
  (`POST /licenses/{slug}/invoice-preview` is the only way to read it), and the
  upcoming invoice of an instance is a query. A line's description is a
  sentence and a table cell does not wrap, so the line cell does.
- **NoOp is absent, not empty.** Blocks that only a Stripe invoice or
  subscription has are not rendered otherwise; a screen decides from the
  `providerKind` the API names on the invoice or the subscription.
- **Statuses read in words.** A held DRAFT says it is held and, on hover and on
  focus, why; an invoice the API judged overdue says it is (its `overdue` member,
  which the list and the read of an invoice carry, the grace of automatic
  collection included; the handoff queue and the answers of writes carry false,
  so an unpaid `SEND_INVOICE` invoice there is still told from its due date),
  and `MANUAL` reads "Ready to bill",
  never as a failure. Every label map is typed `satisfies Record<Enum, string>`: a
  status the contract adds fails the type check until it has a label. A line type
  the console does not know renders as it was sent.
- **Who collects is read from the providers.** `useBillingProvider(kind)` and the
  helpers of `logic/billing-providers.ts` (`findBillingProvider`, `getProviderStanding`,
  `isProviderOffered`, `canChargeAutomatically`) answer from the `providers` of the
  capabilities, with `connected`, `connectionLost`, `available`, `unavailableReason`,
  `livemode` and `capabilities.automaticCollection`, and never from `features.stripe` or
  `features.chargeAutomatically`: those say what the release ships and the API answers
  them `true` whatever a provider can do here, where `providers` says what this
  organization can connect (its plan, a Vault), so a gate on them would offer what the
  organization cannot use. The page of the publishable keys, which has no provider
  behind it, is gated on `features.publicSurface` and on the scopes of the session
  (`requireBillingCapability(…, 'publicSurface')`, and the same feature in the entry of
  the side navigation). The API answers that member `true` wherever billing exists, so
  the gate closes on `enabled`, and on the scope; `publicSurface.enabled` is the same
  flag as `enabled` and is not read. Its form reads the Stripe entry for one more thing:
  whether the deployment has a Vault to store a Turnstile secret in (`VAULT_NOT_CONFIGURED`),
  since the API has no member of its own for it.
  Nothing is offered where billing is off, but `listedStanding` reads the entry
  whether it is on or not: the tile of the connectors says that the plan leaves Stripe
  out, or that it needs a Vault, where billing is off for that very reason.
  A connection made through OAuth, which an edition may offer, can be lost (`connectionLost`:
  Stripe refused to renew Kaiten's access): its standing is then `lost`, not connected
  and not free to connect either, whatever `available` says, since the organization's
  invoices still go there and wait. It stays offered (`isProviderOffered`): it can be
  connected again, so a choice of it is shown off, with the way to connect it, as for
  any provider that is offered and not connected.
  `STRIPE_CONNECTOR_NAME` is the connector Stripe is configured through.
- **What an invoice allows is decided here.** `getInvoiceActions(invoice, context)`
  answers, from the status, the hold, the provider and the replacement of an invoice,
  which of release, recompose, mark paid, write off, void, void and recompose, retry push
  and sync it offers, in order (a push is retried, and an invoice read back, only where
  Stripe collects it; `isAwaitingFinalization` and `getPushVariant` say whether pushing
  again finalizes a draft Stripe holds, retries a failed push or pushes a queued draft).
  An invoice Stripe holds open whose reconciliation is a MISMATCH offers **void and
  recompose** first, in one confirmation: Kaiten is authoritative, so the remedy is to void
  it in both systems and compose it again, not to settle the difference in Stripe, and one
  Stripe already holds as paid offers nothing, since Stripe cannot void it.
  `INVOICE_ACTION_SCOPES` names the billing action, hence the scope, of each (both the void
  and the recompose for that one, `getInvoiceActionBillingActions`), and
  `useInvoiceActionAccess` reads them once for a screen. An
  action the status allows and the screen knows the API would refuse is returned
  disabled, with why: a recompose of an invoice, held draft or void, and a void and recompose
  of one in MISMATCH (voiding first would leave the customer with no invoice), whose usage is no
  longer kept (`getRetentionStart(months)` from `usageHistoryRetentionMonths`) and one
  for an instance that was deleted. The API has the last
  word. `isHandoffLeased` says whether a consumer holds an invoice of the handoff
  queue, from its lease; an expired lease is as good as none.
  `isPaidAtProviderRefusal` reads the void the API refused because the provider reports
  the invoice paid, which the dialog answers by reading the invoice from the provider.
  `readRecomposeRefusal` reads what a recompose was refused for when the refusal
  changes what is offered next (the invoice has to be voided first, its
  replacement already exists and is named, its instance was deleted): the codes
  and the replacement the problem carries are read here, once, and the dialog
  switches on the result.
- **A grant that would lower what a license grants is warned about.** The API accepts an
  OVERRIDE add-on grant, or a SET boost of a voucher, whose value is below the license's,
  and an overage allowance below it, because that is the vendor's intent; the screens say
  so before they send it. The reading is shared by three features, so it is here:
  `useLicenseFamilyHeads` resolves the version each license family stands for (one request
  for the families), `useLicenseGrants` reads what each version grants (one request per
  version, over REST), both only for a session that may read licenses and families,
  and `readLicenseGrant` turns a grant into its value and allowance (none for an unlimited
  license, which nothing replaces with less). `lowersLicenseValue`, `lowersLicenseOverage`
  and `getOverrideReplacement` (value times quantity, for an OVERRIDE of a number that is not
  0 or unlimited: the API ignores a grant of 0, its allowance included) decide, and
  `LicenseGrantWarning` is the frame, a note and never a blocker; the words are each
  screen's.
- **A cancellation Kaiten made itself is said in words.** `getCancellationReasonLabelKey`
  gives the key of the two reserved reasons (`INCOMPLETE_EXPIRED`,
  `TRIAL_ENDED_WITHOUT_PAYMENT_METHOD`), and nothing for any other: the sentence a person
  wrote, or a code a later release adds, is shown as it came.

- **A metered line shows what it was measured from.** `LineFingerprint` writes the
  `metering.ledger` of a line (`Reports 41–45 · 5 rows · Σ 172,345`) and
  `OverageLimits` the arithmetic of an overage line with every limit that applied,
  as the API sent them. Neither is shown for a base fee, the fee of an add-on or a discount.
- **A line is a licence's or an add-on's, and its type does not say which.** The usage
  and the overage an add-on rated are `USAGE` and `OVERAGE` lines labelled by the
  entitlement they measure, with an `addonPriceId`, an `addonId` and an `instanceAddonId`
  and no `licensePriceId`. `getInvoiceLineSource` reads whose price a line bills from those
  members, never from the type or the label. A line's service
  period is its own: an add-on is billed over the window it was held, so a line may start
  after the period of the subscription does or end before it, and none is assumed to span
  `[periodStart, boundary)`. One that was removed before the boundary is still billed
  there and is no longer in the add-ons of its instance, so `InvoiceLineAddon` finds it by
  `instanceAddonId` among everything the instance has held
  (`useInvoiceLineAddon`, which reads `GET /instances/{slug}/addons?includeRemoved=true`
  once for the instance under a key of the add-ons' own, so that their invalidation reaches
  it). It names the add-on of a usage line, whose label is the entitlement's, and says
  when an add-on was removed, but only on a line whose window ends no earlier than the
  removal (`removedAt` of the hook): an invoice composed while the add-on was still held
  says nothing of it. A fee already carries its add-on in its label. A session that
  may not list the add-ons of an instance, or an instance that no longer has the
  attachment, leaves the usage line saying only that it comes from an add-on. `InvoiceLinesTable`
  and `InvoicePreviewResult` take the slug of the instance for it; the preview of a licence
  has none.
- **A table of invoices is one table.** `InvoicesTable` is the table of the
  organization, of an instance and of a customer: a screen leaves out the columns
  it already says (`hiddenColumns`, the same array from one render to the next,
  since the columns are built from it), and a row leads to its invoice. The list is
  read whole, so the browser sorts it, by who the invoice is for, the boundary it
  bills (newest first, as the table opens), the service period, the total and the
  due date (an invoice that was not issued has none and goes last), and pages it ten
  to a page like every table of the console. A total sorts by currency first and by
  amount within one (`compareInvoiceTotals`): an amount is in the minor units of its
  own currency, so two currencies' amounts are never compared, and none is
  converted. `InvoiceCustomerCell`, `InvoiceKindCell` and `InvoiceTotalCell` are the
  cells every table of invoices has, the handoff queue's included,
  `rightAlignedHeader` the header of a column of amounts and
  `rightAlignedSortableHeader` the one of an amount that sorts, whose arrow ends where
  the digits do. The service period is stacked, its start above its end
  (`ServicePeriod` with `stacked`), since a subscription that bills from the middle
  of a day writes the time of day on both ends and that is wider than any other
  column, and the handoff label wraps, so that the eight columns fit the width of a
  laptop with the side navigation open.
- **A feed the server pages draws the same states.** The usage reports behind an
  invoice line and the usage history of an entitlement are streams of events, which
  stay paged by the API: `PagedListSkeleton` while the first page is on the way,
  `ListEmptyState` when there is no row, and `LoadMoreFooter` under the rows, as the
  notifications feed draws its own: a centred "Load more" while there is a next page,
  and a refusal of the next page above it, in the alert of the billing domain or in the
  `problem` a feed of another domain gives it. The button reads as disabled while a page is
  on the way, with `aria-disabled` and not the `disabled` of the browser, so that a keyboard
  keeps the focus on it. It never says how many rows were read: the
  API does not say how many there are, and the count of a page reads as the count of
  the list. The skeleton and the empty state also serve the card of invoices and the
  card of an instance that nobody bills.
- **A refusal is shown where the person is looking.** `placeRefusalOnFields` shows a
  refusal of the API on the field of a form it is about, for the forms of the dialogs
  that ask for an audited action and those that follow.
- **A refusal on a field goes when the field changes.** `setProblemFieldError` shows
  the API's words on one field (`errorMap.onServer`, the code of the refusal beside
  the message for what is drawn under the field), remembers the value it was shown
  for, and takes the error back as soon as the field holds another: a refusal is about
  what was typed, and a form that stayed invalid after the person fixed it would not
  let them send it again. A newer refusal on the same field replaces the older, and one
  stands while the value does not change even when the field leaves the screen and is
  drawn again, as the fields of a wizard do between its steps (a field drawn again starts
  its state over, and the refusal is put back). `clearProblemFieldError` takes it back
  before any change, for a refusal about what several fields say together (a short code
  that nothing bounds), which the person fixes by changing another field.
  `applyProblemFieldErrors` and `placeRefusalOnFields` place a problem on the fields
  that its locations or its code name, and answer whether every error found one.
- **A period being closed is waited out once.** Every write to a live subscription
  (cancel, reactivate, schedule or drop a plan change, change the payment terms) is
  refused with a 409 `*.BoundaryPending` while the period it ended is being closed:
  nothing was changed, and a minute later the close has run. `useBoundaryRetry()`
  gives a screen `send(request)`: it makes the request, and on that refusal it waits
  what `Retry-After` says (a minute when the answer has none),
  makes the very same request once more, and says `closing` meanwhile, for the screen to
  show `BoundaryClosingNotice` (a status, not an error) in place of an alert. If the
  second try fails, whatever the reason, the failure is thrown for the screen to show
  as any other refusal, with a Retry (`ProblemAlert` offers it for this kind as for a
  503) that starts a new `send` with a retry of its own. Leaving the screen during the
  wait drops the retry: nobody is looking at the outcome any more, and a request
  nobody asked for again is not sent.
- **A trial has the bounds the API puts on it.** A trial is 0 (none) or 1 to 365
  days, and the API refuses any other number with `InvalidTrialDays`, so the console
  bounds the field the same way and before it asks (`MAX_TRIAL_DAYS`, 365: the same
  bound as the payment terms; `isValidTrialDays`). Only a price billed in
  advance has a trial (`canStartWithTrial`): the trial of a price billed in arrears
  cannot be closed yet, so the console does not offer one. `getTrialEnd` says when a
  trial of so many days ends, counted in whole days from the start as the API counts
  it, for the summary of the dialog that subscribes: it says when, and never how much.
- **A billing period is counted as the API counts it.** `addMonthsClamped` moves a
  date by whole months in UTC with the day clamped to the last of the month (Jan 31
  plus a month is Feb 28), so that a boundary the console shows is the instant the API
  composes the invoice at. `getSubscriptionStartBounds` gives the instants a
  subscription may start at (from one period ago to now, and for an instance whose
  subscription was canceled, not before that cancellation: `notBefore`) and `getFirstInvoiceTiming`
  says when the first invoice is issued: at once for a price billed in advance, at the
  end of the first period for one billed in arrears. They say when and never how much:
  only the API composes an invoice.
- **A price reads the same wherever it is shown.** The enums of a price (`BillingModel`,
  `BillingPeriod`, `BillingTiming`), the words they read as (`price-labels`: the label
  and the blurb of a shape or a timing, a period and what follows an amount over it,
  the status, the unit a metered price resets on, under `Features.Billing.Price` in
  both languages) and the way an amount is written (`getPriceAmountParts`,
  `joinPriceAmount`, `getPriceLabel`, `getPriceUnitLabel`) are the domain's. The prices
  of a license version, which are edited in `features/licenses`, and the subscription
  of an instance, which is pinned to one of them in `features/instances`, are drawn
  from the same code. A decimal string of minor units is written with every decimal it
  has, a metered price is per sale unit, and none is ever added to another. What a
  metered price may measure is the domain's too (`price-meter`): the entitlements a
  version grants that are a flow, the stocks listed disabled with the way to sell them,
  an entitlement already metered by an active price left out, an entitlement that counts
  per resource (`limitScope` `RESOURCE`) left out too, since an invoice has no line per
  resource and the API refuses it (`UnsupportedLimitScope`), and the words of what a
  price counts and bills above (`Features.Billing.Price.Meter`). A license version
  and an add-on version sell metered prices by the same rules, so the picker
  (`PriceMeterField`) and the cells of the table serve both; the allowance of an
  overage is the grant of a license version (`overage: 'license'`) and the instance's
  for an add-on (`'instance'`), whose grant adds to the license's.
- **A version of a license and a version of an add-on live the same life.** A draft goes
  on sale, a published version is withdrawn, an archived one goes back on sale, and a
  family's default cannot be archived (`getVersionTransition`, `isDefaultArchiveBlocked`).
  The confirmation, the disabled action with its reason, the looks and the badge are
  shared; each feature brings its words, the permission it asks and the operation it
  runs. What a version of the catalogue is called where it is chosen (`getAddonTitle`; a held add-on
  carries its own name) and what the
  screens of the add-ons and the Billing tab of an instance both read about a version
  (`addonPricesQueryOptions`, `addonCompatibilityQueryOptions`,
  `addonLicenseFamiliesQueryOptions`) are the domain's too.
  The transitions a thing goes through may be fewer than three: a voucher is published and
  archived and never put back on sale, so `VersionLifecycleAction` and
  `VersionLifecycleKeys` are generic over the transitions they say, and the block that
  stops the archiving of a default is optional. `VersionDraftDeleteAction` deletes a voucher
  no instance redeemed too, whatever its state: its guard is the count of its redemptions.
- **A voucher shows the status the API stores.** The API sets EXPIRED once an ACTIVE
  voucher's end has passed (the billing-lifecycle job) and EXHAUSTED with the redemption
  that reaches its maximum, so `VoucherStatusBadge`, the filter and the column of the list
  read `Voucher.status` as it is. `isVoucherScheduled` says that an ACTIVE voucher that
  starts later cannot be redeemed yet. A redemption of a boost stays ACTIVE past its end
  until the same job passes, and `getRedemptionStatus` reads it as expired from its window;
  `RedemptionStatusBadge` draws that status.

- **A voucher is described by what it does, counted in the unit it lasts in.**
  `describeVoucherOffer` writes the discount and what it applies to, or what the boost
  changes, and for how long: a discount counts invoices and a boost billing periods, which
  diverge once an instance changes plan. It reads from a stored voucher and from the draft
  of the wizard alike, so the sentence an account executive pastes in an e-mail is the one
  the review step showed. `describeDiscount` and `describeGrant` are its two parts.
- **The redemptions of a voucher and of an instance are one table.** `RedemptionsTable`
  leads each row by the instance (on the page of a voucher) or by the voucher (on the page
  of an instance) and shows when it was redeemed, the window it applies in, the invoices a
  discount used and its state, with the reason a revoked one was; `RedemptionsCard` draws
  its four states (loading, refused with a way to ask again, empty, populated).
  `RevokeRedemptionDialog` takes one back with the reason the API requires, waits out a
  period being closed, and refreshes the voucher, its redemptions, the instance and its next
  invoice (`invalidateInstanceVoucherQueries`).
- **A DISCOUNT line explains itself from what the API records on it.** The amount is the
  line's own (negative, in minor units); `InvoiceLineDiscount` adds how it was worked out (a
  percentage of what its targets still amounted to, or an amount), which invoice of its
  redemption it is out of how many, and what each target bears. The label of a line is
  never parsed. `InvoiceTotalCell` and the strip of an invoice say what the discounts
  took off from `discountTotal`, which the API states.
- **A refusal to delete says what stands in the way.** `readDeletionRefusal` reads the
  409 of the deletion of an instance (`DeleteInstance.BillingActive`), of a customer
  (`DeleteCustomer.BillingActive`) and of an entitlement
  (`DeleteEntitlement.InUseConflict`) from the problem's `errors[0].value`: the status
  of the subscription and the invoices not settled, whether a subscription lives, or
  what still grants, prices or sums the entitlement (the licenses, the add-ons and the
  voucher boosts that grant it, the prices that meter it, and the combined entitlements
  that count it as a source: `combinedEntitlements`, which can be edited or deleted
  and so is asked to be freed, as a license grant is). `useDeletionRefusal(slug)`
  answers whether a failure was one and, if so, holds the dialog to render beside the
  action, with the links to the subscription, the invoices and the record; any other
  failure keeps its toast. A list whose rows leave it before the API has answered (the
  entitlements) holds the hook above its rows and names the record on each call,
  `showRefusal(error, slug)`, since a dialog kept by a row goes with the row. Nothing was deleted, and the dialog says so. A price and a
  voucher boost are never deleted through the API, so an entitlement held by one
  (`hasPermanentReference`) is not asked to be freed: the dialog offers to hide it
  instead, by turning off its "User facing" option.
- **Usage outside the retention is not a failure.** The API refuses a period that
  starts before the usage it keeps with `OutsideRetention` and the start of what it
  keeps as a bare ISO string in `errors[0].value` (the line of an invoice carries an
  object, the metering). `handleBillingProblem` reads both into `retentionStart`; the
  usage history says how long usage is kept, when the capabilities tell, and offers
  to start where it begins, and the export of the usage of the organization reads its
  oldest month from there.
- **Reading a billing route fails visibly.** `BillingRouteError` is the
  `errorComponent` of the routes of one record: the API's words, a banner for a
  missing scope, a page that does not exist for a 404, and a Retry that invalidates
  the router (the `reset` of an error component only clears the boundary, which
  throws the same error again). `RetryableProblem` is the same for a read inside a
  page: the refusal and a way to ask again, none where it would change nothing (a
  missing scope, a period whose usage is no longer kept). A screen of another domain
  gives it its own `alert`, and `retryable` when it knows better than billing's reading
  of the error.
  `ProblemAlert` takes `autoFocus` for a dialog, whose confirmation is disabled
  while the API answers and drops the focus with it.
- **Downloads are authenticated.** An export is a stream behind a bearer token, so
  `downloadBlob` (`lib/download-blob.ts`) takes a call of the generated SDK made
  with `parseAs: 'blob'` and saves its body.

## Tests

`__tests__/` holds the unit tests of the logic, the capabilities query (the
timeout runs on fake timers), the guard and its explanation on a real router, the
components, the invoice preview, the scopes of the session
(`use-can-perform.test.tsx`, `useActionAccess` included) and the invalidation
helpers;
`billing-sources.test.ts` reads the billing code to refuse a scope written by hand
and an amount added up. `components/stories/billing-components.stories.tsx`,
`components/stories/invoice-preview.stories.tsx`, `deletion-refusal-dialog.stories.tsx`,
`usage-reports.stories.tsx` and `invoices-card.stories.tsx` show the states of the
components and run as tests. The capabilities of the mocked
console are `e2e/app/_support/model/billing-capabilities.ts`, the navigation is
covered by `e2e/app/billing/billing.navigation.spec.ts` and what a billing link
explains by `e2e/app/billing/billing.unavailable.spec.ts`. The table of invoices,
the fingerprint, the arithmetic of an overage, the refusals (`retryable-problem`,
and `invoice-refusals` for what a recompose was refused for), the rules of the
invoice actions and the scopes that gate them, the export and the lease of a
handoff have their own files in `__tests__/`, and the voucher status
(`voucher-status.test.ts`), the plain-language offer (`voucher-offer.test.ts`), the
redemptions table and its revoke dialog (`redemptions.test.tsx`), the discount line
(`invoice-line-discount.test.tsx`), whose price a line bills (`invoice-line-source.test.ts`)
and the add-on a line bills, found among what the instance has held (`invoice-line-addon.test.tsx`)
have theirs, and
`components/stories/invoices-table.stories.tsx` shows the table. The wait for a
period being closed (`use-boundary-retry.test.tsx`, on fake timers: the minute, the
`Retry-After`, the single retry, the unmount) and the bounds of a trial
(`trial.test.ts`) are tested there too, and so are the three GraphQL documents of billing: the subscriptions of the instances (`instance-billing-summary.test.ts`, the enums
checked against the contract; `instance-billing-badge.test.tsx`; `instances-billing.test.tsx`,
the hook: nothing asked for while billing is off or the session lacks the scope, a page at a
time with the variables of the list, a failure that drops the column) and the license
versions with their prices (`license-catalogue.test.ts`, `license-price-summary.test.ts`,
`licenses-with-prices.test.tsx`) and every version of the catalog with all its prices
(`catalog-prices.test.ts`, the enums and the prices checked against the contract; the hook that
reads it is tested with the price picker, in `features/vouchers/hooks/__tests__/`). The mocks that answer them are tested in
`src/__tests__/billing-graphql-mocks.test.ts`. The screens built on the domain are tested in
[`features/billing`](../../features/billing/README.md).

## Optional voucher catalogue

`vouchersQueryOptions` walks every page of `GET /vouchers` with the generated
cache key, shared by the voucher catalogue and the feature flags list.
`useVouchers({ enabled })` returns pending, unavailable or ready with `vouchers`.
`enabled` defaults to true; false suspends this reader without clearing the shared
cache. It sends nothing without billing and `read:vouchers`, and drops the reading silently on
a refusal or failure. An ACTIVE voucher describes a possible grant, not the
redemption history of an instance. Neither reader stores voucher codes.

## Public API

`index.ts` exports the components, `useCanPerform`, `useActionAccess` and `useLeaveRestrictedDialog`, the logic,
the queries and the types above. Features and routes import it as `@/domains/billing`. The domain
imports `@/domains/customer-management` for the instance invalidation, and no
feature.
