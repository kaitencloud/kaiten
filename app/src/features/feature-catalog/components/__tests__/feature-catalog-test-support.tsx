import { HttpResponse } from 'msw';
import { type AnchorHTMLAttributes, type ReactNode, Suspense } from 'react';
import { vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature, FeatureHistoryEntry } from '@/api-client';
import { handleGetFeature, handleListFeatures } from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  createTestClient,
  renderWithClient,
} from '@/test-fixtures/billing-test-support';
import {
  handleFeatureHistory,
  type HistoryRead,
} from '@/test-fixtures/feature-history-handler';

/**
 * What the tests of the screens of the Features share: the router they read, over plain
 * anchors, what the API serves, and the providers of the console.
 */

const resolve = (to: string, params?: Record<string, string>) =>
  Object.entries(params ?? {}).reduce(
    (path, [name, value]) => path.replace(`$${name}`, value),
    to,
  );

type Search =
  | Record<string, string>
  | ((previous: Record<string, string>) => Record<string, string>);

// The query a link carries, when it carries one. A link that keeps the search of the address gives
// a function, which is read here on an empty one.
const query = (search?: Search) => {
  const values = typeof search === 'function' ? search({}) : search;
  const text = new URLSearchParams(values).toString();

  return text ? `?${text}` : '';
};

/** What the screens asked the router to go to, which a test watches. */
export const navigate = vi.fn();

/**
 * The router the screens read: the links, the paths a table builds for its rows, and the
 * navigation a test can watch, which is made at once.
 */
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
      search?: Search;
      to: string;
    }) => (
      <a {...props} href={`${resolve(to, params)}${query(search)}`}>
        {children}
      </a>
    ),
    useNavigate: () => async (options: unknown) => {
      navigate(options);
    },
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
 * The client of a session whose token carries `scopes`: one that says nothing of them when
 * they are left out, which is offered every action, so that the controls of a write are drawn
 * at once.
 */
export function createClientWithScopes(scopes?: string[]) {
  const client = createTestClient();
  client.setQueryData(grantedScopesQueryKey, scopes ?? null);

  return client;
}

/** Renders a screen under the providers of the console, in a session whose token carries `scopes`. */
export function renderScreen(ui: ReactNode, scopes?: string[]) {
  return renderWithClient(
    <Suspense fallback={null}>{ui}</Suspense>,
    createClientWithScopes(scopes),
  );
}

/** Serves the Features on one page, as an organization with few of them does. */
export function serveFeatures(features: Feature[]) {
  server.use(
    handleListFeatures(() =>
      HttpResponse.json({ hasMore: false, items: features }),
    ),
  );
}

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
    handleFeatureHistory(history, {
      onRead: (read) => reads.push(read),
      pageSize,
    }),
  );

  return reads;
}
