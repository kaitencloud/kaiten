import { describe, expect, it } from 'vite-plus/test';
import type { Feature } from '@/api-client';
import { mergeChangedFields } from '@/lib/api/fresh-write';
import {
  featureFormValuesToCreateBody,
  featureFormValuesToUpdateBody,
  featureToUpdateBody,
} from '../feature-body';
import {
  type FeatureFormValues,
  featureToFormValues,
  initialFeatureFormValues,
} from '../feature-form.schema';
import { NO_TARGET } from '../feature-target';

const NOW = new Date('2026-08-15T10:00:00.000Z');

const AUTHOR = { id: 'user-ada', name: 'Ada Lovelace' };

const stored: Feature = {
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

const values = (overrides: Partial<FeatureFormValues> = {}): FeatureFormValues => ({
  ...featureToFormValues(stored, NOW),
  ...overrides,
});

describe('the body of a new Feature', () => {
  it('is what the form holds, at the stage it chose, with the target the fields stand for', () => {
    expect(
      featureFormValuesToCreateBody({
        ...initialFeatureFormValues(NOW),
        description: 'Dim the console.',
        name: 'Dark mode',
        slug: 'dark-mode',
        stage: 'ALPHA',
        tags: ['ui', 'appearance'],
        targetIndex: '2',
        targetStage: 'GA',
        targetUnit: 'half',
        targetYear: '2027',
      }),
    ).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      stage: 'ALPHA',
      tags: ['appearance', 'ui'],
      target: { period: '2027-H2', stage: 'GA' },
    });
  });

  it('leaves out a description that is blank and a target that is none, and trims the name', () => {
    const body = featureFormValuesToCreateBody({
      ...initialFeatureFormValues(NOW),
      description: '  \n ',
      name: '  Dark mode  ',
      slug: 'dark-mode',
    });

    expect(body).toEqual({
      name: 'Dark mode',
      slug: 'dark-mode',
      stage: 'PLANNED',
      tags: [],
    });
    expect('description' in JSON.parse(JSON.stringify(body))).toBe(false);
    expect('target' in JSON.parse(JSON.stringify(body))).toBe(false);
  });

  it('sends the tags in the order the server stores them, whichever order they were typed in', () => {
    expect(
      featureFormValuesToCreateBody({
        ...initialFeatureFormValues(NOW),
        name: 'n',
        slug: 'nn',
        tags: ['zeta', 'alpha', 'mid', '2027'],
      }).tags,
    ).toEqual(['2027', 'alpha', 'mid', 'zeta']);
  });
});

describe('the body of an update', () => {
  it('has the slug, the name, the description, the tags and the target, and never a stage', () => {
    const body = featureFormValuesToUpdateBody(values());

    expect(body).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      tags: ['appearance', 'ui'],
      target: { period: '2027-Q1', stage: 'GA' },
    });
    expect('stage' in body).toBe(false);
  });

  it('has no stage even when the values carry another one', () => {
    expect(
      'stage' in featureFormValuesToUpdateBody(values({ stage: 'ARCHIVED' })),
    ).toBe(false);
  });

  it('sends a description that was emptied as absent, not as an empty text', () => {
    const body = featureFormValuesToUpdateBody(values({ description: '' }));

    expect(body.description).toBeUndefined();
    expect('description' in JSON.parse(JSON.stringify(body))).toBe(false);
  });

  it('has no target once the person chose none', () => {
    const body = featureFormValuesToUpdateBody(values({ targetStage: NO_TARGET }));

    expect(JSON.parse(JSON.stringify(body))).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      tags: ['appearance', 'ui'],
    });
  });

  it('is the same body for the values the form opened with and the ones it holds, until the person changes something', () => {
    expect(featureFormValuesToUpdateBody(values())).toEqual(
      featureFormValuesToUpdateBody(featureToFormValues(stored, NOW)),
    );
  });
});

describe('the body that restates a Feature as the API holds it', () => {
  it('is everything an update replaces, as it was stored, and nothing else: no stage, no date, no id', () => {
    expect(featureToUpdateBody(stored)).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      tags: ['appearance', 'ui'],
      target: { period: '2027-Q1', stage: 'GA' },
    });
  });

  it('is a Feature with nothing optional: no description, an empty list of tags, no target', () => {
    const body = featureToUpdateBody({
      createdAt: stored.createdAt,
      createdBy: AUTHOR,
      deletable: true,
      id: 'feature-2',
      name: 'Scheduled reports',
      slug: 'scheduled-reports',
      stageSince: stored.stageSince,
      updatedAt: stored.updatedAt,
      updatedBy: AUTHOR,
    });

    expect(JSON.parse(JSON.stringify(body))).toEqual({
      name: 'Scheduled reports',
      slug: 'scheduled-reports',
      tags: [],
    });
  });

  it('keeps a description of an empty text as it is stored, which is not an absent one', () => {
    expect(featureToUpdateBody({ ...stored, description: '' }).description).toBe('');
  });

  it('copies the tags and the target, so that the Feature it was made from is not changed through it', () => {
    const body = featureToUpdateBody(stored);

    expect(body.tags).not.toBe(stored.tags);
    expect(body.target).not.toBe(stored.target);
  });

  it('does not tidy what was stored: a name with spaces around it goes back as it was', () => {
    expect(featureToUpdateBody({ ...stored, name: ' Dark mode ' }).name).toBe(
      ' Dark mode ',
    );
  });
});

describe('what an edit sends once it is merged onto the Feature as the API holds it now', () => {
  const merged = (edit: Partial<FeatureFormValues>, now: Feature = stored) =>
    mergeChangedFields({
      edited: featureFormValuesToUpdateBody(values(edit)),
      fresh: featureToUpdateBody(now),
      opened: featureFormValuesToUpdateBody(values()),
    });

  it('is the Feature as it stands when nothing changed: the untouched target and tags are in the body', () => {
    expect(merged({})).toEqual(featureToUpdateBody(stored));
  });

  it('applies the name alone and keeps the target, the tags and the description of the Feature', () => {
    expect(merged({ name: 'Night mode' })).toEqual({
      ...featureToUpdateBody(stored),
      name: 'Night mode',
    });
  });

  it('removes the target when the person chose none, and only then', () => {
    const body = merged({ targetStage: NO_TARGET });

    expect(JSON.parse(JSON.stringify(body))).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      tags: ['appearance', 'ui'],
    });
  });

  it('removes the description when it was emptied', () => {
    expect('description' in merged({ description: '' })).toBe(false);
  });

  it('keeps what another tab changed in what the person did not touch', () => {
    const elsewhere: Feature = {
      ...stored,
      name: 'Dark mode (renamed)',
      tags: ['appearance', 'theme', 'ui'],
      target: { period: '2027-Q3', stage: 'GA' },
    };

    expect(merged({ description: 'Dim the whole console.' }, elsewhere)).toEqual({
      description: 'Dim the whole console.',
      name: 'Dark mode (renamed)',
      slug: 'dark-mode',
      tags: ['appearance', 'theme', 'ui'],
      target: { period: '2027-Q3', stage: 'GA' },
    });
  });

  it('does not count tags typed in another order as a change', () => {
    const elsewhere: Feature = { ...stored, tags: ['appearance', 'theme', 'ui'] };

    expect(merged({ tags: ['ui', 'appearance'] }, elsewhere).tags).toEqual([
      'appearance',
      'theme',
      'ui',
    ]);
  });
});
