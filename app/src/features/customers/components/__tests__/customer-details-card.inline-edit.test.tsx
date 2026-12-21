import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Customer } from '@/api-client';
import { handleGetCustomer, handleUpdateCustomer } from '@/api-client/msw.gen';
import {
  createTestClient,
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import { CustomerDetailsCard } from '../customer-detail/customer-details-card';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const client = vi.hoisted(() => ({ current: undefined as never }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', () => ({
  useRouteContext: () => ({ queryClient: client.current }),
}));
vi.mock('@/domains/crm-sync', () => ({
  ATTIO_CONNECTOR_NAME: 'kaiten.integration.crm.attio',
  startAttioSyncWatcher: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../hooks/use-customer-billing', () => ({
  useCustomerBilling: () => ({ isBillingEnabled: true, mayReadInvoices: false }),
}));

useBillingTexts();

const opened: Customer = {
  billingEmail: 'ap@acme.com',
  createdAt: '2026-06-11T12:00:00Z',
  createdBy: { id: 'user-1', name: 'User' },
  domain: 'acme.com',
  externalCustomerId: 'hs-1',
  id: 'customer-1',
  integrations: {},
  name: 'Acme',
  slug: 'acme',
  updatedAt: '2026-06-11T12:00:00Z',
  updatedBy: { id: 'user-1', name: 'User' },
};

let stored: Customer;
let updates: unknown[];

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  const testClient = createTestClient();
  // The token says nothing of scopes: every action is offered.
  testClient.setQueryData(grantedScopesQueryKey, null);
  client.current = testClient as never;
  stored = opened;
  updates = [];
  server.use(
    handleGetCustomer(() => HttpResponse.json(stored)),
    handleUpdateCustomer(async ({ request }) => {
      updates.push(await request.json());

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

const renderCard = () =>
  renderWithClient(<CustomerDetailsCard customer={opened} />, client.current);

async function editDomain(domain: string) {
  await userEvent.click(
    await screen.findByRole('button', { description: 'Edit domain' }),
  );
  const input = await screen.findByRole('textbox', { name: 'Domain' });
  await userEvent.clear(input);
  await userEvent.type(input, `${domain}{Enter}`);
}

// The fields of a customer are edited in place on its page, one at a time, on
// top of the customer as the API holds it when the change is sent.
describe('the details card of a customer', () => {
  it('sends the field that was changed on top of the customer as the API holds it now', async () => {
    renderCard();
    // Another tab changes the name and the billing e-mail after the page read it.
    stored = { ...stored, billingEmail: 'billing@acme.com', name: 'Acme (renamed)' };

    await editDomain('acme.example');

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates).toEqual([
      {
        billingEmail: 'billing@acme.com',
        domain: 'acme.example',
        externalCustomerId: 'hs-1',
        name: 'Acme (renamed)',
      },
    ]);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Domain',
        expect.anything(),
      ),
    );
  });

  it('refuses a domain the creation form refuses, and sends nothing', async () => {
    renderCard();

    await editDomain('not a domain');

    expect(
      await screen.findByText('Domain must be a valid domain name (e.g. acme.com)'),
    ).toBeInTheDocument();
    expect(updates).toHaveLength(0);
  });

  it('says the customer is gone when it was deleted meanwhile, and does not create it again', async () => {
    renderCard();
    server.use(
      handleGetCustomer(() =>
        refusal(404, {
          code: 'Customer.NotFound',
          detail: 'The customer does not exist',
        }),
      ),
    );

    await editDomain('acme.example');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The customer does not exist'),
    );
    expect(updates).toHaveLength(0);
  });
});
