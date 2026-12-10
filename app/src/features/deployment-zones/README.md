# Deployment zones

A deployment zone is one place where a customer runs a release: a target the organization names and classifies itself, holding the release that runs on it now. This feature lists the zones, creates and deletes them, edits them in place on their page, deploys a release to a zone, and shows one zone with the other zones that run the same release. It is the third tab of the release-management workspace, next to [releases](../releases/README.md) and [components](../components/README.md).

## Routes

The layout route `app/src/routes/releases/route.tsx` preloads the releases and the zones for every URL below.

| URL                                           | Route file                                                                                         | What it renders                                                                                                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/releases/deployment-zones`                  | `app/src/routes/releases/deployment-zones/route.tsx`                                               | A layout: `DeploymentZonesPageContent` around an `<Outlet />` that receives the two dialogs below. The loader preloads the releases, the zones and the release overview.   |
| `/releases/deployment-zones/new`              | `app/src/routes/releases/deployment-zones/new/index.tsx`                                           | `DeploymentZoneFormDialog`, over the list                                                                                                                                  |
| `/releases/deployment-zones/$zoneSlug/edit`   | `app/src/routes/releases/deployment-zones/$zoneSlug/edit.tsx`                                      | A redirect to the page of the zone (`buildDeploymentZoneEditRedirect`), where the zone is edited in place                                                                   |
| `/releases/deployment-zones/$zoneSlug/deploy` | `app/src/routes/releases/deployment-zones/$zoneSlug/deploy.tsx`                                    | `DeployReleaseDialog`, over the list                                                                                                                                       |
| `/releases/deployment-zones/$zoneSlug`        | `app/src/routes/releases/deployment-zones_/$zoneSlug/route.tsx` and `index.tsx` in the same folder | `DeploymentZoneDetailPageContent` and, in it, `DeploymentZoneDetailOverviewTab`                                                                                            |
| `/releases/deployment-zones/$zoneSlug/peers`  | `app/src/routes/releases/deployment-zones_/$zoneSlug/peers.tsx`                                    | `DeploymentZoneDetailPeersTab`                                                                                                                                             |
| `/releases/$releaseSlug/deploy`               | `app/src/routes/releases/$releaseSlug/deploy.tsx`                                                  | `DeployToZoneDialog`, over the detail page of the release                                                                                                                  |

- **Two folders for one URL space.** The trailing underscore of `deployment-zones_` takes the detail routes out of the list layout, so the detail page does not render inside the list page. The `deploy` route stays inside it: opened from the detail page, it shows its dialog over the list, and leaving, by closing or saving, goes back to where the dialog was opened from: the detail page for one opened there, the list for one opened from a row. An address opened directly leaves for `/releases/deployment-zones`.
- **Old edit address.** `/releases/deployment-zones/$zoneSlug/edit` showed an edit dialog over the list. A zone is now edited in place on its page, and the address redirects there, in the place of its own entry and with no search parameter (`-edit.test.ts` beside it).
- **Unknown slug.** The `deploy` route looks the zone up in the cached list and throw `notFound()` when the slug is not there. The detail route ensures the zone by its slug in `beforeLoad` and sets the breadcrumb title to its name.
- **Old URLs.** `/releases/deployment-zone` (singular) and `/releases/deployment-zone/$zoneSlug`, with its `/peers` page, redirect to the plural URLs (`app/src/routes/releases/deployment-zone/`).
- The dialogs follow [dialog via route](../../../docs/03-patterns/dialog-via-route.md); `app/src/routes/releases/-dialog-routes.test.tsx` proves, over a history, how the two zone dialog routes and the deploy route of a release leave, and `hooks/use-deployment-zone-saves.test.tsx` and `hooks/__tests__/use-save-deployment-zone-fields.test.tsx` that a deploy and an edit in place mark the zone read by its slug as stale.

## Structure

```text
app/src/features/deployment-zones/
├── components/
│   ├── deployment-zone-detail/    # provider, header and tabs of the detail page, Overview (with its in-place editors of the fields and of the metadata) and Peers tabs, __tests__/
│   ├── deployment-zones/          # table, columns, filters, row actions, stats cards, creation dialog and its metadata fields, releases and instances dialogs, __tests__/
│   ├── deployments/               # DeployReleaseDialog, DeployToZoneDialog, __tests__/
│   ├── stories/
│   ├── deployment-zones-page-content.tsx
│   └── index.ts
├── hooks/       # useDeploymentZoneForm (creation), useSaveDeploymentZoneFields (edit in place), useDeleteDeploymentZoneMutation, useDeployReleaseMutation, the two dialog store hooks, __tests__/
├── queries/     # deploymentZonesQueryOptions, deploymentZoneQueryOptions
├── schemas/     # deploymentZoneFormSchema, __tests__/
├── store/       # TanStack Stores of the raw-JSON editor and of the release picker
├── types/
├── utils/       # body of a creation, body of an update (`deploymentZoneToUpdateBody`), peer and count helpers of the detail page, date format, __tests__/
├── index.ts
└── README.md
```

## Data

| Query                                                 | Source                                                                                                                                  | Used for                                                                    |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `deploymentZonesQueryOptions`                         | REST `GET /deployment-zones`, every page (`allDeploymentZonesOptions()` in `app/src/lib/api/all-pages-query-options.ts`)                | the list, the dialogs, the detail page and every route that needs the zones |
| `deploymentZoneQueryOptions(slug)`                    | generated `getDeploymentZoneBySlugOptions`, `GET /deployment-zones/{deploymentZoneSlug}`                                                | the detail route                                                            |
| `releaseManagementOverviewQueryOptions`               | GraphQL `GetReleaseManagementOverview`, exported by `@/domains/release-management`                                                      | the releases and instances of each zone, and two stats cards                |
| `allReleasesOptions()`                                | REST `GET /releases`, every page. `features/releases` exports the same options as `releasesQueryOptions`, which the deploy route reads. | the current release of each zone, the release picker                        |
| `metadataFieldsActiveQueryOptions('DEPLOYMENT_ZONE')` | GraphQL, through `@/domains/metadata-fields`                                                                                            | the typed metadata columns, filters and form fields                         |

The metadata fields are read with `useQuery`, not `useSuspenseQuery`: a failed or refused request reads as "no field declared", and the table and the form fall back to raw JSON.

`buildDeploymentZoneRelations` (`@/domains/release-management`) turns the overview into the releases and instances of each zone. The overview is history, not state: a release lists every zone it was ever deployed to, and its instances are those on such zones. The releases and instances columns therefore cover only zones that received at least one release: an instance placed on a zone that never ran a release is not listed on it.

Writes:

- `createDeploymentZoneMutation`, called by `useDeploymentZoneForm`, which creates a zone.
- `saveDeploymentZoneOnFresh` (`queries/deployment-zone-save.ts`), called by `useSaveDeploymentZoneFields`, which updates a zone edited in place: the PUT replaces the zone as a whole, so the zone is read again and only the field that changed is put on top of it (see [forms](../../../docs/03-patterns/forms.md#updating-an-object-the-api-replaces-as-a-whole)). The body restates the zone with `deploymentZoneToUpdateBody`, which never carries `releaseId` or the slug. It toasts nothing: the editor that called it reports.
- `saveDeploymentZoneOnFresh` again, called by `useDeployReleaseMutation`: a deployment is an update of the zone that changes its release alone.
- `deleteDeploymentZoneMutation`, wrapped by `useDeleteDeploymentZoneMutation`.

Each of these writes invalidates `listDeploymentZonesQueryKey()` and `releaseManagementOverviewBaseQueryKey`; the list options keep the key of the generated first-page options, so one invalidation reaches every screen. Create and deploy await the invalidation before the dialog closes, and an edit in place before its editor shows the check. The edit and the deploy also invalidate the zone read by its slug (`getDeploymentZoneBySlugQueryKey`), so that the detail page shows what was saved. The create and the delete do not invalidate a zone's own detail query, so a cached detail is refetched only once it is older than the 30-second `staleTime` of the query client (`app/src/main.tsx`). See [query key invalidation](../../../docs/02-conventions/query-key-invalidation.md).

## Behaviour

### List

- **Cards.** Total Zones, Production Zones, Total Instances and Total Deployments. A zone counts as production when its type is anything but `staging` or `development`. The last two come from the overview: distinct instances across zones, and distinct release and zone pairs ever recorded.
- **Columns.** Name (sortable, with the zone icon), Type (badge), the metadata, Current Release ("Not deployed" when none), Releases, Instances, Created and Updated (sortable; Updated reads "-" for a zone never edited) and an Actions column. Releases and Instances show a count that opens a dialog: the releases the zone ever ran with their status, or its instances with their customer.
- **Metadata columns.** With no active field, one raw-JSON dialog column. With active fields, one typed column per field and, only when some zone holds keys no active field covers, an "Extra metadata" column (see [metadata fields](../../functionals/metadata-fields/README.md)).
- **Filters.** Name (the search box), Type, Current Release (with a "Not deployed" value), Updated, and either a Metadata yes/no filter or one typed filter per active field. They run on the client. See [`functionals/table`](../../functionals/table/README.md) and [`functionals/filters`](../../functionals/filters/README.md).
- **Actions.** A row opens the detail page, where the zone is edited. Deploy navigates to its route, and is disabled while no release exists. Delete asks for confirmation. "Create Deployment Zone" goes to `/releases/deployment-zones/new`, and "Configure metadata fields" to `/settings/metadata` for the `DEPLOYMENT_ZONE` resource type.
- **Empty state.** The table reads "No results".

### Zone type

The type is free-form. The console labels `production`, `staging` and `development` (`ZONE_TYPE_DEFAULTS` in `app/src/domains/release-management/logic/deployment-zone-presentation.ts`) and shows any other type as typed. The creation form and the editor of the type on the Overview suggest those three, then every type the organization already uses, and accept a new value. A new zone starts on `development`. The badge is the accent for `production`, secondary for `staging` and outline for the others. The same module says which types count as production, and `getReleaseOverviewStatus` applies that rule to a release.

### Create

- **Form.** Name, Slug, Type, Description and Metadata. Name, Type and Description are required. The slug follows the name, can be edited, and an empty slug is left out so that the API generates one. The dialog only creates: a zone is edited in place on its page (see [Edit in place](#edit-in-place)).
- **Metadata.** With active fields the form shows one typed input per field, checked in strict mode. Only the values of active fields are sent. The API keeps the values of archived fields itself and rejects keys it does not know. A warning under the fields lists the stored keys that no active field covers, archived or unknown, and the request leaves them out. With no active field, the form shows a card that links to the metadata settings and offers "Edit as JSON"; a zone that already has metadata opens the JSON editor directly. Invalid JSON shows "Invalid JSON format" under the editor, and the form keeps the last valid value.
- **After a save.** A toast reads "Deployment zone created successfully" and the dialog is left by going back to the list. A failed save shows a toast with the API message and keeps the dialog open.

### Edit in place

The Overview tab is where a zone is edited, one field at a time, with the editors of [`functionals/inline-edit`](../../functionals/inline-edit/README.md) (see [editing in place](../../../docs/03-patterns/editing-in-place.md)). It edits what the edit dialog used to edit, and nothing more:

- **Name** (the General Information card, and the title of the page, which renames through the same save) and **Description**, required as on the creation form (`deploymentZoneFormSchema`).
- **Type**, a list of the suggested types that accepts a typed one.
- **Metadata**, in the Current Release card: with active metadata fields, one row per field, drawn and checked by `DynamicForm` in strict mode and saved alone; the request sends the values of the active fields with the one change, as the creation form does, and the stored keys no active field covers are shown in an "Extra metadata" dialog and left out. With no active field, the metadata is edited as a JSON object (an empty text clears it), which must parse as one.
- **Never** the slug or the id, which identify the zone, nor the release, which a deployment alone changes: no update sends `releaseId`.

Each editor saves through `useSaveDeploymentZoneFields`: the zone as the page shows it, restated by `deploymentZoneToUpdateBody`, is what the edit opened with, and the same body with the one change is what it sends; `saveDeploymentZoneOnFresh` reads the zone again and puts the change on top, so a field changed in another tab meanwhile is kept, and a zone deleted meanwhile is refused by the read and nothing is written. The editor shows a spinner, then a check and a toast "Change saved: <field>" with Undo; a refusal shows the API's reason and puts the value back. The metadata is one member of the body, replaced whole when any of its keys changes, so a key another tab changed between the read of the page and the save is lost. A session without `write:deployment_zones` (`useCanPerform('deploymentZone.update')`) reads the values as plain text.

### Deploy

There are two dialogs and one mutation. `DeployReleaseDialog` starts from a zone and picks a release. `DeployToZoneDialog` starts from a release and picks a zone. Both send a `PUT` on the zone, since there is no dedicated deploy endpoint:

```ts
// app/src/features/deployment-zones/components/deployments/deploy-release-dialog.tsx
await updateMutation.mutateAsync({
  path: { deploymentZoneSlug: deploymentZone.slug! },
  body: {
    name: deploymentZone.name,
    type: deploymentZone.type,
    description: deploymentZone.description,
    metadata: deploymentZone.metadata,
    releaseId: selectedReleaseId,
  },
});
```

- **API.** The API records a deployment when `releaseId` differs from the current one, including a return to a release the zone already ran. A `releaseId` that is omitted or unchanged records nothing.
- **Pickers.** `DeployReleaseDialog` opens on the release the zone runs, or on nothing, and lists every release by its version, followed by its description when it has one. Deploy stays disabled until the selection differs from the current release. `DeployToZoneDialog` lists the zones by name, says "This zone already runs <version>." and disables Deploy for a zone that already runs the release.
- **No undeploy.** The console cannot take a zone off its release. `releaseId` is an optional `*uuid.UUID` on the update command, so an omitted field and an explicit `null` both decode to nil and both mean "keep the current release" (`patchutil.ResolveOptional` in `api/internal/modules/deploymentzones/updatedeploymentzone/handler.go`). The zone's current release is its latest deployment row, and the `release_id` of a deployment row is `NOT NULL`, so no request can record "no release". Undeploying needs a new API operation.
- **After a deployment.** The dialog closes, a toast reads "Release deployed successfully" and the console tracks a `release_deployed` event (`logger.track`) with the zone name, the zone slug and the release id. The dialog is then left by going back to where it was opened from: the list or the detail page of the zone for `DeployReleaseDialog`, the detail page of the release, or the tab of it that it was opened from, for `DeployToZoneDialog`. An address opened directly leaves for the page beneath: the list, or the detail page of the release.

### Delete

The table row and the detail header both ask for confirmation. The mutation removes the zone from the cached list at once, puts it back and shows the toast "Failed to delete deployment zone" when the request fails, and "Deployment zone deleted successfully" otherwise. The detail page then navigates to the list. The console does not check for releases or instances first: the database sets the `deployment_zone_id` of the zone's instances to null, so they read as not deployed, and removes the zone's deployment history.

### Detail

- **Header.** The name, edited in place, the type badge, a Deployed or Not deployed badge (deployed when the zone has a `releaseId`) and the description ("No description provided." when empty). The actions are Deploy, a link to its dialog route, and Delete; on a phone they sit in the menu of the top bar.
- **Cards.** Type, Current release, Metadata keys (the number of keys) and Zones sharing current release (the zone itself included).
- **Overview tab.** General Information (name, type, slug, id, description, created and updated stamps with their author) and Current Release (a link to `/releases/$releaseSlug` when the release has a slug, or "Not deployed"). The Current Release card also shows the zone's metadata, one row per active metadata field, or as raw JSON ("No features metadata configured for this zone." when empty). The name, the type, the description and the metadata are edited in place (see [Edit in place](#edit-in-place)).
- **Peers tab.** The other zones whose current release is the same, in a table (name, type, updated, a link to the zone) without pagination. A zone with no release shows "No Peers", and a release with no other zone "No other deployment zones share this release."

[Detail cards](../../../docs/03-patterns/detail-cards.md) and [stats cards](../../../docs/03-patterns/stats-cards.md) describe the shared patterns.

## Tests

- Unit tests (Vitest), next to the code in `__tests__/` folders, and for the hooks beside them in `hooks/`: `use-deployment-zone-create.test.tsx` (the real form hook against MSW: the body sent, the list and the overview read again, a refusal that keeps the form), `use-delete-deployment-zone-mutation.test.tsx` (the DELETE, the zone leaving the list at once, then the list and the overview, and a refusal), `use-deployment-zone-saves.test.tsx` (deploy) and `__tests__/use-save-deployment-zone-fields.test.tsx` (an edit in place: the one field on top of the zone as the API holds it, a zone changed meanwhile, a zone deleted meanwhile, the caches marked stale); `components/deployment-zone-detail/__tests__/deployment-zone-detail-overview.inline-edit.test.tsx` (the editors of the Overview: a description sent on a zone changed meanwhile, an empty one refused, a zone deleted meanwhile, a declared metadata value, a session that may not update); `components/deployment-zones/__tests__/deployment-zone-form-dialog.test.tsx` (typed metadata sanitizing, the stacked shell, the dynamic form) and `deployment-zone-table-filters.test.ts` (the metadata filters), `components/deployment-zones/__tests__/deployment-zone-releases-display.test.tsx` (the releases dialog of a zone: a superseded release reads Superseded, each status reads in English and in French, a release the overview lacks reads a dash), `components/deployments/__tests__/deploy-release-dialog.test.tsx` (the disabled Deploy button, and a list that holds the releases and no "none" entry), `schemas/__tests__/deployment-zone.schema.test.ts`, and under `utils/__tests__/` the write body, the detail helpers, and the type and date helpers.
- Stories in `components/stories/`: `Features/Releases/DeploymentZoneTable`, `Features/Releases/DeploymentZoneFormDialog` (creation) and `Features/Releases/DeployReleaseDialog`. All three run as tests (`pnpm run test:stories`). `features-dialog.stories.tsx` documents `TableJsonDialog` (`Functionals/Table/TableJsonDialog`), not this feature.
- Application E2E specs in `app/e2e/app/release-management/`: `deployment-zones.create-delete.spec.ts` (the create dialog from its route, the new zone on the list and its page, then its deletion from the row), `deployment-zones.update.spec.ts` (the name and the description edited in place, the bodies sent, the release the zone keeps, and the redirects of the old edit address and of the singular URL), `deployment-zones.deploy.spec.ts` (deploying a release, the tracked event and the detail page, and the release list with no undeploy entry), `deployment-zones.dialog-leaving.spec.ts` (how the creation and deploy dialogs of a zone are left, and that the page of the zone shows what was saved), `releases.deploy.dialog-leaving.spec.ts` (how the deploy dialog of a release is left) and `workspace.read.spec.ts` (the tabs, the list, the detail and Peers tab). `app/e2e/app/release-management/release-status.read.spec.ts` opens the releases dialog of a zone and checks that a replaced release reads Superseded, in English and in French. `app/e2e/app/instances/instances.deploy.spec.ts` covers the instance side.
- The release-status and zone-type rules are tested in the domain: `app/src/domains/release-management/logic/__tests__/`.

[Testing](../../../docs/06-testing/README.md) says how to choose between these kinds of test.

## Public API

`app/src/features/deployment-zones/index.ts` exports:

- components: `DeploymentZoneDetailOverviewTab`, `DeploymentZoneDetailPageContent`, `DeploymentZoneDetailPeersTab`, `DeploymentZoneFormDialog`, `DeploymentZoneStatsCards`, `DeploymentZonesPageContent`, `DeploymentZoneTable`, `DeployReleaseDialog` and `DeployToZoneDialog`;
- queries: `deploymentZoneQueryOptions` and `deploymentZonesQueryOptions`;
- the type `DeploymentZone`.

Routes are the only importers (see [import rules](../../../docs/AI_CONTEXT.md#import-rules)): the routes under `app/src/routes/releases/` use the pages, dialogs and tabs, and `deploymentZonesQueryOptions` is also preloaded by `app/src/routes/customers/instances/$instanceSlug/route.tsx`. `DeploymentZoneStatsCards`, `DeploymentZoneTable` and the type `DeploymentZone` have no importer outside the feature.

The feature imports no other feature. It shares code through `@/domains/release-management` (overview, relations, zone/release rules and workspace shell) and `@/domains/metadata-fields`. Its detail shell composes `DetailEntityLayout.Top`, Body, Tabs and Content.
