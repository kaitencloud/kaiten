import { describe, expect, it } from 'vite-plus/test';
import type { Feature, FeatureWritable } from '@/api-client';
import { mergeChangedFields } from '@/lib/api/fresh-write';
import {
  featureFormValuesToCreateBody,
  featureToUpdateBody,
} from '../feature-body';
import { initialFeatureFormValues } from '../feature-form.schema';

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

describe('what an edit in place sends once it is merged onto the Feature as the API holds it now', () => {
  // The page builds both bodies from the Feature it shows, the edited one with the field changed.
  const merged = (edit: Partial<FeatureWritable>, now: Feature = stored) =>
    mergeChangedFields({
      edited: { ...featureToUpdateBody(stored), ...edit },
      fresh: featureToUpdateBody(now),
      opened: featureToUpdateBody(stored),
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

  it('removes the target when the person took it away, and only then', () => {
    const body = merged({ target: undefined });

    expect(JSON.parse(JSON.stringify(body))).toEqual({
      description: 'Dim the console.',
      name: 'Dark mode',
      slug: 'dark-mode',
      tags: ['appearance', 'ui'],
    });
  });

  it('removes the description when it was emptied', () => {
    expect('description' in merged({ description: undefined })).toBe(false);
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

  it('does not count tags saved as they were as a change', () => {
    const elsewhere: Feature = { ...stored, tags: ['appearance', 'theme', 'ui'] };

    expect(merged({ tags: ['appearance', 'ui'] }, elsewhere).tags).toEqual([
      'appearance',
      'theme',
      'ui',
    ]);
  });
});
