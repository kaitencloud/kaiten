# Dashboard

The dashboard is the landing page of the console: what needs attention today, the figures of the organization and the standing of every instance, on one tab per reader. **Customers** speaks to the people who sell and support: customer names, plain sentences, the lever beside each line. **Offer** speaks to the people who decide what is sold and who it is opened to: the archived versions still in use, the instances per License version, the flags to review and the rollouts under way. **Integration** speaks to the people who wired Kaiten in: usage reports accepted and refused, the instances that report and read, the flags evaluated, the zones behind the latest release, the tokens about to expire. **Billing**, where billing is on, speaks to the people who follow the money: what is late, held or out of step, the invoices someone has to act on, what was invoiced this month and the trials about to end. They read one summary that the API computes over the whole organization; Billing adds the health of billing and reads of its own.

## Routes

| Path         | Route file                           |
| ------------ | ------------------------------------ |
| `/dashboard` | `app/src/routes/dashboard/index.tsx` |

`/` redirects to `/dashboard` (`app/src/routes/index.tsx`), and the dashboard is the first entry of the side navigation (`topLevelRoutes` in `app/src/routes/-components/side-nav/side-nav.constants.ts`).

The tab and the period travel in the address: `?view=customers|offer|integration|billing` and `?range=7d|30d|90d` (`app/src/features/dashboard/search.ts`). The defaults, `customers` and `30d`, are stripped, so `/dashboard` stays `/dashboard`. The route's loader has the summary of the period ready before the page draws, and the page reads it with Suspense; the error state is the route's error component, with its retry. A link to `?view=billing` where billing is off, or for a session that may not read it, opens Customers: the route's `beforeLoad` asks (`readBillingScreenOffered`, `@/domains/billing`), for that view alone, so that the others never wait for the answer.

## Structure

```txt
app/src/features/dashboard/
├── components/
│   ├── dashboard-page.tsx        # header, the period control (the shared `StandingPeriodControl` of `@/domains/instance-signals`: a `SegmentedControl` at the height of the header's buttons, a tooltip per period with the window of the summary read), the tabs, and the attention lines of each
│   ├── customers-view.tsx        # the Customers tab
│   ├── offer-view.tsx            # the Offer tab
│   ├── integration-view.tsx      # the Integration tab
│   ├── billing-view.tsx          # the Billing tab
│   ├── attention-card.tsx        # the lines of what needs attention, and what was checked
│   ├── figures-row.tsx           # the row of five figures (StatCard)
│   ├── fleet-card.tsx            # every instance with its standing and its worst meter
│   ├── customers-to-watch-card.tsx # the first of the customers to watch, with their signals
│   ├── license-mix-card.tsx      # instances per license family and version, on Offer
│   ├── offer-flags.tsx           # reads the flags, for the two cards below
│   ├── flags-to-review-card.tsx  # the flags with something to clean up or to fix
│   ├── rollouts-card.tsx         # the dated rollouts under way, then to come
│   ├── coming-up-card.tsx        # the licenses ending within 180 days
│   ├── billing-card.tsx          # this month's invoices and the subscriptions, on Billing
│   ├── invoices-to-handle-card.tsx # overdue, held or refused invoices, the longest waiting first
│   ├── trials-card.tsx           # the trials that run, the soonest to end first
│   ├── card-loading.tsx          # what a card of Billing shows while it reads
│   ├── usage-reports-card.tsx    # reports per day (chart) and per instance (table)
│   ├── flag-evaluations-card.tsx # evaluations per flag, and the flags nobody evaluates
│   ├── zones-card.tsx            # deployment zones and the release each one runs
│   ├── integrations-card.tsx     # service accounts, tokens, publishable keys, connectors
│   ├── recent-changes-card.tsx   # the audit trail, filtered for the tab
│   └── stories/dashboard.stories.tsx
├── logic/
│   ├── activity.ts               # the summary → the days each record of activity covers
│   ├── attention.ts              # the summary, or the health of billing → the attention lines of each tab
│   ├── invoices-to-handle.ts     # since when an invoice waits, and the order it gives
│   ├── offer-flags.ts            # the flags → the ones to review, and the rollouts that apply
│   ├── trials-ending.ts          # the instances and their subscriptions → the trials, by their end
│   └── format.ts                 # counts, quantities, days
├── search.ts                     # the ?range= and ?view= of the address
└── index.ts
```

The summary's query options, the standing of an instance and its badge are shared with the pages that show an instance beside something else, so they live in `app/src/domains/instance-standing/` (its README says what it offers). The files of `logic/` are pure functions over the summary. The components receive what they draw as props; only `dashboard-page.tsx` (the health of billing, and the billing capabilities for a lost connection), `recent-changes-card.tsx`, `invoices-to-handle-card.tsx`, `trials-card.tsx`, `customers-to-watch-card.tsx` and `offer-flags.tsx` read a query of their own.

## Data

**One request, computed by the API.** `GET /dashboard/summary?range=7d|30d|90d` (`getDashboardSummary`, `dashboardSummaryQueryOptions` of `@/domains/instance-standing`) answers the Customers and Integration tabs whole, the Offer tab but for its flags, and what Billing says of the month: the attention checks, the figures, the meters closest to their limit, the usage reports per day and per instance, the flags evaluated, the license mix and the licenses ending, the deployment zones, the integrations and billing. The API counts every row of the organization, so no figure is the first page of a list. The query spreads the options the generated client builds, so its key is the generated one with the period in it; it stays fresh for a minute, and nothing invalidates it.

**What the session may read.** The summary needs `read:customers`, `read:instances` and `read:licenses`, the three the home is made of. The other blocks follow the session's scopes: `featureFlags` and `billing` are absent when the session cannot read them, `zones` is empty, `integrations` carries only the parts the session may read (`tokens`, `publishableKeys`, `connectors`), the subscription facts of a License ending (`billingStatus`, `cancelAtPeriodEnd`) are blank without `read:billing`, and `attention.checked` names only the checks that ran. The views draw what is there and the attention card says what was checked. Billing figures appear when the summary carries them and billing is offered to the session (`useBillingScreenOffered`, `@/domains/billing`).

**Customers to watch.** The card of the Customers tab draws the first five of the "To watch" view of the Customers page: the same order, from the same reads (every instance, the subscriptions of `useInstancesBilling` and the standing of the summary, put together by `watchCustomers` of `@/domains/instance-signals`) under the same keys, so that the view then opens on what is already read. They are several pages on a large organization: the card waits for them on its own, and the page does not.

**Flags.** When the Offer tab opens, for a session the summary says may read flags, it reads the list of the flags page (`allFeatureFlagsOptions`) and the vouchers where billing offers them, and reads both with `@/domains/flag-signals`: the rank and the words are the flags page's. The evaluations are the summary's.

**Billing.** Where billing is offered the page reads the health of billing (`billingHealthQueryOptions`) whatever the tab: it is the attention of Billing, the lines of Customers about what a customer owes, and the count of both tabs. The rest is read when the tab opens. The invoices to handle are the ones that health counts as overdue, held or refused by the payment provider: their number is the health's, and their names come from one read of `GET /invoices` per reason it counts, as the API narrows a list by every filter at once, a page of 200 each, from the one that has waited longest. A push is counted after several failures, which the list does not say: the names are the oldest of the invoices whose push failed. The trials are the subscriptions of `useInstancesBilling`, named after the instances of the summary.

**Recent changes.** The last card of each tab reads the organization's audit trail (`globalAuditTrailQueryOptions`, `@/domains/audit-trail`), the last 300 events once the API has left out the reads, evaluations and reports that make up the bulk of a busy trail (`changesOnly`), so SDK traffic cannot empty the page, and keeps what happens to a customer on Customers (customers, exceptions, add-ons and vouchers of an instance, subscriptions), the catalogue on Offer (licenses, entitlements, flags, add-ons, vouchers), the money on Billing (invoices, payments, subscriptions, checkouts) and the rest on Integration (instances, tokens, keys, connectors, releases, zones, flags). A subscription or a payment method is news for both Customers and Billing, a flag for Offer and Integration; an invoice is on Billing alone. It draws without them when the audit trail fails.

## Behaviour

- **Period.** Nothing on Billing is counted over a period, so the control is not drawn there. Elsewhere the period applies to what is counted over time: customers and instances created, instances active or silent, usage reports accepted and refused, flag evaluations, the chart of reports per day. The attention checks keep their own horizons whatever the period: refused reports over the last 24 hours, licenses and tokens ending within 30 days.
- **Activity windows** (`logic/activity.ts`): the accepted usage reports come from the usage history; the refused reports, entitlement reads and flag evaluations from the audit trail. The organization keeps each for its own retention, so the API reads each from its own start, by whole calendar days: `range.usageHistoryFrom` / `usageHistoryDays` and `range.auditTrailFrom` / `auditTrailDays`. An instance is silent when it has neither in its record's window. The chart and its totals cover the days both records keep. When a retention cuts the period, the page says which record goes back how far, under the tabs, and every label that names a window names the days it covers ("over the last 7 days"). Customers and instances created keep the whole period.
- **Standing of an instance** (`app/src/domains/instance-standing/logic/standing.ts`): computed by the API over every meter of the instance, and carried by each row of `usageReports.byInstance` with the meter behind it (`standing`, `headline`). _At limit_ when a meter reached the most its grant allows (a hard limit, or a soft limit with its allowance used up): the next report is refused. _Watch_ when a meter is at or past the warning threshold of its grant, as the report path warns; an entitlement with no threshold never is. _Silent_ when the instance neither reported usage, accepted or refused, nor read an entitlement in the period. _Healthy_ otherwise. A meter at its limit ranks before one above its threshold, whatever their ratios. The fleet card lists every instance with its standing; the figures count the standings the API counted over the whole organization (`figures.instances.byStanding`). A periodic meter reads its current window, as the usage endpoints do: a window that closed without a report reads 0.
- **Attention lines** (`logic/attention.ts`): one line per finding, with its count and, where one exists, the page to act on. The page builds them once for every tab, so the count beside a tab is the total of its card. The card comes first on every tab and cannot be hidden. Customers: instances at a limit, near a limit, silent, not healthy, licenses ending within 30 days, instances on an archived version, subscriptions past due, invoices overdue and payment cards about to expire where billing is on. Offer: each archived version still in use, with the instances on it (Customers says the same one customer at a time, where the License is changed), and the flags that are on and were not evaluated over the days the audit trail keeps, a line it shares with Integration. A flag that is off is never counted as one nobody evaluates. Billing: a payment provider whose connection was lost (the billing capabilities say so: nothing reaches it, and invoices wait, until it is connected again), with the way to its connector for a session that may open it, what the health of billing counts (invoices held, refused by the payment provider, overdue, waiting for the accounting system or at odds with the provider, periods not closed, subscriptions past due) and a payment provider whose sync fails or leaves invoices behind, the most serious first; until the health is read the card waits, and a refusal is shown with a retry, never "all clear". Integration: refused reports, limits reached, silent instances, zones behind the latest release, tokens expiring within 30 days, meters near their limit, flags that are on and were not evaluated, instances not healthy. A tab with nothing to say lists what was checked and when.
- **Figures.** Customers: customers, instances (active in the period), instances at a limit, licenses ending within 180 days and, where billing is on, the amount invoiced this month; usage reports accepted otherwise. Integration: usage reports accepted and refused, instances that reported, flag evaluations, active tokens. Offer and Billing have none: their cards are the figures.
- **Layout.** The cards stack in one column below `xl` and sit in two columns from `xl` up; the figures keep three columns from `md` and five from `xl` (`md:grid-cols-3 xl:grid-cols-5`). On a phone the tabs slide, and the one the page is on is brought into sight; the cards keep to the screen and a wide table slides inside its card.

## Tests

- Unit tests (Vitest): `logic/__tests__/` and `__tests__/`. One file per module of `logic/` and one for the search (the standing's tests are with its domain): `format.test.ts` (the percentage, the compact and the metered figures, and `daysUntil`, which rounds up, on a past date, today and tomorrow in two time zones), `attention-shared.test.ts` (`meterMax`, `whenDays` on a fixed clock, the billing statuses, the "more" line and the checks that ran quiet), `attention-customers.test.ts` (three lines of a check, then one that counts the rest, and the lines of billing that need the health), `attention-integration.test.ts` (one line per check, in the order of the card) and `search.test.ts` (the range and the view of the address, and the defaults it leaves out). `summary-fixtures.ts` builds the summaries they read, `activity.test.ts` and `licenses-ending.test.ts` cover the windows and the Licenses ending, `attention-billing.test.ts` the lines of Billing (a lost connection first, where it leads, and that each count has its words), and `billing-lists.test.ts` the order of the invoices and of the trials, and `attention-offer.test.ts` and `offer-flags.test.ts` the lines, the flags and the rollouts of Offer. `components/__tests__/recent-changes.test.ts` says which tab an event is on.
- Stories: `app/src/features/dashboard/components/stories/dashboard.stories.tsx` (`Features/Dashboard/P0DashboardStories`): the Customers, Offer, Integration and Billing tabs on a busy day, a quiet day and an empty organization, fed by the summary builders of `app/e2e/app/_support/model/dashboard-summary.ts`.
- E2E: `app/e2e/app/dashboard/dashboard.customers.spec.ts` checks the customers to watch, with billing and without, and that the cards keep to a phone's screen. `app/e2e/app/dashboard/dashboard.offer.spec.ts` checks the Offer tab: its cards, where its lines lead, a session that may not read flags, and a phone in French. `app/e2e/app/dashboard/dashboard.billing.spec.ts` checks the Billing tab: its cards, where a line leads, a lost connection to Stripe and the way to its connector, that the count of each tab is its card's, no tab where billing is off or may not be read, a refused health, and a phone in French. `app/e2e/app/dashboard/dashboard.read.spec.ts` checks the redirect from `/`, the attention lines, the fleet, the Integration tab, the period in the address, the windows a retention cuts and their note, which a period within the retention drops, and the error state; its scenarios are in `app/e2e/app/dashboard/dashboard.scenarios.ts` and the mocked endpoint in `app/src/e2e/msw/dashboard-handlers.ts`. Other specs render the page too: `app/e2e/app/accessibility/accessibility.spec.ts` runs WCAG checks on it, `app/e2e/app/mobile/mobile.read.spec.ts` uses a phone-sized viewport and `app/e2e/app/i18n/i18n.locale.spec.ts` switches it to French.

## Public API

`app/src/features/dashboard/index.ts` exports `DashboardPage`, `readDashboardSearch` and the defaults of the search. Only `app/src/routes/dashboard/index.tsx` imports them, as routes are the only importers of a feature (see [Import rules](../../../docs/AI_CONTEXT.md#import-rules)); the route loads the summary with `dashboardSummaryQueryOptions` of `@/domains/instance-standing`. The cards and the logic are internal to the feature.
