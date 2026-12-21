import { useMutation } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useCallback } from 'react';
import type { Customer, CustomerWritable } from '@/api-client';
import { startAttioSyncWatcher } from '@/domains/crm-sync';
import {
  customerToUpdateBody,
  invalidateCustomerQueries,
  saveCustomerOnFresh,
} from '@/domains/customer-management';

export type SaveCustomerFields = (
  changes: Partial<CustomerWritable>,
) => Promise<void>;

/**
 * Saves fields of a customer edited in place on its page. The update replaces
 * the customer as a whole, so it is sent on the customer read again: only what
 * `changes` holds is changed. It toasts nothing: the editor that called it says
 * the change was saved, or why it was not.
 */
export function useSaveCustomerFields(customer: Customer): SaveCustomerFields {
  const { queryClient } = useRouteContext({ from: '__root__' });
  const { mutateAsync } = useMutation({
    mutationFn: saveCustomerOnFresh,
    onSuccess: async (_saved, { customerSlug }) => {
      const syncWatcher = startAttioSyncWatcher({
        queryClient,
        entityKind: 'customer',
        entitySlug: customerSlug,
        integrations: customer.integrations,
        watchForChange: true,
      });
      await invalidateCustomerQueries(queryClient, customerSlug);
      void syncWatcher;
    },
  });

  return useCallback(
    async (changes) => {
      const opened = customerToUpdateBody(customer);

      await mutateAsync({
        customerSlug: customer.slug!,
        edited: { ...opened, ...changes },
        opened,
      });
    },
    [customer, mutateAsync],
  );
}
