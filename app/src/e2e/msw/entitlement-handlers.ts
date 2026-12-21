import { HttpResponse } from 'msw/http';
import {
  handleCreateEntitlement,
  handleDeleteEntitlement,
  handleGetEntitlement,
  handleGetInstances,
  handleGetLicenseEntitlements,
  handleGetLicenses,
  handleListCustomers,
  handleListEntitlementGroups,
  handleListEntitlements,
  handleUpdateEntitlement,
} from '@/api-client/msw.gen';
import type { EntitlementAppModel } from '../../../e2e/app/_support/model/entitlement-app-model';
import { emptyLinkedFeaturesRead } from './feature-link-fallbacks';
import { asFallback, withErrorHandling } from './handler-factory';
import { noop, type PersistMswState } from './persistence';

const emptyPage = { body: { hasMore: false, items: [] } };

/** What a deletion of an entitlement tells the rest of the world, once it was accepted. */
type EntitlementHooks = {
  onDeleted?: (entitlement: { id: string; name: string; slug: string }) => void;
};

export const entitlementHandlers = (
  model: EntitlementAppModel,
  persist: PersistMswState = noop,
  { onDeleted }: EntitlementHooks = {},
) => [
  handleListEntitlements(() =>
    HttpResponse.json({ hasMore: false, items: model.listEntitlements() }),
  ),
  handleCreateEntitlement(
    withErrorHandling(
      'Unexpected entitlement mock error',
      async ({ request }) => {
        const entitlement = model.createEntitlement(await request.json());
        persist();
        return HttpResponse.json(entitlement, { status: 201 });
      },
    ),
  ),
  handleGetEntitlement(
    withErrorHandling('Unexpected entitlement mock error', ({ params }) =>
      HttpResponse.json(model.getEntitlement(params.entitlementSlug)),
    ),
  ),
  handleUpdateEntitlement(
    withErrorHandling(
      'Unexpected entitlement mock error',
      async ({ params, request }) => {
        const entitlement = model.updateEntitlement(
          params.entitlementSlug,
          await request.json(),
        );
        persist();
        return HttpResponse.json(entitlement);
      },
    ),
  ),
  handleDeleteEntitlement(
    withErrorHandling('Unexpected entitlement mock error', ({ params }) => {
      // Read before it is gone; the hook runs only once a deletion was accepted, so that a
      // refused one (still granted, a source of a combined one) leaves what it had.
      const { id, name } = model.getEntitlement(params.entitlementSlug);
      model.deleteEntitlement(params.entitlementSlug);
      onDeleted?.({ id, name, slug: params.entitlementSlug });
      persist();
      return new HttpResponse(null, { status: 204 });
    }),
  ),
  handleListEntitlementGroups(emptyPage),
  // Keep this slot self-contained, after the handlers of installed owners.
  asFallback(handleListCustomers(emptyPage)),
  asFallback(handleGetInstances(emptyPage)),
  asFallback(handleGetLicenses(emptyPage)),
  asFallback(handleGetLicenseEntitlements(emptyPage)),
  // The Features a page of an entitlement lists, when no Feature is served beside it.
  asFallback(emptyLinkedFeaturesRead()),
];
