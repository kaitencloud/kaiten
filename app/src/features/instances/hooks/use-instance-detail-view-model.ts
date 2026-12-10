import type { InstanceWritable } from '@/api-client';
import { instanceToUpdateBody } from '../utils/instance-update-body';
import { instanceQueryOptions } from './instance-detail';
import type { InstanceRelatedSlugs } from './instance-detail/preload-instance-related-data';
import { useInstanceDetailData } from './instance-detail/use-instance-detail-data';
import { useInstanceDetailDerivedState } from './instance-detail/use-instance-detail-derived-state';
import { useInstanceDetailMutations } from './instance-detail/use-instance-detail-mutations';

export { instanceQueryOptions };

export const useInstanceDetailViewModel = (instanceSlug: string) => {
  const {
    instance,
    customer,
    license,
    entitlements,
    entitlementUsages,
    licenseEntitlements,
    deploymentZones,
    overviewReleases,
    releases,
  } = useInstanceDetailData(instanceSlug);
  const mutations = useInstanceDetailMutations(
    instance.slug!,
    instance.integrations,
  );
  const derivedState = useInstanceDetailDerivedState({
    instance,
    entitlements,
    entitlementUsages,
    licenseEntitlements,
    deploymentZones,
    overviewReleases,
    releases,
  });

  return {
    instance,
    customer,
    license,
    // The catalogue of entitlements, which names what the instance is entitled to
    // beyond the grants of its license (an add-on can grant one alone).
    entitlements,
    // What the license of the instance grants: what the grant of an add-on to attach
    // is compared with.
    licenseEntitlements,
    ...derivedState,
    ...mutations,
    /**
     * Saves fields of the instance edited in place. The instance as the page
     * shows it is what the edit opened with, and the same with the change is
     * what it sends: `saveInstanceOnFresh` reads the instance again and puts the
     * change on top. A new customer or license is loaded first (`related`).
     */
    saveInstanceFields: async (
      changes: Partial<InstanceWritable>,
      related: InstanceRelatedSlugs = {},
    ) => {
      await mutations.preloadRelatedData(related);
      const opened = instanceToUpdateBody(instance);
      await mutations.updateInstance({ ...opened, ...changes }, opened);
    },
  };
};

/** Saves fields of the instance edited in place: see `saveInstanceFields`. */
export type SaveInstanceFields = InstanceDetailViewModel['saveInstanceFields'];

export type InstanceDetailViewModel = ReturnType<
  typeof useInstanceDetailViewModel
>;
