import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentType, ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Customer } from '@/api-client';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { Route } from './index';

type CustomerFormDialogProps = {
  onOpenChange: (open: boolean) => void;
  onSuccess?: (customer: Partial<Customer>) => void;
  open: boolean;
};

const mockCustomerFormDialog = vi.fn<(props: CustomerFormDialogProps) => void>();

vi.mock('@/features/customers', () => ({
  CustomerFormDialog: (props: CustomerFormDialogProps) => {
    mockCustomerFormDialog(props);

    return (
      <div>
        <button
          type="button"
          onClick={() => props.onSuccess?.({ slug: 'acme-corp' })}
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
  CustomersPageContent: ({ children }: { children: ReactNode }) => (
    <div>
      <p>the customers list</p>
      {children}
    </div>
  ),
}));

// The component the route draws. The generated route tree gives a file route its full path, and
// this test has no tree: the route is given the one the tree gives it.
const NewCustomer = Route.options.component as ComponentType;
Object.defineProperty(Route, 'fullPath', { value: '/customers/new/' });

// The pages the dialog leads to, so that the router resolves them.
const ROUTES = ['/customers', '/customers/$customerSlug'];

const DIALOG = '/customers/new';

/** The props of the last time the dialog was drawn. */
const latestProps = () => {
  const props = mockCustomerFormDialog.mock.lastCall?.[0];
  if (!props) {
    throw new Error('the dialog was not drawn');
  }

  return props;
};

afterEach(() => {
  mockCustomerFormDialog.mockClear();
  vi.restoreAllMocks();
});

describe('the route that creates a customer', () => {
  it('draws the dialog over the customers list, which stays in the document while the dialog is open', async () => {
    await renderWithRouteHistory(<NewCustomer />, {
      entries: ['/customers', DIALOG],
      routes: ROUTES,
    });

    expect(await screen.findByText('the customers list')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'close' })).toBeInTheDocument();
  });

  it('goes back to where it was opened from when the dialog is closed', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewCustomer />, {
      entries: ['/customers/acme-corp', DIALOG],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe('/customers/acme-corp');
    expect(route.navigations).toEqual([
      { action: 'BACK', to: '/customers/acme-corp' },
    ]);
    // The dialog's entry is still above, as after a back.
    expect(route.entries()).toEqual(['/customers/acme-corp', DIALOG]);
  });

  it('takes the place of its own entry with the list when its address was opened directly', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewCustomer />, {
      entries: [DIALOG],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'close' }));

    expect(route.at()).toBe('/customers');
    expect(route.navigations).toEqual([{ action: 'REPLACE', to: '/customers' }]);
    expect(route.entries()).toEqual(['/customers']);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('takes the place of its own entry with the page of the customer it created', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewCustomer />, {
      entries: ['/customers', DIALOG],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'created' }));

    expect(route.at()).toBe('/customers/acme-corp');
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: '/customers/acme-corp' },
    ]);
    // The list is below it, once; the creation dialog is in no entry.
    expect(route.entries()).toEqual(['/customers', '/customers/acme-corp']);
  });

  it('goes back to where it was opened from when the creation answers with no slug', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(<NewCustomer />, {
      entries: ['/customers/acme-corp', DIALOG],
      routes: ROUTES,
    });

    await user.click(await screen.findByRole('button', { name: 'created with no slug' }));

    expect(route.at()).toBe('/customers/acme-corp');
    expect(route.navigations).toEqual([
      { action: 'BACK', to: '/customers/acme-corp' },
    ]);
  });

  it('does nothing when the answer of the creation comes while the page the person went back to is still loading', async () => {
    let release!: () => void;
    const loading = new Promise<void>((resolve) => {
      release = resolve;
    });
    const route = await renderWithRouteHistory(<NewCustomer />, {
      entries: ['/customers', DIALOG],
      routes: [
        { loader: () => loading, path: '/customers' },
        '/customers/$customerSlug',
      ],
    });

    await screen.findByRole('button', { name: 'created' });
    const draws = mockCustomerFormDialog.mock.calls.length;
    // The back button, before the answer: the router is pending on the page it leads to, the
    // history is already there, and the root draws the dialog again with that location.
    act(() => route.history.back());
    await waitFor(() => expect(route.router.state.status).toBe('pending'));
    expect(mockCustomerFormDialog.mock.calls.length).toBeGreaterThan(draws);
    route.navigations.length = 0;
    expect(screen.getByRole('button', { name: 'created' })).toBeInTheDocument();

    // The answer is called through the props of the latest render.
    act(() => latestProps().onSuccess?.({ slug: 'acme-corp' }));
    act(() => latestProps().onOpenChange(false));

    expect(route.at()).toBe('/customers');
    expect(route.navigations).toEqual([]);

    release();
    await waitFor(() => expect(route.router.state.status).toBe('idle'));
    expect(route.at()).toBe('/customers');
    expect(route.navigations).toEqual([]);
    expect(route.entries()).toEqual(['/customers', DIALOG]);
  });
});
