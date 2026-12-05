import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as editKey } from './publishable-keys/$keyId/edit';
import { Route as newKey } from './publishable-keys/new/index';
import { Route as newServiceAccount } from './service-accounts/new/index';

// The dialogs of the integrations that have an address of their own: the issue and the edit of a
// publishable key, and the creation of a service account. Each is left by going back to where it
// was opened from, and a dialog opened by its address alone takes the place of its own entry with
// the list it is drawn over. The dialogs are stood in for by one button each, so that this test is
// about the route and not about what the dialogs hold.
type DialogProps = {
  onClose?: () => void;
  onOpenChange?: (open: boolean) => void;
};

const mockDialog = vi.fn<(props: DialogProps) => void>();

// What a dialog does to leave: the dialog of a key calls its close, the dialog of a service account
// reports that it is closed. A finished write leaves the same way: a key that was changed
// closes, and a service account closes when its form is submitted.
function StandInDialog(props: DialogProps) {
  mockDialog(props);
  const leave = () => (props.onClose ?? (() => props.onOpenChange?.(false)))();

  return (
    <>
      <button type="button" onClick={leave}>
        close
      </button>
      <button type="button" onClick={leave}>
        save
      </button>
    </>
  );
}

vi.mock('@/features/publishable-keys', () => ({
  PublishableKeyFormDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
  ensurePublishableKey: vi.fn(),
  readPublishableKeysSearch: vi.fn(),
}));

vi.mock('@/features/service-accounts', () => ({
  ServiceAccountCreateDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
  ServiceAccountsPageContent: ({ children }: { children?: ReactNode }) => (
    <div>{children}</div>
  ),
}));

// The generated route tree gives a file route its full path, and this test has no tree: the
// routes that have a path of their own are given the one the tree gives them.
Object.defineProperty(newKey, 'fullPath', {
  value: '/integrations/publishable-keys/new/',
});
Object.defineProperty(newServiceAccount, 'fullPath', {
  value: '/integrations/service-accounts/new/',
});

const KEYS = '/integrations/publishable-keys';
const ACCOUNTS = '/integrations/service-accounts';

// Each route, its address, the page it is drawn over, a page it is opened from, and the routes
// that the router resolves.
const CASES = [
  {
    address: `${KEYS}/new`,
    beneath: KEYS,
    name: 'issues a publishable key',
    openedFrom: { address: KEYS, route: KEYS },
    params: {},
    route: newKey,
    routes: [KEYS],
    typed: `/Integrations/Publishable-Keys/New//`,
  },
  {
    address: `${KEYS}/pk-1/edit`,
    beneath: KEYS,
    name: 'edits a publishable key',
    openedFrom: { address: KEYS, route: KEYS },
    params: { keyId: 'pk-1' },
    route: editKey,
    routes: [KEYS],
    typed: `/Integrations/Publishable-Keys/pk-1/Edit`,
  },
  {
    address: `${ACCOUNTS}/new`,
    beneath: ACCOUNTS,
    name: 'creates a service account',
    openedFrom: { address: ACCOUNTS, route: ACCOUNTS },
    params: {},
    route: newServiceAccount,
    routes: [ACCOUNTS],
    typed: `/Integrations/Service-Accounts/New/`,
  },
] as const;

type Case = (typeof CASES)[number];

/** The route's own component, which reads its params and its context from the route as the router gives them. */
function routeComponent({ params, route }: Case) {
  vi.spyOn(route, 'useParams').mockReturnValue(params as never);
  vi.spyOn(route, 'useRouteContext').mockReturnValue({
    publishableKey: { id: 'pk-1', label: 'Storefront' },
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

/** What the person does to leave: the dialog's own close, through the props of the latest render. */
const leave = () =>
  (latestProps().onClose ?? (() => latestProps().onOpenChange?.(false)))();

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  mockDialog.mockClear();
  vi.restoreAllMocks();
});

describe.each(CASES)('the route of the dialog that $name', (testCase) => {
  const { address, beneath, openedFrom } = testCase;

  it.each(['close', 'save'])(
    'goes back to the page it was opened from, which stands under it, when it is left by %s',
    async (button) => {
      const user = userEvent.setup();
      const Component = routeComponent(testCase);
      const route = await renderWithRouteHistory(<Component />, {
        entries: [openedFrom.address, address],
        routes: [...testCase.routes],
      });

      await user.click(await screen.findByRole('button', { name: button }));

      expect(route.at()).toBe(openedFrom.address);
      expect(route.navigations).toEqual([
        { action: 'BACK', to: openedFrom.address },
      ]);
      // The dialog's entry is still above, as after a back.
      expect(route.entries()).toEqual([openedFrom.address, address]);
    },
  );

  it('takes the place of its own entry with the page it is drawn over when its address was opened directly', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(testCase);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [address],
      routes: [...testCase.routes],
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(beneath);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: beneath }]);
    expect(route.entries()).toEqual([beneath]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('is left when its address was typed in other capitals and with slashes at the end, which the router matches', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(testCase);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [testCase.typed],
      routes: [...testCase.routes],
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(beneath);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: beneath }]);
  });

  it('does nothing when it is left while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const Component = routeComponent(testCase);
    // The page the person goes back to has an entry below it: a close that was let through would
    // go back one entry further.
    const entries = ['/customers', openedFrom.address, address];
    const route = await renderWithRouteHistory(<Component />, {
      entries,
      routes: [
        { loader: () => loading, path: openedFrom.route },
        ...testCase.routes.filter((path) => path !== openedFrom.route),
      ],
    });

    await screen.findByRole('button', { name: 'close' });
    const draws = mockDialog.mock.calls.length;
    // The back button, before the dialog is left: the router is pending on the page it leads to,
    // the history is already there, and the root draws the dialog with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    expect(mockDialog.mock.calls.length).toBeGreaterThan(draws);
    route.navigations.length = 0;

    // The dialog is left through the props of the latest render, by the person and by its write.
    act(leave);
    act(leave);

    expect(route.at()).toBe(openedFrom.address);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(openedFrom.address);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(entries);
  });
});

describe('the routes of the dialogs of the publishable keys', () => {
  it('keep the search of the list when they take the place of their own entry', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(CASES[0]);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [`${KEYS}/new?includeRevoked=true&ref=mail`],
      routes: [KEYS],
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(`${KEYS}?includeRevoked=true&ref=mail`);
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${KEYS}?includeRevoked=true&ref=mail` },
    ]);
  });

  it('keep the search of the list when the dialog that edits a key takes the place of its own entry', async () => {
    const user = userEvent.setup();
    const Component = routeComponent(CASES[1]);
    const route = await renderWithRouteHistory(<Component />, {
      entries: [`${KEYS}/pk-1/edit?includeRevoked=true`],
      routes: [KEYS],
    });

    await user.click(await screen.findByRole('button', { name: 'save' }));

    expect(route.at()).toBe(`${KEYS}?includeRevoked=true`);
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${KEYS}?includeRevoked=true` },
    ]);
  });

  it('read a key whose id reads as a number as the text it is', async () => {
    const user = userEvent.setup();
    vi.spyOn(editKey, 'useParams').mockReturnValue({ keyId: '2024' } as never);
    vi.spyOn(editKey, 'useRouteContext').mockReturnValue({
      publishableKey: { id: '2024', label: 'Storefront' },
    } as never);
    const Component = editKey.options.component as ComponentType;
    const route = await renderWithRouteHistory(<Component />, {
      entries: [KEYS, `${KEYS}/2024/edit`],
      routes: [KEYS],
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(KEYS);
    expect(route.navigations).toEqual([{ action: 'BACK', to: KEYS }]);
  });
});
