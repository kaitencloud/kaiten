import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as attachAddon } from './attach-addon';
import { Route as cancel } from './cancel';
import { Route as planChange } from './plan-change';
import { Route as redeemVoucher } from './redeem-voucher';
import { Route as subscribe } from './subscribe';
import { Route as terms } from './terms';

// The six dialogs that stand over the Billing tab are routes of their own, wired the same way:
// the dialog's `onClose` leaves it. The dialogs are stood in for by one button, so that this
// test is about the route and not about what the dialogs hold.
type DialogProps = { onClose: () => void };

const mockDialog = vi.fn<(props: DialogProps) => void>();

function StandInDialog(props: DialogProps) {
  mockDialog(props);

  return (
    <button type="button" onClick={props.onClose}>
      close
    </button>
  );
}

vi.mock('@/domains/billing', () => ({
  ActionGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  requireBillingCapability: vi.fn(),
}));

vi.mock('@/features/instances', () => ({
  AttachAddonDialog: (props: DialogProps) => <StandInDialog {...props} />,
  CancelSubscriptionDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
  PaymentTermsDialog: (props: DialogProps) => <StandInDialog {...props} />,
  RedeemVoucherDialog: (props: DialogProps) => <StandInDialog {...props} />,
  SchedulePlanChangeDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
  SubscribeInstanceDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
}));

const INSTANCE = '/customers/instances/acme-production';
const TAB = `${INSTANCE}/billing`;

// Each route, with the path its address ends with.
const ROUTES = [
  { name: 'subscribe', route: subscribe, segment: 'subscribe' },
  { name: 'cancel', route: cancel, segment: 'cancel' },
  { name: 'plan-change', route: planChange, segment: 'plan-change' },
  { name: 'terms', route: terms, segment: 'terms' },
  { name: 'attach-addon', route: attachAddon, segment: 'attach-addon' },
  { name: 'redeem-voucher', route: redeemVoucher, segment: 'redeem-voucher' },
] as const;

// The pages the dialogs lead to or are opened from, so that the router resolves them.
const PAGES = [
  '/customers/instances/$instanceSlug',
  '/customers/instances/$instanceSlug/billing',
];

/** The route's own component, which reads its param from the route as the router gives it. */
function routeComponent(route: (typeof ROUTES)[number]['route']) {
  vi.spyOn(route, 'useParams').mockReturnValue({
    instanceSlug: 'acme-production',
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

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  mockDialog.mockClear();
  vi.restoreAllMocks();
});

describe.each(ROUTES)('the route of the $name dialog', ({ route, segment }) => {
  const dialog = `${TAB}/${segment}`;

  it('goes back to where it was opened from when the dialog is closed', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(route);
    const page = await renderWithRouteHistory(<Component />, {
      entries: [INSTANCE, dialog],
      routes: PAGES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(page.at()).toBe(INSTANCE);
    expect(page.navigations).toEqual([{ action: 'BACK', to: INSTANCE }]);
    // The dialog's entry is still above, as after a back.
    expect(page.entries()).toEqual([INSTANCE, dialog]);
  });

  it('takes the place of its own entry with the Billing tab when its address was opened directly', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(route);
    const page = await renderWithRouteHistory(<Component />, {
      entries: [dialog],
      routes: PAGES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(page.at()).toBe(TAB);
    expect(page.navigations).toEqual([{ action: 'REPLACE', to: TAB }]);
    expect(page.entries()).toEqual([TAB]);
    expect(page.history.canGoBack()).toBe(false);
  });

  it('does nothing when it is closed while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const Component = routeComponent(route);
    const page = await renderWithRouteHistory(<Component />, {
      entries: [INSTANCE, dialog],
      routes: [
        { loader: () => loading, path: '/customers/instances/$instanceSlug' },
        '/customers/instances/$instanceSlug/billing',
      ],
    });

    await screen.findByRole('button', { name: 'close' });
    const draws = mockDialog.mock.calls.length;
    // The back button, before the answer of a write: the router is pending on the page it leads
    // to, the history is already there, and the root draws the dialog again with that location.
    act(() => page.history.back());
    await waitFor(() => expect(page.router.state.status).toBe('pending'));
    expect(mockDialog.mock.calls.length).toBeGreaterThan(draws);
    page.navigations.length = 0;

    // The answer is called through the props of the latest render.
    act(() => latestProps().onClose());

    expect(page.at()).toBe(INSTANCE);
    expect(page.navigations).toEqual([]);

    release();
    await waitFor(() => expect(page.router.state.status).toBe('idle'));
    expect(page.at()).toBe(INSTANCE);
    expect(page.navigations).toEqual([]);
    expect(page.entries()).toEqual([INSTANCE, dialog]);
  });
});

describe('the routes of the dialogs over the Billing tab', () => {
  it('leave for the tab of the instance the address names, whichever instance that is', async () => {
    const user = userEvent.setup();
    vi.spyOn(terms, 'useParams').mockReturnValue({
      instanceSlug: 'globex-staging',
    } as never);
    const Component = terms.options.component as ComponentType;
    const page = await renderWithRouteHistory(<Component />, {
      entries: ['/customers/instances/globex-staging/billing/terms'],
      routes: PAGES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(page.at()).toBe('/customers/instances/globex-staging/billing');
  });
});
