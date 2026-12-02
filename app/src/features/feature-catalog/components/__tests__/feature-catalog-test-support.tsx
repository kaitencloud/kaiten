import { HttpResponse } from 'msw';
import { type AnchorHTMLAttributes, type ReactNode, Suspense } from 'react';
import { server } from '@/__tests__/msw-server';
import type { Feature, FeatureHistoryEntry } from '@/api-client';
import {
  handleGetFeature,
  handleListFeatureHistory,
  handleListFeatures,
} from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  createTestClient,
  renderWithClient,
} from '@/test-fixtures/billing-test-support';

/**
 * What the tests of the screens of the Features share: the router they read, over plain
 * anchors, what the API serves, and the providers of the console.
 */

const resolve = (to: string, params?: Record<string, string>) =>
  Object.entries(params ?? {}).reduce(
    (path, [name, value]) => path.replace(`$${name}`, value),
    to,
  );

// The query a link carries: the `?mode=configure` that opens the edit dialog over a page.
const query = (search?: Record<string, string>) =>
  search ? `?${new URLSearchParams(search).toString()}` : '';

/** The router the screens read: the links, and the paths a table builds for its rows. */
export function createRouterModule() {
  return {
    Link: ({
      children,
      params,
      search,
      to,
      ...props
    }: AnchorHTMLAttributes<HTMLAnchorElement> & {
      params?: Record<string, string>;
      search?: Record<string, string>;
      to: string;
    }) => (
      <a {...props} href={`${resolve(to, params)}${query(search)}`}>
        {children}
      </a>
    ),
    useRouter: () => ({
      buildLocation: ({
        params,
        to,
      }: {
        params?: Record<string, string>;
        to: string;
      }) => ({ pathname: resolve(to, params) }),
    }),
  };
}

/**
 * Renders a screen under the providers of the console, in a session whose token carries
 * `scopes`: one that says nothing of them when they are left out, which is offered every
 * action, so that the controls of a write are drawn at once.
 */
export function renderScreen(ui: ReactNode, scopes?: string[]) {
  const client = createTestClient();
  client.setQueryData(grantedScopesQueryKey, scopes ?? null);

  return renderWithClient(<Suspense fallback={null}>{ui}</Suspense>, client);
}

/** Serves the Features on one page, as an organization with few of them does. */
export function serveFeatures(features: Feature[]) {
  server.use(
    handleListFeatures(() =>
      HttpResponse.json({ hasMore: false, items: features }),
    ),
  );
}

/** What the API was asked for a page of the history of a Feature. */
export type HistoryRead = { cursor: string | null; limit: string | null };

/**
 * Serves a Feature and its history, a page of `pageSize` entries at a time with the
 * position of the next one as the cursor, and records what each read asked for.
 */
export function serveFeature(
  feature: Feature,
  history: FeatureHistoryEntry[],
  pageSize = 50,
): HistoryRead[] {
  const reads: HistoryRead[] = [];
  server.use(
    handleGetFeature(() => HttpResponse.json(feature)),
    handleListFeatureHistory(({ request }) => {
      const query = new URL(request.url).searchParams;
      reads.push({ cursor: query.get('cursor'), limit: query.get('limit') });
      const start = Number(query.get('cursor') ?? 0);
      const end = start + pageSize;

      return HttpResponse.json({
        hasMore: end < history.length,
        items: history.slice(start, end),
        ...(end < history.length ? { nextCursor: String(end) } : {}),
      });
    }),
  );

  return reads;
}
