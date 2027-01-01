import type { FeatureHistoryEntry } from '@/api-client';
import { BillingProblem } from './billing-problem';

/**
 * The cursors of the two lists, as the API issues and reads them
 * (api/internal/shared/pagination): the key of the last row of a page as
 * JSON in base64url, with no padding. The list of Features keys a row by its
 * creation and its id, the history of a Feature by the id of its last entry,
 * which the server places in the history of the Feature listed.
 */

/** The words of the 400 of a cursor the list did not issue. */
const refusedCursor = (operation: string) =>
  new BillingProblem(400, `${operation}.InvalidCursor`, 'invalid cursor');

const encodeToken = (key: object) =>
  btoa(
    encodeURIComponent(JSON.stringify(key)).replace(
      /%([0-9A-F]{2})/g,
      (_, hex: string) => String.fromCharCode(parseInt(hex, 16)),
    ),
  )
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');

/** The object a token holds. A token that is not base64url of a JSON object, or null, is refused. */
function decodeToken(
  token: string,
  operation: string,
): Record<string, unknown> {
  try {
    if (!/^[A-Za-z0-9_-]+$/.test(token) || token.length % 4 === 1) {
      throw new Error('not base64url');
    }
    const text = decodeURIComponent(
      atob(token.replaceAll('-', '+').replaceAll('_', '/'))
        .split('')
        .map((char) => `%${char.charCodeAt(0).toString(16).padStart(2, '0')}`)
        .join(''),
    );
    const key: unknown = JSON.parse(text);
    if (key === null) {
      return {};
    }
    if (typeof key === 'object' && !Array.isArray(key)) {
      return key as Record<string, unknown>;
    }
  } catch {
    // Refused below, with the others.
  }
  throw refusedCursor(operation);
}

/** Where the list of Features resumes: after the row of this creation and this id. */
export type FeatureCursor = { createdAt: number; id: string };

const ZERO_TIME = Date.parse('0001-01-01T00:00:00Z');
const RFC_3339 =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const NIL_UUID = '00000000-0000-0000-0000-000000000000';

/**
 * Whether a cursor's `id` is one the API reads: a UUID that is not the nil
 * one. The ids of the model are not UUIDs, so one it holds, or held, is read
 * as one too.
 */
export type IsId = (value: unknown) => value is string;

export const isIdentifier = (
  value: unknown,
  issued: ReadonlySet<string>,
): value is string =>
  typeof value === 'string' &&
  value !== NIL_UUID &&
  (UUID.test(value) || issued.has(value));

export const encodeFeatureCursor = (row: { createdAt: string; id: string }) =>
  encodeToken({ createdAt: row.createdAt, id: row.id });

/**
 * A cursor of the list names a position: an instant that is not the zero
 * one, and an id. One that holds neither, as the cursor of the history or an
 * empty object, is no position and is refused; a position need not be a
 * row's.
 */
export function decodeFeatureCursor(token: string, isId: IsId): FeatureCursor {
  const operation = 'ListFeatures';
  const key = decodeToken(token, operation);
  const createdAt =
    typeof key.createdAt === 'string' && RFC_3339.test(key.createdAt)
      ? Date.parse(key.createdAt)
      : Number.NaN;
  if (Number.isNaN(createdAt) || createdAt === ZERO_TIME || !isId(key.id)) {
    throw refusedCursor(operation);
  }

  return { createdAt, id: key.id };
}

export const encodeHistoryCursor = (entryId: string) =>
  encodeToken({ id: entryId });

/** The id of the entry a cursor of the history names, before it is looked up in a history. */
export function decodeHistoryCursor(token: string, isId: IsId): string {
  const operation = 'ListFeatureHistory';
  const { id } = decodeToken(token, operation);
  if (!isId(id)) {
    throw refusedCursor(operation);
  }

  return id;
}

/**
 * The entries a page of the history may hold, newest first: all of them, or
 * those recorded before the entry a cursor names. The entry is looked up in
 * the history of the Feature listed, so another Feature's is refused.
 */
export function historyBefore(
  entries: readonly FeatureHistoryEntry[],
  after: string | undefined,
): FeatureHistoryEntry[] {
  const position =
    after === undefined
      ? entries.length
      : entries.findIndex(({ id }) => id === after);
  if (position < 0) {
    throw refusedCursor('ListFeatureHistory');
  }

  return entries.slice(0, position).reverse();
}

/**
 * The page of the first `limit` of `rows`, in the order of the list: whether
 * more follow, and then the cursor of the last row kept, as `cursorOf` writes it.
 */
export function firstPage<Row>(
  rows: readonly Row[],
  limit: number,
  cursorOf: (last: Row) => string,
): { hasMore: boolean; items: Row[]; nextCursor?: string } {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  const hasMore = rows.length > limit && last !== undefined;

  return {
    hasMore,
    items,
    ...(hasMore ? { nextCursor: cursorOf(last) } : {}),
  };
}
