import { act, fireEvent, render as renderComponent, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HttpResponse } from 'msw';
import { server } from '@/__tests__/msw-server';
import { handleListUsageReports } from '@/api-client/msw.gen';

function render(element: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return renderComponent(element, {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
}
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  createRouteHistory,
  renderWithRouteHistory,
  type RouteHistory,
} from '@/test-fixtures/route-history-test-support';
import { InstanceDetailEntitlementsTab } from '../instance-detail-entitlements-tab';
import { TEST_ZONES, useTimeZone } from '@/test-fixtures/time-zone';
vi.mock('../../../../../entitlement-exceptions/exceptions-card', () => ({ ExceptionsCard: () => null }));
const { drawer, held, historyPermission, navigateTo, resourcesDrawer } =
  vi.hoisted(() => ({
    historyPermission: { allowed: true },
    drawer: vi.fn(),
    held: {} as { route?: RouteHistory },
    navigateTo: vi.fn(),
    resourcesDrawer: vi.fn(),
  }));

// The router is the real one over a memory history, which the drawer asks to go back or to take the
// place of its entry, and its state is the real one too: the tab re-renders when the location
// changes. It is the router a test holds, or else the one of the provider that mounts the tab.
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const original =
    await importOriginal<typeof import('@tanstack/react-router')>();

  return {
    ...original,
    Link: ({ children, to }: { children?: ReactNode; to: string }) => (
      <a href={to}>{children}</a>
    ),
    Navigate: (props: unknown) => {
      navigateTo(props);

      return null;
    },
    useRouter: (options?: { warn?: boolean }) =>
      held.route?.router ?? original.useRouter(options),
    useRouterState: (options?: object) =>
      original.useRouterState({
        ...options,
        router: held.route?.router,
      } as never),
  };
});

// The scopes of the session are read from its token, which these tests have none of.
vi.mock('@/domains/billing', () => ({
  useCanPerform: () => historyPermission.allowed,
}));

vi.mock('../usage-history', () => ({
  UsageHistoryDrawer: (props: unknown) => {
    drawer(props);

    return <div data-testid="usage-history" />;
  },
}));

vi.mock('../resources', () => ({
  EntitlementResourcesDrawer: (props: unknown) => {
    resourcesDrawer(props);

    return <div data-testid="entitlement-resources" />;
  },
}));

const { useInstanceDetailMock } = vi.hoisted(() => ({
  useInstanceDetailMock: vi.fn(),
}));

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    i18n: {
      resolvedLanguage: 'en-US',
    },
    t: (key: string, options?: Record<string, unknown>) => {
      const translations: Record<string, string> = {
        'Pages.Customers.Instances.Detail.entitlements.filters.allGroups':
          'All groups',
        'Pages.Customers.Instances.Detail.entitlements.filters.clear':
          'Clear filter',
        'Pages.Customers.Instances.Detail.entitlements.filters.groupLabel':
          'Filter entitlements by group',
        'Pages.Customers.Instances.Detail.entitlements.table.title':
          'All entitlements',
        'Pages.Customers.Instances.Detail.entitlements.table.description':
          'Detailed view of all entitlements associated via the license',
        'Pages.Customers.Instances.Detail.entitlements.table.headers.entitlement':
          'Entitlement',
        'Pages.Customers.Instances.Detail.entitlements.table.headers.type':
          'Type',
        'Pages.Customers.Instances.Detail.entitlements.table.headers.usage':
          'Usage',
        'Pages.Customers.Instances.Detail.entitlements.table.headers.threshold':
          'Threshold',
        'Pages.Customers.Instances.Detail.entitlements.table.headers.status':
          'Status',
        'Pages.Customers.Instances.Detail.entitlements.status.enabled':
          'Enabled',
        'Pages.Customers.Instances.Detail.entitlements.status.disabled':
          'Disabled',
        'Pages.Customers.Instances.Detail.entitlements.status.unknown':
          'Unknown',
        'Pages.Customers.Instances.Detail.entitlements.usage.title':
          'Usage overview',
        'Pages.Customers.Instances.Detail.entitlements.usage.description':
          'Usage overview description',
        'Pages.Customers.Instances.Detail.entitlements.usage.currentWindow':
          `Current window: ${options?.start} → ${options?.end}`,
        'Pages.Customers.Instances.Detail.entitlements.empty':
          'No entitlement usage data available',
        'Pages.Customers.Instances.Detail.entitlements.unlimited': 'Unlimited',
        'Pages.Customers.Instances.Detail.entitlements.lifetime': 'Lifetime',
      };

      if (key === 'Pages.Customers.Instances.Detail.entitlements.softLimitHint') {
        return `(+${String(options?.percent)}% overage)`;
      }

      return translations[key] ?? key;
    },
  }),
}));

vi.mock('../../../instance-detail-context', () => ({
  useInstanceDetail: useInstanceDetailMock,
}));

vi.mock('@/components/ui/select', () => ({
  Select: ({
    children,
    onValueChange,
    value,
  }: {
    children: ReactNode;
    onValueChange: (value: string) => void;
    value: string;
  }) => (
    <select
      value={value}
      onChange={(event) => onValueChange(event.target.value)}
    >
      {children}
    </select>
  ),
  SelectContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
    <option value={value}>{children}</option>
  ),
  SelectTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  SelectValue: () => null,
}));

vi.mock('@/functionals/table', () => {
  const Table = ({ data }: { data: Array<{ entitlementId: string; entitlementName: string }> }) => (
    <div>
      {data.map((row) => (
        <div key={row.entitlementId}>{row.entitlementName}</div>
      ))}
    </div>
  );

  const TableCardRoot = ({ children }: { children: ReactNode }) => <div>{children}</div>;

  return {
    TableCard: Object.assign(TableCardRoot, {
      Header: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      HeaderLeading: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      HeaderIcon: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      HeaderHeading: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      HeaderTitle: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      HeaderSubtitle: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      Table,
    }),
  };
});

beforeEach(() => {
  drawer.mockClear();
  navigateTo.mockClear();
  resourcesDrawer.mockClear();
  historyPermission.allowed = true;
  held.route = createRouteHistory({
    entries: ['/customers/instances/globex-production/entitlements'],
  });
});

describe('InstanceDetailEntitlementsTab', () => {
  beforeEach(() => {
    drawer.mockClear();
    navigateTo.mockClear();
    useInstanceDetailMock.mockReturnValue({
      instance: { id: 'ins-1', name: 'Globex Production', slug: 'globex-production' },
      entitlementsRows: [
        {
          enabled: true,
          entitlementGroups: [{ id: 'group-usage', name: 'Usage', slug: 'usage' }],
          entitlementId: 'ent-api',
          entitlementName: 'API Calls',
          entitlementSlug: 'api-calls',
          entitlementType: 'NUMBER',
          currentPeriodStart: '2026-03-01T00:00:00.000Z',
          currentPeriodEnd: '2026-04-01T00:00:00.000Z',
          threshold: 100,
          value: 10,
        },
        {
          enabled: true,
          entitlementGroups: [{ id: 'group-billing', name: 'Billing', slug: 'billing' }],
          entitlementId: 'ent-storage',
          entitlementName: 'Storage',
          entitlementSlug: 'storage-gb',
          entitlementType: 'NUMBER',
          threshold: 200,
          value: 50,
        },
      ],
      entitlementsMetrics: {
        enabled: 2,
        nearThreshold: 0,
        numberEntitlements: [],
        total: 2,
      },
    });
  });

  const OVERVIEW = '/customers/instances/globex-production';
  const TAB = '/customers/instances/globex-production/entitlements';
  const BILLING = '/customers/instances/globex-production/billing';
  const PAGES = [
    '/customers/instances/$instanceSlug/entitlements',
    '/customers/instances/$instanceSlug/billing',
  ];
  // The pages above and the pages of the two dialogs of an exception. No link of the console writes
  // a drawer over a dialog's page; an address typed by hand does, and these tests pin where each
  // navigation of a drawer (leaving it, dropping a link that cannot open it, writing its period,
  // taking its resource off) goes then: to the page it stands over, with the param that page has.
  const PAGES_WITH_EXCEPTION = [
    ...PAGES,
    '/customers/instances/$instanceSlug/entitlements/exceptions/new',
    '/customers/instances/$instanceSlug/entitlements/exceptions/$exceptionId/revoke',
  ];
  // The dialog that creates an exception has no param in its path, the one that ends it has one.
  const EXCEPTION_DIALOGS = [
    ['creates', `${TAB}/exceptions/new`],
    ['ends', `${TAB}/exceptions/exc-1/revoke`],
  ] as const;

  /** The history of the page, loaded so that a navigation relative to the page it is on resolves. */
  async function openAt(entries: string[], routes: Parameters<typeof createRouteHistory>[0]['routes'] = PAGES) {
    held.route = createRouteHistory({ entries, routes });
    await held.route.router.load();

    return held.route;
  }

  /**
   * The last navigation that the tab asks `<Navigate>` for, played on the router of the test with
   * the options of that element. The router is not mounted, so nothing loads the page it leads to:
   * a test waits for the history, as it does after a replace.
   */
  const play = (route: RouteHistory) => {
    void route.router.navigate(navigateTo.mock.lastCall?.[0]);
  };

  it('filters the entitlement list by selected group', () => {
    render(<InstanceDetailEntitlementsTab />);

    expect(screen.getAllByText('API Calls').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Storage').length).toBeGreaterThan(0);

    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'billing' },
    });

    expect(screen.queryAllByText('API Calls')).toHaveLength(0);
    expect(screen.getAllByText('Storage').length).toBeGreaterThan(0);
  });

  // The two bars on this instance do not share a window -- one resets monthly,
  // the other never does -- which is why the card annotates each bar instead of
  // captioning the whole card with a single window.
  describe.each(TEST_ZONES)('in $zone', ({ zone, utcMoment }) => {
    useTimeZone(zone, utcMoment);

    it('gives every usage bar its own window, pinned to UTC', () => {
      render(<InstanceDetailEntitlementsTab />);

      expect(
        screen.getByText(
          'Current window: Mar 1, 2026, 12:00 AM UTC → Apr 1, 2026, 12:00 AM UTC',
        ),
      ).toBeInTheDocument();
      expect(screen.getByText('Lifetime')).toBeInTheDocument();
    });
  });

  // The percentage measures what the grant permits, so the granted figure
  // beside it has to state its allowance or the line contradicts itself.
  it('states the allowance its usage percentage is measured against', () => {
    useInstanceDetailMock.mockReturnValue({
      instance: { id: 'ins-1', name: 'Globex Production', slug: 'globex-production' },
      entitlementsRows: [
        {
          enabled: true,
          entitlementGroups: [],
          entitlementId: 'ent-seats',
          entitlementName: 'Seats',
          entitlementSlug: 'seats',
          entitlementType: 'NUMBER',
          limitCapExceededOveragePercent: 25,
          threshold: 100,
          value: 110,
        },
      ],
      entitlementsMetrics: {
        enabled: 1,
        nearThreshold: 1,
        numberEntitlements: [],
        total: 1,
      },
    });

    render(<InstanceDetailEntitlementsTab />);

    expect(screen.getByText('(+25% overage)')).toBeInTheDocument();
    expect(screen.getByText('(88%)')).toBeInTheDocument();
  });

  // The gap that let a "+0% overage" hint reach the card: nothing announces an
  // allowance a hard limit does not have.
  it('announces no allowance for a hard limit', () => {
    useInstanceDetailMock.mockReturnValue({
      instance: { id: 'ins-1', name: 'Globex Production', slug: 'globex-production' },
      entitlementsRows: [
        {
          enabled: true,
          entitlementGroups: [],
          entitlementId: 'ent-api',
          entitlementName: 'API Calls',
          entitlementSlug: 'api-calls',
          entitlementType: 'NUMBER',
          limitCapExceededOveragePercent: 0,
          threshold: 1000,
          value: 1000,
        },
      ],
      entitlementsMetrics: {
        enabled: 1,
        nearThreshold: 0,
        numberEntitlements: [],
        total: 1,
      },
    });

    render(<InstanceDetailEntitlementsTab />);

    expect(screen.queryByText(/overage/)).not.toBeInTheDocument();
    expect(screen.getByText('(100%)')).toBeInTheDocument();
  });

  it('draws no meter for a grant nothing caps', () => {
    useInstanceDetailMock.mockReturnValue({
      instance: { id: 'ins-1', name: 'Globex Production', slug: 'globex-production' },
      entitlementsRows: [
        {
          enabled: true,
          entitlementGroups: [],
          entitlementId: 'ent-storage',
          entitlementName: 'Storage',
          entitlementSlug: 'storage-gb',
          entitlementType: 'NUMBER',
          limitCapExceededOveragePercent: -1,
          threshold: -1,
          value: 5000,
        },
      ],
      entitlementsMetrics: {
        enabled: 1,
        nearThreshold: 0,
        numberEntitlements: [],
        total: 1,
      },
    });

    render(<InstanceDetailEntitlementsTab />);

    // An uncapped grant has nothing to fill: no percentage, and no track that
    // would read as barely used.
    expect(screen.queryByText('(0%)')).not.toBeInTheDocument();
    expect(screen.queryByText(/overage/)).not.toBeInTheDocument();
  });

  it('keeps each bar labelled once the group filter narrows the card', () => {
    render(<InstanceDetailEntitlementsTab />);

    fireEvent.change(screen.getByRole('combobox'), {
      target: { value: 'billing' },
    });

    expect(screen.getByText('Lifetime')).toBeInTheDocument();
    expect(screen.queryByText(/^Current window:/)).not.toBeInTheDocument();
  });
  describe('the usage history the URL opens', () => {
    it('opens the drawer on the counter a link names, with the instance it is of', () => {
      render(<InstanceDetailEntitlementsTab historyParam="api-calls" />);

      expect(screen.getByTestId('usage-history')).toBeInTheDocument();
      expect(drawer).toHaveBeenCalledWith(
        expect.objectContaining({
          entitlementName: 'API Calls',
          entitlementSlug: 'api-calls',
          instanceName: 'Globex Production',
          instanceSlug: 'globex-production',
        }),
      );
      expect(navigateTo).not.toHaveBeenCalled();
    });

    it('hands the drawer the period the URL holds, and writes a new one to it without a new history entry', async () => {
      const entry = `${TAB}?other=1&history=api-calls&from=2027-03-01T00%3A00%3A00.000Z`;
      const route = await openAt([TAB, entry]);
      render(
        <InstanceDetailEntitlementsTab
          historyParam="api-calls"
          historyRange={{ from: '2027-03-01T00:00:00.000Z' }}
        />,
      );

      const props = drawer.mock.lastCall?.[0] as {
        onRangeChange: (range: { from?: string; to?: string }) => void;
        range: unknown;
      };
      expect(props.range).toEqual({ from: '2027-03-01T00:00:00.000Z' });
      props.onRangeChange({
        from: '2027-03-01T00:00:00.000Z',
        to: '2027-04-01T00:00:00.000Z',
      });

      // The other parameters of the address stay.
      const address = `${entry}&to=2027-04-01T00%3A00%3A00.000Z`;
      await waitFor(() => expect(route.at()).toBe(address));
      expect(route.navigations).toEqual([{ action: 'REPLACE', to: address }]);
      expect(route.entries()).toEqual([TAB, address]);
    });

    it.each(EXCEPTION_DIALOGS)(
      'writes the period in the place of its entry, and stays on the page of the dialog that %s an exception when the drawer stands over it',
      async (_, page) => {
        const route = await openAt(
          [`${page}?history=api-calls`],
          PAGES_WITH_EXCEPTION,
        );
        render(<InstanceDetailEntitlementsTab historyParam="api-calls" />);
        const { onRangeChange } = drawer.mock.lastCall?.[0] as {
          onRangeChange: (range: { from?: string; to?: string }) => void;
        };

        onRangeChange({
          from: '2027-03-01T00:00:00.000Z',
          to: '2027-04-01T00:00:00.000Z',
        });

        const address = `${page}?history=api-calls&from=2027-03-01T00%3A00%3A00.000Z&to=2027-04-01T00%3A00%3A00.000Z`;
        await expect.poll(() => route.at()).toBe(address);
        expect(route.navigations).toEqual([{ action: 'REPLACE', to: address }]);
        expect(route.entries()).toEqual([address]);
      },
    );

    describe('when the drawer is closed', () => {
      const close = () =>
        (drawer.mock.lastCall?.[0] as { onClose: () => void }).onClose();

      it('goes back to where it was opened from', async () => {
        const route = await openAt([TAB, `${TAB}?history=api-calls`]);
        render(<InstanceDetailEntitlementsTab historyParam="api-calls" />);

        close();

        expect(route.at()).toBe(TAB);
        expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
        // The drawer's entry is still above, as after a back.
        expect(route.entries()).toEqual([TAB, `${TAB}?history=api-calls`]);
      });

      it('goes back to the Billing tab when it was opened from the banner that says a quota would hold', async () => {
        const route = await openAt([BILLING, `${TAB}?history=api-calls`]);
        render(<InstanceDetailEntitlementsTab historyParam="api-calls" />);

        close();

        expect(route.at()).toBe(BILLING);
        expect(route.navigations).toEqual([{ action: 'BACK', to: BILLING }]);
      });

      it('takes the place of its own entry with the tab, without the history, the period and the resource, when its address was opened directly', async () => {
        const route = await openAt([
          `${TAB}?other=1&from=2027-03-01T00%3A00%3A00.000Z&history=api-calls&resource=stigg&to=2027-04-01T00%3A00%3A00.000Z`,
        ]);
        render(
          <InstanceDetailEntitlementsTab
            historyParam="api-calls"
            historyRange={{
              from: '2027-03-01T00:00:00.000Z',
              to: '2027-04-01T00:00:00.000Z',
            }}
            historyResource="stigg"
          />,
        );

        close();

        // The other parameters of the address stay.
        await waitFor(() => expect(route.at()).toBe(`${TAB}?other=1`));
        expect(route.navigations).toEqual([
          { action: 'REPLACE', to: `${TAB}?other=1` },
        ]);
        expect(route.entries()).toEqual([`${TAB}?other=1`]);
        expect(route.history.canGoBack()).toBe(false);
      });

      it('takes the place of its own entry with the page it stands over, without the history, when its address was opened directly over another page of the tab', async () => {
        const route = await openAt(
          [`${TAB}/exceptions/new?history=api-calls`],
          PAGES_WITH_EXCEPTION,
        );
        render(<InstanceDetailEntitlementsTab historyParam="api-calls" />);

        close();

        // The page beneath has the path of the drawer, which is not the tab's.
        await waitFor(() => expect(route.at()).toBe(`${TAB}/exceptions/new`));
        expect(route.navigations).toEqual([
          { action: 'REPLACE', to: `${TAB}/exceptions/new` },
        ]);
        expect(route.entries()).toEqual([`${TAB}/exceptions/new`]);
        expect(route.history.canGoBack()).toBe(false);
      });

      it('goes back when the counter is a slug that reads as a number, which the router writes between quotes', async () => {
        useInstanceDetailMock.mockReturnValue({
          ...useInstanceDetailMock(),
          entitlementsRows: [
            {
              enabled: true,
              entitlementGroups: [],
              entitlementId: 'ent-year',
              entitlementName: 'Year',
              entitlementSlug: '2024',
              entitlementType: 'NUMBER',
              threshold: 100,
              value: 10,
            },
          ],
        });
        const route = await openAt([BILLING, `${TAB}?history=%222024%22`]);
        render(<InstanceDetailEntitlementsTab historyParam="2024" />);

        close();

        expect(route.at()).toBe(BILLING);
        expect(route.navigations).toEqual([{ action: 'BACK', to: BILLING }]);
      });

      it('goes back when it stands over another page of the tab, which is the page the person is on', async () => {
        const route = await openAt([
          OVERVIEW,
          `${TAB}/exceptions/new?history=api-calls`,
        ]);
        render(<InstanceDetailEntitlementsTab historyParam="api-calls" />);

        close();

        expect(route.at()).toBe(OVERVIEW);
        expect(route.navigations).toEqual([{ action: 'BACK', to: OVERVIEW }]);
      });

      it('does nothing when it is closed while the page the person went back to is still loading', async () => {
        let release!: () => void;
        const loading = new Promise<void>((resolve) => {
          release = resolve;
        });
        const entries = [OVERVIEW, BILLING, `${TAB}?history=api-calls`];
        // The tab is mounted in the router of the helper, which holds the page it goes back to.
        held.route = undefined;
        const route = await renderWithRouteHistory(
          <QueryClientProvider client={new QueryClient()}>
            <InstanceDetailEntitlementsTab historyParam="api-calls" />
          </QueryClientProvider>,
          {
            entries,
            routes: [
              {
                loader: () => loading,
                path: '/customers/instances/$instanceSlug/billing',
              },
              '/customers/instances/$instanceSlug/entitlements',
            ],
          },
        );
        await waitFor(() => expect(drawer).toHaveBeenCalled());
        const draws = drawer.mock.calls.length;
        // The back button, before the answer of a close: the router is pending on the page it leads
        // to, the history is already there, and the tab re-renders with that location.
        act(() => route.history.back());
        await waitFor(() => expect(route.router.state.status).toBe('pending'));
        await act(async () => {});
        expect(drawer.mock.calls.length).toBeGreaterThan(draws);
        route.navigations.length = 0;

        // The close is called through the props of the latest render.
        act(() => close());

        expect(route.at()).toBe(BILLING);
        expect(route.navigations).toEqual([]);

        release();
        await waitFor(() => expect(route.router.state.status).toBe('idle'));
        expect(route.at()).toBe(BILLING);
        expect(route.navigations).toEqual([]);
        expect(route.entries()).toEqual(entries);
      });

      it('does nothing when the person went back to another page before the close was called', async () => {
        const route = await openAt([BILLING, `${TAB}?history=api-calls`]);
        render(<InstanceDetailEntitlementsTab historyParam="api-calls" />);
        const onClose = (drawer.mock.lastCall?.[0] as { onClose: () => void })
          .onClose;

        // The back button, before the close: the history is on the page it leads to.
        route.history.back();
        route.navigations.length = 0;
        onClose();

        expect(route.at()).toBe(BILLING);
        expect(route.navigations).toEqual([]);
      });
    });

    it('hands the drawer the resource the URL narrows the history to, and takes it off the URL without a new history entry', async () => {
      const route = await openAt([
        TAB,
        `${TAB}?other=1&history=api-calls&resource=stigg`,
      ]);
      render(
        <InstanceDetailEntitlementsTab
          historyParam="api-calls"
          historyResource="stigg"
        />,
      );

      const props = drawer.mock.lastCall?.[0] as {
        onClearResource: () => void;
        resource: unknown;
      };
      expect(props.resource).toBe('stigg');
      props.onClearResource();

      // The other parameters of the address stay.
      const address = `${TAB}?other=1&history=api-calls`;
      await waitFor(() => expect(route.at()).toBe(address));
      expect(route.navigations).toEqual([{ action: 'REPLACE', to: address }]);
      expect(route.entries()).toEqual([TAB, address]);
    });

    it.each(EXCEPTION_DIALOGS)(
      'takes the resource off in the place of its entry, and stays on the page of the dialog that %s an exception when the drawer stands over it',
      async (_, page) => {
        const route = await openAt(
          [`${page}?history=api-calls&resource=stigg`],
          PAGES_WITH_EXCEPTION,
        );
        render(
          <InstanceDetailEntitlementsTab
            historyParam="api-calls"
            historyResource="stigg"
          />,
        );

        (
          drawer.mock.lastCall?.[0] as { onClearResource: () => void }
        ).onClearResource();

        const address = `${page}?history=api-calls`;
        await expect.poll(() => route.at()).toBe(address);
        expect(route.navigations).toEqual([{ action: 'REPLACE', to: address }]);
        expect(route.entries()).toEqual([address]);
      },
    );

    // The drawer is still drawn while the page the back button led to loads, and takes what a
    // person who has not seen the page change does in it.
    describe('while the page the person went back to is still loading', () => {
      type Writes = {
        onClearResource: () => void;
        onRangeChange: (range: { from?: string; to?: string }) => void;
      };

      it.each<[string, string, (props: Writes) => void]>([
        [
          'no period when one is chosen',
          BILLING,
          ({ onRangeChange }) =>
            onRangeChange({ from: '2027-03-01T00:00:00.000Z' }),
        ],
        // The page has a resource of its own: without one there is nothing to take off.
        [
          'nothing when the resource is taken off',
          `${BILLING}?resource=kept`,
          ({ onClearResource }) => onClearResource(),
        ],
      ])('writes %s', async (_, pageBeneath, write) => {
        let release!: () => void;
        const loading = new Promise<void>((resolve) => {
          release = resolve;
        });
        const entries = [
          OVERVIEW,
          pageBeneath,
          `${TAB}?history=api-calls&resource=stigg`,
        ];
        // The tab is mounted in the router of the helper, which holds the page it goes back to.
        held.route = undefined;
        const route = await renderWithRouteHistory(
          <QueryClientProvider client={new QueryClient()}>
            <InstanceDetailEntitlementsTab
              historyParam="api-calls"
              historyResource="stigg"
            />
          </QueryClientProvider>,
          {
            entries,
            routes: [
              {
                loader: () => loading,
                path: '/customers/instances/$instanceSlug/billing',
              },
              '/customers/instances/$instanceSlug/entitlements',
            ],
          },
        );
        await waitFor(() => expect(drawer).toHaveBeenCalled());
        const draws = drawer.mock.calls.length;
        act(() => route.history.back());
        await waitFor(() => expect(route.router.state.status).toBe('pending'));
        await act(async () => {});
        expect(drawer.mock.calls.length).toBeGreaterThan(draws);
        route.navigations.length = 0;

        // Written through the props of the latest render.
        await act(async () => write(drawer.mock.lastCall?.[0] as Writes));

        expect(route.navigations).toEqual([]);
        expect(route.at()).toBe(pageBeneath);

        release();
        await waitFor(() => expect(route.router.state.status).toBe('idle'));
        expect(route.navigations).toEqual([]);
        expect(route.entries()).toEqual(entries);
      });
    });

    it('opens nothing when there is no link to follow', () => {
      render(<InstanceDetailEntitlementsTab />);

      expect(screen.queryByTestId('usage-history')).toBeNull();
      expect(navigateTo).not.toHaveBeenCalled();
    });

    it.each(['sso', ''])(
      'drops the link %j, which names no counter of this instance, and opens the page as it is',
      (historyParam) => {
        useInstanceDetailMock.mockReturnValue({
          instance: {
            id: 'ins-1',
            name: 'Globex Production',
            slug: 'globex-production',
          },
          entitlementsRows: [
            {
              enabled: true,
              entitlementGroups: [],
              entitlementId: 'ent-sso',
              entitlementName: 'SSO',
              entitlementSlug: 'sso',
              entitlementType: 'BOOLEAN',
              threshold: null,
              value: 1,
            },
          ],
          entitlementsMetrics: {
            enabled: 1,
            nearThreshold: 0,
            numberEntitlements: [],
            total: 1,
          },
        });
        render(<InstanceDetailEntitlementsTab historyParam={historyParam} />);

        expect(screen.queryByTestId('usage-history')).toBeNull();
        expect(navigateTo).toHaveBeenCalledTimes(1);
        const { replace, search, to } = navigateTo.mock.calls[0][0] as {
          replace: boolean;
          search: (previous: Record<string, unknown>) => unknown;
          to: string;
        };
        expect(replace).toBe(true);
        // The page the drawer would stand over, whichever page of the tab that is.
        expect(to).toBe('.');
        expect(search({ history: historyParam, other: 1 })).toEqual({
          from: undefined,
          history: undefined,
          other: 1,
          resource: undefined,
          to: undefined,
        });
      },
    );

    it.each(EXCEPTION_DIALOGS)(
      'drops a link that names a flag in the place of its entry, and stays on the page of the dialog that %s an exception when the link is written over it',
      async (_, page) => {
        useInstanceDetailMock.mockReturnValue({
          ...useInstanceDetailMock(),
          entitlementsRows: [
            {
              enabled: true,
              entitlementGroups: [],
              entitlementId: 'ent-sso',
              entitlementName: 'SSO',
              entitlementSlug: 'sso',
              entitlementType: 'BOOLEAN',
              threshold: null,
              value: 1,
            },
          ],
        });
        const route = await openAt(
          [`${page}?history=sso&other=1`],
          PAGES_WITH_EXCEPTION,
        );
        render(<InstanceDetailEntitlementsTab historyParam="sso" />);

        play(route);

        const address = `${page}?other=1`;
        await expect.poll(() => route.at()).toBe(address);
        expect(route.navigations).toEqual([{ action: 'REPLACE', to: address }]);
        expect(route.entries()).toEqual([address]);
      },
    );
  });

  // The entitlement that counts per resource is the one that has a `resources` block: its figure
  // is its highest counter, and the drawer lists the counters it is the highest of.
  describe('the resources the URL lists', () => {
    const perResource = {
      enabled: true,
      entitlementGroups: [],
      entitlementId: 'ent-sources',
      entitlementName: 'Sources per competitor',
      entitlementSlug: 'sources-per-competitor',
      entitlementType: 'NUMBER',
      limitCapExceededOveragePercent: 0,
      resources: { atLimit: 2, count: 6 },
      threshold: 4,
      value: 4,
    };

    beforeEach(() => {
      const state = useInstanceDetailMock();
      useInstanceDetailMock.mockReturnValue({
        ...state,
        entitlementsRows: [...state.entitlementsRows, perResource],
      });
    });

    it('opens the drawer on the entitlement a link names, with the limit every resource is measured against', () => {
      render(
        <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />,
      );

      expect(screen.getByTestId('entitlement-resources')).toBeInTheDocument();
      expect(resourcesDrawer).toHaveBeenCalledWith(
        expect.objectContaining({
          canViewHistory: true,
          entitlementName: 'Sources per competitor',
          entitlementSlug: 'sources-per-competitor',
          instanceName: 'Globex Production',
          instanceSlug: 'globex-production',
          limit: expect.objectContaining({
            limitCapExceededOveragePercent: 0,
            threshold: 4,
          }),
        }),
      );
      expect(navigateTo).not.toHaveBeenCalled();
    });

    describe('when the drawer is closed', () => {
      const ADDRESS = `${TAB}?resources=sources-per-competitor`;
      const close = () =>
        (
          resourcesDrawer.mock.lastCall?.[0] as { onClose: () => void }
        ).onClose();

      it('goes back to where it was opened from', async () => {
        const route = await openAt([TAB, ADDRESS]);
        render(
          <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />,
        );

        close();

        expect(route.at()).toBe(TAB);
        expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
        // The drawer's entry is still above, as after a back.
        expect(route.entries()).toEqual([TAB, ADDRESS]);
      });

      it('takes the place of its own entry with the tab, without the entitlement, when its address was opened directly', async () => {
        const route = await openAt([`${TAB}?other=1&resources=sources-per-competitor`]);
        render(
          <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />,
        );

        close();

        // The other parameters of the address stay.
        await waitFor(() => expect(route.at()).toBe(`${TAB}?other=1`));
        expect(route.navigations).toEqual([
          { action: 'REPLACE', to: `${TAB}?other=1` },
        ]);
        expect(route.entries()).toEqual([`${TAB}?other=1`]);
        expect(route.history.canGoBack()).toBe(false);
      });

      it('takes the place of its own entry with the page it stands over, without the entitlement, when its address was opened directly over another page of the tab', async () => {
        const route = await openAt(
          [`${TAB}/exceptions/new?resources=sources-per-competitor`],
          PAGES_WITH_EXCEPTION,
        );
        render(
          <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />,
        );

        close();

        // The page beneath has the path of the drawer, which is not the tab's.
        await waitFor(() => expect(route.at()).toBe(`${TAB}/exceptions/new`));
        expect(route.navigations).toEqual([
          { action: 'REPLACE', to: `${TAB}/exceptions/new` },
        ]);
        expect(route.entries()).toEqual([`${TAB}/exceptions/new`]);
        expect(route.history.canGoBack()).toBe(false);
      });

      it('goes back when it stands over another page of the tab, which is the page the person is on', async () => {
        const route = await openAt([
          OVERVIEW,
          `${TAB}/exceptions/new?resources=sources-per-competitor`,
        ]);
        render(
          <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />,
        );

        close();

        expect(route.at()).toBe(OVERVIEW);
        expect(route.navigations).toEqual([{ action: 'BACK', to: OVERVIEW }]);
      });

      it('does nothing when it is closed while the page the person went back to is still loading', async () => {
        let release!: () => void;
        const loading = new Promise<void>((resolve) => {
          release = resolve;
        });
        const entries = [OVERVIEW, BILLING, ADDRESS];
        // The tab is mounted in the router of the helper, which holds the page it goes back to.
        held.route = undefined;
        const route = await renderWithRouteHistory(
          <QueryClientProvider client={new QueryClient()}>
            <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />
          </QueryClientProvider>,
          {
            entries,
            routes: [
              {
                loader: () => loading,
                path: '/customers/instances/$instanceSlug/billing',
              },
              '/customers/instances/$instanceSlug/entitlements',
            ],
          },
        );
        await waitFor(() => expect(resourcesDrawer).toHaveBeenCalled());
        const draws = resourcesDrawer.mock.calls.length;
        // The back button, before the answer of a close: the router is pending on the page it leads
        // to, the history is already there, and the tab re-renders with that location.
        act(() => route.history.back());
        await waitFor(() => expect(route.router.state.status).toBe('pending'));
        await act(async () => {});
        expect(resourcesDrawer.mock.calls.length).toBeGreaterThan(draws);
        route.navigations.length = 0;

        // The close is called through the props of the latest render.
        act(() => close());

        expect(route.at()).toBe(BILLING);
        expect(route.navigations).toEqual([]);

        release();
        await waitFor(() => expect(route.router.state.status).toBe('idle'));
        expect(route.at()).toBe(BILLING);
        expect(route.navigations).toEqual([]);
        expect(route.entries()).toEqual(entries);
      });

      it('does nothing when the person went back to another page before the close was called', async () => {
        const route = await openAt([BILLING, ADDRESS]);
        render(
          <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />,
        );
        const onClose = (
          resourcesDrawer.mock.lastCall?.[0] as { onClose: () => void }
        ).onClose;

        // The back button, before the close: the history is on the page it leads to.
        route.history.back();
        route.navigations.length = 0;
        onClose();

        expect(route.at()).toBe(BILLING);
        expect(route.navigations).toEqual([]);
      });

      it('does nothing when the person went back to the tab, which has the path of the drawer, before the close was called', async () => {
        const route = await openAt([OVERVIEW, TAB, ADDRESS]);
        render(
          <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />,
        );
        const onClose = (
          resourcesDrawer.mock.lastCall?.[0] as { onClose: () => void }
        ).onClose;

        // The back button, before the close: the history is on the tab, whose path is the drawer's.
        route.history.back();
        route.navigations.length = 0;
        onClose();

        expect(route.at()).toBe(TAB);
        expect(route.navigations).toEqual([]);
      });
    });

    it.each(['api-calls', 'no-such-counter', ''])(
      'drops the link %j, which names no entitlement that counts per resource here, and opens the page as it is',
      (resourcesParam) => {
        render(<InstanceDetailEntitlementsTab resourcesParam={resourcesParam} />);

        expect(screen.queryByTestId('entitlement-resources')).toBeNull();
        expect(navigateTo).toHaveBeenCalledTimes(1);
        const { replace, search, to } = navigateTo.mock.calls[0][0] as {
          replace: boolean;
          search: (previous: Record<string, unknown>) => unknown;
          to: string;
        };
        expect(replace).toBe(true);
        // The page the drawer would stand over, whichever page of the tab that is.
        expect(to).toBe('.');
        expect(search({ other: 1, resources: resourcesParam })).toEqual({
          other: 1,
          resources: undefined,
        });
      },
    );

    it.each(EXCEPTION_DIALOGS)(
      'drops a link that names no entitlement that counts per resource in the place of its entry, and stays on the page of the dialog that %s an exception when the link is written over it',
      async (_, page) => {
        const route = await openAt(
          [`${page}?other=1&resources=api-calls`],
          PAGES_WITH_EXCEPTION,
        );
        render(<InstanceDetailEntitlementsTab resourcesParam="api-calls" />);

        play(route);

        const address = `${page}?other=1`;
        await expect.poll(() => route.at()).toBe(address);
        expect(route.navigations).toEqual([{ action: 'REPLACE', to: address }]);
        expect(route.entries()).toEqual([address]);
      },
    );

    it('opens nothing for a session that may not list the resources, and takes the link away', () => {
      historyPermission.allowed = false;
      render(
        <InstanceDetailEntitlementsTab resourcesParam="sources-per-competitor" />,
      );

      expect(screen.queryByTestId('entitlement-resources')).toBeNull();
      expect(navigateTo).toHaveBeenCalledTimes(1);
    });

    it('opens nothing when there is no link to follow', () => {
      render(<InstanceDetailEntitlementsTab />);

      expect(screen.queryByTestId('entitlement-resources')).toBeNull();
      expect(navigateTo).not.toHaveBeenCalled();
    });
  });
});

it('keeps an invoice-linked hidden/deleted journal usable without exposing an operational row', async () => {
  const read = vi.fn(({ request }: { request: Request }) => {
    const url = new URL(request.url);
    expect(url.pathname).toBe('/api/instances/instance/entitlements/deleted-ai-pool/usage/reports');
    expect(url.searchParams.get('limit')).toBe('1');
    expect(url.searchParams.get('from')).toBeNull();
    expect(url.searchParams.get('to')).toBeNull();
    return HttpResponse.json({ items: [{ reportSeq: 1, delta: '800' }] });
  });
  server.use(handleListUsageReports(read));
  useInstanceDetailMock.mockReturnValue({ instance: { id: 'ins', slug: 'instance', name: 'Instance' }, entitlementsRows: [], canonicalEntitlementsRows: [], entitlementsMetrics: { total: 0, enabled: 0, nearThreshold: 0, numberEntitlements: [] } });
  render(<InstanceDetailEntitlementsTab historyParam="deleted-ai-pool" historyRange={{ from: '2026-10-01T00:00:00Z', to: '2026-10-27T00:00:00Z' }} />);
  await waitFor(() => expect(drawer).toHaveBeenCalledWith(expect.objectContaining({ entitlementSlug: 'deleted-ai-pool', entitlementName: 'deleted-ai-pool', range: { from: '2026-10-01T00:00:00Z', to: '2026-10-27T00:00:00Z' } })));
  expect(read).toHaveBeenCalledOnce();
  expect(screen.queryByText('deleted-ai-pool')).toBeNull();
  expect(navigateTo).not.toHaveBeenCalled();
});

it('opens a valid hidden journal even when the selected period and default probe have no reports', async () => {
  missingTarget();
  const read = vi.fn(({ request }: { request: Request }) => {
    const url = new URL(request.url);
    expect(url.searchParams.get('limit')).toBe('1');
    expect(url.searchParams.has('from')).toBe(false);
    expect(url.searchParams.has('to')).toBe(false);
    // ListUsageReports resolves the pair before its range. 200 is a valid pair;
    // the missing slug case below returns the actual API's typed 404 instead.
    return HttpResponse.json({ items: [] });
  });
  server.use(handleListUsageReports(read));
  const range = { from: '2025-01-01T00:00:00Z', to: '2025-02-01T00:00:00Z' };
  render(<InstanceDetailEntitlementsTab historyParam="deleted-ai-pool" historyRange={range} />);
  await waitFor(() => expect(drawer).toHaveBeenCalledWith(expect.objectContaining({ entitlementSlug: 'deleted-ai-pool', range })));
  expect(navigateTo).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledOnce();
});

function missingTarget() {
  useInstanceDetailMock.mockReturnValue({
    instance: { id: 'ins', slug: 'instance', name: 'Instance' },
    entitlementsRows: [], canonicalEntitlementsRows: [],
    entitlementsMetrics: { total: 0, enabled: 0, nearThreshold: 0, numberEntitlements: [] },
  });
}

it('keeps the ordinary page and its URL while an unknown journal is being checked, then drops a missing link', async () => {
  missingTarget();
  let release!: () => void;
  const pending = new Promise<void>((resolve) => { release = resolve; });
  const read = vi.fn(async () => { await pending; return HttpResponse.json({ code: 'ListUsageReports.EntitlementNotFound' }, { status: 404 }); });
  server.use(handleListUsageReports(read));
  render(<InstanceDetailEntitlementsTab historyParam="no-such-counter" />);
  await waitFor(() => expect(read).toHaveBeenCalledOnce());
  expect(drawer).not.toHaveBeenCalled();
  expect(navigateTo).not.toHaveBeenCalled();
  expect(screen.getByText('All entitlements')).toBeInTheDocument();
  release();
  await waitFor(() => expect(navigateTo).toHaveBeenCalled());
  expect(drawer).not.toHaveBeenCalled();
  const { replace, search } = navigateTo.mock.calls[0][0];
  expect(replace).toBe(true);
  expect(search({ history: 'no-such-counter', other: 1 })).toEqual({ history: undefined, other: 1 });
});

it('does not open an unknown journal after a failed financial read', async () => {
  missingTarget();
  const read = vi.fn(() => HttpResponse.json({ code: 'FORBIDDEN' }, { status: 403 }));
  server.use(handleListUsageReports(read));
  render(<InstanceDetailEntitlementsTab historyParam="deleted-ai-pool" />);
  await waitFor(() => expect(navigateTo).toHaveBeenCalled());
  expect(drawer).not.toHaveBeenCalled();
  expect(read).toHaveBeenCalledOnce();
});

it('does not probe or open a missing journal without the existing financial read permission', () => {
  missingTarget();
  historyPermission.allowed = false;
  const read = vi.fn(() => HttpResponse.json({ items: [{ reportSeq: 1 }] }));
  server.use(handleListUsageReports(read));
  render(<InstanceDetailEntitlementsTab historyParam="deleted-ai-pool" />);
  expect(navigateTo).toHaveBeenCalled();
  expect(drawer).not.toHaveBeenCalled();
  expect(read).not.toHaveBeenCalled();
});

it('keeps a hidden canonical AI journal link without an extra missing-target probe', () => {
  missingTarget();
  const state = useInstanceDetailMock();
  useInstanceDetailMock.mockReturnValue({ ...state, canonicalEntitlementsRows: [{
    enabled: true, entitlementId: 'credits', entitlementSlug: 'credits', entitlementName: 'AI credits',
    entitlementType: 'NUMBER', catalogueEntitlementType: 'NUMBER_AI_CREDIT',
    currentPeriodStart: '2026-10-01T00:00:00Z', currentPeriodEnd: '2026-11-01T00:00:00Z',
    entitlementGroups: [], threshold: 1000, value: 800,
  }] });
  const read = vi.fn(() => HttpResponse.json({ items: [] }));
  server.use(handleListUsageReports(read));
  render(<InstanceDetailEntitlementsTab historyParam="credits" />);
  expect(drawer).toHaveBeenCalledWith(expect.objectContaining({ entitlementSlug: 'credits', entitlementName: 'AI credits' }));
  expect(read).not.toHaveBeenCalled();
  expect(screen.queryByText('AI credits')).not.toBeInTheDocument();
});

it('keeps a proven deleted journal open across empty periods without treating another slug as proven', async () => {
  missingTarget();
  const read = vi.fn(({ params }: { params: { entitlementSlug: string } }) =>
    params.entitlementSlug === 'deleted-ai-pool'
      ? HttpResponse.json({ items: [{ reportSeq: 1 }] })
      : HttpResponse.json({ code: 'ListUsageReports.EntitlementNotFound' }, { status: 404 }),
  );
  server.use(handleListUsageReports(read));
  const { rerender } = render(<InstanceDetailEntitlementsTab historyParam="deleted-ai-pool" />);
  await waitFor(() => expect(drawer).toHaveBeenCalled());
  drawer.mockClear();
  rerender(<InstanceDetailEntitlementsTab historyParam="deleted-ai-pool" historyRange={{ from: '2027-01-01T00:00:00Z' }} />);
  expect(drawer).toHaveBeenCalledWith(expect.objectContaining({
    entitlementSlug: 'deleted-ai-pool', range: { from: '2027-01-01T00:00:00Z' },
  }));
  expect(read).toHaveBeenCalledOnce();
  expect(navigateTo).not.toHaveBeenCalled();
  drawer.mockClear();
  rerender(<InstanceDetailEntitlementsTab historyParam="no-such-counter" />);
  await waitFor(() => expect(navigateTo).toHaveBeenCalled());
  expect(read).toHaveBeenCalledTimes(2);
  expect(drawer).not.toHaveBeenCalled();
});
