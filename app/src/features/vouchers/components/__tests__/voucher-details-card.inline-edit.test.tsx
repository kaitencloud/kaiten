import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Voucher, VoucherDraft } from '@/api-client';
import {
  handleGetBillingCapabilities,
  handleGetVoucher,
  handleUpdateVoucher,
} from '@/api-client/msw.gen';
import {
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { buildVoucher } from '../../../../../e2e/app/_support/fixtures';
import { billingCapabilitiesProfiles } from '../../../../../e2e/app/_support/model/billing-capabilities';
import { VoucherDetailsCard } from '../detail/voucher-details-card';
import { sessionWith } from './voucher-test-support';

const getAuthToken = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast }));

useBillingTexts();

const WELCOME = buildVoucher({
  code: 'WELCOME-SPRING-2027',
  description: 'Twenty percent off the base price',
  duration: 'REPEATING',
  durationInPeriods: 3,
  expiresAt: '2999-06-30T23:59:59.000Z',
  id: 'voucher-welcome',
  maxRedemptions: 100,
  name: 'Welcome spring',
  redemptionsCount: 2,
});

// The voucher as the API holds it: a save reads it again before it writes.
let stored: Voucher;
let bodies: VoucherDraft[];

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  getAuthToken.mockResolvedValue(sessionWith());
  stored = WELCOME;
  bodies = [];
  server.use(
    handleGetBillingCapabilities({
      body: billingCapabilitiesProfiles.stackWithVouchers(),
    }),
    handleGetVoucher(() => HttpResponse.json(stored)),
    handleUpdateVoucher(async ({ request }) => {
      const body = (await request.json()) as VoucherDraft;
      bodies.push(body);

      return HttpResponse.json({ ...stored, ...body } as Voucher);
    }),
  );
});

const renderCard = (voucher: Voucher = WELCOME) =>
  renderWithClient(<VoucherDetailsCard voucher={voucher} />);

const editor = (description: string) =>
  screen.findByRole('button', { description });

async function rename(name: string) {
  await userEvent.click(await editor('Edit name'));
  const input = await screen.findByRole('textbox', { name: 'Name' });
  await userEvent.clear(input);
  await userEvent.type(input, `${name}{Enter}`);
}

// What a published voucher lets change is edited in place on its page, one member
// at a time, on top of the voucher as the API holds it when the change is sent.
describe('the details card of a published voucher', () => {
  it('sends the name that was typed on top of the voucher as the API holds it now, and says it was saved', async () => {
    renderCard();
    // Another tab changes the description and the end after the page read the voucher.
    stored = {
      ...WELCOME,
      description: 'Edited in another tab',
      expiresAt: '2999-12-31T23:59:59.000Z',
    };

    await rename('Welcome spring 2027');

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      code: 'WELCOME-SPRING-2027',
      description: 'Edited in another tab',
      expiresAt: '2999-12-31T23:59:59.000Z',
      maxRedemptions: 100,
      name: 'Welcome spring 2027',
      voucherType: 'PRICE',
    });
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Name',
        expect.anything(),
      ),
    );
  });

  it('says the voucher is gone when it was deleted meanwhile, and writes nothing', async () => {
    renderCard();
    server.use(
      handleGetVoucher(() =>
        refusal(404, {
          code: 'GetVoucher.NotFound',
          detail: 'The voucher does not exist',
        }),
      ),
    );

    await rename('Welcome spring 2027');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The voucher does not exist'),
    );
    expect(bodies).toEqual([]);
  });

  it('refuses before it is asked a maximum under the redemptions already made', async () => {
    renderCard();

    await userEvent.click(
      await editor('Edit maximum number of redemptions'),
    );
    const max = await screen.findByLabelText('Maximum number of redemptions');
    await userEvent.clear(max);
    await userEvent.type(max, '1{Enter}');

    expect(
      await screen.findByText(
        'The voucher has already been redeemed more times than that',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(bodies).toEqual([]);
  });

  it('sends a higher maximum with Enter', async () => {
    renderCard();

    await userEvent.click(
      await editor('Edit maximum number of redemptions'),
    );
    const max = await screen.findByLabelText('Maximum number of redemptions');
    await userEvent.clear(max);
    await userEvent.type(max, '150{Enter}');

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ maxRedemptions: 150, name: 'Welcome spring' });
  });

  it('takes the end away when the calendar clears it', async () => {
    renderCard();

    await userEvent.click(await editor('Edit end date'));
    const group = await screen.findByRole('group', {
      name: 'Can be redeemed until',
    });
    await userEvent.click(
      within(group).getByRole('button', { name: /Can be redeemed until/ }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Clear' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Save' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).not.toHaveProperty('expiresAt');
    expect(bodies[0]).toMatchObject({ maxRedemptions: 100 });
  });
});

describe('what cannot be changed in place', () => {
  it.each(['DRAFT', 'EXPIRED', 'ARCHIVED'] as const)(
    'is plain text for a voucher that is %s',
    async (status) => {
      renderCard({ ...WELCOME, status });

      expect(await screen.findByText('Welcome spring')).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { description: 'Edit name' }),
      ).not.toBeInTheDocument();
    },
  );

  it('is plain text for a session that may not update vouchers', async () => {
    getAuthToken.mockResolvedValue(sessionWith(['read:vouchers']));
    renderCard();

    expect(await screen.findByText('Welcome spring')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      screen.queryByRole('button', { description: 'Edit name' }),
    ).not.toBeInTheDocument();
  });
});
