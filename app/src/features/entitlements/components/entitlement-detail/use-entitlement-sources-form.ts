import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { Entitlement } from '@/api-client';
import { handleBillingProblem, setProblemFieldError } from '@/domains/billing';
import { useAppForm } from '@/hooks/form';
import { getApiErrorMessage } from '@/lib/errors';
import { useEntitlementFormMutations } from '../../hooks';
import {
  entitlementToUpdateBody,
  sourcesToBody,
} from '../../utils/entitlement-writable';
import {
  entitlementSourcesFormSchema,
  getEntitlementFormDefaults,
} from '../form/entitlement-form.shared';
import { sourceRefusalsOf } from '../form/entitlement-source-refusals';

// What the API refuses in the sources, said on the list of sources.
const SOURCE_REFUSALS = sourceRefusalsOf('UpdateEntitlement');

/**
 * The form of the dialog that edits the sources of a combined entitlement and their
 * weights: a list, which cannot be edited in place. The update replaces the
 * entitlement as a whole, so it is sent on the entitlement read again, with the
 * sources alone changed (`saveEntitlementOnFresh`). What the form opened with is
 * kept as it was: the dialog is mounted when it opens.
 */
export function useEntitlementSourcesForm(
  entitlement: Entitlement,
  onSaved: () => void,
) {
  const { t } = useTranslation();
  const { updateMutation } = useEntitlementFormMutations();
  const [opened] = useState(() => ({
    body: entitlementToUpdateBody(entitlement),
    // As the API wrote them back: its order, its canonical weights.
    values: { sources: getEntitlementFormDefaults(entitlement).sources },
  }));

  const form = useAppForm({
    defaultValues: opened.values,
    validators: { onChange: entitlementSourcesFormSchema },
    onSubmit: async ({ formApi, value }) => {
      try {
        await updateMutation.mutateAsync({
          edited: { ...opened.body, sources: sourcesToBody(value.sources) },
          entitlementSlug: entitlement.slug!,
          opened: opened.body,
        });
        toast.success(t('Pages.Entitlements.Mutation.Form.updateSuccess'));
        onSaved();
      } catch (error) {
        const messageKey =
          SOURCE_REFUSALS[handleBillingProblem(error).code ?? ''];
        if (messageKey) {
          setProblemFieldError(formApi, 'sources', t(messageKey));
          return;
        }
        toast.error(getApiErrorMessage(error));
      }
    },
  });

  return { form };
}
