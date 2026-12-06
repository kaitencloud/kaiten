import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import i18n from 'i18next';
import { HttpResponse } from 'msw/http';
import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { getEntitlementsUsageMetricsOptions } from '@/api-client/@tanstack/react-query.gen';
import type { License } from '@/api-client';
import {
  handleGetLicense,
  handleListAiInferences,
  handleListAiReservations,
  handleListModels,
} from '@/api-client/msw.gen';
import { allEntitlementsOptions } from '@/lib/api/all-pages-query-options';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import en from '@/lib/i18n/locales/en';
import { setAiAccessInputsForTest } from '@/test-fixtures/ai-access';
import {
  createRouteHistory,
  renderWithRouteHistory,
  type RouteHistory,
} from '@/test-fixtures/route-history-test-support';
import { InstanceAiUsageTab } from '../ai-usage-tab';

// The tab keeps its state in the URL; here the URL is a plain object (`reads` counts the renders of
// the tab), and the history the receipt leaves by is a memory one. The router is the real one over
// it, and so is its state: the tab re-renders when the location changes. It is the router a test
// holds, or else the one of the provider that mounts the tab.
const { held, url } = vi.hoisted(() => ({
  held: {} as { route?: RouteHistory },
  url: { reads: 0, search: {} as Record<string, unknown> },
}));
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const original = await importOriginal<typeof import('@tanstack/react-router')>();

  return {
    ...original,
    Link: () => null,
    useRouter: (options?: { warn?: boolean }) => held.route?.router ?? original.useRouter(options),
    useRouterState: (options?: object) =>
      original.useRouterState({ ...options, router: held.route?.router } as never),
    useSearch: () => {
      url.reads += 1;

      return url.search;
    },
    useNavigate: () => (options: { search: (previous: Record<string, unknown>) => Record<string, unknown> }) => {
      url.search = options.search(url.search);
    },
  };
});
vi.mock('../../instance-detail-context', () => ({
  useInstanceDetail: () => ({ instance: { slug: 'fixture-instance' } }),
}));

const OVERVIEW = '/customers/instances/fixture-instance';
const BILLING = `${OVERVIEW}/billing`;
const PAGE = `${OVERVIEW}/ai-usage`;

/** The history of the page, loaded so that a navigation relative to the page it is on resolves. */
async function openAt(entries: string[]) {
  const route = createRouteHistory({
    entries,
    routes: ['/customers/instances/$instanceSlug/ai-usage'],
  });
  held.route = route;
  await route.router.load();

  return route;
}

beforeEach(async () => {
  configure({ asyncUtilTimeout: 30000 });
  await openAt([PAGE]);
  url.search = {};
  i18n.addResourceBundle('en', 'translation', en, true, true);
  void i18n.changeLanguage('en');
});

const record = {
  transactionId: 'first',
  status: 'COMMITTED',
  model: 'synthetic-model',
  requestType: 'COMPLETION',
  reportedAt: '2026-10-19T10:00:00Z',
  requestStatus: 'SUCCESS',
  authorized: true,
  credits: { computed: '1.123456', charged: '1.123456' },
  usage: { inputTokens: 100 },
  valueBefore: 3,
  valueAfter: 4.123456,
};

function tabElement(scopes: readonly string[] | null = null) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  setAiAccessInputsForTest(client, { capability: true, flag: true });
  client.setQueryData(grantedScopesQueryKey, scopes);
  client.setQueryData(allEntitlementsOptions().queryKey, {
    items: [{ id: 'pool', name: 'Credits', description: '', createdAt: '2026-10-19T00:00:00Z', updatedAt: '2026-10-19T00:00:00Z', slug: 'credits', type: 'NUMBER_AI_CREDIT' }],
    hasMore: false,
  });
  client.setQueryData(
    getEntitlementsUsageMetricsOptions({ path: { instanceSlug: 'fixture-instance' } }).queryKey,
    [{ entitlementId: 'pool', entitlementSlug: 'credits', licenseSlug: 'pro-v1', licenseId: 'license', source: 'addon', limitCapExceededOveragePercent: 20, reserved: '2.500000', value: { type: 'number', value: 4.123456 }, limit: { type: 'number', value: 10 } }],
  );
  return (
    <QueryClientProvider client={client}>
      <Suspense fallback={null}>
        <InstanceAiUsageTab />
      </Suspense>
    </QueryClientProvider>
  );
}

function renderTab(scopes: readonly string[] | null = null) {
  return render(tabElement(scopes));
}

it('shows the balance with overage, open holds and cursor-complete inferences, with no native select', async () => {
  const cursors: (string | null)[] = [];
  server.use(
    handleListModels(() => HttpResponse.json({ items: [], hasMore: false })),
    handleListAiReservations(() =>
      HttpResponse.json({ items: [{ ...record, transactionId: 'reservation', status: 'RESERVED', expiresAt: '2026-10-19T11:00:00Z', credits: { reserved: '2.500000' } }] }),
    ),
    handleListAiInferences(({ request }) => {
      const cursor = new URL(request.url).searchParams.get('cursor');
      cursors.push(cursor);
      return HttpResponse.json(
        cursor
          ? { items: [{ ...record, transactionId: 'older', model: 'unknown-model', authorized: false, status: 'RELEASED', denialReason: 'UNKNOWN_MODEL', credits: { computed: '0', charged: '0' } }], hasMore: false }
          : { items: [record], hasMore: true, nextCursor: 'older-cursor' },
      );
    }),
  );
  const { container } = renderTab();

  // An add-on-only pool has no licence grant to query; use its effective policy.
  expect(await screen.findByText('12')).toBeInTheDocument();
  expect(container.querySelector('select')).toBeNull();
  expect(screen.getByRole('meter')).toHaveAttribute('aria-valuemax', '12');
  const holds = await screen.findByRole('region', { name: en.AI.Usage.reservations });
  expect(within(holds).getAllByText('2.50').length).toBeGreaterThan(0);
  fireEvent.click(await screen.findByRole('button', { name: en.AI.Usage.more }));
  expect(await screen.findByText('unknown-model')).toBeInTheDocument();
  expect(cursors).toEqual([null, 'older-cursor']);
});

it('opens a receipt through the URL instead of a raw record dialog', async () => {
  server.use(
    handleListModels(() => HttpResponse.json({ items: [], hasMore: false })),
    handleListAiReservations(() => HttpResponse.json({ items: [] })),
    handleListAiInferences(() => HttpResponse.json({ items: [record], hasMore: false })),
  );
  renderTab();

  fireEvent.click(await screen.findByRole('button', { name: 'Open the receipt of first' }));
  await waitFor(() => expect(url.search).toMatchObject({ receipt: 'first' }));
});

describe('the receipt the URL opens', () => {
  // The receipt reads the name of the license its row names.
  const license = {
    createdAt: '2026-06-11T12:00:00Z',
    description: 'Pro',
    id: 'license',
    isDefault: false,
    lifecycleState: 'PUBLISHED',
    name: 'Pro',
    pricingType: 'PAID',
    slug: 'pro-v1',
    type: 'PAID',
    updatedAt: '2026-06-11T12:00:00Z',
    version: '1',
  } as License;
  const serveFeed = () =>
    server.use(
      handleListModels(() => HttpResponse.json({ items: [], hasMore: false })),
      handleListAiReservations(() => HttpResponse.json({ items: [] })),
      handleListAiInferences(() => HttpResponse.json({ items: [record], hasMore: false })),
      handleGetLicense(() => HttpResponse.json(license)),
    );

  it('goes back to where it was opened from when it is closed', async () => {
    serveFeed();
    url.search = { pool: 'credits', receipt: 'first' };
    const route = await openAt([PAGE, `${PAGE}?pool=credits&receipt=first`]);
    renderTab();
    await screen.findByRole('dialog');

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    await waitFor(() => expect(route.navigations).toEqual([{ action: 'BACK', to: PAGE }]));
    expect(route.at()).toBe(PAGE);
    // The receipt's entry is still above, as after a back, and the page is in the history once.
    expect(route.entries()).toEqual([PAGE, `${PAGE}?pool=credits&receipt=first`]);
  });

  it('does nothing when it is closed while the page the person went back to is still loading', async () => {
    serveFeed();
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    url.search = { pool: 'credits', receipt: 'first' };
    const entries = [OVERVIEW, BILLING, `${PAGE}?pool=credits&receipt=first`];
    // The tab is mounted in the router of the helper, which holds the page it goes back to.
    held.route = undefined;
    const route = await renderWithRouteHistory(tabElement(), {
      entries,
      routes: [
        { loader: () => loading, path: '/customers/instances/$instanceSlug/billing' },
        '/customers/instances/$instanceSlug/ai-usage',
      ],
    });
    await screen.findByRole('dialog');
    const reads = url.reads;
    // The back button, before the answer of a close: the router is pending on the page it leads to,
    // the history is already there, and the tab re-renders with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    await act(async () => {});
    expect(url.reads).toBeGreaterThan(reads);
    route.navigations.length = 0;

    // The sheet is still drawn: Escape reaches the close of the latest render.
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    expect(route.at()).toBe(BILLING);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(BILLING);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(entries);
  });

  it('takes the place of its own entry with the page, without the receipt, when its address was opened directly', async () => {
    serveFeed();
    url.search = { pool: 'credits', receipt: 'first' };
    const route = await openAt([`${PAGE}?pool=credits&receipt=first`]);
    renderTab();
    await screen.findByRole('dialog');

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    // The other parameters of the address stay.
    await waitFor(() => expect(route.at()).toBe(`${PAGE}?pool=credits`));
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: `${PAGE}?pool=credits` }]);
    expect(route.entries()).toEqual([`${PAGE}?pool=credits`]);
    expect(route.history.canGoBack()).toBe(false);
  });
});

it('sends model, request type and authorization to the API and shows what it answers', async () => {
  url.search = { auth: 'no', model: 'nope', type: 'COMPLETION' };
  const asked: Record<string, string>[] = [];
  server.use(
    handleListModels(() => HttpResponse.json({ items: [], hasMore: false })),
    handleListAiReservations(() => HttpResponse.json({ items: [] })),
    handleListAiInferences(({ request }) => {
      asked.push(Object.fromEntries(new URL(request.url).searchParams));
      return HttpResponse.json({
        items: [{ ...record, transactionId: 'denied', model: 'nope', authorized: false, status: 'RELEASED', denialReason: 'NO_RULE' }],
        hasMore: false,
      });
    }),
  );
  renderTab();

  expect(await screen.findByText('Loaded: 1')).toBeInTheDocument();
  expect(asked[0]).toMatchObject({ authorized: 'false', model: 'nope', requestType: 'COMPLETION' });
  // What is shown is what the API answered: no "in N loaded rows".
  expect(screen.queryByText(/Showing/)).toBeNull();
});

it('does not ask for the model catalogue of a session that may not read models, and shows the rows all the same', async () => {
  let asked = 0;
  server.use(
    handleListModels(() => {
      asked += 1;
      return HttpResponse.json({ code: 'Forbidden', status: 403, title: 'Forbidden' }, { status: 403 });
    }),
    handleListAiReservations(() => HttpResponse.json({ items: [] })),
    handleListAiInferences(() => HttpResponse.json({ items: [record], hasMore: false })),
  );
  renderTab(['read:instances', 'read:entitlements']);

  expect((await screen.findAllByText('synthetic-model')).length).toBeGreaterThan(0);
  expect(screen.queryByRole('alert')).toBeNull();
  expect(asked).toBe(0);
});
