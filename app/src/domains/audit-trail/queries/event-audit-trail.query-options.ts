import { queryOptions } from '@tanstack/react-query';
import type { GetEventAuditTrailQuery } from '@/api-client/graphql/graphql';
import { fetchAllPages } from '@/lib/api/pagination';
import { graphqlClient } from '@/lib/graphql-client';
import { toGlobalAuditEntries } from '../audit-trail-flatten';
import type { GlobalAuditEntry } from '../audit-trail.types';
import { GLOBAL_AUDIT_TRAIL_MAX_LIMIT } from './global-audit-trail.query-options';
import { GET_EVENT_AUDIT_TRAIL } from './event-audit-trail.queries';

/** The size of a page asked for alone: what the API serves when a request names no limit. */
export const EVENT_AUDIT_TRAIL_PAGE_LIMIT = 200;

/**
 * The size of the pages a walk of every page asks for: the most the API serves
 * (1000), so that the walk takes as few requests as it can.
 */
export const EVENT_AUDIT_TRAIL_WALK_PAGE_LIMIT = GLOBAL_AUDIT_TRAIL_MAX_LIMIT;

/** One page of the entries of an event, newest first, and where the next one starts. */
export type EventAuditTrailPage = {
  items: GlobalAuditEntry[];
  /** Whether a page follows this one. */
  hasMore: boolean;
  /** The opaque cursor of the next page, null when there is none. */
  nextCursor: string | null;
};

export const eventAuditTrailBaseQueryKey = [
  'settings',
  'audit-trail',
  'event',
] as const;

export const eventAuditTrailPageQueryKey = (
  eventName: string,
  limit: number,
  cursor: string | undefined,
) =>
  [...eventAuditTrailBaseQueryKey, eventName, 'page', limit, cursor] as const;

export const eventAuditTrailQueryKey = (eventName: string) =>
  [...eventAuditTrailBaseQueryKey, eventName, 'all'] as const;

async function requestPage(
  eventName: string,
  limit: number,
  cursor: string | undefined,
  signal: AbortSignal,
) {
  const data = await graphqlClient.request<GetEventAuditTrailQuery>(
    GET_EVENT_AUDIT_TRAIL.toString(),
    { eventName, limit, ...(cursor ? { cursor } : {}) },
    signal,
  );

  return data.organizationAuditTrails;
}

/**
 * One page of the organization's trail for one event name, newest first: the
 * `limit` entries (200 unless it says) after the one `cursor` names, from the
 * start when it names none.
 *
 * It takes one request per event name: the API filters on a single name and has
 * no list of them, so a screen that follows several events asks once for each.
 * Needs `read:organizations` (`useAuditTrailAccess` says whether the session
 * holds it); nothing refreshes it by itself.
 */
export const eventAuditTrailPageQueryOptions = (
  eventName: string,
  {
    cursor,
    limit = EVENT_AUDIT_TRAIL_PAGE_LIMIT,
  }: { cursor?: string; limit?: number } = {},
) =>
  queryOptions({
    queryKey: eventAuditTrailPageQueryKey(eventName, limit, cursor),
    queryFn: async ({ signal }): Promise<EventAuditTrailPage> => {
      const page = await requestPage(eventName, limit, cursor, signal);

      return {
        items: toGlobalAuditEntries(page.items),
        hasMore: page.hasMore,
        nextCursor: page.nextCursor ?? null,
      };
    },
  });

/**
 * Every entry of the organization's trail for one event name, newest first: the
 * pages are walked to the end, `EVENT_AUDIT_TRAIL_WALK_PAGE_LIMIT` entries at a
 * time, so the number of requests follows the number of entries and an event
 * the organization keeps for long is many of them. The trail is kept for the
 * organization's retention only: the walk starts there.
 *
 * It takes one request per event name (and one per page of it): the API filters
 * on a single name and has no list of them. Needs `read:organizations`
 * (`useAuditTrailAccess` says whether the session holds it); nothing refreshes
 * it by itself.
 */
export const eventAuditTrailQueryOptions = (eventName: string) =>
  queryOptions({
    queryKey: eventAuditTrailQueryKey(eventName),
    queryFn: async ({ signal }): Promise<GlobalAuditEntry[]> => {
      const rows = await fetchAllPages(
        (cursor) =>
          requestPage(
            eventName,
            EVENT_AUDIT_TRAIL_WALK_PAGE_LIMIT,
            cursor,
            signal,
          ),
        signal,
      );

      return toGlobalAuditEntries(rows);
    },
  });
