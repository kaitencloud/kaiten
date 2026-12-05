import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import type { Instance } from '@/api-client';
import { renderWithRouteHistory } from '@/test-fixtures/route-history-test-support';
import { CustomerScopedInstanceDialog } from './index';

const mockInstanceFormDialog = vi.fn();

vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@tanstack/react-query')>()),
  useSuspenseQuery: () => ({
    data: {
      id: 'customer-1',
      name: 'Acme Corp',
    },
  }),
}));

vi.mock('@/features/customers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/customers')>();

  // The real address builder, so the test reads where the dialog leads to.
  return {
    customerQueryOptions: vi.fn(() => ({})),
    getCustomerDetailTarget: actual.getCustomerDetailTarget,
  };
});

vi.mock('@/features/instances', () => ({
  InstanceFormDialog: (props: {
    lockedCustomer?: { id: string; name: string };
    onOpenChange: (open: boolean) => void;
    onSuccess?: (instance: Partial<Instance>) => void;
    open: boolean;
  }) => {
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
}));

// The pages the dialog leads to, so that the router resolves them.
const ROUTES = [
  '/customers/$customerSlug',
  '/customers/$customerSlug/overview',
  '/customers/instances/$instanceSlug',
];

const DIALOG = '/customers/acme/instances/new';

afterEach(() => {
  mockInstanceFormDialog.mockClear();
  vi.restoreAllMocks();
});

describe('CustomerScopedInstanceDialog', () => {
  it('passes a locked customer', async () => {
    await renderWithRouteHistory(
      <CustomerScopedInstanceDialog customerSlug="acme" />,
      { entries: [DIALOG], routes: ROUTES },
    );

    expect(mockInstanceFormDialog).toHaveBeenCalledWith(
      expect.objectContaining({
        lockedCustomer: { id: 'customer-1', name: 'Acme Corp' },
        open: true,
      }),
    );
  });

  it('goes back to the customer’s page when the dialog was opened from it', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(
      <CustomerScopedInstanceDialog customerSlug="acme" />,
      { entries: ['/customers/acme', DIALOG], routes: ROUTES },
    );

    await user.click(screen.getByRole('button', { name: 'close' }));

    expect(route.at()).toBe('/customers/acme');
    expect(route.navigations).toEqual([{ action: 'BACK', to: '/customers/acme' }]);
    // The dialog's entry is still above, as after a back.
    expect(route.entries()).toEqual(['/customers/acme', DIALOG]);
  });

  it('goes back to where it was opened from, which is not always the customer’s page, when the creation answers with no slug', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(
      <CustomerScopedInstanceDialog customerSlug="acme" />,
      { entries: ['/customers', DIALOG], routes: ROUTES },
    );

    await user.click(screen.getByRole('button', { name: 'created with no slug' }));

    expect(route.at()).toBe('/customers');
    expect(route.navigations).toEqual([{ action: 'BACK', to: '/customers' }]);
  });

  it('takes the place of its own entry with the customer’s page when its address was opened directly', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(
      <CustomerScopedInstanceDialog customerSlug="acme" />,
      { entries: [DIALOG], routes: ROUTES },
    );

    await user.click(screen.getByRole('button', { name: 'close' }));

    expect(route.at()).toBe('/customers/acme');
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: '/customers/acme' },
    ]);
    expect(route.entries()).toEqual(['/customers/acme']);
    expect(route.history.canGoBack()).toBe(false);
  });

  it('takes the place of its own entry with the page of the instance it created', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(
      <CustomerScopedInstanceDialog customerSlug="acme" />,
      { entries: ['/customers/acme', DIALOG], routes: ROUTES },
    );

    await user.click(screen.getByRole('button', { name: 'created' }));

    expect(route.at()).toBe('/customers/instances/acme-sandbox');
    expect(route.navigations).toEqual([
      { action: 'REPLACE', to: '/customers/instances/acme-sandbox' },
    ]);
    // The customer's page is below it, once; the creation dialog is in no entry.
    expect(route.entries()).toEqual([
      '/customers/acme',
      '/customers/instances/acme-sandbox',
    ]);
  });

  it('leaves onto the page of a customer whose slug a static route takes, not onto that route', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(
      <CustomerScopedInstanceDialog customerSlug="checkout-sessions" />,
      {
        entries: ['/customers/checkout-sessions/instances/new'],
        routes: ROUTES,
      },
    );

    await user.click(screen.getByRole('button', { name: 'close' }));

    expect(route.at()).toBe('/customers/checkout-sessions/overview');
  });

  it('does nothing once the person is elsewhere when the answer of the creation comes', async () => {
    const user = userEvent.setup();
    const route = await renderWithRouteHistory(
      <CustomerScopedInstanceDialog customerSlug="acme" />,
      { entries: ['/customers/acme', DIALOG], routes: ROUTES },
    );
    const draws = mockInstanceFormDialog.mock.calls.length;
    // The back button was pressed before the answer: the history is on the customer's page, and
    // the root draws the dialog again with that location.
    act(() => route.history.back());
    await waitFor(() =>
      expect(mockInstanceFormDialog.mock.calls.length).toBeGreaterThan(draws),
    );
    expect(route.at()).toBe('/customers/acme');
    route.navigations.length = 0;

    await user.click(screen.getByRole('button', { name: 'created' }));

    expect(route.at()).toBe('/customers/acme');
    expect(route.navigations).toEqual([]);
  });
});
