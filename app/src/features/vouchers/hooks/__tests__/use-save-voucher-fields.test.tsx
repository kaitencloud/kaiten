import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Voucher, VoucherDraft } from '@/api-client';
import { handleGetVoucher, handleUpdateVoucher } from '@/api-client/msw.gen';
import {
  createTestClient,
  refusal,
  sessionToken,
} from '@/test-fixtures/billing-test-support';
import { buildVoucher } from '../../../../../e2e/app/_support/fixtures';
import { useSaveVoucherFields } from '../use-save-voucher-fields';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));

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
  getAuthToken.mockResolvedValue(
    sessionToken(['read:billing', 'read:vouchers', 'write:vouchers']),
  );
  stored = WELCOME;
  bodies = [];
  server.use(
    handleGetVoucher(() => HttpResponse.json(stored)),
    handleUpdateVoucher(async ({ request }) => {
      const body = (await request.json()) as VoucherDraft;
      bodies.push(body);

      return HttpResponse.json({ ...stored, ...body } as Voucher);
    }),
  );
});

const renderSave = (voucher: Voucher = WELCOME) => {
  const client = createTestClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  return renderHook(() => useSaveVoucherFields(voucher), { wrapper });
};

// A published voucher is changed in place, one member at a time, on top of the
// voucher as the API holds it when the change is sent.
describe('useSaveVoucherFields', () => {
  it('restates the voucher as it is stored with the one member changed, its end to the second', async () => {
    const { result } = renderSave();

    await act(() => result.current({ maxRedemptions: 150 }));

    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      code: 'WELCOME-SPRING-2027',
      description: 'Twenty percent off the base price',
      duration: 'REPEATING',
      durationInPeriods: 3,
      expiresAt: '2999-06-30T23:59:59.000Z',
      maxRedemptions: 150,
      name: 'Welcome spring',
      voucherType: 'PRICE',
    });
  });

  it('keeps what another tab saved since the page read the voucher, and applies the member that was edited', async () => {
    const { result } = renderSave();
    stored = {
      ...WELCOME,
      description: 'Edited in another tab',
      expiresAt: '2999-12-31T23:59:59.000Z',
      maxRedemptions: 250,
    };

    await act(() => result.current({ name: 'Welcome spring 2027' }));

    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      description: 'Edited in another tab',
      expiresAt: '2999-12-31T23:59:59.000Z',
      maxRedemptions: 250,
      name: 'Welcome spring 2027',
    });
  });

  it('takes the end away, and the limit, when they are emptied', async () => {
    const { result } = renderSave();

    await act(() => result.current({ expiresAt: '' }));
    await act(() => result.current({ maxRedemptions: Number.NaN }));

    expect(bodies).toHaveLength(2);
    expect(bodies[0]).not.toHaveProperty('expiresAt');
    expect(bodies[1]).not.toHaveProperty('maxRedemptions');
  });

  it('writes nothing for a voucher deleted since the page read it, and rejects', async () => {
    server.use(
      handleGetVoucher(() =>
        refusal(404, {
          code: 'GetVoucher.NotFound',
          detail: 'The voucher does not exist',
        }),
      ),
    );
    const { result } = renderSave();

    await expect(
      act(() => result.current({ name: 'Welcome spring 2027' })),
    ).rejects.toBeDefined();
    expect(bodies).toEqual([]);
  });
});
