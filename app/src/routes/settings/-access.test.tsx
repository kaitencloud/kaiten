import { defaultParseSearch } from '@tanstack/react-router';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  parseAccessSearch,
  type AccessSearch,
} from '@/features/user-management';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route } from './access';

// The editors of the page of access: the sheet of a user (`manageUser`), the dialog of a role
// (`manageRole`) and the dialog that creates a role (`createRole`). A search parameter opens each,
// over whichever tab the person is on, and it is left by going back to where it was opened from.
// A change of tab that drops the parameter is not a close. The page is stood in for by the buttons
// it gives the editors, so that this test is about the route and not about what the page holds.
type PageProps = {
  onCloseEditor: () => void;
  onSearchChange: (search: AccessSearch) => void;
  search: AccessSearch;
};

const mockPage = vi.fn<(props: PageProps) => void>();

vi.mock('@/features/user-management', async (importOriginal) => ({
  // The real reader of the search, so that a test can give the route what it reads of an address.
  ...(await importOriginal<typeof import('@/features/user-management')>()),
  AccessPage: (props: PageProps) => {
    mockPage(props);

    return (
      <>
        <button type="button" onClick={props.onCloseEditor}>
          close editor
        </button>
        <button
          type="button"
          onClick={() =>
            props.onSearchChange({
              ...props.search,
              createRole: undefined,
              manageRole: undefined,
              manageUser: undefined,
              tab: 'roles',
            })
          }
        >
          change tab
        </button>
      </>
    );
  },
}));

vi.mock('@/lib/i18n/config', () => ({ default: { t: (key: string) => key } }));

const PAGE = '/settings/access';
const ROUTES = [PAGE, '/settings/profile'];

// Each editor, the search the route holds while it is open, and the parameters of its address.
const CASES = [
  {
    address: `${PAGE}?tab=users&manageUser=user-1`,
    beneath: `${PAGE}?tab=users`,
    name: 'the sheet of a user',
    search: { manageUser: 'user-1', tab: 'users' },
    tab: `${PAGE}?tab=users`,
  },
  {
    address: `${PAGE}?tab=roles&manageRole=support`,
    beneath: `${PAGE}?tab=roles`,
    name: 'the dialog of a role',
    search: { manageRole: 'support', tab: 'roles' },
    tab: `${PAGE}?tab=roles`,
  },
  {
    address: `${PAGE}?tab=roles&createRole=true`,
    beneath: `${PAGE}?tab=roles`,
    name: 'the dialog that creates a role',
    search: { createRole: true, tab: 'roles' },
    tab: `${PAGE}?tab=roles`,
  },
] as const;

const AccessRoute = Route.options.component as ComponentType;

/** The route reads its search from the route, as the router gives it; its navigation is the router's own. */
function holdSearch(search: object) {
  vi.spyOn(Route, 'useSearch').mockReturnValue(search as never);
}

/** The props of the last time the page was drawn. */
const latestProps = () => {
  const props = mockPage.mock.lastCall?.[0];
  if (!props) {
    throw new Error('the page was not drawn');
  }

  return props;
};

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  mockPage.mockClear();
  vi.restoreAllMocks();
});

describe.each(CASES)('the route of $name', (testCase) => {
  const { address, beneath, search } = testCase;

  it('goes back to the tab it was opened from when the editor is closed', async () => {
    const user = userEvent.setup();
    holdSearch(search);
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries: [beneath, address],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close editor' }));

    expect(route.at()).toBe(beneath);
    expect(route.navigations).toEqual([{ action: 'BACK', to: beneath }]);
    // The editor's entry is still above, as after a back.
    expect(route.entries()).toEqual([beneath, address]);
  });

  it('goes back to another page when that is where it was opened from', async () => {
    const user = userEvent.setup();
    holdSearch(search);
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries: ['/settings/profile', address],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close editor' }));

    expect(route.at()).toBe('/settings/profile');
    expect(route.navigations).toEqual([
      { action: 'BACK', to: '/settings/profile' },
    ]);
  });

  it('takes the place of its own entry with the same tab, without the editor, when its address was opened directly', async () => {
    const user = userEvent.setup();
    holdSearch(search);
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries: [`${address}&q=ann&status=enabled`],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close editor' }));

    // The tab and the filters stay, and nothing that only lives with the editor.
    const page = `${beneath}&q=ann&status=enabled`;
    expect(route.at()).toBe(page);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: page }]);
    expect(route.entries()).toEqual([page]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('does nothing when the editor is closed while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    holdSearch(search);
    // The page the person goes back to has an entry below it: a close that was let through would
    // go back one entry further.
    const entries = ['/customers', '/settings/profile', address];
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries,
      routes: [
        PAGE,
        '/customers',
        { loader: () => loading, path: '/settings/profile' },
      ],
    });

    await screen.findByRole('button', { name: 'close editor' });
    const draws = mockPage.mock.calls.length;
    // The back button, before the editor is closed: the router is pending on the page it leads to,
    // the history is already there, and the root draws the page with that location. The
    // search the route holds is still the editor's.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    expect(mockPage.mock.calls.length).toBeGreaterThan(draws);
    route.navigations.length = 0;

    // The editor is closed through the props of the latest render, by the person and by its write.
    act(() => latestProps().onCloseEditor());
    act(() => latestProps().onCloseEditor());

    expect(route.at()).toBe('/settings/profile');
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe('/settings/profile');
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(entries);
  });

  it('does not take for its own another page of the same path whose search names no editor', async () => {
    const user = userEvent.setup();
    holdSearch(search);
    // The person went back to the same path without the editor, while the route still holds the
    // editor's search: the editor is not what the history shows, so nothing is left.
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries: [`${PAGE}?tab=users&q=ann`, `${PAGE}?tab=users&q=bob`],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close editor' }));

    expect(route.at()).toBe(`${PAGE}?tab=users&q=bob`);
    expect(route.navigations).toEqual([]);
  });
});

describe('the route of the sheet of a user whose id reads as a number', () => {
  const search = { manageUser: '2024', tab: 'users' };
  // The router writes a text that reads as a number between quotes, so that it reads it back as text.
  // An address typed with the bare number is read as the same id: see below.
  const address = `${PAGE}?tab=users&manageUser=%222024%22`;

  it('goes back to where it was opened from', async () => {
    const user = userEvent.setup();
    holdSearch(search);
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries: [`${PAGE}?tab=users`, address],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close editor' }));

    expect(route.at()).toBe(`${PAGE}?tab=users`);
    expect(route.navigations).toEqual([
      { action: 'BACK', to: `${PAGE}?tab=users` },
    ]);
  });

  it('takes the place of its own entry with the tab when its address was opened directly', async () => {
    const user = userEvent.setup();
    holdSearch(search);
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries: [address],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close editor' }));

    expect(route.at()).toBe(`${PAGE}?tab=users`);
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: `${PAGE}?tab=users` },
    ]);
  });
});

describe.each([
  { query: 'tab=users&manageUser=2024', tab: `${PAGE}?tab=users` },
  { query: 'tab=roles&manageRole=true', tab: `${PAGE}?tab=roles` },
])(
  'the route of an editor whose address was typed without quotes, ?$query',
  ({ query, tab }) => {
    const address = `${PAGE}?${query}`;
    // What the route reads of that address: the router gives a number or a boolean.
    const holdTypedSearch = () =>
      holdSearch(parseAccessSearch(defaultParseSearch(query)));

    it('goes back to where it was opened from', async () => {
      const user = userEvent.setup();
      holdTypedSearch();
      const route = await renderWithRouteHistory(<AccessRoute />, {
        entries: [tab, address],
        routes: ROUTES,
      });

      await user.click(
        await screen.findByRole('button', { name: 'close editor' }),
      );

      expect(route.navigations).toEqual([{ action: 'BACK', to: tab }]);
      expect(route.at()).toBe(tab);
    });

    it('takes the place of its own entry with the tab when its address was opened directly', async () => {
      const user = userEvent.setup();
      holdTypedSearch();
      const route = await renderWithRouteHistory(<AccessRoute />, {
        entries: [address],
        routes: ROUTES,
      });

      await user.click(
        await screen.findByRole('button', { name: 'close editor' }),
      );

      expect(route.navigations).toEqual([{ action: 'REPLACE', to: tab }]);
      expect(route.at()).toBe(tab);
    });
  },
);

describe('the route of the page of access', () => {
  it('writes a change of tab that drops the editor as an entry of its own, and does not leave the editor', async () => {
    const user = userEvent.setup();
    holdSearch({ manageUser: 'user-1', tab: 'users' });
    const entries = [`${PAGE}?tab=users`, `${PAGE}?tab=users&manageUser=user-1`];
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries,
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'change tab' }));

    // The editor's parameter goes in the same push as the tab, which is what the page writes: the
    // entry of the editor stays below it, and nothing goes back.
    expect(route.at()).toBe(`${PAGE}?tab=roles`);
    expect(route.navigations).toEqual([
      { action: 'PUSH', to: `${PAGE}?tab=roles` },
    ]);
    expect(route.entries()).toEqual([...entries, `${PAGE}?tab=roles`]);
  });

  it('does nothing when the editor is closed while no editor is open: no parameter of the address names one', async () => {
    const user = userEvent.setup();
    holdSearch({ tab: 'users' });
    // The entry below has the same path: a close that was let through would go back to it.
    const route = await renderWithRouteHistory(<AccessRoute />, {
      entries: [`${PAGE}?tab=roles`, `${PAGE}?tab=users`],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close editor' }));

    expect(route.at()).toBe(`${PAGE}?tab=users`);
    expect(route.navigations).toEqual([]);
  });
});
