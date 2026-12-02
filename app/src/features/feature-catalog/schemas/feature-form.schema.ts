import { z } from 'zod';
import type { Feature } from '@/api-client';
import { zFeatureTarget, zFeatureWritable } from '@/api-client/zod.gen';
import type {
  FeaturePeriodUnit,
  FeatureStage,
} from '@/domains/feature-catalog';
import { addFeatureTags } from './feature-tags';
import {
  defaultTargetFields,
  fieldsToPeriod,
  NO_TARGET,
  targetToFields,
} from './feature-target';

// The texts of the refusals of the form, written out in full: no check reads a key built at
// run time.
const KEYS = {
  descriptionTooLong: 'Pages.Features.Mutation.Form.Errors.descriptionTooLong',
  nameRequired: 'Pages.Features.Mutation.Form.Errors.nameRequired',
  nameTooLong: 'Pages.Features.Mutation.Form.Errors.nameTooLong',
  slugFormat: 'Pages.Features.Mutation.Form.Errors.slugFormat',
  slugLength: 'Pages.Features.Mutation.Form.Errors.slugLength',
  slugRequired: 'Pages.Features.Mutation.Form.Errors.slugRequired',
  slugReserved: 'Pages.Features.Mutation.Form.Errors.slugReserved',
  tagDraft: 'Pages.Features.Mutation.Form.Errors.tagDraft',
  tagInvalid: 'Pages.Features.Mutation.Form.Errors.tagInvalid',
  tagsLimit: 'Pages.Features.Mutation.Form.Errors.tagsLimit',
  tagTooLong: 'Pages.Features.Mutation.Form.Errors.tagTooLong',
  targetYear: 'Pages.Features.Mutation.Form.Errors.targetYear',
} as const;

/**
 * The slugs a Feature cannot have: the address of each is a page of its own under
 * `/catalog/features`, and the page of a Feature with that slug would be hidden behind it.
 */
const RESERVED_SLUGS: readonly string[] = ['new'];

export const isReservedFeatureSlug = (slug: string): boolean =>
  RESERVED_SLUGS.includes(slug);

type Issue = z.core.$ZodIssue;

/**
 * A member of the contract in the words of the form. The generated rule decides whether a
 * value is valid, so the form cannot drift from the API; the first way it refuses a value
 * is given the key of a text of the locales by `wording`, which is told the value as well.
 */
function worded<Rule extends z.ZodType>(
  rule: Rule,
  wording: (issue: Issue, value: unknown) => string,
) {
  return z.custom<z.output<Rule>>().superRefine((value, context) => {
    const [issue] = rule.safeParse(value).error?.issues ?? [];
    if (issue) {
      context.addIssue({ code: 'custom', message: wording(issue, value) });
    }
  });
}

const targetStages = zFeatureTarget.shape.stage;

// The members both forms hold: the contract's (`name`, `slug`, `description`, `tags`), what is
// typed in the tags field and not yet a tag, and the target as the flat fields of
// `feature-target.ts`.
const sharedShape = {
  description: worded(
    zFeatureWritable.shape.description.unwrap(),
    () => KEYS.descriptionTooLong,
  ),
  name: worded(zFeatureWritable.shape.name, (issue) =>
    issue.code === 'too_big' ? KEYS.nameTooLong : KEYS.nameRequired,
  ).refine((name) => name === '' || name.trim() !== '', {
    message: KEYS.nameRequired,
  }),
  slug: worded(zFeatureWritable.shape.slug, (issue, value) => {
    if (value === '') {
      return KEYS.slugRequired;
    }

    return issue.code === 'invalid_format' ? KEYS.slugFormat : KEYS.slugLength;
  }),
  tags: worded(zFeatureWritable.shape.tags.unwrap(), (issue) => {
    if ('origin' in issue && issue.origin === 'array') {
      return KEYS.tagsLimit;
    }

    return issue.code === 'too_big' ? KEYS.tagTooLong : KEYS.tagInvalid;
  }),
  tagsDraft: z.string(),
  targetIndex: z.string(),
  targetStage: z.enum([NO_TARGET, ...targetStages.options]),
  targetUnit: z.custom<FeaturePeriodUnit>(),
  targetYear: z.string(),
};

type SharedValues = z.infer<z.ZodObject<typeof sharedShape>>;

// What the two forms check alike. A tag typed and left in the tags field that cannot be added
// is not a tag of the Feature: it is in no value that is sent, so the form is held back
// while it stands, and one that can be added is added when the field loses the focus. The
// period is built from what is typed and read by the contract's own rule, which a year out
// of its four digits does not pass.
function checkSharedValues(values: SharedValues, context: z.RefinementCtx) {
  if (
    values.tagsDraft.trim() !== '' &&
    addFeatureTags(values.tags, values.tagsDraft.split(',')).refusal
  ) {
    context.addIssue({
      code: 'custom',
      message: KEYS.tagDraft,
      path: ['tagsDraft'],
    });
  }
  if (values.targetStage === NO_TARGET) {
    return;
  }
  const period = fieldsToPeriod(values);

  if (
    period === null ||
    !zFeatureTarget.shape.period.safeParse(period).success
  ) {
    context.addIssue({
      code: 'custom',
      message: KEYS.targetYear,
      path: ['targetYear'],
    });
  }
}

/**
 * What the form that changes a Feature holds and checks. A name of blanks is no name and a
 * description is trimmed when it is sent, so neither is kept as the contract would allow it.
 * It has no stage: an edit neither shows nor sends one, and a Feature at a stage this build
 * does not know stays editable.
 */
export const featureFormSchema = z
  .object(sharedShape)
  .superRefine(checkSharedValues);

/**
 * What a new Feature is checked against: the schema above with the stage it is created at,
 * and a slug that no page of its own takes. An edit keeps `featureFormSchema`: the slug is
 * locked there, and a Feature an API client made with a reserved one stays editable.
 */
export const createFeatureFormSchema = z
  .object({ ...sharedShape, stage: zFeatureWritable.shape.stage.unwrap() })
  .superRefine(checkSharedValues)
  .superRefine((values, context) => {
    if (isReservedFeatureSlug(values.slug)) {
      context.addIssue({
        code: 'custom',
        message: KEYS.slugReserved,
        path: ['slug'],
      });
    }
  });

/** What the form holds; `stage` is a new Feature's only, and an edit carries the stored one. */
export type FeatureFormValues = SharedValues & { stage?: FeatureStage };

/** The values a new Feature opens with: nothing typed, at Planned, with no tag and no target. */
export const initialFeatureFormValues = (
  now: Date = new Date(),
): FeatureFormValues => ({
  description: '',
  name: '',
  slug: '',
  stage: 'PLANNED',
  tags: [],
  tagsDraft: '',
  ...defaultTargetFields(now),
});

/**
 * The values of a stored Feature. Its stage is carried as it is, absent when it has none:
 * an edit neither shows, checks nor sends it, since it changes only by a change of stage.
 */
export const featureToFormValues = (
  feature: Feature,
  now: Date = new Date(),
): FeatureFormValues => ({
  description: feature.description ?? '',
  name: feature.name,
  slug: feature.slug,
  stage: feature.stage,
  tags: [...(feature.tags ?? [])],
  tagsDraft: '',
  ...targetToFields(feature.target, now),
});
