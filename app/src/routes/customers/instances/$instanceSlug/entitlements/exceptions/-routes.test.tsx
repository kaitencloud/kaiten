import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as revoke } from './$exceptionId/revoke';
import { Route as create } from './new';

// The two dialogs of the entitlement exceptions stand over the Entitlements tab at an address of
// their own. They are stood in for by one button, so that this test is about the route and not
// about what the dialogs hold.
type DialogProps = { exceptionId?: string; onClose: () => void };

const mockDialog = vi.fn<(props: DialogProps) => void>();

function StandInDialog(props: DialogProps) {
  mockDialog(props);

  return (
    <button type="button" onClick={props.onClose}>
      close
    </button>
  );
}

vi.mock('@/features/instances', () => ({
  CreateExceptionDialog: (props: DialogProps) => <StandInDialog {...props} />,
  EndExceptionDialog: (props: DialogProps) => <StandInDialog {...props} />,
  requireExceptionAccess: vi.fn(),
}));

const INSTANCE = '/customers/instances/acme-production';
const TAB = `${INSTANCE}/entitlements`;

const CASES = [
  {
    address: `${TAB}/exceptions/new`,
    name: 'creates an exception',
    params: { instanceSlug: 'acme-production' },
    route: create,
  },
  {
    address: `${TAB}/exceptions/exception-1/revoke`,
    name: 'ends an exception',
    params: { exceptionId: 'exception-1', instanceSlug: 'acme-production' },
    route: revoke,
  },
] as const;

// The pages the dialogs lead to or are opened from, so that the router resolves them.
const PAGES = [
  '/customers/instances/$instanceSlug',
  '/customers/instances/$instanceSlug/entitlements',
];

/** The route's own component, which reads its params from the route as the router gives them. */
function routeComponent({ params, route }: (typeof CASES)[number]) {
  vi.spyOn(route, 'useParams').mockReturnValue(params as never);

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

describe.each(CASES)('the route of the dialog that $name', (testCase) => {
  const { address } = testCase;

  it('goes back to where it was opened from when the dialog is closed', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(testCase);
    const page = await renderWithRouteHistory(<Component />, {
      entries: [INSTANCE, address],
      routes: PAGES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(page.at()).toBe(INSTANCE);
    expect(page.navigations).toEqual([{ action: 'BACK', to: INSTANCE }]);
    expect(page.entries()).toEqual([INSTANCE, address]);
  });

  it('takes the place of its own entry with the Entitlements tab when its address was opened directly', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(testCase);
    const page = await renderWithRouteHistory(<Component />, {
      entries: [address],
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
    const Component = routeComponent(testCase);
    const page = await renderWithRouteHistory(<Component />, {
      entries: [INSTANCE, address],
      routes: [
        { loader: () => loading, path: '/customers/instances/$instanceSlug' },
        '/customers/instances/$instanceSlug/entitlements',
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
    expect(page.entries()).toEqual([INSTANCE, address]);
  });
});

describe('the route of the dialog that ends an exception', () => {
  it('is not the address of the dialog that creates one', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(CASES[1]);
    // The page is at the address of the other dialog: the route of this one is not at its own.
    const page = await renderWithRouteHistory(<Component />, {
      entries: [INSTANCE, `${TAB}/exceptions/new`],
      routes: PAGES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(page.at()).toBe(`${TAB}/exceptions/new`);
    expect(page.navigations).toEqual([]);
  });
});
