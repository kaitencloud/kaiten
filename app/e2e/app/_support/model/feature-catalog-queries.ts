import type { ErrorDetail } from '@/api-client';
import {
  zListFeatureHistoryQuery,
  zListFeaturesQuery,
} from '@/api-client/zod.gen';
import { detailsOf, refuse } from './feature-catalog-checks';
import type { FeatureStage } from './feature-catalog-types';

/**
 * The query of the two lists, read as the API reads it (Huma,
 * api/internal/modules/features/listfeatures and listfeaturehistory): the
 * cursor and the limit of a page, and for the Features the `stage` and `tag`
 * filters, each value held to the bounds of the generated Zod schemas. The
 * `flag`, `entitlement` and `release` filters take one slug each, and an empty
 * value is no filter.
 */

/** The page a list is asked for: the API serves fifty rows unless told, at most two hundred. */
export const DEFAULT_LIMIT = 50;

/** What a request to a list carries: the cursor and the limit of the page, as strings on the wire. */
export type FeatureHistoryQuery = {
  cursor?: string | null;
  limit?: number | string | null;
};

/**
 * What a request to the list of Features adds: `stage` repeats and matches any, `tag` repeats
 * and must all be carried, `flag`, `entitlement` and `release` each name the one the Feature
 * must be live linked to.
 */
export type FeatureListQuery = FeatureHistoryQuery & {
  entitlement?: string | null;
  flag?: string | null;
  release?: string | null;
  stage?: readonly string[];
  tag?: readonly string[];
};

/** What a request to the lists of a Feature's links carries: whether the ended ones are listed too. */
export type LinkListQuery = { includeEnded?: string | boolean | null };

/** A page, as asked once the request is checked. */
type PageAsked = { cursor?: string; limit: number };
type ListAsked = PageAsked & {
  entitlement?: string;
  flag?: string;
  release?: string;
  stages: FeatureStage[];
  tags: string[];
};

export const featureHistoryQueryOf = (
  query: URLSearchParams,
): FeatureHistoryQuery => ({
  cursor: query.get('cursor'),
  limit: query.get('limit'),
});

/**
 * A repeated parameter is read as the API reads it: one whose first value is
 * empty is not there, and any other keeps every value it was given, empty
 * ones included.
 */
const valuesOf = (query: URLSearchParams, name: string) => {
  const values = query.getAll(name);

  return values[0] ? values : [];
};

export const featureListQueryOf = (
  query: URLSearchParams,
): FeatureListQuery => ({
  ...featureHistoryQueryOf(query),
  entitlement: query.get('entitlement'),
  flag: query.get('flag'),
  release: query.get('release'),
  stage: valuesOf(query, 'stage'),
  tag: valuesOf(query, 'tag'),
});

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;

/**
 * The limit asked for: an integer that fits 64 bits, as the API parses it,
 * left to the bounds of the schema. Past the safe integers of a number the
 * bounds speak just the same, so the value is held at them.
 */
function limitOf(
  raw: FeatureHistoryQuery['limit'],
  details: ErrorDetail[],
): number | undefined {
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  const fits =
    typeof raw === 'number'
      ? Number.isInteger(raw)
      : /^[+-]?\d+$/.test(raw) &&
        BigInt(raw) >= INT64_MIN &&
        BigInt(raw) <= INT64_MAX;
  if (!fits) {
    details.push({
      location: 'query.limit',
      message: 'invalid integer',
      value: raw,
    });

    return undefined;
  }
  const value = Number(raw);

  return Math.max(
    Number.MIN_SAFE_INTEGER,
    Math.min(Number.MAX_SAFE_INTEGER, value),
  );
}

/** The query of the list of Features. */
export function checkListQuery(query: FeatureListQuery): ListAsked {
  const details: ErrorDetail[] = [];
  const limit = limitOf(query.limit, details);
  const asked = {
    cursor: query.cursor || undefined,
    entitlement: query.entitlement || undefined,
    flag: query.flag || undefined,
    limit,
    release: query.release || undefined,
    stage: query.stage?.length ? [...query.stage] : undefined,
    tag: query.tag?.length ? [...query.tag] : undefined,
  };
  const parsed = zListFeaturesQuery.safeParse(asked);
  if (!parsed.success) {
    details.push(...detailsOf(parsed.error, asked, 'query'));
  }
  if (details.length > 0) {
    return refuse(details);
  }

  return {
    cursor: asked.cursor,
    entitlement: asked.entitlement,
    flag: asked.flag,
    limit: limit ?? DEFAULT_LIMIT,
    release: asked.release,
    stages: (asked.stage ?? []) as FeatureStage[],
    tags: asked.tag ?? [],
  };
}

/** The query of the history of a Feature. */
export function checkHistoryQuery(query: FeatureHistoryQuery): PageAsked {
  const details: ErrorDetail[] = [];
  const limit = limitOf(query.limit, details);
  const asked = { cursor: query.cursor || undefined, limit };
  const parsed = zListFeatureHistoryQuery.safeParse(asked);
  if (!parsed.success) {
    details.push(...detailsOf(parsed.error, asked, 'query'));
  }
  if (details.length > 0) {
    return refuse(details);
  }

  return { cursor: asked.cursor, limit: limit ?? DEFAULT_LIMIT };
}

export const linkListQueryOf = (query: URLSearchParams): LinkListQuery => ({
  includeEnded: query.get('includeEnded'),
});

// What Go's strconv.ParseBool reads, which is how the API reads a boolean parameter.
const TRUE_SPELLINGS = new Set(['1', 't', 'T', 'TRUE', 'true', 'True']);
const FALSE_SPELLINGS = new Set(['0', 'f', 'F', 'FALSE', 'false', 'False']);

/** The query of the lists of a Feature's links: whether the ended ones come too, which is no by default. */
export function checkLinkListQuery(query: LinkListQuery): boolean {
  const raw = query.includeEnded;
  if (raw === undefined || raw === null || raw === '') {
    return false;
  }
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (TRUE_SPELLINGS.has(raw)) {
    return true;
  }
  if (FALSE_SPELLINGS.has(raw)) {
    return false;
  }

  return refuse([
    {
      location: 'query.includeEnded',
      message: 'invalid boolean',
      value: raw,
    },
  ]);
}
