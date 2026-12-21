import { QueryClient } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
} from '@tanstack/react-router';
import { waitFor } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleGetFeature,
  handleListFeatureHistory,
} from '@/api-client/msw.gen';
import {
  buildFeature,
  buildFeatureHistoryEntry,
} from '../../../../../e2e/app/_support/fixtures';
import { Route as featureRoute } from '../$featureSlug/route';

// The page of a Feature starts the read of its history in `beforeLoad`, beside the read of the
// Feature. What the router says of why the route is loaded decides whether it does: a page that
// is entered reads, a page whose address changed under it (a search parameter) does not, and a
// link to the page that is shown, which the router loads for a preload as it is hovered, does
// not either. A dialog that links opens over the page by a route below it, which reads nothing.

const FEATURE = buildFeature({ name: 'Dark mode', slug: 'dark-mode' });
const ENTRY = buildFeatureHistoryEntry({
  id: 'e1',
  stage: { from: null, to: 'PLANNED' },
});

/** The real `beforeLoad` of the route of the page, on a router with a list beside it. */
function mount(answer: () => Response) {
  const asked: string[] = [];
  server.use(
    handleGetFeature(() => HttpResponse.json(FEATURE)),
    handleListFeatureHistory(({ params }) => {
      asked.push(String(params.featureSlug));

      return answer();
    }),
  );
  // Stale at once: whatever the route starts for a history the cache holds, it would read it.
  const queryClient = new QueryClient({
    defaultOptions: { queries: { staleTime: 0 } },
  });
  const root = createRootRouteWithContext<{ queryClient: QueryClient }>()();
  const list = createRoute({ getParentRoute: () => root, path: '/catalog/features' });
  const page = createRoute({
    validateSearch: featureRoute.options.validateSearch as (
      search: Record<string, unknown>,
    ) => Record<string, unknown>,
    beforeLoad: (options) =>
      (featureRoute.options.beforeLoad as (options: unknown) => unknown)(
        options,
      ),
    getParentRoute: () => root,
    path: '/catalog/features/$featureSlug',
  });
  const dialog = createRoute({
    getParentRoute: () => page,
    path: 'link-flag',
  });
  const router = createRouter({
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: ['/catalog/features/dark-mode'] }),
    routeTree: root.addChildren([list, page.addChildren([dialog])]),
  });

  return { asked, queryClient, router };
}

const refused = () => HttpResponse.json({ status: 503 }, { status: 503 });
const read = () => HttpResponse.json({ hasMore: false, items: [ENTRY] });
const toThePage = (search?: { endedFlags: true }) =>
  ({
    params: { featureSlug: 'dark-mode' },
    search,
    to: '/catalog/features/$featureSlug',
  }) as const;

/** The state of each read of a history that the client holds. */
const historyStatuses = (queryClient: QueryClient) =>
  queryClient
    .getQueryCache()
    .findAll({ queryKey: [{ _id: 'listFeatureHistory' }] })
    .map((query) => query.state.status);

describe('the route of the page of a Feature', () => {
  it('starts the read of the history when the page is entered', async () => {
    const { asked, router } = mount(read);

    await router.load();

    await waitFor(() => expect(asked).toEqual(['dark-mode']));
  });

  it('starts nothing when the address changes under the page, as a search parameter comes and goes', async () => {
    const { asked, queryClient, router } = mount(read);
    await router.load();
    await waitFor(() => expect(asked).toEqual(['dark-mode']));

    await router.navigate(toThePage({ endedFlags: true }));
    // A read that was started is fetching at once.
    expect(queryClient.isFetching()).toBe(0);
    await router.navigate(toThePage());

    expect(queryClient.isFetching()).toBe(0);
    expect(router.state.location.search).toEqual({});
    expect(asked).toEqual(['dark-mode']);
  });

  it('starts nothing when a dialog opens over the page by its route, and when it is left', async () => {
    const { asked, queryClient, router } = mount(read);
    await router.load();
    await waitFor(() => expect(asked).toEqual(['dark-mode']));

    await router.navigate({
      params: { featureSlug: 'dark-mode' },
      to: '/catalog/features/$featureSlug/link-flag',
    });
    // A read that was started is fetching at once.
    expect(queryClient.isFetching()).toBe(0);
    await router.navigate(toThePage());

    expect(queryClient.isFetching()).toBe(0);
    expect(asked).toEqual(['dark-mode']);
  });

  it('asks for a history that was refused when the page is entered once more, so that a person who comes back finds it read', async () => {
    let answer = refused;
    const { asked, queryClient, router } = mount(() => answer());
    await router.load();
    await waitFor(() => expect(asked).toHaveLength(1));

    await router.navigate({ to: '/catalog/features' });
    answer = read;
    await router.navigate(toThePage());

    await waitFor(() => expect(asked).toEqual(['dark-mode', 'dark-mode']));
    await waitFor(() =>
      expect(historyStatuses(queryClient)).toEqual(['success']),
    );
  });

  it.each([
    ['a first page that was refused', refused, 'error'],
    ['a history that went stale', read, 'success'],
  ] as const)(
    'starts nothing when a link to the page that is shown is hovered, which loads the page it is on: %s',
    async (_case, answer, status) => {
      const { asked, queryClient, router } = mount(answer);
      await router.load();
      await waitFor(() =>
        expect(historyStatuses(queryClient)).toEqual([status]),
      );

      await router.preloadRoute(toThePage({ endedFlags: true }));

      // A read that was started is fetching at once.
      expect(queryClient.isFetching()).toBe(0);
      expect(asked).toEqual(['dark-mode']);
    },
  );
});
