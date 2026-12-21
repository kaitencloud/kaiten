import { useMutation } from '@tanstack/react-query';
import { useRouteContext } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { getApiErrorMessage } from '@/lib/errors';
import {
  createDeploymentZoneMutation,
  listDeploymentZonesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import { releaseManagementOverviewBaseQueryKey } from '@/domains/release-management';
import { useAppForm } from '@/hooks/form';
import {
  type DeploymentZoneFormValues,
  deploymentZoneFormSchema,
} from '../schemas/deployment-zone.schema';
import type { DeploymentZoneFormProps } from '../types';
import { deploymentZoneFormValuesToWriteBody } from '../utils/deployment-zone-form.shared';

const initialDeploymentZoneFormValues: DeploymentZoneFormValues = {
  name: '',
  type: 'development',
  description: '',
  metadata: undefined,
  releaseId: undefined,
  slug: '',
};

/**
 * The form that creates a zone. A zone is edited in place on its page, field
 * by field (`useSaveDeploymentZoneFields`), so this form only creates.
 */
export const useDeploymentZoneForm = ({
  onSuccess,
  prepareValues,
}: DeploymentZoneFormProps) => {
  const { t } = useTranslation();
  const { queryClient } = useRouteContext({ from: '__root__' });

  const createMutation = useMutation({
    ...createDeploymentZoneMutation(),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: listDeploymentZonesQueryKey(),
        }),
        queryClient.invalidateQueries({
          queryKey: releaseManagementOverviewBaseQueryKey,
        }),
      ]);
      onSuccess?.();
    },
  });

  const form = useAppForm({
    defaultValues: initialDeploymentZoneFormValues,
    validators: {
      onChange: deploymentZoneFormSchema as any,
    },
    onSubmit: async ({ value }) => {
      const preparedValue = prepareValues?.(value) ?? value;

      try {
        await createMutation.mutateAsync({
          body: deploymentZoneFormValuesToWriteBody(preparedValue),
        });
        toast.success(t('Features.Releases.Success.zoneCreated'));
      } catch (e) {
        toast.error(getApiErrorMessage(e));
      }
    },
  });

  return {
    form,
    isLoading: createMutation.isPending,
  };
};
