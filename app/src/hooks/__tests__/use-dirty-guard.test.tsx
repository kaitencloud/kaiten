import {
  createBrowserHistory,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import {
  type DropsGuardedState,
  leavesPage,
  useDirtyGuard,
} from '../use-dirty-guard';

/** Which navigations drop the probe's changes; `leavesPage` unless a test says otherwise. */
let drops: DropsGuardedState = leavesPage;

/** The `cancel` of the first render, as the answer of a request sent from it holds it. */
let firstCancel: (() => void) | undefined;

/** The guard on a page of a real router, with what it says and what a test does with it. */
function Probe() {
  const guard = useDirtyGuard({ drops });
  firstCancel ??= guard.cancel;

  return (
    <div>
      <p data-testid="asking">{String(guard.asking)}</p>
      <button onClick={() => guard.setDirty(true)} type="button">
        dirty
      </button>
      <button onClick={guard.confirm} type="button">
        confirm
      </button>
      <button onClick={guard.cancel} type="button">
        cancel
      </button>
      <button
        onClick={() => guard.run(() => window.history.back())}
        type="button"
      >
        close by going back
      </button>
    </div>
  );
}

/**
 * `browser`: the history of the window, which is the one that hears the
 * browser's Back and the closing of the tab. A memory history hears neither.
 */
function renderGuard(kind: 'browser' | 'memory' = 'memory') {
  const root = createRootRoute({ component: () => <Outlet /> });
  const page = createRoute({
    component: Probe,
    getParentRoute: () => root,
    path: '/page',
    validateSearch: (search: Record<string, unknown>) => search,
  });
  const other = createRoute({
    component: () => <p>other page</p>,
    getParentRoute: () => root,
    path: '/other',
  });
  const first = createRoute({
    component: () => <p>first page</p>,
    getParentRoute: () => root,
    path: '/first',
  });
  if (kind === 'browser') {
    window.history.replaceState(null, '', '/first');
  }
  const history =
    kind === 'browser'
      ? createBrowserHistory()
      : createMemoryHistory({
          initialEntries: ['/other', '/page?item=a'],
          initialIndex: 1,
        });
  if (kind === 'browser') {
    // Pushed by the history, which numbers its entries: it undoes a Back it holds by that
    // number. One flush for each, or the second push takes the place of the first.
    for (const href of ['/other', '/page?item=a']) {
      history.push(href);
      history.flush();
    }
  }
  const router = createRouter({
    history,
    routeTree: root.addChildren([first, page, other]),
  });
  render(<RouterProvider router={router} />);

  return { history, router };
}

const asking = () => screen.getByTestId('asking').textContent;
/** Lets the browser say that it moved: a popstate comes a few tasks after the call. */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)));
const click = (name: string) => act(() => screen.getByRole('button', { name }).click());

describe('leavesPage', () => {
  it('drops the changes on another page only', () => {
    const here = { pathname: '/page', search: { item: 'a' } };

    expect(leavesPage(here, { pathname: '/other', search: {} })).toBe(true);
    expect(leavesPage(here, { pathname: '/page', search: { item: 'b' } })).toBe(false);
  });
});

describe('useDirtyGuard on a router', () => {
  afterEach(() => {
    cleanup();
    drops = leavesPage;
    firstCancel = undefined;
    window.history.replaceState(null, '', '/');
  });

  it('lets a navigation through while nothing is unsent', async () => {
    const { router } = renderGuard();
    await screen.findByTestId('asking');

    await act(() => router.navigate({ href: '/other' }));

    expect(await screen.findByText('other page')).toBeInTheDocument();
  });

  it('stops a link to another page while changes are unsent, and asks', async () => {
    const { router } = renderGuard();
    await screen.findByTestId('asking');
    await click('dirty');

    void act(() => {
      void router.navigate({ href: '/other' });
    });

    await waitFor(() => expect(asking()).toBe('true'));
    expect(router.state.location.pathname).toBe('/page');

    // Keep editing: the navigation is dropped, the page stays.
    await click('cancel');
    await waitFor(() => expect(asking()).toBe('false'));
    expect(router.state.location.pathname).toBe('/page');
  });

  it('stops the browser’s Back, and leaves once the person confirms', async () => {
    const { router } = renderGuard('browser');
    await screen.findByTestId('asking');
    await click('dirty');

    act(() => window.history.back());

    await waitFor(() => expect(asking()).toBe('true'));
    expect(router.state.location.pathname).toBe('/page');
    await click('confirm');
    expect(await screen.findByText('other page')).toBeInTheDocument();
  });

  it('asks once about a held close that goes back', async () => {
    renderGuard('browser');
    await screen.findByTestId('asking');
    await click('dirty');
    await click('close by going back');
    expect(asking()).toBe('true');

    await click('confirm');

    expect(await screen.findByText('other page')).toBeInTheDocument();
  });

  it('takes one way out when a held close and the browser’s Back both wait', async () => {
    renderGuard('browser');
    await screen.findByTestId('asking');
    await click('dirty');
    await click('close by going back');
    act(() => window.history.back());
    await waitFor(() => expect(window.location.pathname).toBe('/other'));
    await settle();

    await click('confirm');
    await settle();

    expect(window.location.pathname).toBe('/other');
    expect(screen.getByText('other page')).toBeInTheDocument();
  });

  it('drops a navigation held since, when its `cancel` comes from an earlier render', async () => {
    const { router } = renderGuard('browser');
    await screen.findByTestId('asking');
    const cancel = firstCancel!;
    await click('dirty');
    act(() => window.history.back());
    await waitFor(() => expect(asking()).toBe('true'));

    act(() => cancel());

    await waitFor(() => expect(asking()).toBe('false'));
    await waitFor(() => expect(window.location.pathname).toBe('/page'));
    expect(router.state.location.pathname).toBe('/page');
  });

  it('takes an answer that comes as soon as the question is drawn', async () => {
    renderGuard('browser');
    const said = await screen.findByTestId('asking');
    await click('dirty');
    const answered = new Promise<void>((resolve) => {
      new MutationObserver((_, observer) => {
        if (said.textContent !== 'true') return;
        observer.disconnect();
        screen.getByRole('button', { name: 'cancel' }).click();
        resolve();
      }).observe(said, { characterData: true, childList: true, subtree: true });
    });

    window.history.back();
    await answered;

    await waitFor(() => expect(asking()).toBe('false'));
    await waitFor(() => expect(window.location.pathname).toBe('/page'));
  });

  it('does not stop a change of the search box', async () => {
    const { router } = renderGuard();
    await screen.findByTestId('asking');
    await click('dirty');

    await act(() =>
      router.navigate({ href: '/page?item=a&q=text' }),
    );

    expect(asking()).toBe('false');
    expect(router.state.location.search).toMatchObject({ q: 'text' });
  });

  it('stops a change of the search that its owner says drops the changes', async () => {
    drops = (current, next) =>
      current.pathname !== next.pathname ||
      (current.search as { item?: string }).item !==
        (next.search as { item?: string }).item;
    const { router } = renderGuard();
    await screen.findByTestId('asking');
    await click('dirty');

    void act(() => {
      void router.navigate({ href: '/page?item=b' });
    });

    await waitFor(() => expect(asking()).toBe('true'));
    expect(router.state.location.search).toMatchObject({ item: 'a' });
  });

  it('asks the browser’s own question on tab close only while changes are unsent', async () => {
    renderGuard('browser');
    await screen.findByTestId('asking');
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);

      return event.defaultPrevented;
    };

    expect(unload()).toBe(false);
    await click('dirty');
    expect(unload()).toBe(true);
  });
});
