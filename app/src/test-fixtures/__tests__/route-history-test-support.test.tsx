import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { lazy, useEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { useRouteDialog } from '@/hooks/use-route-dialog';
import {
  createRouteHistory,
  renderWithRouteHistory,
} from '../route-history-test-support';

// A test that mocks the module for the rest of its component hands the router to `useRouter`;
// the others leave the real one, which answers inside the router the helper mounts.
const mocked = vi.hoisted(() => ({ router: undefined as unknown }));

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();

  return {
    ...actual,
    useRouter: () => mocked.router ?? actual.useRouter(),
  };
});

const DIALOG = '/customers/acme?mode=configure';

/** A dialog of the page of a customer: what it leaves for is the page without its mode. */
function Dialog() {
  const dialog = useRouteDialog({
    pathname: '/customers/acme',
    search: { mode: 'configure' },
  });

  return (
    <button
      type="button"
      onClick={() =>
        dialog.leave({
          search: (previous) => ({ ...previous, mode: undefined }),
          to: '.',
        })
      }
    >
      leave
    </button>
  );
}

const ROUTES = ['/customers', '/customers/$customerSlug'];

afterEach(() => {
  mocked.router = undefined;
  vi.restoreAllMocks();
});

describe('a component mounted on a history', () => {
  it('goes back when the history holds an entry below the dialog’s, which stays above', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<Dialog />, {
      entries: ['/customers', DIALOG],
      routes: ROUTES,
    });

    await user.click(screen.getByRole('button', { name: 'leave' }));

    expect(route.at()).toBe('/customers');
    expect(route.navigations).toEqual([{ action: 'BACK', to: '/customers' }]);
    expect(route.entries()).toEqual(['/customers', DIALOG]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('takes the place of its own entry when the history holds the dialog alone, and keeps the other parameters of the page', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<Dialog />, {
      entries: [`${DIALOG}&ref=mail`],
      routes: ROUTES,
    });

    await user.click(screen.getByRole('button', { name: 'leave' }));

    expect(route.at()).toBe('/customers/acme?ref=mail');
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: '/customers/acme?ref=mail' },
    ]);
    expect(route.entries()).toEqual(['/customers/acme?ref=mail']);
  });

  it('reports the entries the history was given, the last of them being where the person is', async () => {
    const route = await renderWithRouteHistory(<Dialog />, {
      entries: ['/customers', '/customers/acme', DIALOG],
      routes: ROUTES,
    });

    expect(route.at()).toBe(DIALOG);
    expect(route.entries()).toEqual(['/customers', '/customers/acme', DIALOG]);
    expect(route.navigations).toEqual([]);
    expect(route.history.canGoBack()).toBe(true);
  });
});

describe('the component under test', () => {
  it('is on screen as soon as the helper answers, when it loads its code and a route of the test matches its entry', async () => {
    // The route components of the console are split into chunks that load on first use.
    const Split = lazy(async () => {
      await import('@/lib/utils');

      return { default: Dialog };
    });

    await renderWithRouteHistory(<Split />, {
      entries: ['/customers/new'],
      routes: ROUTES,
    });

    expect(screen.getByRole('button', { name: 'leave' })).toBeInTheDocument();
  });

  it('is committed as soon as the helper answers, when it draws nothing', async () => {
    const committed = vi.fn();
    function Silent() {
      useEffect(committed, []);

      return null;
    }

    await renderWithRouteHistory(<Silent />, {
      entries: ['/customers/new'],
      routes: ROUTES,
    });

    expect(committed).toHaveBeenCalledTimes(1);
  });

  it('makes the helper fail with its error when it throws while it is drawn', async () => {
    // React also reports the error of a component on the console.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    function Broken(): never {
      throw new Error('no customer to draw');
    }

    await expect(
      renderWithRouteHistory(<Broken />, { entries: ['/customers/new'] }),
    ).rejects.toThrow('no customer to draw');
  });

  it('is drawn again each time the location changes, after a push and after a back', async () => {
    const drawn = vi.fn();
    function Probe() {
      drawn();

      return null;
    }
    const route = await renderWithRouteHistory(<Probe />, {
      entries: ['/customers', DIALOG],
      routes: ROUTES,
    });

    let before = drawn.mock.calls.length;
    act(() => route.history.push('/customers/acme'));
    await waitFor(() =>
      expect(drawn.mock.calls.length).toBeGreaterThan(before),
    );

    before = drawn.mock.calls.length;
    act(() => route.history.back());
    await waitFor(() =>
      expect(drawn.mock.calls.length).toBeGreaterThan(before),
    );
    expect(route.at()).toBe(DIALOG);
  });
});

describe('a route that loads slowly', () => {
  it('leaves the router pending, with the component still drawn, until its loader settles', async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const route = await renderWithRouteHistory(<Dialog />, {
      entries: ['/customers', DIALOG],
      routes: [
        { loader: () => loading, path: '/customers' },
        '/customers/$customerSlug',
      ],
    });

    await user.click(screen.getByRole('button', { name: 'leave' }));

    expect(route.router.state.status).toBe('pending');
    expect(route.at()).toBe('/customers');
    expect(screen.getByRole('button', { name: 'leave' })).toBeInTheDocument();

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
  });
});

describe('a history handed to a mocked module', () => {
  it('answers the component that reads the router from the mock, with the same entries and navigations', async () => {
    const user = userEvent.setup();
    vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const route = createRouteHistory({
      entries: ['/customers', DIALOG],
      routes: ROUTES,
    });
    mocked.router = route.router;
    render(<Dialog />);

    await user.click(screen.getByRole('button', { name: 'leave' }));

    expect(route.at()).toBe('/customers');
    expect(route.navigations).toEqual([{ action: 'BACK', to: '/customers' }]);
  });
});
