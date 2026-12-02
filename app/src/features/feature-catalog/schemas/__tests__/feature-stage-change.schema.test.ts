import { describe, expect, it } from 'vite-plus/test';
import { zFeatureStageChange } from '@/api-client/zod.gen';
import { FEATURE_STAGES } from '@/domains/feature-catalog';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import {
  createFeatureStageChangeSchema,
  featureStageChangeBody,
  type FeatureStageChangeValues,
  initialFeatureStageChangeValues,
  NO_STAGE,
} from '../feature-stage-change.schema';

const ERRORS = 'Pages.Features.Stage.Form.Errors';

const lookup = (messages: unknown, key: string): unknown =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );

const valid: FeatureStageChangeValues = {
  note: '',
  releaseSlug: '',
  stage: 'GA',
};

/** What the form is refused with, as the field it is about and the key of the text. */
const refusals = (
  values: Partial<FeatureStageChangeValues>,
  // The stage the Feature is at, or null for a Feature the API sent with none.
  current: FeatureStageChangeValues['stage'] | null = 'BETA',
) => {
  const result = createFeatureStageChangeSchema(
    current === null || current === NO_STAGE ? undefined : current,
  ).safeParse({ ...valid, ...values });

  return result.success
    ? []
    : result.error.issues.map((issue) => [issue.path.join('.'), issue.message]);
};

describe('the stage of a change of stage', () => {
  it('takes any stage but the one the Feature is at', () => {
    for (const stage of FEATURE_STAGES.filter((stage) => stage !== 'BETA')) {
      expect(refusals({ stage })).toEqual([]);
    }
  });

  it('refuses the stage the Feature is at, which the API refuses with a 409', () => {
    expect(refusals({ stage: 'BETA' })).toEqual([
      ['stage', `${ERRORS}.stageRequired`],
    ]);
  });

  it('refuses no stage chosen yet', () => {
    expect(refusals({ stage: NO_STAGE })).toEqual([
      ['stage', `${ERRORS}.stageRequired`],
    ]);
  });

  it('refuses a word that is no stage of the contract', () => {
    expect(
      refusals({ stage: 'LIVE' as FeatureStageChangeValues['stage'] }),
    ).toEqual([['stage', `${ERRORS}.stageRequired`]]);
  });

  it('takes every stage for a Feature the API sent with none: there is none to move it from', () => {
    for (const stage of FEATURE_STAGES) {
      expect(refusals({ stage }, null)).toEqual([]);
    }
  });
});

describe('the note of a change of stage', () => {
  it.each([
    ['nothing', ''],
    ['spaces and a line break', '  \n '],
  ])('is optional, and %s is no note', (_name, note) => {
    expect(refusals({ note })).toEqual([]);
  });

  it('takes a note of 500 characters and refuses one of 501', () => {
    expect(refusals({ note: 'n'.repeat(500) })).toEqual([]);
    expect(refusals({ note: 'n'.repeat(501) })).toEqual([
      ['note', `${ERRORS}.noteTooLong`],
    ]);
  });

  it('counts the note as it is sent, trimmed', () => {
    expect(refusals({ note: `  ${'n'.repeat(500)} \n` })).toEqual([]);
    expect(refusals({ note: ` ${'n'.repeat(501)} ` })).toEqual([
      ['note', `${ERRORS}.noteTooLong`],
    ]);
  });
});

describe('every refusal of the form of a change of stage', () => {
  it('is a key of the texts of both languages, so that it reads in the language of the console', () => {
    const keys = [
      ...new Set(
        [refusals({ stage: NO_STAGE }), refusals({ note: 'n'.repeat(501) })]
          .flat()
          .map(([, message]) => message),
      ),
    ];

    expect(keys).toHaveLength(2);
    for (const key of keys) {
      expect(lookup(en, key as string), `${key} in en`).toEqual(
        expect.any(String),
      );
      expect(lookup(fr, key as string), `${key} in fr`).toEqual(
        expect.any(String),
      );
    }
  });
});

describe('the limit the texts of a change of stage state', () => {
  // The texts hold the number of the contract as words: it is read back from each text of each
  // language and held to the generated rule, which accepts that many characters and refuses
  // one more.
  const numbersIn = (messages: unknown, key: string) =>
    (lookup(messages, key) as string).match(/\d+/g)!.map(Number);
  const accepts = (note: string) =>
    zFeatureStageChange.shape.note.safeParse(note).success;

  it.each([
    ['en', en],
    ['fr', fr],
  ])(
    'is the contract’s, in the refusal and in the help of the field, in %s',
    (_language, messages) => {
      const limits = [
        ...numbersIn(messages, `${ERRORS}.noteTooLong`),
        ...numbersIn(messages, 'Pages.Features.Stage.Form.Descriptions.note'),
      ];

      expect(limits).toHaveLength(2);
      for (const limit of limits) {
        expect(accepts('n'.repeat(limit))).toBe(true);
        expect(accepts('n'.repeat(limit + 1))).toBe(false);
      }
    },
  );

  it('is the one the form holds a note to', () => {
    const [limit] = numbersIn(en, `${ERRORS}.noteTooLong`);

    expect(refusals({ note: 'n'.repeat(limit!) })).toEqual([]);
    expect(refusals({ note: 'n'.repeat(limit! + 1) })).not.toEqual([]);
  });
});

describe('the body of a change of stage', () => {
  it('is the stage and nothing else when nothing else was given', () => {
    const body = featureStageChangeBody({ ...valid, stage: 'ALPHA' });

    expect(body).toEqual({ stage: 'ALPHA' });
    expect(Object.keys(body)).toEqual(['stage']);
  });

  it('carries the slug of the Release when one was picked', () => {
    expect(
      featureStageChangeBody({ ...valid, releaseSlug: 'release-1-4-0' }),
    ).toEqual({ releaseSlug: 'release-1-4-0', stage: 'GA' });
  });

  it('carries the note trimmed', () => {
    expect(
      featureStageChangeBody({ ...valid, note: '  Shipped.  \n' }),
    ).toEqual({ note: 'Shipped.', stage: 'GA' });
  });

  it('leaves a note of blanks out, so that none is sent empty', () => {
    const body = featureStageChangeBody({ ...valid, note: '   \n  ' });

    expect('note' in body).toBe(false);
    expect('releaseSlug' in body).toBe(false);
  });

  it('is what the contract takes', () => {
    const body = featureStageChangeBody({
      note: 'Shipped with 1.4.0.',
      releaseSlug: 'release-1-4-0',
      stage: 'GA',
    });

    expect(zFeatureStageChange.safeParse(body).success).toBe(true);
  });

  it('cannot be made before a stage is chosen', () => {
    expect(() => featureStageChangeBody({ ...valid, stage: NO_STAGE })).toThrow(
      RangeError,
    );
  });
});

describe('the values a change of stage opens with', () => {
  it('have nothing typed, no Release and no stage chosen', () => {
    expect(initialFeatureStageChangeValues()).toEqual({
      note: '',
      releaseSlug: '',
      stage: NO_STAGE,
    });
  });

  it('have the stage chosen when it opens to move the Feature to one', () => {
    expect(initialFeatureStageChangeValues('ARCHIVED')).toEqual({
      note: '',
      releaseSlug: '',
      stage: 'ARCHIVED',
    });
  });
});
