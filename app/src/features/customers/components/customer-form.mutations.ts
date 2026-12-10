import { useMutation } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { createCustomerMutation } from '@/api-client/@tanstack/react-query.gen';
import { startAttioSyncWatcher } from '@/domains/crm-sync';
import { invalidateCustomerQueries } from '@/domains/customer-management';

/**
 * The creation of a customer. Its fields are then edited in place on its page
 * (`useSaveCustomerFields`), never through this form.
 */
export function useCustomerFormMutations() {
  const { t } = useTranslation();
  const { queryClient } = useRouteContext({ from: '__root__' });

  const createMutation = useMutation({
    ...createCustomerMutation(),
    onSuccess: async (createdCustomer) => {
      await invalidateCustomerQueries(queryClient);
      void startAttioSyncWatcher({
        queryClient,
        entityKind: 'customer',
        entitySlug: createdCustomer.slug ?? '',
        integrations: createdCustomer.integrations,
      });
      toast.success(t('Pages.Customers.Mutation.Form.createSuccess'));
    },
  });

  return { createMutation };
}
