import type { Feature, FeatureWritable } from '@/api-client';
import type { FeatureFormValues } from './feature-form.schema';
import { fieldsToTarget } from './feature-target';

const optionalText = (text: string): string | undefined => {
  const trimmed = text.trim();

  return trimmed === '' ? undefined : trimmed;
};

/**
 * The body of a new Feature: what the form holds, at the stage it chose. The tags are sorted
 * as the server sorts them, so that a body is the same whichever order they were typed in; a
 * description of blanks is no description, which the API takes as absent and not as "";
 * the target is the one the fields stand for, or none.
 */
export const featureFormValuesToCreateBody = (
  values: FeatureFormValues,
): FeatureWritable => ({
  description: optionalText(values.description),
  name: values.name.trim(),
  slug: values.slug,
  stage: values.stage,
  tags: [...values.tags].sort(),
  target: fieldsToTarget(values),
});

/**
 * A Feature as the body of its update, as the API stores it, with no stage: the update takes
 * the stored one or none, and a stage changes only by a change of stage. The page builds the
 * two bodies an edit in place compares from it, and the merge (`writeOnFresh`) the third, from
 * the Feature just read. Nothing
 * of it is tidied, so that a member the form did not change goes back as it was stored.
 */
export const featureToUpdateBody = (feature: Feature): FeatureWritable => ({
  ...(feature.description === undefined
    ? {}
    : { description: feature.description }),
  name: feature.name,
  slug: feature.slug,
  tags: [...(feature.tags ?? [])],
  ...(feature.target ? { target: { ...feature.target } } : {}),
});
