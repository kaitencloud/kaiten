import { zFeatureWritable } from '@/api-client/zod.gen';

// What the contract says of the tags of a Feature: a list, each tag of 1 to 50 characters
// in lowercase letters and digits, the words joined by single hyphens. The rules are the
// generated ones, so that a tag is refused here exactly when the API would refuse it.
const tagsRule = zFeatureWritable.shape.tags.unwrap();
const tagRule = tagsRule.element;

/** The most tags a Feature carries, counted as they are sent. A test holds it to the contract. */
export const FEATURE_TAGS_MAX = 20;

/** The most characters a tag has. A test holds it to the contract. */
export const FEATURE_TAG_MAX_LENGTH = 50;

/** Why a tag is not added. */
export type FeatureTagRefusal = {
  reason: 'duplicate' | 'invalid' | 'limit' | 'tooLong';
  /** The tag as it was read: trimmed and lowercased. */
  tag: string;
};

/** A tag as the field reads what is typed: trimmed, and in lowercase. */
export const normalizeFeatureTag = (text: string): string =>
  text.trim().toLowerCase();

/**
 * Why `tag`, which is normalized, cannot join `current`: it is there already, the contract
 * does not take it (too long, or not made of words joined by hyphens), or the Feature
 * carries as many tags as it may. Null when it can.
 */
export function refuseFeatureTag(
  tag: string,
  current: readonly string[],
): FeatureTagRefusal | null {
  const spelling = tagRule.safeParse(tag);

  if (!spelling.success) {
    const tooLong = spelling.error.issues.some(
      (issue) => issue.code === 'too_big',
    );

    return { reason: tooLong ? 'tooLong' : 'invalid', tag };
  }
  if (current.includes(tag)) {
    return { reason: 'duplicate', tag };
  }
  if (!tagsRule.safeParse([...current, tag]).success) {
    return { reason: 'limit', tag };
  }

  return null;
}

type AddedTags = {
  /** The tags after the candidates that were taken. */
  tags: string[];
  /** Why the first candidate that was refused was, when one was. */
  refusal: FeatureTagRefusal | null;
  /** The candidates from the refused one on, as they were given: they stay to be typed again. */
  unprocessed: string[];
};

/**
 * Adds the candidates, in order, to the tags a Feature carries. Each is normalized and an
 * empty one is skipped. The first one refused stops the run: it and the ones after it are
 * given back untouched, with the reason, and the ones before it are kept.
 */
export function addFeatureTags(
  current: readonly string[],
  candidates: readonly string[],
): AddedTags {
  const tags = [...current];

  for (const [position, candidate] of candidates.entries()) {
    const tag = normalizeFeatureTag(candidate);
    if (tag === '') {
      continue;
    }
    const refusal = refuseFeatureTag(tag, tags);
    if (refusal) {
      return { refusal, tags, unprocessed: candidates.slice(position) };
    }
    tags.push(tag);
  }

  return { refusal: null, tags, unprocessed: [] };
}
