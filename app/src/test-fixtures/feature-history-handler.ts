import { HttpResponse } from 'msw';
import type { FeatureHistoryEntry } from '@/api-client';
import { handleListFeatureHistory } from '@/api-client/msw.gen';

/**
 * The history of a Feature as the API pages it, for the unit tests of the screens and for their
 * stories: `pageSize` entries at a time, the position of the next one as the cursor.
 */

/** What the API was asked for a page of the history of a Feature. */
export type HistoryRead = { cursor: string | null; limit: string | null };

export type HistoryHandlerOptions = {
  /** Sees each read as it arrives, before it is answered. */
  onRead?: (read: HistoryRead) => void;
  pageSize?: number;
  /** Answers a page with a refusal instead of its entries: the cursor says which page (`null` for the first). */
  refuse?: (cursor: string | null) => Response | undefined;
  /** Holds the answer to a page back until the promise it returns settles. */
  hold?: (cursor: string | null) => Promise<void> | undefined;
};

/** The handler of the history of a Feature: `history` is in the order the API serves it, the last thing recorded first. */
export function handleFeatureHistory(
  history: readonly FeatureHistoryEntry[],
  { hold, onRead, pageSize = 50, refuse }: HistoryHandlerOptions = {},
) {
  return handleListFeatureHistory(async ({ request }) => {
    const query = new URL(request.url).searchParams;
    const cursor = query.get('cursor');
    onRead?.({ cursor, limit: query.get('limit') });
    await hold?.(cursor);
    const refusal = refuse?.(cursor);
    if (refusal) {
      return refusal;
    }
    const start = Number(cursor ?? 0);
    const end = start + pageSize;

    return HttpResponse.json({
      hasMore: end < history.length,
      items: history.slice(start, end),
      ...(end < history.length ? { nextCursor: String(end) } : {}),
    });
  });
}
