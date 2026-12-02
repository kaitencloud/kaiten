import { describe, expect, it } from 'vite-plus/test';
import type { Feature } from '@/api-client';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import {
  createFeatureFormSchema,
  featureFormSchema,
  type FeatureFormValues,
  featureToFormValues,
  initialFeatureFormValues,
  isReservedFeatureSlug,
} from '../feature-form.schema';
import { NO_TARGET } from '../feature-target';

const NOW = new Date('2026-08-15T10:00:00.000Z');

const AUTHOR = { id: 'user-ada', name: 'Ada Lovelace' };

const ERRORS = 'Pages.Features.Mutation.Form.Errors';

const valid: FeatureFormValues = {
  ...initialFeatureFormValues(NOW),
  name: 'Dark mode',
  slug: 'dark-mode',
};

/** What the schema refuses `values` with: the field of each refusal, and its message. */
const refusals = (
  values: Partial<FeatureFormValues>,
  schema: typeof featureFormSchema = createFeatureFormSchema,
) =>
  (schema.safeParse({ ...valid, ...values }).error?.issues ?? []).map(
    (issue) => [issue.path.join('.'), issue.message],
  );

const tagsNamed = (count: number) =>
  Array.from({ length: count }, (_, index) => `tag-${index + 1}`);

const lookup = (messages: unknown, key: string) =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node as Record<string, unknown> | undefined)?.[part],
      messages,
    );

describe('the values a Feature opens with', () => {
  it('are empty at Planned, with no tag and no target, and are valid once named', () => {
    const values = initialFeatureFormValues(NOW);

    expect(values).toEqual({
      description: '',
      name: '',
      slug: '',
      stage: 'PLANNED',
      tags: [],
      tagsDraft: '',
      targetIndex: '3',
      targetStage: NO_TARGET,
      targetUnit: 'quarter',
      targetYear: '2026',
    });
    expect(createFeatureFormSchema.safeParse(valid).success).toBe(true);
  });

  it('are what a stored Feature holds, its target as flat fields and its tags copied', () => {
    const feature: Feature = {
      createdAt: '2026-03-01T09:00:00.000Z',
      createdBy: AUTHOR,
      deletable: false,
      description: 'Dim the console.',
      id: 'feature-1',
      name: 'Dark mode',
      slug: 'dark-mode',
      stage: 'BETA',
      stageSince: '2026-03-02T09:00:00.000Z',
      tags: ['appearance', 'ui'],
      target: { period: '2027-Q1', stage: 'GA' },
      updatedAt: '2026-03-02T09:00:00.000Z',
      updatedBy: AUTHOR,
    };

    const values = featureToFormValues(feature, NOW);

    expect(values).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      stage: 'BETA',
      tags: ['appearance', 'ui'],
      tagsDraft: '',
      targetIndex: '1',
      targetStage: 'GA',
      targetUnit: 'quarter',
      targetYear: '2027',
    });
    expect(values.tags).not.toBe(feature.tags);
  });

  it('are a Feature with nothing optional: no description, no tag, no target', () => {
    const values = featureToFormValues(
      {
        createdAt: '2026-03-01T09:00:00.000Z',
        createdBy: AUTHOR,
        deletable: true,
        id: 'feature-2',
        name: 'Scheduled reports',
        slug: 'scheduled-reports',
        stageSince: '2026-03-01T09:00:00.000Z',
        updatedAt: '2026-03-01T09:00:00.000Z',
        updatedBy: AUTHOR,
      },
      NOW,
    );

    expect(values.description).toBe('');
    expect(values.tags).toEqual([]);
    expect(values.targetStage).toBe(NO_TARGET);
  });

  it('carry the stage of a stored Feature as it is, and none for a Feature that has none', () => {
    const stored = {
      createdAt: '2026-03-01T09:00:00.000Z',
      createdBy: AUTHOR,
      deletable: true,
      id: 'feature-3',
      name: 'Exports',
      slug: 'exports',
      stageSince: '2026-03-01T09:00:00.000Z',
      updatedAt: '2026-03-01T09:00:00.000Z',
      updatedBy: AUTHOR,
    } satisfies Feature;

    expect(featureToFormValues(stored, NOW)).not.toHaveProperty(
      'stage',
      'PLANNED',
    );
    expect(featureToFormValues({ ...stored, stage: 'ALPHA' }, NOW).stage).toBe(
      'ALPHA',
    );
  });
});

describe('the name', () => {
  it('is required, and a name of blanks is no name', () => {
    expect(refusals({ name: '' })).toEqual([['name', `${ERRORS}.nameRequired`]]);
    expect(refusals({ name: '   ' })).toEqual([
      ['name', `${ERRORS}.nameRequired`],
    ]);
  });

  it('has at most a hundred characters', () => {
    expect(refusals({ name: 'n'.repeat(100) })).toEqual([]);
    expect(refusals({ name: 'n'.repeat(101) })).toEqual([
      ['name', `${ERRORS}.nameTooLong`],
    ]);
  });
});

describe('the slug', () => {
  it('is required', () => {
    expect(refusals({ slug: '' })).toEqual([['slug', `${ERRORS}.slugRequired`]]);
  });

  it('has two to a hundred characters', () => {
    expect(refusals({ slug: 'ab' })).toEqual([]);
    expect(refusals({ slug: 'a' })).toEqual([['slug', `${ERRORS}.slugLength`]]);
    expect(refusals({ slug: 's'.repeat(100) })).toEqual([]);
    expect(refusals({ slug: 's'.repeat(101) })).toEqual([
      ['slug', `${ERRORS}.slugLength`],
    ]);
  });

  it.each(['Dark-Mode', 'dark mode', 'dark_mode', '-dark', 'dark-', 'sombre!', 'é-é'])(
    'is lowercase letters, digits and hyphens, starting and ending with a letter or a digit: %j is not',
    (slug) => {
      expect(refusals({ slug })).toEqual([['slug', `${ERRORS}.slugFormat`]]);
    },
  );

  it.each(['dark-mode', 'v2', '2027', 'a-b-c', 'a--b'])('takes %j', (slug) => {
    expect(refusals({ slug })).toEqual([]);
  });

  it('is not "new", which is the address of the page that creates a Feature and would hide it', () => {
    expect(isReservedFeatureSlug('new')).toBe(true);
    expect(isReservedFeatureSlug('newest')).toBe(false);
    expect(refusals({ slug: 'new' })).toEqual([
      ['slug', `${ERRORS}.slugReserved`],
    ]);
    expect(refusals({ slug: 'newest' })).toEqual([]);
  });

  it('may be "new" on an edit, where it is locked, so that a Feature an API client made with it stays editable', () => {
    expect(refusals({ slug: 'new' }, featureFormSchema)).toEqual([]);
  });
});

describe('the description', () => {
  it('is optional, and has at most two thousand characters', () => {
    expect(refusals({ description: '' })).toEqual([]);
    expect(refusals({ description: 'd'.repeat(2000) })).toEqual([]);
    expect(refusals({ description: 'd'.repeat(2001) })).toEqual([
      ['description', `${ERRORS}.descriptionTooLong`],
    ]);
  });
});

describe('the tags', () => {
  it('are at most twenty', () => {
    expect(refusals({ tags: tagsNamed(20) })).toEqual([]);
    expect(refusals({ tags: tagsNamed(21) })).toEqual([
      ['tags', `${ERRORS}.tagsLimit`],
    ]);
  });

  it('are counted as they are sent, duplicates included, as the API counts them', () => {
    expect(refusals({ tags: Array(21).fill('same') })).toEqual([
      ['tags', `${ERRORS}.tagsLimit`],
    ]);
  });

  it.each(['Beta', 'two words', 'double--hyphen', '', '-lead'])(
    'are words joined by single hyphens: %j is not a tag',
    (tag) => {
      expect(refusals({ tags: ['ok', tag] })).toEqual([
        ['tags', `${ERRORS}.tagInvalid`],
      ]);
    },
  );

  it('have at most fifty characters', () => {
    expect(refusals({ tags: ['t'.repeat(50)] })).toEqual([]);
    expect(refusals({ tags: ['t'.repeat(51)] })).toEqual([
      ['tags', `${ERRORS}.tagTooLong`],
    ]);
  });
});

describe('a tag typed and left in the tags field', () => {
  it.each(['Bad Tag', 'good,Bad Tag,security', 't'.repeat(51), 'alpha'])(
    'holds the form back when it cannot be added: %j',
    (tagsDraft) => {
      expect(refusals({ tags: ['alpha'], tagsDraft })).toEqual([
        ['tagsDraft', `${ERRORS}.tagDraft`],
      ]);
      expect(
        refusals({ tags: ['alpha'], tagsDraft }, featureFormSchema),
      ).toEqual([['tagsDraft', `${ERRORS}.tagDraft`]]);
    },
  );

  it('does not when it can be added, since leaving the field adds it, nor when it is blank', () => {
    expect(refusals({ tagsDraft: 'beta' })).toEqual([]);
    expect(refusals({ tagsDraft: '  ' })).toEqual([]);
    expect(refusals({ tagsDraft: 'beta,security' })).toEqual([]);
  });

  it('holds the form back when the Feature has the most tags it may and one more is typed', () => {
    expect(refusals({ tags: tagsNamed(20), tagsDraft: 'one-more' })).toEqual([
      ['tagsDraft', `${ERRORS}.tagDraft`],
    ]);
  });
});

describe('the stage', () => {
  it.each(['PLANNED', 'ALPHA', 'BETA', 'GA', 'DEPRECATED', 'ARCHIVED'] as const)(
    'takes %s at creation',
    (stage) => {
      expect(refusals({ stage })).toEqual([]);
    },
  );

  it('is none of the stages the contract does not list', () => {
    expect(refusals({ stage: 'RETIRED' as never })).toHaveLength(1);
  });

  it('is not part of an edit, which stays valid for a Feature at a stage this build does not know', () => {
    expect(
      refusals({ stage: 'FUTURE_STAGE' as never }, featureFormSchema),
    ).toEqual([]);
    expect(refusals({ stage: undefined }, featureFormSchema)).toEqual([]);
    expect(refusals({ stage: undefined })).toHaveLength(1);
  });
});

describe('the target', () => {
  it('is checked for a period only once a stage is aimed at', () => {
    expect(refusals({ targetStage: NO_TARGET, targetYear: 'soon' })).toEqual([]);
    expect(refusals({ targetStage: 'GA', targetYear: 'soon' })).toEqual([
      ['targetYear', `${ERRORS}.targetYear`],
    ]);
  });

  it.each(['', '27', '20270', '2O27', ' 2027', '2027 '])(
    'wants a year of four digits: %j is not one',
    (targetYear) => {
      expect(refusals({ targetStage: 'GA', targetYear })).toEqual([
        ['targetYear', `${ERRORS}.targetYear`],
      ]);
    },
  );

  it.each([
    { targetIndex: '2', targetUnit: 'year' },
    { targetIndex: '2', targetUnit: 'half' },
    { targetIndex: '4', targetUnit: 'quarter' },
    { targetIndex: '12', targetUnit: 'month' },
  ] as const)('takes the period of %j', (period) => {
    expect(refusals({ targetStage: 'BETA', targetYear: '2027', ...period })).toEqual(
      [],
    );
  });

  it.each([
    { targetIndex: '3', targetUnit: 'half' },
    { targetIndex: '5', targetUnit: 'quarter' },
    { targetIndex: '13', targetUnit: 'month' },
    { targetIndex: '', targetUnit: 'month' },
  ] as const)('does not take the period of %j, which no spelling stands for', (period) => {
    expect(refusals({ targetStage: 'BETA', targetYear: '2027', ...period })).toEqual(
      [['targetYear', `${ERRORS}.targetYear`]],
    );
  });

  it('takes any stage aimed at, the one the Feature is at included: the API checks no coherence', () => {
    expect(refusals({ stage: 'GA', targetStage: 'PLANNED' })).toEqual([]);
    expect(refusals({ stage: 'GA', targetStage: 'GA' })).toEqual([]);
  });
});

describe('every refusal of the form', () => {
  it('is a key of the texts of both languages, so that it reads in the language of the console', () => {
    const everyRefusal = [
      refusals({ name: '' }),
      refusals({ name: 'n'.repeat(101) }),
      refusals({ slug: '' }),
      refusals({ slug: 'a' }),
      refusals({ slug: 'No' }),
      refusals({ slug: 'new' }),
      refusals({ description: 'd'.repeat(2001) }),
      refusals({ tags: tagsNamed(21) }),
      refusals({ tags: ['Bad'] }),
      refusals({ tags: ['t'.repeat(51)] }),
      refusals({ tags: [], tagsDraft: 'Bad Tag' }),
      refusals({ targetStage: 'GA', targetYear: '' }),
    ].flat();
    const keys = [...new Set(everyRefusal.map(([, message]) => message))];

    expect(keys).toHaveLength(12);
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

describe('the limits the texts of the refusals state', () => {
  // The texts hold the numbers of the contract as words: each is read back from the text and
  // held to the generated rule, which accepts exactly that many and refuses one more.
  const numbersIn = (messages: unknown, key: string) =>
    (lookup(messages, `${ERRORS}.${key}`) as string)
      .match(/\d+/g)!
      .map(Number);
  const accepts = (values: Partial<FeatureFormValues>) =>
    createFeatureFormSchema.safeParse({ ...valid, ...values }).success;

  it.each([
    ['en', en],
    ['fr', fr],
  ])('are the contract\'s, in %s', (_language, messages) => {
    const [name] = numbersIn(messages, 'nameTooLong');
    const [description] = numbersIn(messages, 'descriptionTooLong');
    const [slugMin, slugMax] = numbersIn(messages, 'slugLength');
    const [tags] = numbersIn(messages, 'tagsLimit');
    const [tag] = numbersIn(messages, 'tagTooLong');

    expect(accepts({ name: 'n'.repeat(name!) })).toBe(true);
    expect(accepts({ name: 'n'.repeat(name! + 1) })).toBe(false);
    expect(accepts({ description: 'd'.repeat(description!) })).toBe(true);
    expect(accepts({ description: 'd'.repeat(description! + 1) })).toBe(false);
    expect(accepts({ slug: 's'.repeat(slugMin!) })).toBe(true);
    expect(accepts({ slug: 's'.repeat(slugMin! - 1) })).toBe(false);
    expect(accepts({ slug: 's'.repeat(slugMax!) })).toBe(true);
    expect(accepts({ slug: 's'.repeat(slugMax! + 1) })).toBe(false);
    expect(accepts({ tags: tagsNamed(tags!) })).toBe(true);
    expect(accepts({ tags: tagsNamed(tags! + 1) })).toBe(false);
    expect(accepts({ tags: ['t'.repeat(tag!)] })).toBe(true);
    expect(accepts({ tags: ['t'.repeat(tag! + 1)] })).toBe(false);
  });
});
