import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route as deployRelease } from './$releaseSlug/deploy';
import { Route as newComponent } from './components/new/index';
import { Route as deployZone } from './deployment-zones/$zoneSlug/deploy';
import { Route as editZone } from './deployment-zones/$zoneSlug/edit';
import { Route as newZone } from './deployment-zones/new/index';

// The dialogs of release management that have an address of their own: the deploy of a release,
// the creation, the edit and the deploy of a deployment zone, and the creation of a component.
// Each is left by going back to where it was opened from, so a dialog opened from the page of a
// zone or from a tab of a release returns there, and a dialog opened by its address alone takes
// the place of its own entry with the page it is drawn over. The dialogs are stood in for by one
// button each, so that this test is about the route and not about what the dialogs hold.
type DialogProps = {
  onOpenChange: (open: boolean) => void;
  onSuccess?: () => void;
  open: boolean;
};

const mockDialog = vi.fn<(props: DialogProps) => void>();

// What a dialog does once its write is saved: the form dialog of a zone reports it to the route,
// the others close.
function StandInDialog(props: DialogProps) {
  mockDialog(props);

  return (
    <>
      <button type="button" onClick={() => props.onOpenChange(false)}>
        close
      </button>
      <button
        type="button"
        onClick={() => (props.onSuccess ?? (() => props.onOpenChange(false)))()}
      >
        save
      </button>
    </>
  );
}

vi.mock('@/features/deployment-zones', () => ({
  DeployReleaseDialog: (props: DialogProps) => <StandInDialog {...props} />,
  DeployToZoneDialog: (props: DialogProps) => <StandInDialog {...props} />,
  DeploymentZoneFormDialog: (props: DialogProps) => (
    <StandInDialog {...props} />
  ),
  deploymentZonesQueryOptions: { queryKey: ['deployment-zones'] },
}));

vi.mock('@/features/releases', () => ({
  releaseQueryOptions: () => ({ queryKey: ['release'] }),
  releasesQueryOptions: { queryKey: ['releases'] },
}));

vi.mock('@/domains/release-management', () => ({
  ComponentFormDialog: (props: DialogProps) => <StandInDialog {...props} />,
}));

// What the routes read for their dialog, which the stand-ins do not look at.
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useSuspenseQuery: () => ({ data: { id: 'release-1', items: [] } }),
}));

// The generated route tree gives a file route its full path, and this test has no tree: the
// routes that have a path of their own are given the one the tree gives them.
Object.defineProperty(newZone, 'fullPath', {
  value: '/releases/deployment-zones/new/',
});
Object.defineProperty(newComponent, 'fullPath', {
  value: '/releases/components/new/',
});

const ZONES = '/releases/deployment-zones';

// Each route, its address, the page it is drawn over, a page it is opened from, and the routes
// that the router resolves.
const CASES = [
  {
    address: `${ZONES}/new`,
    beneath: ZONES,
    context: {},
    name: 'creates a deployment zone',
    openedFrom: { address: ZONES, route: ZONES },
    params: {},
    route: newZone,
    routes: [ZONES],
    typed: `/Releases/Deployment-Zones/New//`,
  },
  {
    address: `${ZONES}/production-eu/edit`,
    beneath: ZONES,
    context: { deploymentZone: { name: 'Production EU' } },
    name: 'edits a deployment zone',
    openedFrom: {
      address: `${ZONES}/production-eu`,
      route: `${ZONES}/$zoneSlug`,
    },
    params: { zoneSlug: 'production-eu' },
    route: editZone,
    routes: [ZONES, `${ZONES}/$zoneSlug`],
    typed: `/Releases/Deployment-Zones/production-eu/Edit`,
  },
  {
    address: `${ZONES}/production-eu/deploy`,
    beneath: ZONES,
    context: { deploymentZone: { name: 'Production EU' } },
    name: 'deploys a release to a deployment zone',
    openedFrom: {
      address: `${ZONES}/production-eu`,
      route: `${ZONES}/$zoneSlug`,
    },
    params: { zoneSlug: 'production-eu' },
    route: deployZone,
    routes: [ZONES, `${ZONES}/$zoneSlug`],
    typed: `/Releases/Deployment-Zones/production-eu/Deploy`,
  },
  {
    address: '/releases/release-1-4-0/deploy',
    beneath: '/releases/release-1-4-0',
    context: {},
    name: 'deploys a release to a zone it picks',
    openedFrom: {
      address: '/releases/release-1-4-0/deployment-zones',
      route: '/releases/$releaseSlug/deployment-zones',
    },
    params: { releaseSlug: 'release-1-4-0' },
    route: deployRelease,
    routes: ['/releases/$releaseSlug', '/releases/$releaseSlug/deployment-zones'],
    typed: '/Releases/release-1-4-0/Deploy',
  },
  {
    address: '/releases/components/new',
    beneath: '/releases/components',
    context: {},
    name: 'creates a component',
    openedFrom: {
      address: '/releases/components',
      route: '/releases/components',
    },
    params: {},
    route: newComponent,
    routes: ['/releases/components'],
    typed: '/Releases/Components/New/',
  },
] as const;

type Case = (typeof CASES)[number];

/** The route's own component, which reads its params and its context from the route as the router gives them. */
function routeComponent({ context, params, route }: Case) {
  vi.spyOn(route, 'useParams').mockReturnValue(params as never);
  vi.spyOn(route, 'useRouteContext').mockReturnValue(context as never);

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

/** What the person does to finish in the dialog: the answer of its write, or its Cancel. */
const succeed = () =>
  (latestProps().onSuccess ?? (() => latestProps().onOpenChange(false)))();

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

  it.each(['close', 'save'])(
    'takes the place of its own entry with the page it is drawn over when its address was opened directly and it is left by %s',
    async (button) => {
      const user = userEvent.setup();
      const Component = routeComponent(testCase);
      const route = await renderWithRouteHistory(<Component />, {
        entries: [address],
        routes: [...testCase.routes],
      });

      await user.click(await screen.findByRole('button', { name: button }));

      expect(route.at()).toBe(beneath);
      expect(route.navigations).toEqual([{ action: 'REPLACE', to: beneath }]);
      expect(route.entries()).toEqual([beneath]);
      expect(route.history.canGoBack()).toBe(false);
    },
  );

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

  it('does nothing when the answer of its write comes while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const Component = routeComponent(testCase);
    // The page the person goes back to has an entry below it: an answer that was let through
    // would go back one entry further.
    const entries = ['/releases', openedFrom.address, address];
    const route = await renderWithRouteHistory(<Component />, {
      entries,
      routes: [
        { loader: () => loading, path: openedFrom.route },
        ...testCase.routes.filter((path) => path !== openedFrom.route),
      ],
    });

    await screen.findByRole('button', { name: 'close' });
    const draws = mockDialog.mock.calls.length;
    // The back button, before the answer: the router is pending on the page it leads to, the
    // history is already there, and the root draws the dialog with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    expect(mockDialog.mock.calls.length).toBeGreaterThan(draws);
    route.navigations.length = 0;

    // The answer is called through the props of the latest render, then the dialog closes.
    act(succeed);
    act(() => latestProps().onOpenChange(false));

    expect(route.at()).toBe(openedFrom.address);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(openedFrom.address);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(entries);
  });
});

describe('the route of the dialog that creates a component', () => {
  it('gives the dialog no callback for a save, since the dialog closes itself once it has reported it', async () => {
    const Component = routeComponent(CASES[4]);
    await renderWithRouteHistory(<Component />, {
      entries: ['/releases/components', '/releases/components/new'],
      routes: ['/releases/components'],
    });

    await screen.findByRole('button', { name: 'save' });

    // The route leaves from `onOpenChange` alone, so that a save leaves once.
    expect(latestProps().onSuccess).toBeUndefined();
  });
});
