import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { License } from '@/api-client';
import {
  handleGetInstances,
  handleGetLicense,
  handleGetLicenseEntitlements,
  handleGetLicenses,
  handleListLicenseFamilies,
  handleUpdateLicense,
} from '@/api-client/msw.gen';
import { refusal } from '@/test-fixtures/billing-test-support';
import { useSaveLicenseCommercialFields } from '../use-save-license-commercial-fields';

const opened = {
  createdAt: '2026-06-11T12:00:00Z',
  description: 'Standard',
  familyId: 'family-standard',
  id: 'standard',
  isDefault: true,
  lifecycleState: 'PUBLISHED',
  name: 'Standard',
  pricingType: 'PAID',
  requiresPaymentMethod: false,
  slug: 'standard',
  trialPeriodDays: 14,
  type: 'PAID',
  updatedAt: '2026-06-11T12:00:00Z',
  version: '1',
  versionName: 'Version - 1',
} as License;

let queryClient: QueryClient;
let stored: License;
let updates: Array<{ body: unknown; licenseSlug: string }>;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { mutations: { retry: false }, queries: { retry: false } },
  });
  stored = opened;
  updates = [];
  server.use(
    handleGetLicense(() => HttpResponse.json(stored)),
    // What a save reads again afterwards.
    handleGetLicenses({ body: { hasMore: false, items: [] } }),
    handleGetInstances({ body: { hasMore: false, items: [] } }),
    handleListLicenseFamilies({ body: { hasMore: false, items: [] } }),
    handleGetLicenseEntitlements({ body: { hasMore: false, items: [] } }),
    handleUpdateLicense(async ({ params, request }) => {
      updates.push({
        body: await request.json(),
        licenseSlug: params.licenseSlug,
      });

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

const renderSave = (license: License = opened) =>
  renderHook(() => useSaveLicenseCommercialFields(license), { wrapper });

// The commercial terms of a version are edited in place on its card, one at a
// time, on top of the version as the API holds it when the change is sent.
describe('useSaveLicenseCommercialFields', () => {
  it('sends the term that was changed and leaves the default and the name where another tab put them', async () => {
    const { result } = renderSave();
    // Another tab made another version the default and renamed this one.
    stored = { ...stored, isDefault: false, name: 'Standard (renamed)' };

    await act(() => result.current({ trialPeriodDays: '7' }));

    expect(updates).toEqual([
      {
        body: {
          description: 'Standard',
          isDefault: false,
          name: 'Standard (renamed)',
          pricingType: 'PAID',
          requiresPaymentMethod: false,
          trialPeriodDays: 7,
          type: 'PAID',
          versionName: 'Version - 1',
        },
        licenseSlug: 'standard',
      },
    ]);
  });

  it('keeps the terms another tab saved for the terms this one did not touch', async () => {
    const { result } = renderSave();
    stored = {
      ...stored,
      selfServeCtaUrl: 'https://acme.test/contact',
      trialPeriodDays: 30,
    };

    await act(() => result.current({ requiresPaymentMethod: true }));

    expect(updates).toEqual([
      {
        body: expect.objectContaining({
          requiresPaymentMethod: true,
          selfServeCtaUrl: 'https://acme.test/contact',
          trialPeriodDays: 30,
        }),
        licenseSlug: 'standard',
      },
    ]);
  });

  it('clears a trial with 0 and a call-to-action URL with the empty string, which is how the API empties them', async () => {
    const sold = { ...opened, selfServeCtaUrl: 'https://acme.test/contact' };
    stored = sold;
    const { result } = renderSave(sold);

    await act(() => result.current({ trialPeriodDays: '' }));
    await act(() => result.current({ selfServeCtaUrl: '' }));

    expect(updates.map(({ body }) => body)).toEqual([
      expect.objectContaining({ trialPeriodDays: 0 }),
      expect.objectContaining({ selfServeCtaUrl: '' }),
    ]);
  });

  it('writes nothing for a version deleted since the page read it', async () => {
    const { result } = renderSave();
    server.use(
      handleGetLicense(() =>
        refusal(404, {
          code: 'GetLicense.NotFound',
          detail: 'The license does not exist',
        }),
      ),
    );

    await expect(
      act(() => result.current({ trialPeriodDays: '7' })),
    ).rejects.toBeDefined();
    expect(updates).toEqual([]);
  });
});
