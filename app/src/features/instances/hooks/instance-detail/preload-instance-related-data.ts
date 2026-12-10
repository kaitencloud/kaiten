import type { QueryClient } from '@tanstack/react-query';
import {
  customerQueryOptions,
  instanceLicenseEntitlementsQueryOptions,
  licenseQueryOptions,
} from './instance-detail-query-options';

export type InstanceRelatedSlugs = {
  customerSlug?: string;
  licenseSlug?: string;
};

/**
 * The detail page reads the customer and the license of the instance through
 * suspense queries keyed by slug (`useInstanceDetailData`). A change of customer
 * or license from the page loads the new ones before the instance is read
 * again, so that the page does not suspend whole while they arrive. Best
 * effort: a failed read never stops the save, which reports its own failure.
 */
export async function preloadInstanceRelatedData(
  queryClient: QueryClient,
  { customerSlug, licenseSlug }: InstanceRelatedSlugs,
) {
  await Promise.allSettled([
    customerSlug
      ? queryClient.ensureQueryData(customerQueryOptions(customerSlug))
      : null,
    licenseSlug
      ? queryClient.ensureQueryData(licenseQueryOptions(licenseSlug))
      : null,
    licenseSlug
      ? queryClient.ensureQueryData(
          instanceLicenseEntitlementsQueryOptions(licenseSlug),
        )
      : null,
  ]);
}
