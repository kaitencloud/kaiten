# Query key invalidation

TanStack Query holds the server state of the console. After a mutation, the screens
that show the changed data refetch because the mutation invalidates their queries by
key. This page says how keys are written and matched, which queries have no generated
key, and which helpers invalidate a group of queries. The whole write path is in
[data flow](../01-architecture/data-flow.md).

## Invalidate with a generated key

Use the key functions generated from the OpenAPI contract, exported by
`@/api-client/@tanstack/react-query.gen`. Do not write a key by hand.

```ts
import { listDeploymentZonesQueryKey } from '@/api-client/@tanstack/react-query.gen';

queryClient.invalidateQueries({ queryKey: listDeploymentZonesQueryKey() });
```

A hand-written key such as `['deployment-zones']` matches nothing: the queries are not
stored under it, and the invalidation fails silently. The table that does not refresh
after a mutation is the symptom.

A generated key is a one-element array that holds an object:

```ts
[{ _id: 'getLicense', baseUrl, path: { licenseSlug: 'starter' } }]
```

`_id` is the operation, `baseUrl` the client's base URL, and `path`, `query`, `body`
and `headers` appear only when the call has them. TanStack Query matches a key by
prefix and partially, so an invalidation reaches every cached query whose key
contains what the filter contains:

- `listReleasesQueryKey()` matches every cached release list, whatever `query` (cursor,
  limit) it was fetched with.
- `getLicenseQueryKey({ path: { licenseSlug } })` matches that license only.
- `[{ _id }]` matches every call of one operation. `invalidateLicenseDetails`
  (`app/src/features/licenses/queries/license-query-options.ts`) uses it to refresh the
  detail of every license, taking `_id` from the generated function so that the
  operation name is not typed again:

```ts
const [{ _id }] = getLicenseQueryKey({ path: { licenseSlug: '' } });
await queryClient.invalidateQueries({ queryKey: [{ _id }] });
```

`useEntitlementFormMutations` (`app/src/features/entitlements/hooks/`) reaches the same
goal with a `predicate` on `_id` for the entitlements of every license. For the usage
metrics of every instance, `invalidateInstanceUsage`
(`app/src/features/entitlements/queries/entitlement-usage-invalidation.ts`) does it with
`[{ _id }]`, when a combined entitlement is created, saved or deleted (its sum is computed
when it is read, so new sources or weights, or its absence, change what each instance
shows).

## Names of the generated functions

Every query operation generates `<name>QueryKey` and `<name>Options`, every mutation
generates `<name>Mutation`, and paginated operations also generate
`<name>InfiniteQueryKey` and `<name>InfiniteOptions`. `<name>` is the operation id in
`app/openapi.yaml`, in camel case. The ids are not uniform: the list of licenses is
`get-licenses`, so its key is `getLicensesQueryKey`, and the list of customers is
`list-customers`, so its key is `listCustomersQueryKey`. Read the exports instead of
guessing, after `pnpm run generate` (the file is git-ignored):

```bash
grep "^export const .*QueryKey =" app/src/api-client/@tanstack/react-query.gen.ts
```

The options of a list key are optional, so `listReleasesQueryKey()` covers the whole
list. A detail key requires `path`, and TypeScript rejects another shape.

| Reads | Key function |
| --- | --- |
| The list of releases | `listReleasesQueryKey()` |
| The list of licenses | `getLicensesQueryKey()` |
| The list of feature flags | `getFeatureFlagsQueryKey()` |
| The list of service accounts | `getServiceAccountsQueryKey()` |
| One customer | `getCustomerQueryKey({ path: { customerSlug } })` |
| One release | `getReleaseBySlugQueryKey({ path: { releaseSlug } })` |
| One deployment zone | `getDeploymentZoneBySlugQueryKey({ path: { deploymentZoneSlug } })` |
| One feature flag | `getFeatureFlagQueryKey({ path: { featureFlagSlug } })` |
| One instance | `getInstanceQueryKey({ path: { instanceSlug } })` |
| The entitlements of a license | `getLicenseEntitlementsQueryKey({ path: { licenseSlug } })` |

The API addresses a resource by its slug, so its path parameters are `customerSlug`,
`licenseSlug`, `featureFlagSlug` and so on, not an id. Only the metadata fields
(`/metadata-fields/{id}`) still take one.

## Lists are pages

A cursor-paginated list endpoint answers a page, `{ items, hasMore, nextCursor }`
(`PageRelease`, `PageDeploymentZone`, ...), and the query cache holds that page. Code
that reads or writes a cached list works on `items`, not on an array.

A screen that needs the whole list (to search, sort and page on the client) reads it
through `all<Entity>Options()` from `app/src/lib/api/all-pages-query-options.ts`, such
as `allReleasesOptions()` or `allCustomersOptions()`. Each spreads the generated options
and replaces only the `queryFn` with one that walks every page
(`app/src/lib/api/pagination.ts`), so the query keeps its generated key and
`listReleasesQueryKey()` still invalidates it. The cache then holds
`{ hasMore: false, items }` with every row.

A helper that takes what narrows the list (`allInvoicesOptions({ customerSlug })`,
`allHandoffOptions({ status })`) puts it in the generated key it spreads, so that two
scopes are two entries of the cache and one invalidation by the prefix
(`listInvoicesQueryKey()`, `listHandoffQueryKey()`) reaches them all.

The page walker validates the envelope (`items` array and boolean `hasMore`),
requires a non-empty cursor when more pages remain, and refuses any visited
cursor. A malformed response is a protocol error, never an empty list or a
silently truncated list. Pass the query's `signal` to both the walker and the
transport. GraphQL's `request(query, variables, signal)` forwards it to fetch;
cancellation stops the walk and TanStack Query handles it as cancellation,
rather than a normal business error.

One GraphQL document can carry the page of several lists, each with a cursor of its own.
`GetCatalogPrices` does (`catalogPricesQueryOptions`, in the billing domain): the license
versions and the add-on versions with their prices. `fetchAllPages` walks one list, so that
query drives one walk for each list (`startPageWalk`, and `takePage` for each page, which
checks the envelope as `fetchAllPages` does) and asks again only for the lists that have
more, through the `@include` variables of the document, until every one is read to its end.

## Queries without a generated key

GraphQL queries, and queries that combine several requests, have no generated key.
Export the key next to the query options as a `*BaseQueryKey` constant, and invalidate
through that constant.

```ts
// app/src/domains/customer-management/queries/use-customers-with-instances.ts (abridged)
export const customersWithInstancesBaseQueryKey = [
  'customers',
  'with-instances',
] as const;

export const customersWithInstancesQueryOptions = queryOptions({
  queryKey: customersWithInstancesBaseQueryKey,
  queryFn: async () => { /* walks every page of the GraphQL list */ },
});
```

Other examples are `instancesWithRelationsBaseQueryKey`
(`app/src/domains/customer-management/queries/`), `licensesWithInstancesBaseQueryKey`
(`app/src/features/licenses/queries/`), and `webhooksBaseQueryKey`,
`webhookMessagesListBaseQueryKey` (a webhook's recent messages) and
`webhookMessageBaseQueryKey` (one message with its payload)
(`app/src/features/webhooks/queries/`). The two message keys have second
segments of their own, `messages-list` and `messages`, so that invalidating one
never reaches the other. `['webhooks']` is a prefix of both, so the list of
webhooks is invalidated with `exact: true`: a write to a webhook does not change
its deliveries. The dashboard's summary
(`app/src/domains/instance-standing/queries/dashboard-summary.ts`) spreads the options the
generated client builds for `getDashboardSummary`, so its key is the generated one,
with the period in it, and every page that reads a period shares one entry with the dashboard. No mutation invalidates it: it is a read over the whole
organization that stays fresh for a minute and is read again on the next visit.

The entries of one audit-trail event (`app/src/domains/audit-trail/queries/event-audit-trail.query-options.ts`)
have no generated key either. `eventAuditTrailBaseQueryKey` is the prefix of the page of an
event and of all of it, each under the event name, so one event or every event can be
invalidated. Nothing invalidates them today: they are a read of a record the API appends to,
read again on the next visit.

## Entities read through REST and GraphQL

An entity that a screen reads through both REST and GraphQL has two sets of queries,
and a mutation invalidates both. The customers of the list come from the GraphQL
query above, which adds each customer's instance count and license types, and the
detail comes from REST. `invalidateCustomerQueries` covers the three:

```ts
// app/src/domains/customer-management/queries/customer-query-invalidation.ts
export async function invalidateCustomerQueries(
  queryClient: QueryClient,
  customerSlug?: string,
) {
  const invalidations: Array<Promise<void>> = [
    queryClient.invalidateQueries({ queryKey: listCustomersQueryKey() }),
    queryClient.invalidateQueries({
      queryKey: customersWithInstancesQueryOptions.queryKey,
    }),
  ];

  if (customerSlug) {
    invalidations.push(
      queryClient.invalidateQueries({
        queryKey: getCustomerQueryKey({ path: { customerSlug } }),
      }),
    );
  }

  await Promise.all(invalidations);
}
```

## Helpers for a group of queries

When a mutation affects several queries, write one helper per entity that invalidates
them, and call it from every mutation of that entity: a query added later is then
invalidated in one place. Helpers live in the `queries/` folder of their feature or
domain, usually in a `*-query-invalidation.ts` file (the license helpers sit in
`license-query-options.ts`), and take the `QueryClient` and, when a detail exists, its
slug:

| Helper | Invalidates |
| --- | --- |
| `invalidateCustomerQueries(queryClient, customerSlug?)` | The customers, in REST and GraphQL, and the customer's detail |
| `invalidateInstancesListQueries(queryClient)`, `invalidateInstanceQueries(queryClient, instanceSlug)` | The instances, in REST and GraphQL, the customers that derive from them, and the instance's detail |
| `invalidateReleaseQueries(queryClient, releaseSlug?)` | The releases, components and deployment zones, the release overview, and the release's detail |
| `invalidateLicenseQueries(queryClient, licenseSlug?)` | The license lists and families, the license's detail and entitlements, then refetches them |
| `invalidatePublishableKeyQueries(queryClient)` | The list of publishable keys, with the revoked ones and without |
| `invalidateFeatureLists(queryClient)`, `invalidateFeatureQueries(queryClient, featureSlug)`, `invalidateFeatureHistory(queryClient, featureSlug)`, `forgetDeletedFeatureQueries(queryClient, featureSlug)` | After a Feature is created: the list of Features. After a write to one: the lists, the page of the Feature and its history, a change of target or of stage being an entry of it. After a change of stage, which answers with the Feature: the lists and the history, the page being put from the answer. After a delete: the lists, then the page and the history dropped once the page was left. The lists are always read again, though none is on screen (`refetchType: 'all'`), since the route's loader serves the cache |
| `invalidateReleaseChoices(queryClient)` | The releases, in REST (the list a link of a Feature or a change of stage chooses from) and GraphQL (the list of the releases' page), after a link, a withdrawal or a change of stage refused because the release is gone. A refused link or withdrawal is said without waiting for it |
| `invalidateWebhookQueries(queryClient)` | After a create, an update or a delete: the list of webhooks and the delivery history (both exact) and the webhooks' details (by prefix), not their message lists nor their messages |
| `removeWebhookQueries(queryClient, webhookId)` | After a delete: removes, rather than invalidates, the webhook's detail, message lists and messages |
| `invalidateNotificationFeedQueries(queryClient)`, `invalidateAttioQueries(queryClient)` | The notification feed and the Attio connector |
| `invalidateWebhookDeliveryQueries(queryClient, webhookId, messageId)` | After a resend: the delivery history, the webhook's message lists and the message, not the list of webhooks |
| `invalidateWatchedDeliveryQueries(queryClient, messages)` | Every 3 s while `useDeliveryWatch` waits for the attempts of the messages resent: the delivery history once, the message lists of each of their webhooks once, and each message. Only the queries on screen refetch; the others are marked stale, and are read when shown again (the watch reads outside the cache a message whose attempts no query on screen shows). When a dialog closes after a resend, the watch reads the lists of the webhooks it resent to without attempts and the history again, and marks the lists read with attempts, the dialog's own, stale without reading them |
| `invalidateInstanceBillingQueries(queryClient, instanceSlug)`, `invalidateInvoiceQueries(queryClient, invoiceId?)`, `invalidateLicensePriceQueries(queryClient, licenseSlug)`, `invalidateBillingSettingsQueries(queryClient)` | An instance's subscription, upcoming invoice and invoices (and the instance itself, and the Billing column of the lists of instances), the invoices and the handoff queue (and the Billing column of the lists of instances, since settling an invoice can end PAST_DUE), the prices of a license version (and the license versions read with their prices, `licensesWithPricesBaseQueryKey`), the billing settings and capabilities |

They live in `app/src/domains/customer-management/queries/`,
`app/src/features/releases/queries/`, `app/src/features/licenses/queries/`,
`app/src/features/webhooks/queries/`, `app/src/features/publishable-keys/queries/`, `app/src/domains/feature-catalog/queries/` (all of the Features' but
`forgetDeletedFeatureQueries`, in `app/src/features/feature-catalog/queries/`), `app/src/features/notifications/queries/`,
`app/src/features/connectors/attio/queries/` and `app/src/domains/billing/queries/`.

Some release-area mutations invalidate keys directly instead of calling
`invalidateReleaseQueries`. The deployment-zone hooks in
`app/src/features/deployment-zones/hooks/` invalidate `listDeploymentZonesQueryKey()`
and repeat `releaseManagementOverviewBaseQueryKey` by hand, and the component form
(`app/src/domains/release-management/component-catalog/hooks/use-component-form.ts`)
invalidates `listComponentsQueryKey()`. New code calls the helper; `invalidateReleaseChoices`,
which lives in a domain and so cannot call it, repeats
`releaseManagementOverviewBaseQueryKey` too.

A helper that several features need lives in a domain, because a feature cannot import
another feature (see [import rules](../AI_CONTEXT.md#import-rules)). The customers'
rows derive from instances, so a mutation of an instance also refreshes them:
`invalidateInstancesListQueries` calls `invalidateCustomerQueries`. The instances and
connectors features import these helpers from `@/domains/customer-management`.

## After a mutation

A mutation invalidates in `onSuccess`, awaits the invalidation, then shows the toast
and navigates. Returning a promise from `onSuccess` keeps the mutation pending until the
refetch of the active queries ends, so a submit button stays disabled and the next
screen does not open on stale data.

```ts
// app/src/features/service-accounts/hooks/use-service-accounts-mutations.ts (abridged)
const invalidateServiceAccounts = async (
  queryClient: QueryClient,
  serviceAccountSlug?: string,
) => {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: getServiceAccountsQueryKey() }),
    serviceAccountSlug
      ? queryClient.invalidateQueries({
          queryKey: getServiceAccountQueryKey({ path: { serviceAccountSlug } }),
        })
      : undefined,
  ]);
};

useMutation({
  ...deleteServiceAccountTokenMutation(),
  onSuccess: async (_data, { path }) => {
    await invalidateServiceAccounts(queryClient, path.serviceAccountSlug);
    toast.success(t('Pages.Integrations.ServiceAccounts.Token.revokeSuccess'));
  },
  onError: handleMutationError,
});
```

The slug comes from the `variables` of the mutation, second argument of `onSuccess`.
Showing the error is covered in [error handling](./error-handling.md).

- A mutation can also write its response into the cache with `setQueryData`, so the
  screen updates before the refetch returns. `useEntitlementFormMutations` prepends
  the new entitlement to the cached list, then invalidates the list.
- Callbacks passed to `useMutation` run before those passed to `mutate(variables, { ... })`,
  and the latter do not run if the component has unmounted.
- A delete can update the list before the server answers. See
  [optimistic delete](./error-handling.md#optimistic-delete).

## After a delete: forget the detail

Invalidating the detail query of an entity that the server has just deleted refetches
a row that no longer exists. The API answers 404, and React Query retries the fetch
three times with backoff before it fails. For customers, instances, releases and Features, the
delete removes the detail from the cache and invalidates only the lists:
`forgetDeletedCustomerQueries` and `forgetDeletedInstanceQueries` in the domain's
`queries/` folder, and `forgetDeletedFeatureQueries` in
`app/src/features/feature-catalog/queries/`, which also drops the history of the Feature, and
`forgetDeletedReleaseQueries` in `app/src/features/releases/queries/`, which the page of a release
calls once it was left and its delete mutation calls for a release no page shows.

Call one of them only once nothing observes the detail any more. Removing a query that
still has an observer only makes it fetch the deleted row again on the next render.
The customer detail page
(`app/src/features/customers/components/customer-detail/customer-detail-page-content.tsx`)
navigates to `/customers` first, then calls `forgetDeletedCustomerQueries`. The delete of a
Feature (`useDeleteFeature`) does the same from its page and from its row, and asks the
lists to be read again though none is on screen, so that the list it goes to is not drawn
from a cache that still holds the Feature.
