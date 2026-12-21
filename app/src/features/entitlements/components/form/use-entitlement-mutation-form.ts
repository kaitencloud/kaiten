import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { EntitlementWritable, Entitlement } from '@/api-client';
import { handleBillingProblem, setProblemFieldError } from '@/domains/billing';
import type { FormRecovery } from '@/functionals/form-recovery';
import { useAppForm } from '@/hooks/form';
import { getApiErrorMessage } from '@/lib/errors';
import { useEntitlementFormMutations } from '../../hooks';
import {
  conditionUnitFields,
  isNumberFamily,
  sourcesToBody,
} from '../../utils/entitlement-writable';
import {
  type EntitlementFormValues,
  entitlementFormSchema,
  initialEntitlementFormValues,
  isCombinedFormValues,
} from './entitlement-form.shared';
import { resolveResetFields } from './entitlement-reset-period.shared';
import { toOptionalSlug } from './entitlement-slug.shared';
import { sourceRefusalsOf } from './entitlement-source-refusals';

type RefusedField = 'resetAnchor' | 'slug' | 'sources';

type Refusal = { field?: RefusedField; messageKey: string };

const FORM = 'Pages.Entitlements.Mutation.Form';

// The refusals of the API about the slug, the reset pair and the sources, by their code. The
// API names the field in prose, in `detail`, and does not locate it, and its words are English
// and its own: each code has a sentence of the locales. A refusal of what the person
// chose is shown on its field. One about a choice the form holds and locks is shown above the
// buttons (`field` absent): the person cannot change it to mend it, and a refusal pinned to a
// disabled control would never go.
const REFUSALS: Record<string, Refusal> = {
  ...Object.fromEntries(
    Object.entries(sourceRefusalsOf('CreateEntitlement')).map(
      ([code, messageKey]) => [code, { field: 'sources', messageKey }],
    ),
  ),
  // A combined entitlement counts per instance, and the form holds the choice there and locks
  // it, so the person cannot change it to mend the refusal: shown above the buttons.
  'CreateEntitlement.CombinedLimitScopeMustBeInstance': {
    messageKey: `${FORM}.Refusals.combinedLimitScope`,
  },
  'CreateEntitlement.SlugConflict': {
    field: 'slug',
    messageKey: `${FORM}.Errors.slugConflict`,
  },
  'CreateEntitlement.InvalidResetAnchor': {
    field: 'resetAnchor',
    messageKey: `${FORM}.Errors.resetAnchorCadence`,
  },
};

/** The body of a creation, built from the values of the form. */
const entitlementFormValuesToBody = (
  value: EntitlementFormValues,
): EntitlementWritable => {
  const combined = isCombinedFormValues(value);
  const body: EntitlementWritable = {
    ...value,
    groupSlugs: value.groupSlugs?.filter(Boolean) ?? [],
    // A blank slug is left out so the API generates one.
    slug: toOptionalSlug(value.slug),
    // Overwrites the sentinel the form carries.
    ...resolveResetFields(value),
    // The lines of the form are not the sources of a request: only a combined
    // entitlement names any, and the API refuses them on another.
    sources: combined ? sourcesToBody(value.sources) : undefined,
  };
  if (!isNumberFamily(body.type)) {
    body.aggregationMethod = undefined;
    body.warningThresholdPercent = undefined;
  }
  // Only a number says where its usage comes from, and only a NUMBER can have it
  // combined: the API answers 400 to a flag or a configuration that names it, and to
  // a credit pool that names the other, which a type changed on the form leaves behind.
  body.usageSource = !isNumberFamily(body.type)
    ? undefined
    : combined
      ? 'COMBINED_USAGE'
      : 'CALCULATED_USAGE';
  if (combined) {
    // A combined entitlement is a SUM that takes the window of its sources, which the
    // API derives from them and refuses a value that is not theirs: it sends none,
    // on creation and on every edit, since the edit may move the sources to another
    // window. Nothing crosses on a sum, so there is no threshold to warn at either.
    body.aggregationMethod = 'SUM';
    body.resetPeriod = undefined;
    body.resetAnchor = undefined;
    body.warningThresholdPercent = undefined;
    // It sums counters that apply to the whole instance, so it counts per instance too,
    // whatever scope the values still hold (an input stored before the two were made
    // exclusive says RESOURCE). A combined entitlement is always INSTANCE, so an edit
    // echoes what is stored, and the API refuses the other on a creation.
    body.limitScope = 'INSTANCE';
  }
  // Only a NUMBER chooses what its limit applies to: the API refuses a scope on a Boolean or
  // a Config entitlement (400), and an AI credit pool is one balance per instance, so a form
  // that was switched to one of them leaves the choice it held behind.
  if (body.type !== 'NUMBER') {
    body.limitScope = undefined;
  }
  conditionUnitFields(body);

  return body;
};

/**
 * The form of an entitlement, and the sentence of the locales for a refusal that
 * has no field to be shown on (`refusal`, a translation key, or none).
 *
 * `recovery` is the one of the creation page: the form then starts from its
 * values (the restored ones are put in by `useFormRecoveryForm`), and a creation
 * is sent through it, so that an accepted one is never offered again. The form
 * only creates: an entitlement is edited in place on its page.
 */
export const useEntitlementMutationForm = (
  onSuccess?: (entitlement: Entitlement) => void,
  recovery?: FormRecovery<EntitlementFormValues>,
  /** Told which field a refusal was shown on: a wizard goes back to its step. */
  onFieldRefused?: (field: RefusedField) => void,
) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { createMutation } = useEntitlementFormMutations();
  const [openedValues] = useState(
    () => recovery?.pristine ?? initialEntitlementFormValues,
  );
  const [refusal, setRefusal] = useState<string | null>(null);

  // The body is built before the request, outside `send`: an error thrown while
  // building it is not an answer that never came.
  const createEntitlement = (body: EntitlementWritable) =>
    recovery
      ? recovery.send(() => createMutation.mutateAsync({ body }), {
          created: (created) => ({
            id: created.slug ?? created.id,
            label: created.name,
          }),
        })
      : createMutation.mutateAsync({ body });

  const form = useAppForm({
    defaultValues: openedValues,
    validators: {
      onChange: entitlementFormSchema,
    },
    listeners: {
      onChange: ({ formApi }) => {
        const combined = isCombinedFormValues(formApi.state.values);
        // A credit pool and a combined entitlement are always summed.
        if (
          (formApi.state.values.type === 'NUMBER_AI_CREDIT' || combined) &&
          formApi.state.values.aggregationMethod !== 'SUM'
        )
          formApi.setFieldValue('aggregationMethod', 'SUM');
        // A combined entitlement sums counters that apply to the whole instance, so it counts
        // per instance too. The fields keep the two choices apart (combined is not offered
        // while the limit applies to each resource, and the scope is locked once combined is
        // chosen); this keeps them apart for any change of the values. It does not hear a
        // restore, which sets them with `reset`: `entitlementRecovery` mends those, and the
        // body sends INSTANCE for a combined entitlement whatever the values hold.
        if (combined && formApi.state.values.limitScope !== 'INSTANCE')
          formApi.setFieldValue('limitScope', 'INSTANCE');
      },
    },
    onSubmit: async ({ formApi, value }) => {
      setRefusal(null);
      try {
        const body = entitlementFormValuesToBody(value);
        if (body.type === 'NUMBER_AI_CREDIT') body.aggregationMethod = 'SUM';

        const savedEntitlement = await createEntitlement(body);

        toast.success(t('Pages.Entitlements.Mutation.Form.createSuccess'));

        if (onSuccess) {
          onSuccess(savedEntitlement);
          return;
        }

        navigate({ to: '/catalog/entitlements' });
      } catch (error) {
        const known = REFUSALS[handleBillingProblem(error).code ?? ''];
        if (known && !known.field) {
          setRefusal(known.messageKey);

          return;
        }
        if (known?.field) {
          // A field that is not on screen has nowhere to show the refusal.
          if (formApi.getFieldMeta(known.field)) {
            setProblemFieldError(formApi, known.field, t(known.messageKey));
            onFieldRefused?.(known.field);
          } else {
            toast.error(t(known.messageKey));
          }

          return;
        }
        toast.error(getApiErrorMessage(error));
      }
    },
  });

  return { form, refusal };
};
