import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Instance } from '@/api-client';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route } from './index';

type InstanceFormDialogProps = {
  onOpenChange: (open: boolean) => void;
  onSuccess?: (instance: Partial<Instance>) => void;
  open: boolean;
};

const mockInstanceFormDialog = vi.fn<(props: InstanceFormDialogProps) => void>();

vi.mock('@/features/instances', () => ({
  InstanceFormDialog: (props: InstanceFormDialogProps) => {
    mockInstanceFormDialog(props);

    return (
      <div>
        <button
          type="button"
          onClick={() => props.onSuccess?.({ slug: 'acme-sandbox' })}
        >
          created
        </button>
        <button type="button" onClick={() => props.onSuccess?.({})}>
          created with no slug
        </button>
        <button
          type="button"
          onClick={() => {
            props.onOpenChange(false);
          }}
        >
          close
        </button>
      </div>
    );
  },
  // The page the route draws beneath the dialog.
  InstancesPageContent: ({ children }: { children: ReactNode }) => (
    <div>
      <p>the instances list</p>
      {children}
    </div>
  ),
}));

// The component the route draws. The generated route tree gives a file route its full path, and
// this test has no tree: the route is given the one the tree gives it.
const NewInstance = Route.options.component as ComponentType;
Object.defineProperty(Route, 'fullPath', {
  value: '/customers/instances/new/',
});

const LIST = '/customers/instances';
const DIALOG = '/customers/instances/new';
// A page the dialog is opened from other than the list.
const CUSTOMER = '/customers/acme';

// The pages the dialog leads to or is opened from, so that the router resolves them.
const ROUTES = [
  LIST,
  '/customers/instances/$instanceSlug',
  '/customers/$customerSlug',
];

/** The props of the last time the dialog was drawn. */
const latestProps = () => {
  const props = mockInstanceFormDialog.mock.lastCall?.[0];
  if (!props) {
    throw new Error('the dialog was not drawn');
  }

  return props;
};

afterEach(() => {
  mockInstanceFormDialog.mockClear();
  vi.restoreAllMocks();
});

describe('the route that creates an instance', () => {
  it('draws the dialog over the instances list, which stays in the document while the dialog is open', async () => {
    await renderWithRouteHistory(<NewInstance />, {
      entries: [LIST, DIALOG],
      routes: ROUTES,
    });

    expect(await screen.findByText('the instances list')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'close' })).toBeInTheDocument();
  });

  it('goes back to where it was opened from when the dialog is closed', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewInstance />, {
      entries: [CUSTOMER, DIALOG],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(CUSTOMER);
    expect(route.navigations).toEqual([{ action: 'BACK', to: CUSTOMER }]);
    // The dialog's entry is still above, as after a back.
    expect(route.entries()).toEqual([CUSTOMER, DIALOG]);
  });

  it('takes the place of its own entry with the list when its address was opened directly', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewInstance />, {
      entries: [DIALOG],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe(LIST);
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: LIST }]);
    expect(route.entries()).toEqual([LIST]);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('takes the place of its own entry with the page of the instance it created', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewInstance />, {
      entries: [LIST, DIALOG],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'created' }));

    expect(route.at()).toBe('/customers/instances/acme-sandbox');
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: '/customers/instances/acme-sandbox' },
    ]);
    // The list is below it, once; the creation dialog is in no entry.
    expect(route.entries()).toEqual([LIST, '/customers/instances/acme-sandbox']);
  });

  it('goes back to where it was opened from when the creation answers with no slug', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewInstance />, {
      entries: [CUSTOMER, DIALOG],
      routes: ROUTES,
    });

    await user.click(
      await screen.findByRole('button', { name: 'created with no slug' }),
    );

    expect(route.at()).toBe(CUSTOMER);
    expect(route.navigations).toEqual([{ action: 'BACK', to: CUSTOMER }]);
  });

  it('does nothing when the answer of the creation comes while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const route = await renderWithRouteHistory(<NewInstance />, {
      entries: [LIST, DIALOG],
      routes: [
        { loader: () => loading, path: LIST },
        '/customers/instances/$instanceSlug',
        '/customers/$customerSlug',
      ],
    });

    await screen.findByRole('button', { name: 'created' });
    const draws = mockInstanceFormDialog.mock.calls.length;
    // The back button, before the answer: the router is pending on the page it leads to, the
    // history is already there, and the root draws the dialog again with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    expect(mockInstanceFormDialog.mock.calls.length).toBeGreaterThan(draws);
    route.navigations.length = 0;
    expect(screen.getByRole('button', { name: 'created' })).toBeInTheDocument();

    // The answer is called through the props of the latest render.
    act(() => latestProps().onSuccess?.({ slug: 'acme-sandbox' }));
    act(() => latestProps().onOpenChange(false));

    expect(route.at()).toBe(LIST);
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe(LIST);
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual([LIST, DIALOG]);
  });
});
