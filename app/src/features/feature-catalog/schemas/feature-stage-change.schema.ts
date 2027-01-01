import { z } from 'zod';
import type { FeatureStageChange } from '@/api-client';
import { zFeatureStageChange } from '@/api-client/zod.gen';
import type { FeatureStage } from '@/domains/feature-catalog';

// The texts of the refusals of the form, written out in full: no check reads a key built at
// run time.
const KEYS = {
  noteTooLong: 'Pages.Features.Stage.Form.Errors.noteTooLong',
  stageRequired: 'Pages.Features.Stage.Form.Errors.stageRequired',
} as const;

/** What the stage field holds until a stage is chosen. */
export const NO_STAGE = '';

/**
 * What the dialog of a change of stage holds: the stage chosen, the slug of the Release it
 * came with (empty for none) and the note, as typed.
 */
export type FeatureStageChangeValues = {
  note: string;
  releaseSlug: string;
  stage: FeatureStage | typeof NO_STAGE;
};

const stages = zFeatureStageChange.shape.stage;
const noteRule = zFeatureStageChange.shape.note.unwrap();

/**
 * What a change of stage is checked against: a stage the Feature is not at, and a note the
 * contract takes. The note is read as it is sent, trimmed, and one of blanks is no note, which
 * the form leaves out, so only a note that is too long is refused. The Release is one of the
 * list the dialog offers, whose slugs have the contract's own rule.
 */
export function createFeatureStageChangeSchema(
  current: FeatureStage | undefined,
) {
  return z.object({
    note: z.string().superRefine((note, context) => {
      const trimmed = note.trim();
      if (trimmed !== '' && !noteRule.safeParse(trimmed).success) {
        context.addIssue({ code: 'custom', message: KEYS.noteTooLong });
      }
    }),
    releaseSlug: z.string(),
    stage: z
      .custom<FeatureStageChangeValues['stage']>()
      .superRefine((stage, context) => {
        if (!stages.safeParse(stage).success || stage === current) {
          context.addIssue({ code: 'custom', message: KEYS.stageRequired });
        }
      }),
  });
}

/**
 * The values a change of stage opens with: nothing typed and no Release, and no stage chosen
 * unless the dialog was opened to move the Feature to one, as Archive does.
 */
export const initialFeatureStageChangeValues = (
  initialStage?: FeatureStage,
): FeatureStageChangeValues => ({
  note: '',
  releaseSlug: '',
  stage: initialStage ?? NO_STAGE,
});

/**
 * The body of a change of stage for the values of the dialog: the stage, and the Release and
 * the note only when there are some, so that none is sent empty. The note is trimmed.
 */
export function featureStageChangeBody(
  values: FeatureStageChangeValues,
): FeatureStageChange {
  if (values.stage === NO_STAGE) {
    throw new RangeError('A change of stage names the stage it moves to');
  }
  const note = values.note.trim();

  return {
    stage: values.stage,
    ...(values.releaseSlug === '' ? {} : { releaseSlug: values.releaseSlug }),
    ...(note === '' ? {} : { note }),
  };
}
