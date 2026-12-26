import { describe, expect, it } from 'vite-plus/test';
import { zFeatureWritable } from '@/api-client/zod.gen';
import {
  addFeatureTags,
  FEATURE_TAG_MAX_LENGTH,
  FEATURE_TAGS_MAX,
  normalizeFeatureTag,
  refuseFeatureTag,
} from '../feature-tags';

const tagsRule = zFeatureWritable.shape.tags.unwrap();

const tagsNamed = (count: number) =>
  Array.from({ length: count }, (_, index) => `tag-${index + 1}`);

describe('the limits the tags show', () => {
  it('are the contract’s: the most tags and the most characters of a tag', () => {
    expect(tagsRule.safeParse(tagsNamed(FEATURE_TAGS_MAX)).success).toBe(true);
    expect(tagsRule.safeParse(tagsNamed(FEATURE_TAGS_MAX + 1)).success).toBe(
      false,
    );
    expect(
      tagsRule.element.safeParse('a'.repeat(FEATURE_TAG_MAX_LENGTH)).success,
    ).toBe(true);
    expect(
      tagsRule.element.safeParse('a'.repeat(FEATURE_TAG_MAX_LENGTH + 1)).success,
    ).toBe(false);
  });
});

describe('reading what is typed as a tag', () => {
  it('trims it and puts it in lowercase', () => {
    expect(normalizeFeatureTag('  Beta-Program ')).toBe('beta-program');
    expect(normalizeFeatureTag('API')).toBe('api');
    expect(normalizeFeatureTag('   ')).toBe('');
  });
});

describe('the tags a Feature is refused', () => {
  it.each(['beta', 'a', '2027', 'sso-2', 'beta-program', 'a-b-c'])(
    'takes %s',
    (tag) => {
      expect(refuseFeatureTag(tag, [])).toBeNull();
    },
  );

  it.each([
    'two words',
    'under_score',
    '-leading',
    'trailing-',
    'double--hyphen',
    'Capital',
    'accentué',
    'tag!',
    'tag,',
    '',
  ])('does not take %j: the contract spells a tag as words joined by single hyphens', (tag) => {
    expect(refuseFeatureTag(tag, [])).toEqual({ reason: 'invalid', tag });
  });

  it('does not take a tag of more than fifty characters, and says it is too long, not misspelled', () => {
    const tag = 'a'.repeat(FEATURE_TAG_MAX_LENGTH + 1);

    expect(refuseFeatureTag(tag, [])).toEqual({ reason: 'tooLong', tag });
    expect(
      refuseFeatureTag('a'.repeat(FEATURE_TAG_MAX_LENGTH), []),
    ).toBeNull();
  });

  it('does not take a tag the Feature carries already', () => {
    expect(refuseFeatureTag('beta', ['alpha', 'beta'])).toEqual({
      reason: 'duplicate',
      tag: 'beta',
    });
  });

  it('takes the twentieth tag and does not take the twenty-first', () => {
    expect(refuseFeatureTag('last', tagsNamed(FEATURE_TAGS_MAX - 1))).toBeNull();
    expect(refuseFeatureTag('one-more', tagsNamed(FEATURE_TAGS_MAX))).toEqual({
      reason: 'limit',
      tag: 'one-more',
    });
  });

  it('names what is wrong with a tag before it names that the list is full', () => {
    expect(refuseFeatureTag('Bad Tag', tagsNamed(FEATURE_TAGS_MAX))?.reason).toBe(
      'invalid',
    );
    expect(refuseFeatureTag('tag-1', tagsNamed(FEATURE_TAGS_MAX))?.reason).toBe(
      'duplicate',
    );
  });
});

describe('adding tags to the ones a Feature carries', () => {
  it('adds each in turn, read as it would be typed, and keeps the order', () => {
    expect(addFeatureTags(['alpha'], ['  Beta ', 'GAMMA'])).toEqual({
      refusal: null,
      tags: ['alpha', 'beta', 'gamma'],
      unprocessed: [],
    });
  });

  it('skips what is empty, which is not a tag and not a refusal', () => {
    expect(addFeatureTags([], ['', '   ', 'beta'])).toEqual({
      refusal: null,
      tags: ['beta'],
      unprocessed: [],
    });
    expect(addFeatureTags(['beta'], [''])).toEqual({
      refusal: null,
      tags: ['beta'],
      unprocessed: [],
    });
  });

  it('stops at the first one refused: the ones before are kept, it and the ones after are given back as they were', () => {
    expect(addFeatureTags(['alpha'], ['beta', 'Bad Tag', 'gamma'])).toEqual({
      refusal: { reason: 'invalid', tag: 'bad tag' },
      tags: ['alpha', 'beta'],
      unprocessed: ['Bad Tag', 'gamma'],
    });
  });

  it('counts the ones it added toward the limit', () => {
    expect(
      addFeatureTags(tagsNamed(FEATURE_TAGS_MAX - 1), ['first', 'second']),
    ).toEqual({
      refusal: { reason: 'limit', tag: 'second' },
      tags: [...tagsNamed(FEATURE_TAGS_MAX - 1), 'first'],
      unprocessed: ['second'],
    });
  });

  it('refuses a tag that repeats one added a moment before', () => {
    expect(addFeatureTags([], ['beta', 'BETA'])).toEqual({
      refusal: { reason: 'duplicate', tag: 'beta' },
      tags: ['beta'],
      unprocessed: ['BETA'],
    });
  });

  it('does not change the list it was given', () => {
    const current = ['alpha'];

    addFeatureTags(current, ['beta']);

    expect(current).toEqual(['alpha']);
  });
});
