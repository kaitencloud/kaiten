import { HttpResponse } from 'msw/http';
import { server } from '@/__tests__/msw-server';
import type { Customer, License } from '@/api-client';
import {
  handleCreateInstance,
  handleGetInstance,
  handleGetLicenses,
  handleListCustomers,
  handleListDeploymentZones,
  handlePatchInstance,
  handleUpdateInstance,
} from '@/api-client/msw.gen';
import { graphqlOperationHandler } from '@/e2e/msw/handler-factory';

export const customer = { id: 'customer-1', name: 'Acme Corp' } as Customer;
export const license = {
  id: 'license-1',
  name: 'Starter',
  slug: 'starter',
  version: '2026.1',
} as License;
export const growth = {
  id: 'license-2',
  name: 'Growth',
  slug: 'growth',
  version: '2026.2',
} as License;

export type Write =
  | { op: 'create'; body: unknown }
  | { op: 'patch' | 'update'; instanceSlug: string; body: unknown };

/**
 * Serves what the form reads -- the customers, licenses and deployment zones
 * it offers, and the instance metadata fields -- and the writes it sends,
 * which it records in the order the API received them, with the slug and the
 * body each one carried. Counts the reads of the customer list as well.
 */
export function serveInstanceApi() {
  // `stored` is the instance as the API holds it: an update reads it again before
  // it writes.
  const api = {
    customerListReads: 0,
    stored: undefined as unknown,
    writes: [] as Write[],
  };

  server.use(
    handleGetInstance(() => HttpResponse.json(api.stored as never)),
    handleListCustomers(() => {
      api.customerListReads += 1;
      return HttpResponse.json({ hasMore: false, items: [customer] });
    }),
    handleGetLicenses({ body: { hasMore: false, items: [license, growth] } }),
    handleListDeploymentZones({ body: { hasMore: false, items: [] } }),
    // The form soft-fetches the active MetadataField list to decide whether
    // the metadata step exists. Empty here: this suite covers the
    // locked-customer seeding, not the step list.
    graphqlOperationHandler({
      MetadataFields: () => ({
        metadataFields: { hasMore: false, items: [], nextCursor: null },
      }),
    }),
    handleCreateInstance(async ({ request }) => {
      api.writes.push({ op: 'create', body: await request.json() });
      return HttpResponse.json(
        { integrations: {}, slug: 'acme-instance' },
        { status: 201 },
      );
    }),
    handleUpdateInstance(async ({ params, request }) => {
      api.writes.push({
        op: 'update',
        instanceSlug: params.instanceSlug,
        body: await request.json(),
      });
      return new HttpResponse(null, { status: 204 });
    }),
    handlePatchInstance(async ({ params, request }) => {
      api.writes.push({
        op: 'patch',
        instanceSlug: params.instanceSlug,
        body: await request.json(),
      });
      return new HttpResponse(null, { status: 204 });
    }),
  );

  return api;
}
