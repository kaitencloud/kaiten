import { useRouterState } from '@tanstack/react-router';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { LicensePricesTab } from '../license-prices-tab';

// The prices tab of a license version opens the drawer of a price by `?price=`, and leaves it by
// going back to where it was opened from. What the tab draws around the drawer is stood in for, so
// that this test is about the wiring of the tab and not about what the drawer and the card hold.
type DrawerProps = {
  onClose: () => void;
  onFrozen: (error: unknown) => void;
};

type CardProps = { onCopyDone: () => void };

const mockDrawer = vi.fn<(props: DrawerProps) => void>();

vi.mock('@/domains/billing', () => ({
  useActionAccess: () => ({ allowed: true, isPending: false }),
}));

vi.mock('../../../hooks/use-license-pricing', () => ({
  useLicensePricing: () => ({
    entitlementBySlug: new Map(),
    prices: [
      { id: 'price-1', status: 'ACTIVE' },
      { id: '2024', status: 'ACTIVE' },
    ],
    rules: { canAdd: true, canEdit: true },
  }),
}));

vi.mock('../license-prices-card', () => ({
  LicensePricesCard: ({ onCopyDone }: CardProps) => (
    <button type="button" onClick={onCopyDone}>
      copy done
    </button>
  ),
}));

vi.mock('../price-drawer', () => ({
  PriceDrawer: (props: DrawerProps) => {
    mockDrawer(props);

    return (
      <div role="dialog">
        <button type="button" onClick={props.onClose}>
          close
        </button>
        <button type="button" onClick={() => props.onFrozen(new Error('frozen'))}>
          frozen
        </button>
      </div>
    );
  },
}));

vi.mock('../../new-version-dialog', () => ({
  NewVersionDialog: () => <div role="alertdialog">a new version</div>,
}));
vi.mock('../deprecate-price-dialog', () => ({ DeprecatePriceDialog: () => null }));
vi.mock('../license-invoice-preview-dialog', () => ({
  LicenseInvoicePreviewDialog: () => null,
}));

const OVERVIEW = '/catalog/licenses/pro-v4';
const TAB = `${OVERVIEW}/prices`;
// The route of the tab, as the route tree writes it: the drawer leaves for it.
const TAB_ROUTE = '/catalog/licenses/$licenseSlug/prices';

/**
 * The tab as its route draws it: the price it opens and the copy it finishes are the ones the
 * address holds, as the route's search holds them, which follows the page the router has loaded
 * and not the one it is going to.
 */
function TabAtItsAddress() {
  const { copyFrom, price } = useRouterState({
    select: (state) =>
      (state.resolvedLocation?.search ?? {}) as {
        copyFrom?: string;
        price?: string;
      },
  });

  return (
    <LicensePricesTab copyFrom={copyFrom} licenseSlug="pro-v4" priceParam={price} />
  );
}

type Routes = NonNullable<Parameters<typeof renderWithRouteHistory>[1]['routes']>;

async function renderTab(entries: string[], routes: Routes = [TAB_ROUTE]) {
  return renderWithRouteHistory(<TabAtItsAddress />, { entries, routes });
}

/** The props of the last time the drawer was drawn. */
const latestProps = () => {
  const props = mockDrawer.mock.lastCall?.[0];
  if (!props) {
    throw new Error('the drawer was not drawn');
  }

  return props;
};

const drawerGone = () =>
  waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

afterEach(() => {
  mockDrawer.mockClear();
  vi.restoreAllMocks();
});

describe('leaving the drawer of a price of a license version', () => {
  it('goes back to the tab it was opened from', async () => {
    const entries = [TAB, `${TAB}?price=new`];
    const route = await renderTab(entries);

    await userEvent.click(await screen.findByRole('button', { name: 'close' }));

    await drawerGone();
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
    // The drawer's entry is still above, as after a back.
    expect(route.entries()).toEqual(entries);
  });

  it('goes back to the page it was opened from when that is not the tab', async () => {
    const route = await renderTab([OVERVIEW, `${TAB}?price=new`], [
      OVERVIEW,
      TAB_ROUTE,
    ]);

    await userEvent.click(await screen.findByRole('button', { name: 'close' }));

    await drawerGone();
    expect(route.at()).toBe(OVERVIEW);
    expect(route.navigations).toEqual([{ action: 'BACK', to: OVERVIEW }]);
  });

  it('goes back for the price whose id reads as a number, which the router writes between quotes', async () => {
    const entries = [TAB, `${TAB}?price=%222024%22`];
    const route = await renderTab(entries);
    await screen.findByRole('dialog');

    await userEvent.click(await screen.findByRole('button', { name: 'close' }));

    await drawerGone();
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
  });

  it('takes the place of its own entry with the tab, keeping the copy that stopped, when its address was opened directly', async () => {
    const route = await renderTab([`${TAB}?copyFrom=pro-v3&price=new`]);

    await userEvent.click(await screen.findByRole('button', { name: 'close' }));

    await drawerGone();
    expect(route.at()).toBe(`${TAB}?copyFrom=pro-v3`);
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${TAB}?copyFrom=pro-v3` },
    ]);
    expect(route.entries()).toEqual([`${TAB}?copyFrom=pro-v3`]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('goes back to the tab, and shows the way to the next version over it, when the version cannot be changed', async () => {
    const route = await renderTab([TAB, `${TAB}?price=new`]);

    await userEvent.click(await screen.findByRole('button', { name: 'frozen' }));

    // The dialog of the refusal is the tab's own: it is there once the drawer has been left.
    const frozen = await screen.findByRole('alertdialog');
    await drawerGone();
    // A refusal ends the person's own write: it goes back like a close, so the tab is held once.
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'BACK', to: TAB }]);
    expect(route.entries()).toEqual([TAB, `${TAB}?price=new`]);
    expect(screen.getByRole('alertdialog')).toBe(frozen);
  });

  it('takes the place of its own entry with the tab, and shows the way to the next version over it, when the version cannot be changed and its address was opened directly', async () => {
    const route = await renderTab([`${TAB}?price=new`]);

    await userEvent.click(await screen.findByRole('button', { name: 'frozen' }));

    const frozen = await screen.findByRole('alertdialog');
    await drawerGone();
    expect(route.at()).toBe(TAB);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: TAB }]);
    expect(route.entries()).toEqual([TAB]);
    expect(screen.getByRole('alertdialog')).toBe(frozen);
  });

  it('does nothing when it is left while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const entries = [OVERVIEW, `${TAB}?price=new`];
    const route = await renderTab(entries, [
      { loader: () => loading, path: OVERVIEW },
      TAB_ROUTE,
    ]);
    await screen.findByRole('dialog');

    // The back button, before the drawer is left: the router is pending on the page it leads to, the
    // history is already there, and the tab is drawn with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    route.navigations.length = 0;

    // The drawer is left through the props of the latest render, by the person and by a refusal.
    act(() => latestProps().onClose());
    act(() => latestProps().onFrozen(new Error('frozen')));

    expect(route.at()).toBe(OVERVIEW);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(OVERVIEW);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(entries);
  });

  it('takes the place of its entry with the tab, keeping the other parameters, for a price the version does not have, even when the tab is below it', async () => {
    const entries = [TAB, `${TAB}?price=nope&other=1`];
    const route = await renderTab(entries);

    await waitFor(() => expect(route.at()).toBe(`${TAB}?other=1`));
    // A link that opens nothing is dropped by the console: the person did not leave a drawer.
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${TAB}?other=1` },
    ]);
    expect(route.entries()).toEqual([TAB, `${TAB}?other=1`]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('finishes a copy that stopped on the tab, which stays a navigation of its own', async () => {
    const route = await renderTab([`${TAB}?copyFrom=pro-v3`]);

    await userEvent.click(await screen.findByRole('button', { name: 'copy done' }));

    await waitFor(() => expect(route.at()).toBe(TAB));
    expect(route.navigations).toEqual([{ action: 'PUSH', to: TAB }]);
  });
});
