import type { AnyFormApi } from '@tanstack/react-form';
import {
  getProblemCode,
  placeRefusalOnFields,
  setProblemFieldError,
} from '@/domains/billing';

/** Another Feature has the slug: the one refusal a person can mend by typing another. */
const SLUG_TAKEN = 'CreateFeature.SlugConflict';

// Where a 422 that locates its errors is shown, by the location it gives, which a field of
// the form is named without. The schema of the form is the contract's, so these are what a
// refusal the form let through would be about.
const FIELDS_BY_LOCATION = {
  description: 'description',
  name: 'name',
  slug: 'slug',
  stage: 'stage',
  tags: 'tags',
  target: 'targetStage',
  'target.period': 'targetYear',
  'target.stage': 'targetStage',
} as const;

// The refusals that no field of this form can cause: the update sends the stored slug and
// never a stage. They are said above the buttons, in the console's words, if one comes.
const ALERT_REFUSALS: Readonly<Record<string, string>> = {
  'UpdateFeature.ImmutableSlug':
    'Pages.Features.Mutation.Form.Refusals.immutableSlug',
  'UpdateFeature.StageNotSettable':
    'Pages.Features.Mutation.Form.Refusals.stageNotSettable',
};

/** Where a refusal of the API was shown. */
type PlacedRefusal =
  | { shown: 'alert'; messageKey: string }
  | { shown: 'field' }
  | { shown: 'nowhere' };

/**
 * Shows a refusal of the API where it is about: the slug already taken on the slug, the
 * errors a 422 locates on their fields, and the two refusals this form cannot cause
 * above the buttons (the caller draws them from the key of the sentence). The words of a
 * field are the console's own, and the field takes them back when what was typed changes.
 * What is left, a read that failed or a Feature deleted meanwhile, is for the caller's toast.
 */
export function placeFeatureRefusal(
  form: AnyFormApi,
  error: unknown,
): PlacedRefusal {
  const code = getProblemCode(error);

  if (code === SLUG_TAKEN) {
    setProblemFieldError(
      form,
      'slug',
      'Pages.Features.Mutation.Form.Errors.slugTaken',
    );

    return { shown: 'field' };
  }
  const messageKey =
    code && Object.hasOwn(ALERT_REFUSALS, code)
      ? ALERT_REFUSALS[code]
      : undefined;
  if (messageKey) {
    return { messageKey, shown: 'alert' };
  }

  return placeRefusalOnFields(form, error, { byLocation: FIELDS_BY_LOCATION })
    ? { shown: 'field' }
    : { shown: 'nowhere' };
}
