import { type AnyFormApi, useStore } from '@tanstack/react-form';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import type { Feature, FeatureWarning } from '@/api-client';
import { listReleasesQueryKey } from '@/api-client/@tanstack/react-query.gen';
import { getProblemCode } from '@/domains/billing';
import {
  FEATURE_STAGE_LABEL_KEYS,
  type FeatureStage,
} from '@/domains/feature-catalog';
import { useAppForm } from '@/hooks/form';
import { useSingleFlight } from '@/hooks/use-single-flight';
import { getApiErrorMessage } from '@/lib/errors';
import { invalidateFeatureQueries } from '../queries';
import {
  createFeatureStageChangeSchema,
  featureStageChangeBody,
  type FeatureStageChangeValues,
  featureStageFormOpts,
  initialFeatureStageChangeValues,
} from '../schemas';
import {
  ALREADY_IN_STAGE,
  FEATURE_NOT_FOUND,
  placeStageRefusal,
  RELEASE_NOT_FOUND,
} from '../utils/feature-stage-refusals';
import { useChangeFeatureStage } from './use-change-feature-stage';

/** What a change of stage that raised warnings leaves to show: the stage it moved to, and what was noticed. */
export type FeatureStageOutcome = {
  stage: FeatureStage;
  warnings: readonly FeatureWarning[];
};

type UseFeatureStageFormOptions = {
  /** The Feature to move. */
  feature: Feature;
  /** The stage chosen when the dialog opens, for the control that moves a Feature to one. */
  initialStage?: FeatureStage;
  /** Closes the dialog: the change raised no warning, or someone else made it first. */
  onClose: () => void;
};

/**
 * The form of a change of stage. When the API accepts it the dialog closes, unless the answer
 * has warnings: those are kept in `result`, for the dialog to show until it is told it is
 * done. A refusal is shown where it is about, on its field, and the form keeps what was typed;
 * one that no field is to blame for is a toast. Someone else having moved the Feature to the
 * stage meanwhile, or having deleted it, is said in a toast too, and what shows the Feature is
 * read again, so that the page and the lists show where it is; there is nothing left to ask,
 * so the dialog closes. The form sends once,
 * however many times it is submitted before the answer, and is `pending` until the change
 * and the refresh of what shows the Feature are done, from the press of the button.
 */
export function useFeatureStageForm({
  feature,
  initialStage,
  onClose,
}: UseFeatureStageFormOptions) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const mutation = useChangeFeatureStage();
  const [result, setResult] = useState<FeatureStageOutcome | null>(null);
  const [openedValues] = useState(() =>
    initialFeatureStageChangeValues(initialStage),
  );
  const schema = useMemo(
    () => createFeatureStageChangeSchema(feature.stage),
    [feature.stage],
  );

  function refuse(error: unknown, formApi: AnyFormApi, stage: FeatureStage) {
    const code = getProblemCode(error);
    if (code === ALREADY_IN_STAGE || code === FEATURE_NOT_FOUND) {
      // The API's sentence names the stage by its code; the console names it as it shows it.
      toast.error(
        code === ALREADY_IN_STAGE
          ? t('Pages.Features.Stage.Refusals.alreadyInStage', {
              stage: t(FEATURE_STAGE_LABEL_KEYS[stage]),
            })
          : getApiErrorMessage(error),
      );
      void invalidateFeatureQueries(queryClient, feature.slug);
      onClose();

      return;
    }
    if (code === RELEASE_NOT_FOUND) {
      // The list the field offers still holds the Release: read it again.
      void queryClient.invalidateQueries({ queryKey: listReleasesQueryKey() });
    }
    if (!placeStageRefusal(formApi, error)) {
      toast.error(getApiErrorMessage(error));
    }
  }

  async function save(values: FeatureStageChangeValues, formApi: AnyFormApi) {
    const body = featureStageChangeBody(values);
    try {
      const answer = await mutation.mutateAsync({
        body,
        path: { featureSlug: feature.slug },
      });
      if (answer.warnings.length > 0) {
        setResult({ stage: body.stage, warnings: answer.warnings });
      } else {
        onClose();
      }
    } catch (error) {
      refuse(error, formApi, body.stage);
    }
  }

  const send = useSingleFlight(save);
  const form = useAppForm({
    ...featureStageFormOpts,
    defaultValues: openedValues,
    onSubmit: ({ formApi, value }) => send(value, formApi),
    validators: { onChange: schema },
  });

  // The form is submitting from the press of the button, a moment before the request is out.
  const submitting = useStore(form.store, (state) => state.isSubmitting);

  return { form, pending: mutation.isPending || submitting, result };
}
