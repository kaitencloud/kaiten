import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useRouteDialog } from '../use-route-dialog';

type Dialog = ReturnType<typeof useRouteDialog>;

// The hook is called by the component of the route that draws the dialog; what it returns is
// kept here, so that a test can call it after the router has gone elsewhere, as the answer of a
// write does.
let dialog: Dialog;

const LIST = '/customers';
const NEW = '/customers/new';
const PAGE = '/customers/acme-corp';
const EDIT = '/customers/acme-corp?mode=configure';
const INSTANCE_NEW = '/customers/acme-corp/instances/new';

const toTheList = { to: LIST } as const;
const toThePage = {
  params: { customerSlug: 'acme-corp' },
  to: '/customers/$customerSlug',
} as const;

/**
 * A router on a memory history that holds `entries`, the last of them current: the list, the
 * route of the dialog that creates a customer, the route of the dialog that creates an instance
 * for a customer, which has a param in its path, and the page of a customer, whose dialog is its
 * `mode` search parameter, as in the console. The list loads once `listLoads` has settled.
 */
function renderRouter(
  entries: string[],
  address: Parameters<typeof useRouteDialog>[0],
  listLoads?: Promise<void>,
) {
  const root = createRootRoute({ component: () => <Outlet /> });
  const list = createRoute({
    component: () => <p>the list</p>,
    getParentRoute: () => root,
    loader: () => listLoads,
    path: LIST,
  });
  const creation = createRoute({
    component: function Creation() {
      dialog = useRouteDialog(address);

      return <p>the dialog that creates</p>;
    },
    getParentRoute: () => root,
    path: NEW,
  });
  const instanceCreation = createRoute({
    component: function InstanceCreation() {
      dialog = useRouteDialog(address);

      return <p>the dialog that creates an instance</p>;
    },
    getParentRoute: () => root,
    path: '/customers/$customerSlug/instances/new',
  });
  const page = createRoute({
    component: function Page() {
      dialog = useRouteDialog(address);

      return <p>the page of a customer</p>;
    },
    getParentRoute: () => root,
    path: '/customers/$customerSlug',
    validateSearch: (search: Record<string, unknown>) => search,
  });
  const dashboard = createRoute({
    component: () => <p>the dashboard</p>,
    getParentRoute: () => root,
    path: '/dashboard',
  });
  const history = createMemoryHistory({
    initialEntries: entries,
    initialIndex: entries.length - 1,
  });
  const router = createRouter({
    // An address that no route names, where a test sends the person, draws nothing.
    defaultNotFoundComponent: () => null,
    history,
    routeTree: root.addChildren([
      list,
      creation,
      instanceCreation,
      page,
      dashboard,
    ]),
  });
  render(<RouterProvider router={router} />);

  return { history, router };
}

type History = ReturnType<typeof renderRouter>['history'];

const at = (history: History) =>
  history.location.pathname + history.location.search;

/**
 * Makes the history answer a back as a browser does: the location does not move within the
 * call, but later, when the popstate comes. `answer` is that popstate, once for each back that
 * was asked for; `asked` counts them.
 */
function deferBacks(history: History) {
  const back = history.back.bind(history);
  let pending = 0;
  const browser = {
    asked: 0,
    answer() {
      for (; pending > 0; pending -= 1) {
        act(() => back());
      }
    },
  };
  history.back = () => {
    browser.asked += 1;
    pending += 1;
  };

  return browser;
}

beforeEach(() => {
  // The router scrolls to the top of the page it navigates to, which jsdom does not do.
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('leaving a route dialog', () => {
  it('goes back to where the dialog was opened from, which is not always the page beneath it', async () => {
    const { history } = renderRouter(['/dashboard', NEW], { pathname: NEW });
    await screen.findByText('the dialog that creates');

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the dashboard')).toBeInTheDocument();
    expect(at(history)).toBe('/dashboard');
    // The dialog's entry is still there, above: a back leaves it in the history.
    expect(history.length).toBe(2);
  });

  it('goes back to the page it was opened over, so that the page is in the history once', async () => {
    const { history } = renderRouter([LIST, NEW], { pathname: NEW });
    await screen.findByText('the dialog that creates');

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(history.length).toBe(2);
    expect(history.canGoBack()).toBe(false);
  });

  it('takes the place of its own entry with the page beneath it when the address was opened directly', async () => {
    const { history } = renderRouter([NEW], { pathname: NEW });
    await screen.findByText('the dialog that creates');
    expect(history.canGoBack()).toBe(false);

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the list')).toBeInTheDocument();
    // The console has the page as its only entry: the back button does not open the dialog, nor
    // does it leave the console for what was before it.
    expect(history.length).toBe(1);
    expect(history.canGoBack()).toBe(false);
  });

  it('takes the place of the edit dialog of a page that was opened directly with the page, without its mode', async () => {
    const { history } = renderRouter([EDIT], {
      pathname: PAGE,
      search: { mode: 'configure' },
    });
    await screen.findByText('the page of a customer');

    act(() => dialog.leave(toThePage));

    await act(async () => undefined);
    expect(at(history)).toBe(PAGE);
    expect(history.length).toBe(1);
  });

  it('knows the dialog of a page by its mode, and by nothing else in the search', async () => {
    const { history } = renderRouter([PAGE, `${EDIT}&utm_source=mail`], {
      pathname: PAGE,
      search: { mode: 'configure' },
    });
    await screen.findByText('the page of a customer');

    act(() => dialog.leave(toThePage));

    await act(async () => undefined);
    expect(at(history)).toBe(PAGE);
    expect(history.length).toBe(2);
  });

  it.each(['/', '///'])(
    'takes the address of a route that ends with %s for the one that does not',
    async (slashes) => {
      const { history } = renderRouter([NEW], { pathname: `${NEW}${slashes}` });
      await screen.findByText('the dialog that creates');

      act(() => dialog.leave(toTheList));

      expect(await screen.findByText('the list')).toBeInTheDocument();
      expect(history.length).toBe(1);
    },
  );
});

describe('replacing a route dialog with the page of what it created', () => {
  it('takes the place of the dialog’s entry, so that the back button goes to what was before', async () => {
    const { history } = renderRouter([LIST, NEW], { pathname: NEW });
    await screen.findByText('the dialog that creates');

    act(() => dialog.replaceWith(toThePage));

    expect(await screen.findByText('the page of a customer')).toBeInTheDocument();
    expect(at(history)).toBe(PAGE);
    expect(history.length).toBe(2);

    act(() => history.back());

    expect(await screen.findByText('the list')).toBeInTheDocument();
  });
});

describe('a write that answers after the person left', () => {
  it('leaves them where they went when it was the back button, whichever way it would have led', async () => {
    const { history } = renderRouter([LIST, NEW], { pathname: NEW });
    await screen.findByText('the dialog that creates');
    // The answer of a write is a call that the dialog made long before: what it holds is kept.
    const answer = dialog;

    act(() => history.back());
    await screen.findByText('the list');
    act(() => answer.replaceWith(toThePage));
    act(() => answer.leave(toThePage));

    await act(async () => undefined);
    expect(at(history)).toBe(LIST);
    expect(history.length).toBe(2);
  });

  it('leaves them where they went when it was a link', async () => {
    const { history, router } = renderRouter([LIST, NEW], { pathname: NEW });
    await screen.findByText('the dialog that creates');
    const answer = dialog;

    await act(() => router.navigate({ to: '/dashboard' }));
    await screen.findByText('the dashboard');
    act(() => answer.replaceWith(toThePage));
    act(() => answer.leave(toTheList));

    await act(async () => undefined);
    expect(at(history)).toBe('/dashboard');
    expect(history.length).toBe(3);
  });

  it('does not take the edit dialog of a page for its page once the mode is gone', async () => {
    const { history } = renderRouter([LIST, PAGE, EDIT], {
      pathname: PAGE,
      search: { mode: 'configure' },
    });
    await screen.findByText('the page of a customer');
    const answer = dialog;

    act(() => history.back());
    await act(async () => undefined);
    act(() => answer.leave(toThePage));

    await act(async () => undefined);
    // Going back from the page would have led to the list.
    expect(at(history)).toBe(PAGE);
    expect(history.length).toBe(3);
  });
});

describe('a write that answers while the page the person went to is still loading', () => {
  // The dialog of the router, and a list that loads once `loaded` is called: until then, a
  // departure for the list leaves the router pending, still drawing the dialog, and with the
  // dialog's address as the last one it settled on.
  async function renderOverAListThatLoads() {
    let loaded!: () => void;
    const listLoads = new Promise<void>((resolve) => {
      loaded = resolve;
    });
    const route = renderRouter([LIST, NEW], { pathname: NEW }, listLoads);
    await screen.findByText('the dialog that creates');

    return { ...route, loaded };
  }

  it('leaves them where they went when it was the back button', async () => {
    const { history, loaded, router } = await renderOverAListThatLoads();
    const answer = dialog;

    act(() => history.back());
    expect(router.state.status).toBe('pending');
    expect(screen.getByText('the dialog that creates')).toBeInTheDocument();
    act(() => answer.replaceWith(toThePage));
    act(() => answer.leave(toThePage));
    act(() => loaded());

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(at(history)).toBe(LIST);
    expect(history.length).toBe(2);
  });

  it('leaves them where they went when it was a link', async () => {
    const { history, loaded, router } = await renderOverAListThatLoads();
    const answer = dialog;

    act(() => {
      void router.navigate({ to: LIST });
    });
    expect(router.state.status).toBe('pending');
    expect(screen.getByText('the dialog that creates')).toBeInTheDocument();
    act(() => answer.replaceWith(toThePage));
    act(() => answer.leave(toTheList));
    act(() => loaded());

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(at(history)).toBe(LIST);
    expect(history.length).toBe(3);
  });
});

describe('a dialog that is left while the browser has not answered a back', () => {
  it('goes back once however many times it is left, so that the page before the list stays where it is', async () => {
    const { history } = renderRouter(['/dashboard', LIST, NEW], { pathname: NEW });
    await screen.findByText('the dialog that creates');
    const browser = deferBacks(history);

    // A button pressed twice in one task: the history still reports the dialog's address.
    act(() => {
      dialog.leave(toTheList);
      dialog.leave(toTheList);
    });
    expect(browser.asked).toBe(1);
    browser.answer();

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(at(history)).toBe(LIST);
  });

  it('does not replace the dialog’s entry with a page meanwhile, as the answer of a creation does after a Cancel', async () => {
    const { history } = renderRouter([LIST, NEW], { pathname: NEW });
    await screen.findByText('the dialog that creates');
    const browser = deferBacks(history);

    act(() => {
      dialog.leave(toTheList);
      dialog.replaceWith(toThePage);
    });
    browser.answer();

    expect(await screen.findByText('the list')).toBeInTheDocument();
    // The entry above is still the dialog: a forward leads to it, and not to the page that a
    // creation would have put in its place.
    act(() => history.forward());
    expect(await screen.findByText('the dialog that creates')).toBeInTheDocument();
  });

  it('goes back at the next departure from the same address once the browser has answered, as a dialog that is reached with a forward is left', async () => {
    const { history } = renderRouter([PAGE, EDIT], {
      pathname: PAGE,
      search: { mode: 'configure' },
    });
    await screen.findByText('the page of a customer');
    const browser = deferBacks(history);

    act(() => dialog.leave(toThePage));
    browser.answer();
    await act(async () => undefined);
    expect(at(history)).toBe(PAGE);
    act(() => history.forward());
    await act(async () => undefined);
    expect(at(history)).toBe(EDIT);

    act(() => dialog.leave(toThePage));
    browser.answer();

    await act(async () => undefined);
    expect(browser.asked).toBe(2);
    expect(at(history)).toBe(PAGE);
  });
});

describe('the address of a route dialog, which is compared as the router matches it', () => {
  it('takes an address typed in other capitals for the dialog’s own, and goes back to where it was opened from', async () => {
    const { history } = renderRouter([LIST, '/Customers/New'], {
      pathname: NEW,
    });
    await screen.findByText('the dialog that creates');

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(at(history)).toBe(LIST);
    expect(history.length).toBe(2);
  });

  it('takes an address typed in other capitals for the dialog’s own, and takes the place of its entry when it was opened directly', async () => {
    const { history } = renderRouter(['/Customers/New'], { pathname: NEW });
    await screen.findByText('the dialog that creates');

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(history.length).toBe(1);
  });

  it('takes an address typed in other capitals for the path built from a param, and goes back to where it was opened from', async () => {
    const { history } = renderRouter(
      [PAGE, '/Customers/acme-corp/Instances/New'],
      { pathname: INSTANCE_NEW },
    );
    await screen.findByText('the dialog that creates an instance');

    act(() => dialog.leave(toThePage));

    expect(await screen.findByText('the page of a customer')).toBeInTheDocument();
    expect(at(history)).toBe(PAGE);
    expect(history.length).toBe(2);
  });

  it('takes an address typed in other capitals for the path built from a param, and takes the place of its entry when it was opened directly', async () => {
    const { history } = renderRouter(['/Customers/acme-corp/Instances/New'], {
      pathname: INSTANCE_NEW,
    });
    await screen.findByText('the dialog that creates an instance');

    act(() => dialog.leave(toThePage));

    expect(await screen.findByText('the page of a customer')).toBeInTheDocument();
    expect(at(history)).toBe(PAGE);
    expect(history.length).toBe(1);
  });

  it.each(['/customers/new//', '/customers/new///', '/Customers/New//'])(
    'takes %s, which the router matches with its slashes at the end, for the dialog’s own, and goes back to where it was opened from',
    async (typed) => {
      const { history } = renderRouter([LIST, typed], { pathname: NEW });
      await screen.findByText('the dialog that creates');

      act(() => dialog.leave(toTheList));

      expect(await screen.findByText('the list')).toBeInTheDocument();
      expect(at(history)).toBe(LIST);
      expect(history.length).toBe(2);
    },
  );

  it.each(['/customers/new//', '/Customers/New///'])(
    'takes %s, which the router matches with its slashes at the end, for the dialog’s own, and takes the place of its entry when it was opened directly',
    async (typed) => {
      const { history } = renderRouter([typed], { pathname: NEW });
      await screen.findByText('the dialog that creates');

      act(() => dialog.leave(toTheList));

      expect(await screen.findByText('the list')).toBeInTheDocument();
      expect(history.length).toBe(1);
    },
  );

  it('takes an address with several slashes at its end for the path built from a param', async () => {
    const { history } = renderRouter(
      [PAGE, '/customers/acme-corp/instances/new//'],
      { pathname: INSTANCE_NEW },
    );
    await screen.findByText('the dialog that creates an instance');

    act(() => dialog.leave(toThePage));

    expect(await screen.findByText('the page of a customer')).toBeInTheDocument();
    expect(at(history)).toBe(PAGE);
    expect(history.length).toBe(2);
  });

  it('takes a param that the address encodes for the same param given decoded', async () => {
    const { history } = renderRouter(
      [LIST, '/customers/acme%20corp/instances/new'],
      { pathname: '/customers/acme corp/instances/new' },
    );
    await screen.findByText('the dialog that creates an instance');
    // The history holds the address as it was written.
    expect(history.location.pathname).toBe(
      '/customers/acme%20corp/instances/new',
    );

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(at(history)).toBe(LIST);
    expect(history.length).toBe(2);
  });

  it('takes a path given as the address writes it for the dialog’s own, at an address that writes it the same way', async () => {
    const { history } = renderRouter(
      [LIST, '/customers/a%20b/instances/new'],
      { pathname: '/customers/a%20b/instances/new' },
    );
    await screen.findByText('the dialog that creates an instance');
    // The history holds the address as it was written.
    expect(history.location.pathname).toBe('/customers/a%20b/instances/new');

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(at(history)).toBe(LIST);
    expect(history.length).toBe(2);
  });

  it('takes the percent sign of a param, which the address encodes and no escape can be decoded from, for the one given', async () => {
    const { history } = renderRouter(
      [LIST, '/customers/100%25/instances/new'],
      { pathname: '/customers/100%/instances/new' },
    );
    await screen.findByText('the dialog that creates an instance');

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(at(history)).toBe(LIST);
    expect(history.length).toBe(2);
  });

  it('takes the capitals of a path that no escape can be decoded from for the same path in lower case', async () => {
    const { history } = renderRouter(
      [LIST, '/customers/acme%25/instances/new'],
      { pathname: '/customers/Acme%/Instances/New' },
    );
    await screen.findByText('the dialog that creates an instance');

    act(() => dialog.leave(toTheList));

    expect(await screen.findByText('the list')).toBeInTheDocument();
    expect(at(history)).toBe(LIST);
    expect(history.length).toBe(2);
  });

  // A drawer of the page of a customer is its `drawer` search parameter, whose value is a slug.
  it.each(['2024', 'true', 'null', '1e3'])(
    'takes %s, which the router writes between quotes, for the value it was given',
    async (slug) => {
      const { history, router } = renderRouter([PAGE], {
        pathname: PAGE,
        search: { drawer: slug },
      });
      await screen.findByText('the page of a customer');

      await act(() =>
        router.navigate({
          params: { customerSlug: 'acme-corp' },
          search: { drawer: slug },
          to: '/customers/$customerSlug',
        }),
      );
      expect(history.location.search).toBe(`?drawer=%22${slug}%22`);
      act(() => dialog.leave(toThePage));

      await act(async () => undefined);
      expect(at(history)).toBe(PAGE);
      expect(history.length).toBe(2);
    },
  );

  it.each(['2024', 'true', 'null'])(
    'takes %s typed without quotes for the value it was given',
    async (slug) => {
      const { history } = renderRouter([PAGE, `${PAGE}?drawer=${slug}`], {
        pathname: PAGE,
        search: { drawer: slug },
      });
      await screen.findByText('the page of a customer');

      act(() => dialog.leave(toThePage));

      await act(async () => undefined);
      expect(at(history)).toBe(PAGE);
      expect(history.length).toBe(2);
    },
  );

  it.each(['2025', '%222025%22'])(
    'does not take another value of the same parameter, written %s, for the dialog of the slug 2024',
    async (written) => {
      const drawer = `${PAGE}?drawer=${written}`;
      const { history } = renderRouter([PAGE, drawer], {
        pathname: PAGE,
        search: { drawer: '2024' },
      });
      await screen.findByText('the page of a customer');

      act(() => dialog.leave(toThePage));

      await act(async () => undefined);
      expect(at(history)).toBe(drawer);
      expect(history.length).toBe(2);
    },
  );

  it('does not take a page without the parameter for the dialog, whatever the value the dialog is given', async () => {
    const { history } = renderRouter([LIST, PAGE], {
      pathname: PAGE,
      search: { drawer: 'undefined' },
    });
    await screen.findByText('the page of a customer');

    act(() => dialog.leave(toThePage));

    await act(async () => undefined);
    expect(at(history)).toBe(PAGE);
    expect(history.length).toBe(2);
  });
});

describe('an address that is not the dialog’s own, where the person is when the answer of a write comes', () => {
  type Row = [
    name: string,
    opened: string,
    address: Parameters<typeof useRouteDialog>[0],
    drawn: string,
    goes: string,
  ];

  it.each<Row>([
    [
      'the same path for another param',
      INSTANCE_NEW,
      { pathname: INSTANCE_NEW },
      'the dialog that creates an instance',
      '/customers/other-corp/instances/new',
    ],
    [
      'a path that goes on beyond the dialog’s by a segment',
      NEW,
      { pathname: NEW },
      'the dialog that creates',
      '/customers/new/extra',
    ],
    [
      'a path whose last segment goes on beyond the dialog’s',
      NEW,
      { pathname: NEW },
      'the dialog that creates',
      '/customers/newer',
    ],
    [
      'the value of its parameter in other capitals',
      `${PAGE}?drawer=abc`,
      { pathname: PAGE, search: { drawer: 'abc' } },
      'the page of a customer',
      `${PAGE}?drawer=ABC`,
    ],
  ])('does not take %s for the dialog’s own', async (_name, opened, address, drawn, goes) => {
    const { history } = renderRouter([LIST, opened], address);
    await screen.findByText(drawn);
    const answer = dialog;

    act(() => history.push(goes));
    act(() => answer.replaceWith(toThePage));
    act(() => answer.leave(toTheList));

    await act(async () => undefined);
    expect(at(history)).toBe(goes);
    expect(history.length).toBe(3);
  });
});
