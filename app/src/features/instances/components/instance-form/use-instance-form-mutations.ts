import { useMutation } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import type { Instance } from '@/api-client';
import {
  createInstanceMutation,
  getInstanceQueryKey,
  patchInstanceMutation,
} from '@/api-client/@tanstack/react-query.gen';
import { startAttioSyncWatcher } from '@/domains/crm-sync';
import {
  invalidateInstanceQueries,
  invalidateInstancesListQueries,
} from '../../hooks/instance-query-invalidation';

/**
 * The writes of the creation form and what each refreshes: the create, and the
 * PATCH that carries the lifecycle stage, which the API does not take in the
 * creation body and which is sent once the instance exists.
 */
export function useInstanceFormMutations() {
  const { queryClient } = useRouteContext({ from: '__root__' });

  const createMutation = useMutation({
    ...createInstanceMutation(),
    onSuccess: async (createdInstance) => {
      // Creation lands on the new instance's page. Caching it here lets that
      // route read it instead of fetching it: each list row mounts a closed
      // deployment dialog whose disabled observer sits on this same query, and
      // when the list unmounts mid-fetch that last observer leaving cancels
      // the fetch the route awaits (CancelledError, route error page).
      if (createdInstance.slug) {
        queryClient.setQueryData<Instance>(
          getInstanceQueryKey({ path: { instanceSlug: createdInstance.slug } }),
          createdInstance,
        );
      }
      await invalidateInstancesListQueries(queryClient);
      void startAttioSyncWatcher({
        queryClient,
        entityKind: 'instance',
        entitySlug: createdInstance.slug ?? '',
        integrations: createdInstance.integrations,
      });
    },
  });

  // Lifecycle stage is a PATCH-only field, persisted separately once the
  // instance exists. The slug of the new instance is given with each call.
  const lifecycleMutation = useMutation({
    ...patchInstanceMutation(),
    onSuccess: async (_response, variables) => {
      await invalidateInstanceQueries(queryClient, variables.path.instanceSlug);
    },
  });

  return { createMutation, lifecycleMutation };
}
