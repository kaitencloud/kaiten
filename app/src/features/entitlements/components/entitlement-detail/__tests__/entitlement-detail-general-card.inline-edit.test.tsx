import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Entitlement } from '@/api-client';
import {
  handleGetEntitlement,
  handleListEntitlements,
  handleUpdateEntitlement,
} from '@/api-client/msw.gen';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import { setAiAccessInputsForTest } from '@/test-fixtures/ai-access';
import {
  createLoadedPageClient,
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { entitlementGroupsQueryOptions } from '../../../queries';
import { EntitlementDetailGeneralCard } from '../entitlement-detail-general-card';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

const opened = {
  aggregationMethod: 'SUM',
  createdAt: '2026-03-01T09:00:00.000Z',
  description: 'Track API calls',
  displayOrder: 2,
  entitlementGroups: [],
  id: 'entitlement-1',
  name: 'API Calls',
  slug: 'api-calls',
  type: 'NUMBER',
  unitPlural: 'calls',
  unitSingular: 'call',
  updatedAt: '2026-03-01T09:00:00.000Z',
  userFacing: false,
} as Entitlement;

let stored: Entitlement;
let updates: unknown[];

function renderCard(scopes: string[] | null = null) {
  const client = createLoadedPageClient();
  // Without scopes the token says nothing of them: every value is offered.
  client.setQueryData(grantedScopesQueryKey, scopes);
  client.setQueryData(entitlementGroupsQueryOptions.queryKey, {
    hasMore: false,
    items: [],
  });
  setAiAccessInputsForTest(client, { capability: false, flag: false });

  return renderWithClient(
    <EntitlementDetailGeneralCard
      entitlement={opened}
      entitlementAudit={opened}
      locale="en-US"
    />,
    client,
  );
}

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  stored = opened;
  updates = [];
  server.use(
    handleGetEntitlement(() => HttpResponse.json(stored)),
    handleListEntitlements({ body: { hasMore: false, items: [] } }),
    handleUpdateEntitlement(async ({ request }) => {
      updates.push(await request.json());

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

async function editDisplayOrder(order: string) {
  await userEvent.click(
    await screen.findByRole('button', { description: 'Edit display order' }),
  );
  const input = await screen.findByRole('textbox', { name: 'Display order' });
  await userEvent.clear(input);
  await userEvent.type(input, `${order}{Enter}`);
}

// The values of an entitlement are edited in place in its General card, one at a time,
// on top of the entitlement as the API holds it when the change is sent.
describe('the General card of an entitlement', () => {
  it('sends the value that was changed on top of the entitlement as the API holds it now', async () => {
    renderCard();
    // Another tab renamed it after the page read it.
    stored = { ...opened, name: 'API Requests' };

    await editDisplayOrder('5');

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toMatchObject({
      description: 'Track API calls',
      displayOrder: 5,
      name: 'API Requests',
    });
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Display order',
        expect.anything(),
      ),
    );
  });

  it('refuses an order the creation form refuses, and sends nothing', async () => {
    renderCard();

    await editDisplayOrder('1.5');

    expect(await screen.findByText('Enter a whole number')).toBeInTheDocument();
    expect(updates).toHaveLength(0);
  });

  it('says an emptied name is required, and sends nothing', async () => {
    renderCard();
    await userEvent.click(
      await screen.findByRole('button', { description: 'Edit name' }),
    );
    const input = await screen.findByRole('textbox', { name: 'Name' });

    await userEvent.clear(input);

    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(screen.queryByText(/Too small/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    await userEvent.type(input, '{Enter}');
    expect(updates).toHaveLength(0);
  });

  it('says the entitlement is gone when it was deleted meanwhile, and does not create it again', async () => {
    renderCard();
    server.use(
      handleGetEntitlement(() =>
        refusal(404, { detail: 'The entitlement does not exist' }),
      ),
    );

    await editDisplayOrder('5');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The entitlement does not exist'),
    );
    expect(updates).toHaveLength(0);
  });

  it('names the list of the groups editor after its search box', async () => {
    renderCard();

    await userEvent.click(
      await screen.findByRole('button', { description: 'Edit groups' }),
    );

    expect(
      await screen.findByRole('listbox', { name: 'Search groups' }),
    ).toBeInTheDocument();
  });

  it('shows the values as plain text to a session that may not update entitlements', async () => {
    renderCard(['read:entitlements']);

    expect(await screen.findByText('Track API calls')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { description: 'Edit display order' }),
    ).not.toBeInTheDocument();
  });
});
