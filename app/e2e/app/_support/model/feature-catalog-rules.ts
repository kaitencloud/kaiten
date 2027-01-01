import type {
  FeatureHistoryEntry,
  FeatureTarget,
  FeatureWarning,
} from '@/api-client';
import type { FeatureCursor } from './feature-catalog-pages';
import type { FeatureStage, StoredFeature } from './feature-catalog-types';

export const clone = <T>(value: T): T => structuredClone(value);

/** A string as the API quotes it in its words (Go's %q). */
export const quoted = (text: string) => JSON.stringify(text);

/** An object without the members that are `undefined`, as the API sends it. */
export const compact = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, member]) => member !== undefined),
  ) as T;

/**
 * A Feature's tags as it keeps them: no duplicates, in the byte order the
 * database sorts them in (a tag is ASCII).
 */
export const normalizedTags = (tags: readonly string[]): string[] =>
  [...new Set(tags)].sort();

/** Whether two targets are the same, none included: one period has one spelling. */
export const sameTarget = (
  left: FeatureTarget | null | undefined,
  right: FeatureTarget | null | undefined,
): boolean =>
  !left || !right
    ? !left && !right
    : left.stage === right.stage && left.period === right.period;

/** Whether two lists hold the same strings in the same order. */
export const sameList = (left: readonly string[], right: readonly string[]) =>
  left.length === right.length && left.every((tag, i) => tag === right[i]);

/**
 * The deletion rule: a Feature can be deleted while no STAGE entry of its
 * history has ever moved it to another stage than PLANNED, whatever stage it
 * is at. The entry that created it counts.
 */
export const isDeletable = (history: readonly FeatureHistoryEntry[]) =>
  !history.some(
    (entry) =>
      entry.kind === 'STAGE' && entry.stage && entry.stage.to !== 'PLANNED',
  );

/** Whether an earlier change of stage named the Release it came with, as the entry copied it. */
export const namedARelease = (history: readonly FeatureHistoryEntry[]) =>
  history.some((entry) => entry.kind === 'STAGE' && entry.stage?.release);

/** What the API says of a Feature that moved to GA with nothing to say where it is carried. */
export const GA_WITHOUT_CARRIER: FeatureWarning = {
  code: 'GA_WITHOUT_CARRIER',
  message:
    'Nothing records where this Feature is carried: no change of its stage names the Release it came with.',
};

/**
 * What a change of stage notices without refusing it: a move to GA that names
 * no Release, when no earlier change of stage named one either. Never null.
 */
export const stageWarnings = (
  to: FeatureStage,
  namesRelease: boolean,
  namedBefore: boolean,
): FeatureWarning[] =>
  to === 'GA' && !namesRelease && !namedBefore
    ? [{ ...GA_WITHOUT_CARRIER }]
    : [];

/** Newest first by creation, then by id: the order the list of Features is read in. */
export const newestFirst = (left: StoredFeature, right: StoredFeature) =>
  Date.parse(right.createdAt) - Date.parse(left.createdAt) ||
  (left.id < right.id ? 1 : left.id > right.id ? -1 : 0);

/** Whether a row is after the one a cursor names in that order. */
export const comesAfter = (row: StoredFeature, cursor: FeatureCursor) => {
  const created = Date.parse(row.createdAt);

  return (
    created < cursor.createdAt ||
    (created === cursor.createdAt && row.id < cursor.id)
  );
};
