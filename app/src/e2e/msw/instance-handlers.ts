import { HttpResponse } from 'msw/http';
import {
  handleCreateEntitlementException,
  handleListEntitlementExceptions,
  handleRevokeEntitlementException,
  handleCreateInstance,
  handleDeleteEntitlementResource,
  handleDeleteInstance,
  handleExportOrganizationUsageReports,
  handleExportUsageReports,
  handleGetCustomer,
  handleGetEntitlementResourceUsageMetrics,
  handleGetEntitlementsUsageMetrics,
  handleGetEntitlementUsageMetrics,
  handleGetInstance,
  handleGetInstances,
  handleGetLicense,
  handleGetLicenseEntitlements,
  handleGetLicenses,
  handleListCustomers,
  handleListDeploymentZones,
  handleListEntitlementResources,
  handleListLicenseFamilies,
  handleListReleases,
  handleListUsageReports,
  handlePatchInstance,
  handleReportEntitlementResourceUsageMetric,
  handleUpdateInstance,
} from '@/api-client/msw.gen';
import type { InstanceAppModel } from '../../../e2e/app/_support/model/instance-app-model';
import {
  asFallback,
  graphqlOperationHandler,
  withErrorHandling,
} from './handler-factory';
import { noop, type PersistMswState } from './persistence';

const optional = (value: string | null) => value ?? undefined;

const optionalNumber = (value: string | null) =>
  value === null || value === '' ? undefined : Number(value);

/** A file an export streams: its body and the media type it answers with. */
const file = ({ body, contentType }: { body: string; contentType: string }) =>
  new HttpResponse(body, { headers: { 'Content-Type': contentType } });

export const instanceHandlers = (
  model: InstanceAppModel,
  persist: PersistMswState = noop,
) => [
  handleListEntitlementExceptions(
    withErrorHandling('Exception list failed', ({ params, request }) => {
      const filter = new URL(request.url).searchParams.get('filter');
      return HttpResponse.json(
        model.listEntitlementExceptions(
          params.instanceSlug,
          filter === 'all' ? 'all' : 'active',
        ),
      );
    }),
  ),
  handleCreateEntitlementException(
    withErrorHandling(
      'Exception creation failed',
      async ({ params, request }) => {
        const created = model.createEntitlementException(
          params.instanceSlug,
          await request.json(),
        );
        persist();
        return HttpResponse.json(created, { status: 201 });
      },
    ),
  ),
  handleRevokeEntitlementException(
    withErrorHandling('Exception revocation failed', ({ params }) => {
      model.revokeEntitlementException(params.instanceSlug, params.exceptionId);
      persist();
      return new HttpResponse(null, { status: 204 });
    }),
  ),
  graphqlOperationHandler({
    GetInstancesWithRelations: () => model.getInstancesWithRelations(),
    // The fields the model declares are instance fields: another resource type
    // declares none.
    MetadataFields: (variables) =>
      variables?.resourceType === 'INSTANCE'
        ? model.getMetadataFields()
        : { metadataFields: { hasMore: false, nextCursor: null, items: [] } },
  }),
  // Reads other slots own, as fallbacks: the customer list, built from this
  // slot's instances, and the release-management overview and a release's
  // deployments, which the instance detail overview reads and gets empty, to
  // keep the slot self-contained.
  asFallback(
    graphqlOperationHandler({
      GetCustomersWithInstances: () => model.getCustomersWithInstances(),
      GetReleaseManagementOverview: () => ({
        releases: { hasMore: false, items: [], nextCursor: null },
      }),
      GetReleaseDeployments: () => ({ release: null }),
    }),
  ),
  // Relations keep this slot self-contained, as before the extraction.
  handleListCustomers(() =>
    HttpResponse.json({ hasMore: false, items: model.listCustomers() }),
  ),
  handleGetCustomer(
    withErrorHandling('Unexpected customer mock error', ({ params }) =>
      HttpResponse.json(model.getCustomer(params.customerSlug)),
    ),
  ),
  handleGetLicenses(() =>
    HttpResponse.json({ hasMore: false, items: model.listLicenses() }),
  ),
  handleListLicenseFamilies(() =>
    HttpResponse.json({
      hasMore: false,
      items: model.listLicenseFamilies(),
    }),
  ),
  handleGetLicenseEntitlements(
    withErrorHandling('Unexpected license mock error', ({ params }) =>
      HttpResponse.json({
        hasMore: false,
        items: model.getLicenseEntitlements(params.licenseSlug),
      }),
    ),
  ),
  handleGetLicense(
    withErrorHandling('Unexpected license mock error', ({ params }) =>
      HttpResponse.json(model.getLicense(params.licenseSlug)),
    ),
  ),
  // Offered as targets by the deploy / migrate action. Fallbacks: the
  // release-management slot owns them when it is installed.
  asFallback(
    handleListDeploymentZones(() =>
      HttpResponse.json({
        hasMore: false,
        items: model.listDeploymentZones(),
      }),
    ),
  ),
  asFallback(handleListReleases({ body: { hasMore: false, items: [] } })),
  handleGetInstances(() =>
    HttpResponse.json({ hasMore: false, items: model.listInstances() }),
  ),
  // The writes of an instance keep a refusal they were armed with consumed across a
  // reload: the model spent it in answering, and a page that is loaded again must not
  // be given it a second time.
  handleCreateInstance(
    withErrorHandling(
      'Unexpected instance mock error',
      async ({ request }) => {
        const instance = model.createInstance(await request.json());
        persist();
        return HttpResponse.json(instance, { status: 201 });
      },
      persist,
    ),
  ),
  handleGetEntitlementsUsageMetrics(
    withErrorHandling('Unexpected instance mock error', ({ params }) =>
      HttpResponse.json(model.getEntitlementsUsageMetrics(params.instanceSlug)),
    ),
  ),
  handleGetEntitlementUsageMetrics(
    withErrorHandling('Unexpected instance mock error', ({ params }) =>
      HttpResponse.json(
        model.getEntitlementUsageMetrics(
          params.instanceSlug,
          params.entitlementSlug,
        ),
      ),
    ),
  ),
  // The entitlements that count per resource: one counter for each resource of the
  // instance, reported, read, listed and forgotten under the entitlement. What each
  // answers is computed by the model from the counters (`InstanceEntitlementResources`).
  handleReportEntitlementResourceUsageMetric(
    withErrorHandling(
      'Unexpected usage report mock error',
      async ({ params, request }) => {
        const { body, replayed } = model.reportResourceUsage(
          params.instanceSlug,
          params.entitlementSlug,
          params.resourceKey,
          await request.json(),
          {
            key: request.headers.get('Idempotency-Key') ?? undefined,
            sent: request.headers.has('Idempotency-Key'),
          },
        );
        persist();
        return HttpResponse.json(body, {
          headers: replayed ? { 'Idempotent-Replayed': 'true' } : undefined,
        });
      },
    ),
  ),
  handleGetEntitlementResourceUsageMetrics(
    withErrorHandling('Unexpected resource usage mock error', ({ params }) =>
      HttpResponse.json(
        model.getEntitlementResourceUsage(
          params.instanceSlug,
          params.entitlementSlug,
          params.resourceKey,
        ),
      ),
    ),
  ),
  handleListEntitlementResources(
    withErrorHandling(
      'Unexpected resources mock error',
      ({ params, request }) => {
        const query = new URL(request.url).searchParams;

        return HttpResponse.json(
          model.listEntitlementResources(
            params.instanceSlug,
            params.entitlementSlug,
            {
              cursor: optional(query.get('cursor')),
              limit: optionalNumber(query.get('limit')),
            },
          ),
        );
      },
    ),
  ),
  handleDeleteEntitlementResource(
    withErrorHandling(
      'Unexpected resource deletion mock error',
      ({ params }) => {
        model.deleteEntitlementResource(
          params.instanceSlug,
          params.entitlementSlug,
          params.resourceKey,
        );
        persist();
        return new HttpResponse(null, { status: 204 });
      },
    ),
  ),
  handleGetInstance(
    withErrorHandling('Unexpected instance mock error', ({ params }) =>
      HttpResponse.json(model.getInstance(params.instanceSlug)),
    ),
  ),
  handleUpdateInstance(
    withErrorHandling(
      'Unexpected instance mock error',
      async ({ params, request }) => {
        const instance = model.updateInstance(
          params.instanceSlug,
          await request.json(),
        );
        persist();
        return HttpResponse.json(instance);
      },
      persist,
    ),
  ),
  // The lifecycle stage and the status, which the edit form and the detail
  // page save apart from the PUT.
  handlePatchInstance(
    withErrorHandling(
      'Unexpected instance mock error',
      async ({ params, request }) => {
        model.patchInstance(params.instanceSlug, await request.json());
        persist();
        return new HttpResponse(null, { status: 204 });
      },
      persist,
    ),
  ),
  handleDeleteInstance(
    withErrorHandling(
      'Unexpected instance mock error',
      ({ params }) => {
        model.deleteInstance(params.instanceSlug);
        persist();
        return new HttpResponse(null, { status: 204 });
      },
      persist,
    ),
  ),
  // The usage history of an entitlement of an instance, and its exports. They
  // are never gated by billing: they read the journal of the instance.
  handleListUsageReports(
    withErrorHandling(
      'Unexpected usage history mock error',
      ({ params, request }) => {
        const query = new URL(request.url).searchParams;

        return HttpResponse.json(
          model.listUsageReports(params.instanceSlug, params.entitlementSlug, {
            afterSeq: optionalNumber(query.get('afterSeq')),
            from: optional(query.get('from')),
            limit: optionalNumber(query.get('limit')),
            resourceKey: optional(query.get('resourceKey')),
            to: optional(query.get('to')),
            transactionId: optional(query.get('transactionId')),
          }),
        );
      },
    ),
  ),
  // Registered before the export of the organization: `usage/reports/export`.
  handleExportUsageReports(
    withErrorHandling(
      'Unexpected usage history mock error',
      ({ params, request }) => {
        const query = new URL(request.url).searchParams;

        return file(
          model.exportUsageReports(
            params.instanceSlug,
            params.entitlementSlug,
            {
              format: optional(query.get('format')),
              from: optional(query.get('from')),
              resourceKey: optional(query.get('resourceKey')),
              to: optional(query.get('to')),
            },
          ),
        );
      },
    ),
  ),
  handleExportOrganizationUsageReports(
    withErrorHandling('Unexpected usage history mock error', ({ request }) => {
      const query = new URL(request.url).searchParams;

      return file(
        model.exportOrganizationUsageReports({
          entitlementSlug: optional(query.get('entitlementSlug')),
          format: optional(query.get('format')),
          from: optional(query.get('from')),
          instanceSlug: optional(query.get('instanceSlug')),
          to: optional(query.get('to')),
        }),
      );
    }),
  ),
];
