# Dialog via route

A create or edit dialog can have its own URL. `/customers/new` shows the customers page with the creation dialog open, and closing the dialog goes back to where it was opened from, `/customers` when the address was opened directly. A route renders the dialog; no `useState` decides whether it is open.

- The URL can be shared and bookmarked, and the back button closes an open dialog.
- When the route tree loads the page data before the dialog route renders (see [Where the dialog route sits](#where-the-dialog-route-sits)), the page under the dialog has no loading state: its data is already in the TanStack Query cache.
- Create dialogs work the same way. An object that exists is edited in place on its page: see [editing in place](./editing-in-place.md).

The convention that a small create or edit form gets a route-driven dialog is in [AI_CONTEXT.md](../AI_CONTEXT.md#conventions). This page says how to build one.

## Dialog or full page

Decide this first.

A dialog route fits when:

- the task is short, focused and self-contained;
- the user gains from keeping the page underneath (its scroll, its filters, its selection);
- closing should lead back to the list or the detail page it came from;
- the flow needs no heavy tabs, wizard or secondary navigation.

A full page fits when:

- the flow has several steps, is long, or needs several areas of information;
- the user often compares, copies or consults data outside the form;
- the content needs a rich layout (cards, local tabs, sub-dialogs, inline editing);
- the screen has to live on its own, with its own context.

If a dialog only works by stacking tabs, a wizard or nested dialogs, it is a page.

In the code, `/customers/new`, `/integrations/service-accounts/new`, `/catalog/features/new`, `/releases/deployment-zones/$zoneSlug/deploy` and the six dialogs of a subscription, `/customers/instances/$instanceSlug/billing/subscribe`, `/cancel`, `/plan-change`, `/terms`, `/attach-addon` and `/redeem-voucher`, are dialog routes. The last six stand over a tab: the layout route (`billing/route.tsx`) draws the Billing tab and renders the `Outlet`, so that the tab stays where it was behind the dialog, and the `index` route beside it renders nothing. The two dialogs of the publishable keys, `/integrations/publishable-keys/new` and `/integrations/publishable-keys/$keyId/edit`, stand over the list the same way, and keep the search of the list (`?includeRevoked`) when they close. The three dialogs that link a Feature, `/catalog/features/$featureSlug/link-flag`, `/link-entitlement` and `/link-release`, stand over the page of the Feature, which has no tabs, the same way, and keep the search of the address; they read what they offer themselves, so that their address opens too, and say so in the dialog when nothing is left to link. The dialogs that link a flag and an entitlement to a Feature, `/feature-flags/$featureFlagSlug/link-feature` and `/catalog/entitlements/$entitlementSlug/link-feature`, stand over the Overview of the flag or of the entitlement, pages with tabs, so their routes [render the page](#the-dialog-route-renders-the-page); each says when there is no Feature to offer, and that of a flag which Feature it already serves. The dialog that links a release to a Feature, `/releases/$releaseSlug/link-feature`, stands over the Overview of the release the same way. `/releases/new` (a multi-step form), `/feature-flags/new`, `/catalog/entitlements/new`, `/catalog/licenses/new` and the create and edit pages of a webhook, `/integrations/webhooks/new` and `/integrations/webhooks/$webhookId/edit` (a catalogue of 132 events to choose from), are full pages.

## A dialog route

The component renders the dialog, always open. Its `onOpenChange` leaves the dialog: back to where it was opened from, or to the page beneath when the address was opened directly ([Leaving the dialog](#leaving-the-dialog)).

```tsx
// app/src/routes/releases/deployment-zones/new/index.tsx
import { createFileRoute } from '@tanstack/react-router';
import { DeploymentZoneFormDialog } from '@/features/deployment-zones';
import { useRouteDialog } from '@/hooks/use-route-dialog';

export const Route = createFileRoute('/releases/deployment-zones/new/')({
  component: NewDeploymentZoneDialog,
  pendingComponent: () => null,
});

function NewDeploymentZoneDialog() {
  // The path of this route, not the router's current one: the dialog is still drawn while the page
  // the person went back to loads, and it must not take that page for its own address.
  const dialog = useRouteDialog({ pathname: Route.fullPath });
  // The list is the page beneath the dialog, and a creation returns to it.
  const backToList = () => {
    dialog.leave({ to: '/releases/deployment-zones' });
  };

  return (
    <DeploymentZoneFormDialog
      open
      onSuccess={backToList}
      onOpenChange={(open) => {
        if (!open) {
          backToList();
        }
      }}
    />
  );
}
```

A dialog about one entity needs it. `beforeLoad` reads it from the cache (or loads it), turns a missing entity into a not-found page and puts it in the route context:

```tsx
// app/src/routes/releases/deployment-zones/$zoneSlug/deploy.tsx (abridged)
export const Route = createFileRoute(
  '/releases/deployment-zones/$zoneSlug/deploy',
)({
  component: DeployReleaseDialogRoute,
  pendingComponent: () => null,
  beforeLoad: async ({ context, params: { zoneSlug } }) => {
    const zones = await context.queryClient.ensureQueryData(
      deploymentZonesQueryOptions,
    );
    const zone = zones?.items.find((z) => z.slug === zoneSlug);

    if (!zone) {
      throw notFound();
    }

    return { deploymentZone: zone, getTitle: () => zone.name };
  },
});

function DeployReleaseDialogRoute() {
  const { deploymentZone } = Route.useRouteContext();
  // …renders <DeployReleaseDialog deploymentZone={deploymentZone} open … />
}
```

## Where the dialog route sits

The dialog is drawn over a page. What draws that page depends on the route tree.

### The layout route renders the page

When the parent path has a single page, its layout route (`route.tsx`) renders the page and an `<Outlet />`. The dialog routes below it render only the dialog, and the page stays mounted underneath.

```txt
routes/releases/deployment-zones/
├── route.tsx               # loader, DeploymentZonesPageContent around <Outlet />
├── new/index.tsx           # dialog only
├── $zoneSlug/edit.tsx      # redirect to the page of the zone, where it is edited in place
└── $zoneSlug/deploy.tsx    # dialog only
```

```tsx
// app/src/routes/releases/deployment-zones/route.tsx (abridged)
function DeploymentZonesLayout() {
  return (
    <DeploymentZonesPageContent>
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </DeploymentZonesPageContent>
  );
}
```

`app/src/routes/releases/components/` is built the same way. The detail page of a zone is in `deployment-zones_/$zoneSlug/`: the trailing underscore keeps that route out of the `deployment-zones` layout, so the detail page is not drawn inside the list page.

A trailing underscore detaches the route from the sibling layout and from that layout's `beforeLoad` too: the route is re-parented to the nearest enclosing layout above (`/releases` for `deployment-zones_`, the root for `integrations/webhooks_`, since `integrations/` has no layout of its own). A guard the sibling layout declares does not run for it, so the route declares it again. The webhooks form pages, `webhooks_/new` and `webhooks_/$webhookId/edit`, do: they call `requireWebhooksServed` from `@/domains/webhooks`, the guard the `webhooks` layout calls.

### The dialog route renders the page

When the parent path has several pages, its layout cannot render one of them around the others. `/customers` has two: the customers page and, under `/customers/instances`, the instances page. The layout route only loads data and renders the `Outlet`. Each page route renders its page, and a dialog route renders the same page again with the dialog as its `children`.

```txt
routes/customers/
├── route.tsx                    # loader, <Suspense><Outlet /></Suspense>
├── index.tsx                    # CustomersPageContent
├── new/index.tsx                # CustomersPageContent + the creation dialog
├── instances/
│   ├── route.tsx                # <Suspense><Outlet /></Suspense>
│   ├── index.tsx                # InstancesPageContent
│   └── new/index.tsx            # InstancesPageContent + the creation dialog
└── $customerSlug/…              # detail page, see below
```

```tsx
// app/src/routes/customers/new/index.tsx (abridged)
function NewCustomerRoute() {
  const dialog = useRouteDialog({ pathname: Route.fullPath });
  // The list is the page beneath the dialog.
  const backToList = () => {
    dialog.leave({ to: '/customers' });
  };
  // Land on what was just created, in the place of the dialog's entry.
  const openCreatedCustomer = (customer: Customer) => {
    if (!customer.slug) {
      backToList();
      return;
    }

    dialog.replaceWith({
      to: '/customers/$customerSlug',
      params: { customerSlug: customer.slug },
    });
  };

  return (
    <CustomersPageContent>
      <CustomerFormDialog
        open
        onSuccess={openCreatedCustomer}
        onOpenChange={(open) => {
          if (!open) {
            backToList();
          }
        }}
      />
    </CustomersPageContent>
  );
}
```

`CustomersPageContent` renders its `children` after the page. The layout loader has already put the customers in the cache, so the page renders without a loading state. `app/src/routes/integrations/service-accounts/` follows this shape too: its layout loader loads the service accounts.

The instances page has the same route shape but is not preloaded. `/customers/instances` has no loader, and `InstancesPageContent` reads its data with `useInstancesWithRelations`, a plain `useQuery` under its own key. Opening `/customers/instances/new` directly renders the page with an empty table until the data arrives.

### A detail page and a child dialog

A detail page is a layout route that loads the entity and renders the detail page around an `<Outlet />`. A child route opens a dialog over it and reads the entity from the cache the parent has warmed. Leaving the dialog goes back to where it was opened from, or, when the address was opened directly, takes the place of its own entry with the parent's detail page.

```txt
routes/customers/$customerSlug/
├── route.tsx                    # detail page, <Suspense><Outlet /></Suspense>
├── index.tsx                    # empty index route
├── edit.tsx                     # old edit link: redirect to the detail page
└── instances/new/index.tsx      # dialog route
```

`app/src/routes/releases/$releaseSlug/deploy.tsx` is another child dialog of a detail page.

## Editing an object: in place, and `?mode=configure`

An object that exists is edited on its detail page, one field at a time, where the field is shown: see [editing in place](./editing-in-place.md). Its Overview tab is the edit screen, so there is no Edit button, no edit dialog and no create form opened again in an edit mode. Customers, instances, deployment zones, entitlements, add-ons, published vouchers, the commercial terms of a license version and the general fields of a feature flag are edited this way.

What is not a field stays out of it: a structured editor (a list, rules) keeps a place of its own. The one left behind a search parameter is the configure page of a feature flag, which edits its variants, its default variant and its targeting rules. The detail layout route validates `mode` and draws that page in place of the detail page while it is `configure`:

```tsx
// app/src/routes/feature-flags/$featureFlagSlug/route.tsx (abridged)
const featureFlagDetailSearchSchema = z
  .object({
    mode: z.enum(['configure']).optional(),
  })
  .loose();

function FeatureFlagDetailRouteLayout() {
  const { featureFlagSlug } = Route.useParams();
  const search = Route.useSearch();
  const { data: featureFlag } = useSuspenseQuery(
    featureFlagQueryOptions(featureFlagSlug),
  );

  if (search.mode === 'configure') {
    return <FeatureFlagConfigurePage featureFlag={featureFlag} />;
  }

  return (
    <FeatureFlagDetailPageContent featureFlag={featureFlag} featureFlagSlug={featureFlagSlug}>
      <Suspense fallback={null}>
        <Outlet />
      </Suspense>
    </FeatureFlagDetailPageContent>
  );
}
```

- **Opening.** The action that opens it names what it edits, and is a link to the detail route with `search={{ mode: 'configure' }}` (`features/feature-flags/components/feature-flag-detail/feature-flag-detail-header.tsx`).
- **Other search parameters.** `.loose()` keeps the keys the schema does not name instead of stripping them (a plain `z.object` drops them), so the parsed search still carries any other parameter of the URL.
- **A small structured editor** opens from local state instead, as the sources of a combined entitlement do (`EntitlementSourcesDialog`, from an "Edit sources" button on its Sources card): it has no address, like the icon dialog of an entitlement.
- **Old URLs.** The edit addresses that existed (`/customers/$customerSlug/edit`, `/customers/instances/$instanceSlug/edit`, `/releases/deployment-zones/$zoneSlug/edit`) redirect to the detail page, in the place of their entry. A `?mode=configure` left in an old link of another object is ignored: the page shows.

A nested entity can open from a search parameter of its tab in the same way, in a drawer: the Prices tab of a license version opens the drawer of a price from `?price=new` and `?price=<id>`. The tab reads the parameter, so a link can open it and the back button closes it; a link that cannot open it (an unknown id, a published version) is replaced by the tab, once what decides it is known. The drawer is left by the rule of [Leaving the dialog](#leaving-the-dialog): the hook is given the router's current pathname and the parameter as the address holds it, and the page beneath is the tab without the parameter.

The Entitlements tab of an instance opens two drawers in this way: `?history=<entitlementSlug>`, the usage history of an entitlement, and `?resources=<entitlementSlug>`, the resources of an entitlement that counts per resource (`EntitlementResourcesDrawer`, drawn by `InstanceDetailEntitlementsTab`). Each has its own `useRouteDialog` and is left through it: back to where it was opened from, or, when the address was opened directly, the page it stands over, without the parameter, in the place of its entry (the tab for every address the console writes; an address typed over another page of the tab keeps that page). The link of a resource in the list opens the history of that one resource (`?history=<entitlementSlug>&resource=<key>`) and stays a plain link, which adds an entry: that history is left for the list of the resources, and the list for the tab.

## Where the focus goes when the dialog closes

A dialog gives the focus back to what opened it. A route dialog is opened by a link, and the navigation that opens or closes it draws the page again, so the link it remembers is often gone and the focus would fall to `<body>`. `DialogContent` (`components/ui/dialog.tsx`, with `components/ui/use-dialog-final-focus.ts`) therefore asks `lib/dialog-opener.ts` for the control the person used last, a link or a button, and watches the focus for a moment after the dialog closes: when it is lost, it goes to the control that looks like the one that was used (same address and same name), and to the title of the page (`h1`) when there is none, as after a create that leads to the new page or an action whose button is gone. A person who pressed a key or clicked since keeps the focus where they put it. A dialog that passes its own `finalFocus` keeps it.

The last control used is noted by two listeners that `main.tsx` starts once (`trackLastUsedControl`), because a click that opens a route dialog happens before the dialog exists. The control is believed until the person uses something else, however long the dialog takes to open: a dialog opened from the answer of a request to a payment provider can take seconds. A button that starts such a request is disabled while it is out, so that a second click cannot start a second one, and keeps the focus meanwhile (`focusableWhenDisabled`). A story or a test that renders a dialog without `main.tsx` has no tracking, and the dialog then remembers only what holds the focus when it opens.

## A session that may not use the dialog

The buttons that lead to a dialog are hidden from a session whose scopes do not cover what the dialog sends, but its address can be opened by hand. A dialog that draws nothing for such a session would leave the page behind it with a breadcrumb that ends in "New" and no word of why, so it calls `useLeaveRestrictedDialog(access, close)` (`@/domains/billing`) before it returns `null`: a toast says the session may not, and the dialog is left, as by a Cancel (`close` is the dialog's `leave`), which takes the address back to the page it was opened from. A full page form says it with `ActionGate`'s restricted state instead. Nothing is said while the token is still being read.

## Avoiding a flash

| Element | Purpose |
| --- | --- |
| `pendingComponent: () => null` on a dialog route | The router shows its default pending component (`RoutePending`, set in `app/src/main.tsx`) in place of a route that loads slowly. A dialog route shows nothing instead. |
| `<Suspense fallback={null}>` around the `<Outlet />` | A dialog that suspends, for example while it reads a query, does not trigger a fallback higher up that would blank the page. |
| `ensureQueryData` in the layout route's `loader` | The page data is loaded before the first render. A query already in the cache returns at once. |
| `useSuspenseQuery` in the components | Reads from the cache, with no request when the data is there. |
| Fields that do not suspend | The form fields are imported statically (see [forms](./forms.md#building-blocks)), so a dialog opens on its form and not on a skeleton held for 300 ms. |

## The dialog shell

`StackedFormDialog` (`app/src/functionals/stacked-form-dialog/`) is the shell of the create and edit dialogs. It renders a title, a scrolling body that shows a skeleton while its content suspends, and a footer. The form puts its buttons in the footer with `StackedFormDialogFooter`. Closing with unsaved changes asks for confirmation (`confirmOnClose`, on by default). A form can tell the dialog it has no changes with `StackedFormDialogDirtyState`, and the simple create and edit dialogs pass `confirmOnClose={false}`. With `stacked`, the dialog becomes the stage of a multi-step form.

```tsx
// app/src/features/customers/components/customer-form-dialog.tsx (abridged)
export function CustomerFormDialog({
  open,
  onOpenChange,
  customer,
  onSuccess,
}: CustomerFormDialogProps) {
  const { t } = useTranslation();

  return (
    <StackedFormDialog
      confirmOnClose={false}
      open={open}
      onOpenChange={onOpenChange}
      title={
        customer
          ? t('Pages.Customers.Mutation.titleUpdate')
          : t('Pages.Customers.Mutation.titleNew')
      }
    >
      <CustomerForm
        customer={customer}
        onCancel={() => onOpenChange(false)}
        onSuccess={onSuccess ?? (() => onOpenChange(false))}
      />
    </StackedFormDialog>
  );
}
```

`FormDialog` (`app/src/components/dialog/`) is a compound shell for compact or specialised dialogs that do not need the stacked one.

### The form's `onSuccess`

The form takes an optional `onSuccess` callback. The dialog passes one, and the route decides where to go next: `customers/new` lands on the customer it created, `deployment-zones/new` leaves for the list. Without a callback the form navigates to the list itself.

```tsx
// app/src/features/customers/components/customer-form.tsx (abridged)
function handleSuccess(savedCustomer: Customer) {
  if (onSuccess) {
    onSuccess(savedCustomer);
    return;
  }

  backToList();
}
```

### Leaving the dialog

Closing a dialog, or saving it, leaves its address. A plain `navigate` adds an entry to the history, so the back button of the page it leads to leads into the dialog (after a creation, an empty "New" dialog; after a save, the form with the values just saved) and the page is in the history twice. A dialog opened from a tab or a list would also leave the person on a fixed page and not where they came from. The dialog routes therefore leave with `useRouteDialog`, which goes back to where the dialog was opened from. Two panels do not, and are named at the end of this section.

`useRouteDialog` (`@/hooks/use-route-dialog`) holds that rule. It is given the address of the dialog, its path and the search parameters it holds, and returns two functions:

- `leave(toPageBeneath)` goes back when the console's history holds an entry below the dialog's (`router.history.canGoBack()`: each entry carries the index the router gave it, which a push raises and a replace keeps, so a reload keeps it and an address opened directly starts at 0). That entry is where the dialog was opened from: the list for a dialog opened over it, the tab for one opened from the tab, the page for one opened from the page. With no entry below, the address was opened directly (a link, a typed address): the dialog replaces its own entry with the page drawn beneath it, which is then the only entry of the console.
- `replaceWith(page)` replaces the dialog's entry with another page, as the page of what a creation created.

Cancel, Escape, the cross, a press outside the dialog, the Close or Done button of a view and a session that may not use the dialog (`useLeaveRestrictedDialog`, given the dialog's close) all call `leave`. So does a save that leads back to the page beneath: an edit, a deploy, a change of plan, a creation that returns to its list or to its tab. A creation that lands on the page of what it created (a customer, an instance, an add-on, a Feature) calls `replaceWith`, so that the new page takes the place of the dialog's entry.

Both functions do nothing unless the router is still at the dialog's address when they are called, and nothing while a back that `leave` asked for waits for the browser's answer: a Cancel pressed twice in one task goes back once. The answer of a write can come after the person pressed the back button or followed a link, and must not take them back to the dialog's page: they stay where they went, and the toast and the refreshed lists tell them, even while the page they went to is still loading. A person who pressed Back and then Forward before the answer is at the dialog's address, in a dialog that has just opened, and the answer acts on that one: it replaces it with the page of what a creation created, or leaves it for an edit. The Forward button reopens a dialog that was left with Cancel in the same way, with none of what was typed, since its entry is left and not replaced. The two functions are built at every render: an effect never lists them among its dependencies.

#### The page beneath

The page beneath is the address of the dialog without what opens it. It is given as the options of a navigation, and is the page the dialog replaces its entry with when no entry is below it.

- A dialog opened by a search parameter keeps the path and the other search parameters, and drops the parameter and the ones that only live with it: the history drawer of an entitlement drops `from`, `to` and `resource` (which narrows the history to one resource) with `history`. It never leads to the root of the record when the dialog stands over a tab.
- A dialog with a path of its own leads to the page its route draws beneath it, with the search that page keeps: the dialogs of the publishable keys give `search: (previous) => previous`, so that `?includeRevoked` stays.

#### The address given to the hook

- A dialog with a path of its own gives its own path, which does not move while it is open. With no param in the path it is `Route.fullPath`, as in the samples above. With a param it is the path built from the route's params, as the router gives them:

  ```tsx
  // app/src/routes/customers/instances/$instanceSlug/entitlements/exceptions/new.tsx (abridged)
  const { instanceSlug } = Route.useParams();
  const dialog = useRouteDialog({
    pathname: `/customers/instances/${instanceSlug}/entitlements/exceptions/new`,
  });
  ```

  Never the `Route.fullPath` of a path that has a param: it holds `$instanceSlug`, which no address equals, and the close would do nothing. Never the router's current pathname either: while the page the person went back to loads, the dialog is still drawn, with the location the router has reached, so an answer that lands then would take wherever the person went for the dialog's address.
- A dialog opened by a search parameter stands over whichever path of its page the person is on, a tab for instance. It is given the router's current pathname and the parameter with its value as text, as the drawers of the Entitlements tab of an instance do (`useRouterState({ select: (state) => state.location.pathname })` and `{ history: entitlementSlug }`). The parameter is what tells the dialog open. The value is the slug or the id as the address holds it, `'true'` for a flag, and `''` while the parameter is absent, since the hook is called at every render and an absent parameter never matches.

The hook compares addresses as the router matches them: without regard to capitals, to the slashes at the end of a path or to the way the address encodes a character, and a search value as the text the router's parser reads, so that a slug such as `2024` or `true`, which the router writes between quotes, is the same value. A path is given as the router reads it, with its params decoded, and a search value as text; nothing is encoded or quoted by hand. The one thing it cannot tell is a param that itself holds a percent sign followed by two hex digits: the hook decodes the path of the browser and the path it is given, so that a path built from decoded params is decoded once more. No record of Kaiten has such a slug, which the API holds to lower-case letters, digits and hyphens.

#### What stays a replace

A person leaving a dialog goes back. What the console itself does when it reads an address stays a replace, because a back there would throw the person out of the page they have just come to:

- an address that cannot open what it names: `<Navigate replace>` for a `?history=`, a `?resources=` or a `?grant=` that names nothing, and the family settings dialog of `/catalog/licenses`, whose `onFamilyMissing` the route answers with `navigate({ replace: true, … })`;
- a redirect: the `/edit` aliases, and the edit of a revoked publishable key;
- more widely any drop the code makes when the address is read, before the person did anything in the dialog.

A write that the API refuses, where the dialog then closes by itself and a local dialog says why, is not that case. A version frozen meanwhile ends the person's own write in the grant dialog of an add-on and in the price drawers of an add-on and of a license version: the refusal ends like a close, by `leave`, and the local dialog is shown over the tab the person comes back to. It holds because those dialogs are opened from their own tab or by their address, never from another page.

#### A dialog that hands over to another

The overlap alert of the exception dialog (`exceptions/new`) links to the revoke dialog of the conflicting exception. That link is the router's own `<Link replace>`, so that it takes the place of the first dialog's entry and the second is left for the tab, not for an emptied first dialog.

#### A dialog that shows what was done

Some dialogs do not leave at their write: they show what was done (a subscription started, a subscription canceled, a voucher redeemed, a publishable key created) and wait for the person. Their Close or Done button, Escape, the cross and a press outside are `leave`.

A link in that view is the person leaving a dialog that is done with. When it leads elsewhere, it takes the place of the dialog's entry, so that Back from where it leads returns to where the dialog was opened from and not to the form of a write that is done: the invoice links of the started and of the canceled subscription are the router's own `<Link replace>`, with no click handler of ours, so that a click with ctrl, cmd or shift held still opens a tab and leaves the dialog alone. A link of such a view to the page beneath is a close: it keeps its `href`, and its click handler calls `event.preventDefault()` and `leave` for a plain left click only (`event.button === 0`, and none of `metaKey`, `ctrlKey`, `shiftKey` and `altKey` held), leaving any other click to the browser. A link shown before any write stays a plain link.

#### Two panels that do not follow it

- The pricing panel of `/ai/pricing` (`?cell=`) is not modal. Each cell adds an entry, and the panel holds the router's only blocker (`useDirtyGuard`), which a close that goes back would have to pass through.
- The checkout sessions panel (`?session=`) goes back by its own hook, `usePanelOpenedHere` (`routes/customers/checkout-sessions.tsx`): a panel opened from the list goes back one entry, and one that came with the address replaces its own.

#### Testing a dialog's leaving

A route or a dialog is tested over a real router on a memory history, `renderWithRouteHistory` of `@/test-fixtures/route-history-test-support`, and the end-to-end specs of a dialog that has an address are named `*.dialog-leaving.spec.ts`: see [unit tests](../06-testing/unit-tests.md) and the [end-to-end guide](../../e2e/README.md).

## When local state is enough

A dialog that is not the main action of a screen can use local state: a delete confirmation (`TableDeleteDialog`) or a dialog that edits one item of a list held by a form that is submitted as a whole, such as the targeting rule dialog inside the feature flag form (`app/src/features/feature-flags/targeting/components/use-targeting-list-controller.ts`). So can a confirmation of an action on the entity of a page that is not an edit of it: it asks for a reason or a reference and sends it, and what it changes shows on the page behind it. The deprecation of a price (`app/src/features/licenses/components/prices/deprecate-price-dialog.tsx`) and the audited actions of an invoice (release, mark paid, write off, void, recompose, acknowledge; `app/src/features/billing/components/invoice-detail/` and `.../handoff/`) are these. The change of stage of a Feature (`app/src/features/feature-catalog/components/stage/`), opened from its page and from each row of the list, is another: it asks for a stage, a Release and a note, shows what the answer noticed, and what it changes shows on the page behind it. The list, not the row, holds its state, since a filter can hide the row once the Feature moved and the result the dialog still has to show would go with it. A read-only viewer opened from a cell of a list, with at most one audited action, stays local too: the deliveries dialog of the webhooks list (`app/src/features/webhooks/components/webhook-deliveries/`), whose Resend adds an attempt and edits nothing. A new create or edit dialog for an entity gets a route.
