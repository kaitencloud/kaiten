import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  type RouterHistory,
  RouterProvider,
  useRouterState,
} from '@tanstack/react-router';
import { act, render, type RenderResult } from '@testing-library/react';
import {
  cloneElement,
  Component,
  createContext,
  isValidElement,
  type ReactNode,
  useContext,
  useEffect,
} from 'react';
import { vi } from 'vite-plus/test';

// A history for the unit test of a component that leaves a route dialog (`useRouteDialog`). Such a
// component asks the router's history whether it can go back, goes back, or takes the place of its
// own entry, so a test needs a history that answers, that it can set to hold the entry below the
// dialog or none, and whose navigations it can read. A mocked `useNavigate`, or a router that has
// `navigate` only, does none of this.
//
// `entries` is what the browser holds, written oldest first with the dialog last, so that the last
// of them is the page the person is on: `[page, dialog]` is a dialog opened from the page, with an
// entry below it, and `[dialog]` is a dialog opened by its address, with none. `routes` are the
// paths of the routes the component leads to or starts from, as the route tree writes them
// (`/customers/$customerSlug`). A relative `to: '.'` is resolved against the route that matches
// the current entry, so the test of a dialog that stays on its page names the page.
//
// A route that loads slowly is given as `{ loader, path }` in place of its path. Until the
// promise its loader returns settles, a departure for it leaves the router pending, with the
// component under test still drawn and the history already on the entry it leads to: where a
// write that answers while the page the person went back to loads is played.
//
// Two ways in, over the same real router and memory history:
//
// - `renderWithRouteHistory(ui, options)` mounts `ui` in a router on that history and answers once
//   the root has committed it: the chunk of a `ui` that loads its code has loaded, and what it
//   draws is on screen. `ui` is drawn again each time the location changes, and a `ui` that throws
//   while it is drawn makes the helper fail with its error. It is the way for a component that
//   needs no module mocked beyond its own collaborators.
// - `createRouteHistory(options)` builds the history and the router without mounting anything, for
//   a test that keeps mocking `@tanstack/react-router` for the rest of the component. That mock
//   keeps the real exports (`importOriginal`), which this module builds on, and answers
//   `useRouter` with `route.router`.
//
//   const route = await renderWithRouteHistory(<Dialog />, {
//     entries: ['/customers', '/customers/acme?mode=configure'],
//     routes: ['/customers/$customerSlug'],
//   });
//   await user.click(screen.getByRole('button', { name: 'Cancel' }));
//   expect(route.at()).toBe('/customers');
//   expect(route.navigations).toEqual([{ action: 'BACK', to: '/customers' }]);
//
// What a test reads to prove how a dialog was left: `at()` is where the person is, `entries()` is
// every entry of the history, the ones above the current one included (a dialog left by going
// back is still in the list, above), and `navigations` is each push, replace, back and forward the
// history was given, in order. `route.history` is the memory history itself: `canGoBack()`, `back()`
// and `forward()` are the browser's.
//
// Written the other way round, `entries` leave the person on the page with the dialog below it:
// leaving does nothing, and `at()` still reads as the page the test expects. A test asserts
// `navigations` together with `at()`, never `at()` alone.
//
// A second press made before the browser answered a back is not for this history to prove. It
// answers a back at once, so a dialog left twice looks like one left once even where nothing
// guards it. That is proved in the test of `useRouteDialog`, which holds the back until the browser
// would answer, and end to end.

type Navigation = {
  action: 'BACK' | 'FORWARD' | 'GO' | 'PUSH' | 'REPLACE';
  /** Where the history stood after it: the path and the search. */
  to: string;
};

/** A route of the test: its path, or its path with a loader that the test holds. */
type RouteOption = string | { loader: () => unknown; path: string };

type RouteHistoryOptions = {
  entries: string[];
  routes?: RouteOption[];
};

export type RouteHistory = ReturnType<typeof createRouteHistory>;

// The component under test is the root route's own: it is there whatever the history says,
// so that a test can look at what it does after the router went elsewhere. The context hands
// it the element, so that the router is built once, the function to call once the root has
// been committed with it, and the one to call with the error of an element that throws.
type Mounting = {
  committed: () => void;
  failed: (error: unknown) => void;
  ui: ReactNode;
};

const UnderTest = createContext<Mounting>({
  committed: () => undefined,
  failed: () => undefined,
  ui: null,
});

/** Hands on the error of a component that throws while it is drawn, and draws nothing for it. */
class Caught extends Component<
  { children: ReactNode; onError: (error: unknown) => void },
  { caught: boolean }
> {
  static getDerivedStateFromError() {
    return { caught: true };
  }

  state = { caught: false };

  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }

  render() {
    return this.state.caught ? null : this.props.children;
  }
}

// The root reads the router's location and hands the component under test a new element each
// time it changes, since React skips an element it was already given. A page may be drawn again
// at any moment (a parent that reads the location, a state of its own), and a test of a late
// answer must see the component drawn again with the location the history holds.
function Mounted() {
  useRouterState({ select: (state) => state.location.href });
  const { committed, failed, ui } = useContext(UnderTest);
  // Runs once the component under test is in the document, whatever it draws.
  useEffect(committed, [committed]);

  return (
    <Caught onError={failed}>
      {isValidElement(ui) ? cloneElement(ui) : ui}
    </Caught>
  );
}

const hrefOf = ({ pathname, search }: { pathname: string; search: string }) =>
  pathname + search;

export function createRouteHistory({
  entries,
  routes = [],
}: RouteHistoryOptions) {
  // The memory history works on this array, in place: it is what `entries()` reads.
  const held = [...entries];
  // The memory history stands on the last entry it is given.
  const history: RouterHistory = createMemoryHistory({ initialEntries: held });
  const navigations: Navigation[] = [];
  history.subscribe(({ action, location }) => {
    navigations.push({ action: action.type, to: hrefOf(location) });
  });

  const root = createRootRoute({ component: Mounted });
  const router = createRouter({
    // An entry that no route of the test names is the dialog's own, which draws nothing.
    defaultNotFoundComponent: () => null,
    history,
    routeTree: root.addChildren(
      routes.map((route) =>
        createRoute({
          component: () => null,
          getParentRoute: () => root,
          ...(typeof route === 'string' ? { path: route } : route),
        }),
      ),
    ),
  });

  return {
    at: () => hrefOf(history.location),
    entries: () => [...held],
    history,
    navigations,
    router,
  };
}

/**
 * Mounts `ui` in a router on a history, and answers once the root route has been committed with
 * `ui`, whichever route of the test matches the entry: what `ui` draws is on screen then, unless
 * it waits on a boundary or an effect of its own. Fails with the error of a `ui` that throws
 * while it is drawn. The history and what it was given are on the result. The router scrolls to
 * the top of every page it navigates to, which jsdom does not do: the call is stubbed until the
 * test restores its mocks.
 */
export async function renderWithRouteHistory(
  ui: ReactNode,
  options: RouteHistoryOptions,
) {
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  const route = createRouteHistory(options);
  await route.router.load();
  let committed!: () => void;
  let failed!: (error: unknown) => void;
  const drawn = new Promise<void>((resolve, reject) => {
    committed = resolve;
    failed = reject;
  });
  // A `ui` that throws at its first render settles the promise before it is awaited.
  drawn.catch(() => undefined);
  let mounted!: RenderResult;
  await act(async () => {
    mounted = render(
      <UnderTest.Provider value={{ committed, failed, ui }}>
        <RouterProvider router={route.router} />
      </UnderTest.Provider>,
    );
  });
  await drawn;

  return { ...route, unmount: mounted.unmount };
}
