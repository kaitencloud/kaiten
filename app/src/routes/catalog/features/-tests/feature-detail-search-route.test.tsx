import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FeatureDetailSearch } from '@/features/feature-catalog';
import { Route as featureRoute } from '../$featureSlug/route';

// What the page of a Feature keeps in its address: whether each card of links shows the ended
// ones. The route reads it, hands it to the page, and writes what the page changes in the place of
// the current entry. The page is stood in for by what it was given and a button per change, so that
// this test is about the route and not about what the page holds.

type PageProps = {
  onSearchChange: (change: FeatureDetailSearch) => void;
  search: FeatureDetailSearch;
};

const CHANGES: Record<string, FeatureDetailSearch> = {
  'flags off': { endedFlags: undefined },
  'flags on': { endedFlags: true },
  'entitlements on': { endedEntitlements: true },
  'releases on': { endedReleases: true },
  'releases off': { endedReleases: undefined },
};

// The rest of the feature is its own: the route validates the address with the feature's schema.
vi.mock('@/features/feature-catalog', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  FeatureDetailPage: ({ onSearchChange, search }: PageProps) => (
    <>
      <output>
        {`flags ${String(search.endedFlags === true)}, entitlements ${String(search.endedEntitlements === true)}`}
      </output>
      <data value={String(search.endedReleases === true)} />
      {Object.entries(CHANGES).map(([name, change]) => (
        <button key={name} onClick={() => onSearchChange(change)} type="button">
          {name}
        </button>
      ))}
    </>
  ),
}));

const PAGE = '/catalog/features/dark-mode';
const OTHER_PAGE = '/catalog/features/export';
const LIST = '/catalog/features';

/**
 * The route of the page as the route tree builds it, without its `beforeLoad`, which reads the
 * Feature (`feature-route-load.test.ts`), on a history that holds the list and then `address`.
 * The list and the page of another Feature are only reached once `arrival` settles, so that a
 * test can hold a navigation on its way.
 */
async function open(address: string, arrival?: Promise<void>) {
  const root = createRootRoute();
  const list = createRoute({
    getParentRoute: () => root,
    loader: () => arrival,
    path: LIST,
  });
  const page = featureRoute.update({
    beforeLoad: ({ params }: { params: { featureSlug: string } }) =>
      `${LIST}/${params.featureSlug}` === OTHER_PAGE ? arrival : undefined,
    getParentRoute: () => root,
    id: '/catalog/features/$featureSlug',
    path: '/catalog/features/$featureSlug',
  } as never);
  const history = createMemoryHistory({ initialEntries: [LIST, address] });
  const actions: string[] = [];
  const addresses: string[] = [];
  history.subscribe(({ action, location }) => {
    actions.push(action.type);
    addresses.push(location.href);
  });
  const router = createRouter({
    history,
    routeTree: root.addChildren([list, page]),
  });
  render(<RouterProvider router={router} />);
  await screen.findByRole('status');

  return { actions, addresses, history, router };
}

const shown = () => screen.getByRole('status').textContent;
/** Whether the page was told to show the ended links of the Releases. */
const shownReleases = () => document.querySelector('data')?.value;
const press = (name: string) =>
  userEvent.setup().click(screen.getByRole('button', { name }));
/** The search of the address the person is on, as the router reads it. */
const address = ({ history }: Awaited<ReturnType<typeof open>>) =>
  history.location.pathname + history.location.search;

beforeEach(() => {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the address of the page of a Feature', () => {
  it.each([
    ['', 'flags false, entitlements false'],
    ['?endedFlags=true', 'flags true, entitlements false'],
    ['?endedEntitlements=true', 'flags false, entitlements true'],
    ['?endedFlags=true&endedEntitlements=true', 'flags true, entitlements true'],
    [
      '?endedFlags=false&endedEntitlements=yes',
      'flags false, entitlements false',
    ],
    ['?endedFlags=1&endedEntitlements=true', 'flags false, entitlements true'],
  ])('is read and handed to the page: %j', async (search, expected) => {
    await open(`${PAGE}${search}`);

    expect(shown()).toBe(expected);
  });

  it.each([
    ['', 'false'],
    ['?endedReleases=true', 'true'],
    ['?endedReleases=yes', 'false'],
    ['?endedFlags=true&endedReleases=true', 'true'],
  ])(
    'is read and handed to the page, for the Releases too: %j',
    async (search, expected) => {
      await open(`${PAGE}${search}`);

      expect(shownReleases()).toBe(expected);
    },
  );

  it('writes and takes away the parameter of the Releases beside the others', async () => {
    const route = await open(`${PAGE}?endedFlags=true`);

    await press('releases on');

    await waitFor(() =>
      expect(address(route)).toBe(
        `${PAGE}?endedFlags=true&endedReleases=true`,
      ),
    );
    expect(route.actions).toEqual(['REPLACE']);
    expect(shownReleases()).toBe('true');

    await press('releases off');

    await waitFor(() =>
      expect(address(route)).toBe(`${PAGE}?endedFlags=true`),
    );
    expect(route.actions).toEqual(['REPLACE', 'REPLACE']);
    expect(shownReleases()).toBe('false');
    expect(shown()).toBe('flags true, entitlements false');
  });

  it('takes each change in the place of the current entry, so that back leaves the page', async () => {
    const route = await open(PAGE);

    await press('flags on');
    await waitFor(() => expect(address(route)).toBe(`${PAGE}?endedFlags=true`));
    await press('entitlements on');
    await waitFor(() =>
      expect(address(route)).toBe(
        `${PAGE}?endedFlags=true&endedEntitlements=true`,
      ),
    );
    await press('flags off');
    await waitFor(() =>
      expect(address(route)).toBe(`${PAGE}?endedEntitlements=true`),
    );

    expect(route.actions).toEqual(['REPLACE', 'REPLACE', 'REPLACE']);
    expect(shown()).toBe('flags false, entitlements true');
    route.history.back();
    await waitFor(() =>
      expect(route.router.state.location.pathname).toBe(LIST),
    );
  });

  it('leaves the page scrolled where it is when a switch is turned', async () => {
    await open(PAGE);
    vi.mocked(window.scrollTo).mockClear();

    await press('flags on');
    await waitFor(() => expect(shown()).toBe('flags true, entitlements false'));

    expect(window.scrollTo).not.toHaveBeenCalled();
  });

  it.each([
    ['the list', LIST],
    ['another Feature', OTHER_PAGE],
  ])(
    'lets a navigation on its way to %s arrive when a switch is turned meanwhile',
    async (_, destination) => {
      let arrive = () => {};
      const arrival = new Promise<void>((resolve) => {
        arrive = resolve;
      });
      const route = await open(PAGE, arrival);

      void route.router.navigate({ to: destination });
      await waitFor(() => expect(route.router.state.status).toBe('pending'));
      // The page asked to be left is still the one drawn, switches included.
      await press('flags on');
      arrive();
      await waitFor(() => expect(route.router.state.status).toBe('idle'));

      expect(route.addresses).toEqual([destination]);
      expect(route.actions).toEqual(['PUSH']);
      expect(address(route)).toBe(destination);
    },
  );

  it('turns a switch on a page whose address was typed with a trailing slash', async () => {
    const route = await open(`${PAGE}/`);

    await press('flags on');

    await waitFor(() => expect(address(route)).toBe(`${PAGE}?endedFlags=true`));
  });

  it('keeps what else the address holds', async () => {
    const route = await open(`${PAGE}?from=mail`);

    await press('flags on');

    await waitFor(() =>
      expect(address(route)).toBe(`${PAGE}?from=mail&endedFlags=true`),
    );
  });
});
