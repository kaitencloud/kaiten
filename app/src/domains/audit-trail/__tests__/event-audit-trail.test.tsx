import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { HttpResponse, http } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { graphqlOperationHandler } from '@/e2e/msw/handler-factory';
import { sessionToken } from '@/test-fixtures/billing-test-support';
import {
  AuditTrailAppModel,
  type AuditTrailSeedEntry,
} from '../../../../e2e/app/_support/model/audit-trail-app-model';
import { auditTrailOperations } from '../../../../e2e/app/_support/model/graphql-operations';
import {
  AUDIT_TRAIL_READ_SCOPES,
  EVENT_AUDIT_TRAIL_PAGE_LIMIT,
  EVENT_AUDIT_TRAIL_WALK_PAGE_LIMIT,
  eventAuditTrailPageQueryOptions,
  eventAuditTrailQueryOptions,
  useAuditTrailAccess,
  useEventAuditTrail,
} from '..';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));

const ACCEPTED = 'ENTITLEMENT_USAGE_REPORT_ACCEPTED';
const REJECTED = 'ENTITLEMENT_USAGE_REPORT_REJECTED';

const entry = (
  id: number,
  eventName: typeof ACCEPTED | typeof REJECTED = ACCEPTED,
): AuditTrailSeedEntry => ({
  eventName,
  eventType:
    eventName === ACCEPTED
      ? 'com.kaiten.instance.entitlement.v1.usage_report_accepted'
      : 'com.kaiten.instance.entitlement.v1.usage_report_rejected',
  id: String(id),
  payload: {
    behavior: 'set',
    entitlement_slug: 'seats',
    event_count: 1,
    status: eventName === ACCEPTED ? 'ACCEPTED' : 'REJECTED',
    value: id,
  },
  // The higher the id, the newer the entry.
  timestamp: new Date(Date.UTC(2026, 11, 1) + id * 60_000).toISOString(),
});

const accepted = (count: number) =>
  Array.from({ length: count }, (_, index) => entry(index + 1));

/** The model answers the document as the API does, and `requests` holds what was sent. */
function serve(entries: AuditTrailSeedEntry[]) {
  const operations = auditTrailOperations(new AuditTrailAppModel(entries));
  const requests: Array<Record<string, unknown> | undefined> = [];
  server.use(
    graphqlOperationHandler({
      GetEventAuditTrail: (variables) => {
        requests.push(variables);
        return operations.GetEventAuditTrail(variables);
      },
    }),
  );

  return requests;
}

/** The API answers every request of the document with a problem; `requests` counts them. */
function answerWithProblem(status: number, code: string) {
  const requests: unknown[] = [];
  server.use(
    http.post(/\/api\/graphql$/, () => {
      requests.push(status);

      return HttpResponse.json(
        { code, detail: 'refused', status, title: 'refused' },
        { headers: { 'Content-Type': 'application/problem+json' }, status },
      );
    }),
  );

  return requests;
}

const ids = (items: Array<{ id: string }>) => items.map((item) => item.id);

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

function render<T>(hook: () => T) {
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  return { client, ...renderHook(hook, { wrapper }) };
}

beforeEach(() => {
  getAuthToken.mockReset();
  getAuthToken.mockResolvedValue(sessionToken([...AUDIT_TRAIL_READ_SCOPES]));
});

describe('eventAuditTrailPageQueryOptions', () => {
  it('asks for one event name, a page of 200, and no cursor on the first page', async () => {
    const requests = serve(accepted(3));

    const page = await new QueryClient().fetchQuery(
      eventAuditTrailPageQueryOptions(ACCEPTED),
    );

    expect(requests).toEqual([
      { eventName: ACCEPTED, limit: EVENT_AUDIT_TRAIL_PAGE_LIMIT },
    ]);
    expect(EVENT_AUDIT_TRAIL_PAGE_LIMIT).toBe(200);
    expect(ids(page.items)).toEqual(['3', '2', '1']);
    expect(page).toMatchObject({ hasMore: false, nextCursor: null });
  });

  it('leaves out the entries of the other events', async () => {
    serve([entry(1), entry(2, REJECTED), entry(3), entry(4, REJECTED)]);

    const page = await new QueryClient().fetchQuery(
      eventAuditTrailPageQueryOptions(REJECTED),
    );

    expect(ids(page.items)).toEqual(['4', '2']);
    expect(page.items.every((item) => item.eventName === REJECTED)).toBe(true);
  });

  it('serves a page at a time: the limit asked for, then the cursor the page named', async () => {
    const requests = serve(accepted(5));
    const client = new QueryClient();

    const first = await client.fetchQuery(
      eventAuditTrailPageQueryOptions(ACCEPTED, { limit: 2 }),
    );
    const second = await client.fetchQuery(
      eventAuditTrailPageQueryOptions(ACCEPTED, {
        cursor: first.nextCursor ?? undefined,
        limit: 2,
      }),
    );
    const third = await client.fetchQuery(
      eventAuditTrailPageQueryOptions(ACCEPTED, {
        cursor: second.nextCursor ?? undefined,
        limit: 2,
      }),
    );

    expect(ids(first.items)).toEqual(['5', '4']);
    expect(first.hasMore).toBe(true);
    expect(ids(second.items)).toEqual(['3', '2']);
    expect(second.hasMore).toBe(true);
    expect(ids(third.items)).toEqual(['1']);
    expect(third).toMatchObject({ hasMore: false, nextCursor: null });
    expect(requests).toEqual([
      { eventName: ACCEPTED, limit: 2 },
      { cursor: first.nextCursor, eventName: ACCEPTED, limit: 2 },
      { cursor: second.nextCursor, eventName: ACCEPTED, limit: 2 },
    ]);
  });

  it('keeps one entry per event name, per limit and per cursor', () => {
    const key = (
      name: string,
      options?: { cursor?: string; limit?: number },
    ) => JSON.stringify(eventAuditTrailPageQueryOptions(name, options).queryKey);

    expect(key(ACCEPTED)).not.toBe(key(REJECTED));
    expect(key(ACCEPTED)).not.toBe(key(ACCEPTED, { limit: 10 }));
    expect(key(ACCEPTED)).not.toBe(key(ACCEPTED, { cursor: '1' }));
    expect(key(ACCEPTED)).toBe(key(ACCEPTED, { limit: 200 }));
  });

  it('reads an entry the way the global trail does: nulls are absent, the actor is kept', async () => {
    serve([
      {
        ...entry(1),
        actor: { id: 'a-1', kind: 'SERVICE', name: 'ci-robot' },
        instanceSlug: 'acme-production',
      },
    ]);

    const page = await new QueryClient().fetchQuery(
      eventAuditTrailPageQueryOptions(ACCEPTED),
    );

    expect(page.items[0]).toMatchObject({
      actor: { id: 'a-1', kind: 'SERVICE', name: 'ci-robot' },
      customerName: undefined,
      instanceSlug: 'acme-production',
    });
  });
});

describe('eventAuditTrailQueryOptions', () => {
  it('walks every page of one event, a thousand entries at a time, and gives them newest first', async () => {
    const requests = serve([...accepted(1_250), entry(2_000, REJECTED)]);

    const entries = await new QueryClient().fetchQuery(
      eventAuditTrailQueryOptions(ACCEPTED),
    );

    expect(EVENT_AUDIT_TRAIL_WALK_PAGE_LIMIT).toBe(1000);
    expect(entries).toHaveLength(1_250);
    expect(entries[0].id).toBe('1250');
    expect(entries.at(-1)?.id).toBe('1');
    expect(new Set(ids(entries)).size).toBe(1_250);
    expect(requests).toEqual([
      { eventName: ACCEPTED, limit: 1000 },
      { cursor: '1000', eventName: ACCEPTED, limit: 1000 },
    ]);
  });

  it('is one request when the event has fewer entries than a page', async () => {
    const requests = serve(accepted(3));

    const entries = await new QueryClient().fetchQuery(
      eventAuditTrailQueryOptions(ACCEPTED),
    );

    expect(ids(entries)).toEqual(['3', '2', '1']);
    expect(requests).toHaveLength(1);
  });

  it('is empty for an event nothing happened for', async () => {
    serve(accepted(2));

    const entries = await new QueryClient().fetchQuery(
      eventAuditTrailQueryOptions(REJECTED),
    );

    expect(entries).toEqual([]);
  });

  it('asks again, with the cursor each page named, whatever its size', async () => {
    const requests: Array<Record<string, unknown> | undefined> = [];
    server.use(
      graphqlOperationHandler({
        GetEventAuditTrail: (variables) => {
          requests.push(variables);
          const page = variables?.cursor === 'c1' ? 2 : 1;

          return {
            organizationAuditTrails: {
              hasMore: page === 1,
              items: [{ ...entry(page), actor: null, customerName: null, instanceId: null, instanceName: null, instanceSlug: null }],
              nextCursor: page === 1 ? 'c1' : null,
            },
          };
        },
      }),
    );

    const entries = await new QueryClient().fetchQuery(
      eventAuditTrailQueryOptions(ACCEPTED),
    );

    expect(ids(entries)).toEqual(['2', '1']);
    expect(requests).toEqual([
      { eventName: ACCEPTED, limit: 1000 },
      { cursor: 'c1', eventName: ACCEPTED, limit: 1000 },
    ]);
  });

  it('fails on a page that says more follow and names no cursor, instead of looping', async () => {
    server.use(
      graphqlOperationHandler({
        GetEventAuditTrail: () => ({
          organizationAuditTrails: { hasMore: true, items: [], nextCursor: null },
        }),
      }),
    );

    await expect(
      new QueryClient().fetchQuery(eventAuditTrailQueryOptions(ACCEPTED)),
    ).rejects.toThrow('hasMore requires a cursor');
  });

  it('keeps one entry per event name', () => {
    expect(eventAuditTrailQueryOptions(ACCEPTED).queryKey).not.toEqual(
      eventAuditTrailQueryOptions(REJECTED).queryKey,
    );
  });
});

describe('useAuditTrailAccess', () => {
  it('needs read:organizations, as the API does', () => {
    expect(AUDIT_TRAIL_READ_SCOPES).toEqual(['read:organizations']);
  });

  it('is not an answer while the token is being read', () => {
    getAuthToken.mockReturnValue(new Promise(() => {}));

    const { result } = render(() => useAuditTrailAccess());

    expect(result.current).toEqual({ allowed: false, isPending: true });
  });

  it('allows a session that holds the scope, or a wildcard that covers it', async () => {
    const { result } = render(() => useAuditTrailAccess());
    await waitFor(() => expect(result.current.allowed).toBe(true));

    getAuthToken.mockResolvedValue(sessionToken(['read:*']));
    const wildcard = render(() => useAuditTrailAccess());
    await waitFor(() => expect(wildcard.result.current.allowed).toBe(true));
  });

  it('refuses a session without it', async () => {
    getAuthToken.mockResolvedValue(
      sessionToken(['read:instances', 'read:customers']),
    );

    const { result } = render(() => useAuditTrailAccess());

    await waitFor(() => expect(result.current.isPending).toBe(false));
    expect(result.current.allowed).toBe(false);
  });

  it('gives a token that says nothing of its scopes the benefit of the doubt', async () => {
    getAuthToken.mockResolvedValue(undefined);

    const { result } = render(() => useAuditTrailAccess());

    await waitFor(() => expect(result.current.allowed).toBe(true));
  });
});

describe('useEventAuditTrail', () => {
  it('gives the entries of the event once they are read', async () => {
    const requests = serve([entry(1), entry(2), entry(3, REJECTED)]);

    const { result } = render(() => useEventAuditTrail(ACCEPTED));

    expect(result.current).toEqual({ status: 'pending' });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    if (result.current.status !== 'ready') {
      throw new Error('not ready');
    }
    expect(ids(result.current.entries)).toEqual(['2', '1']);
    expect(requests).toHaveLength(1);
  });

  it('is unavailable, and sends nothing, to a session without read:organizations', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:instances']));
    const requests = serve(accepted(2));

    const { result } = render(() => useEventAuditTrail(ACCEPTED));

    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );
    await settle();
    expect(requests).toHaveLength(0);
  });

  it('sends nothing while the token is being read', async () => {
    getAuthToken.mockReturnValue(new Promise(() => {}));
    const requests = serve(accepted(2));

    const { result } = render(() => useEventAuditTrail(ACCEPTED));
    await settle();

    expect(result.current).toEqual({ status: 'pending' });
    expect(requests).toHaveLength(0);
  });

  it('is unavailable when the API refuses the read, and does not ask again', async () => {
    const requests = answerWithProblem(403, 'Auth.MissingScope');

    const { result } = render(() => useEventAuditTrail(ACCEPTED));

    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );
    await settle();
    expect(requests).toHaveLength(1);
  });

  it('is unavailable when the read fails, and does not retry it', async () => {
    const requests = answerWithProblem(503, 'UNAVAILABLE');

    const { result } = render(() => useEventAuditTrail(ACCEPTED));

    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );
    await settle();
    expect(requests).toHaveLength(1);
  });

  it('is unavailable when a walk of the pages breaks off, such as a page that names no cursor', async () => {
    server.use(
      graphqlOperationHandler({
        GetEventAuditTrail: () => ({
          organizationAuditTrails: { hasMore: true, items: [], nextCursor: null },
        }),
      }),
    );

    const { result } = render(() => useEventAuditTrail(ACCEPTED));

    await waitFor(() =>
      expect(result.current).toEqual({ status: 'unavailable' }),
    );
  });
});
