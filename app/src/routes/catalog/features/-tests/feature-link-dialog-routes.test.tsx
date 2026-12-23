import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as linkEntitlement } from '../$featureSlug/link-entitlement';
import { Route as linkFlag } from '../$featureSlug/link-flag';
import { Route as linkRelease } from '../$featureSlug/link-release';

// The three dialogs that link a Feature, each with an address of its own over the page of the
// Feature. Each is left by going back to where it was opened from, so a dialog opened by its
// address alone takes the place of its own entry with that page. The search of the address is the
// page's and goes with it. The dialogs are stood in for by one button, so that this test is about
// the route and not about what the dialogs hold.

type DialogProps = {
  featureSlug: string;
  onOpenChange: (open: boolean) => void;
  open: boolean;
};

const mockDialog = vi.fn<(props: DialogProps) => void>();

function StandInDialog(props: DialogProps) {
  mockDialog(props);

  return (
    <button type="button" onClick={() => props.onOpenChange(false)}>
      close
    </button>
  );
}

vi.mock('@/features/feature-catalog', () => ({
  LinkFeatureEntitlementDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
  LinkFeatureFlagDialog: (props: DialogProps) => <StandInDialog {...props} />,
  LinkFeatureReleaseDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
}));

const PAGE = '/catalog/features/dark-mode';
const PAGE_ROUTE = '/catalog/features/$featureSlug';
const LIST = '/catalog/features';

const CASES = [
  { address: `${PAGE}/link-flag`, name: 'links a flag', route: linkFlag },
  {
    address: `${PAGE}/link-entitlement`,
    name: 'links an entitlement',
    route: linkEntitlement,
  },
  {
    address: `${PAGE}/link-release`,
    name: 'links a Release',
    route: linkRelease,
  },
] as const;

/** The route's own component, which reads its params from the route as the router gives them. */
function routeComponent({ route }: (typeof CASES)[number]) {
  vi.spyOn(route, 'useParams').mockReturnValue({
    featureSlug: 'dark-mode',
  } as never);

  return route.options.component as ComponentType;
}

/** The props of the last time the dialog was drawn. */
const latestProps = () => {
  const props = mockDialog.mock.lastCall?.[0];
  if (!props) {
    throw new Error('the dialog was not drawn');
  }

  return props;
};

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

describe.each(CASES)('the route of the dialog that $name', (testCase) => {
  const { address } = testCase;

  it('draws the dialog of its Feature, open', async () => {
    const Component = routeComponent(testCase);
    await renderWithRouteHistory(<Component />, {
      entries: [address],
      routes: [PAGE_ROUTE],
    });

    await screen.findByRole('button', { name: 'close' });

    expect(latestProps()).toMatchObject({
      featureSlug: 'dark-mode',
      open: true,
    });
  });

  it('goes back to the page it was opened from', async () => {
    const Component = routeComponent(testCase);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [PAGE, address],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(PAGE);
    expect(route.navigations).toEqual([{ action: 'BACK', to: PAGE }]);
  });

  it('takes the place of its own entry with the page of the Feature when its address was opened directly', async () => {
    const Component = routeComponent(testCase);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [address],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(PAGE);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: PAGE }]);
    expect(route.entries()).toEqual([PAGE]);
  });

  it('keeps the search of the address for the page it leaves for', async () => {
    const Component = routeComponent(testCase);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [`${address}?from=mail`],
      routes: [PAGE_ROUTE],
    });

    await close();

    expect(route.at()).toBe(`${PAGE}?from=mail`);
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${PAGE}?from=mail` },
    ]);
  });

  it('does nothing when the answer of its write comes while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const Component = routeComponent(testCase);
    // An entry below the page the person goes back to: an answer let through would reach it.
    const entries = [LIST, PAGE, address];
    const route = await renderWithRouteHistory(<Component />, {
      entries,
      routes: [LIST, { loader: () => loading, path: PAGE_ROUTE }],
    });
    await screen.findByRole('button', { name: 'close' });

    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    route.navigations.length = 0;
    act(() => latestProps().onOpenChange(false));

    expect(route.at()).toBe(PAGE);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(PAGE);
    expect(route.entries()).toEqual(entries);
  });
});
