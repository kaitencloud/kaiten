import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as linkFeature } from '../$entitlementSlug/link-feature';

// The dialog that links an entitlement to a Feature has an address of its own, over the Overview
// of the entitlement, which the route draws again since the page of an entitlement has tabs. It is
// left by going back to where it was opened from, so a dialog opened by its address alone takes
// the place of its own entry with the page of the entitlement. A combined entitlement is never
// linked, so its address is the page's. The tab, the dialog and the read of the entitlement are
// stood in for, so that this test is about the route.

type DialogProps = {
  entitlementSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

const mockDialog = vi.fn<(props: DialogProps) => void>();
const mockEntitlement = vi.fn<() => { usageSource?: string }>();

vi.mock('@/features/entitlements', () => ({
  EntitlementDetailOverviewTab: () => <p>overview</p>,
  entitlementQueryOptions: (slug: string) => ({
    queryFn: () => mockEntitlement(),
    queryKey: ['entitlement', slug],
  }),
  LinkToFeatureDialog: (props: DialogProps) => {
    mockDialog(props);

    return (
      <button type="button" onClick={() => props.onOpenChange(false)}>
        close
      </button>
    );
  },
}));

const PAGE = '/catalog/entitlements/seats';
const PAGE_ROUTE = '/catalog/entitlements/$entitlementSlug';
const ADDRESS = `${PAGE}/link-feature`;

/**
 * The route's own component, which reads its params from the route as the router gives them and
 * the entitlement from the cache, as the layout route leaves it.
 */
function routeComponent(usageSource = 'CALCULATED_USAGE') {
  vi.spyOn(linkFeature, 'useParams').mockReturnValue({
    entitlementSlug: 'seats',
  } as never);
  const client = new QueryClient();
  client.setQueryData(['entitlement', 'seats'], {
    type: 'NUMBER',
    usageSource,
  });
  const Component = linkFeature.options.component as ComponentType;

  return (
    <QueryClientProvider client={client}>
      <Component />
    </QueryClientProvider>
  );
}

const close = async () =>
  userEvent
    .setup()
    .click(await screen.findByRole('button', { name: 'close' }));

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  mockDialog.mockClear();
  vi.restoreAllMocks();
});

describe('the route of the dialog that links an entitlement to a Feature', () => {
  it('draws the Overview of the entitlement with the dialog of that entitlement, open', async () => {
    await renderWithRouteHistory(routeComponent(), {
      entries: [ADDRESS],
      routes: [PAGE_ROUTE],
    });

    expect(await screen.findByText('overview')).toBeVisible();
    expect(mockDialog.mock.lastCall?.[0]).toMatchObject({
      entitlementSlug: 'seats',
      open: true,
    });
  });

  it('goes back to the page it was opened from', async () => {
    const route = await renderWithRouteHistory(routeComponent(), {
      entries: [PAGE, ADDRESS],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(PAGE);
    expect(route.navigations).toEqual([{ action: 'BACK', to: PAGE }]);
  });

  it('takes the place of its own entry with the page when its address was opened directly, and keeps its search', async () => {
    const route = await renderWithRouteHistory(routeComponent(), {
      entries: [`${ADDRESS}?licenseSlug=pro`],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(`${PAGE}?licenseSlug=pro`);
    expect(route.entries()).toEqual([`${PAGE}?licenseSlug=pro`]);
  });

  it('replaces the address of a combined entitlement with its page, with no dialog', async () => {
    const route = await renderWithRouteHistory(
      routeComponent('COMBINED_USAGE'),
      { entries: [ADDRESS], routes: [PAGE_ROUTE] },
    );

    await waitFor(() => expect(route.at()).toBe(PAGE));
    expect(route.entries()).toEqual([PAGE]);
    expect(mockDialog).not.toHaveBeenCalled();
  });
});
