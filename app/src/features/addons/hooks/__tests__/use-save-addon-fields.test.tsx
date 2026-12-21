import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { HttpResponse } from 'msw';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type {
  Addon,
  AddonChanges,
  AddonFamily,
  AddonFamilyVisibility,
} from '@/api-client';
import {
  handleGetAddon,
  handleUpdateAddon,
  handleUpdateAddonFamily,
} from '@/api-client/msw.gen';
import {
  createTestClient,
  refusal,
  sessionToken,
} from '@/test-fixtures/billing-test-support';
import { buildAddon } from '../../../../../e2e/app/_support/fixtures';
import { useSaveAddonFields } from '../use-save-addon-fields';

const getAuthToken = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));

/** The version on sale: the default of its family. */
const SEATS: Addon = buildAddon({
  description: 'Five more named users a unit',
  familySlug: 'extra-seats',
  isDefault: true,
  maxQuantity: 10,
  name: 'Extra seats',
  slug: 'extra-seats',
  versionName: '2026',
});

// The version as the API holds it: a save reads it again before it writes.
let stored: Addon;
let writes: string[];
let bodies: AddonChanges[];

beforeEach(() => {
  getAuthToken.mockResolvedValue(
    sessionToken(['read:billing', 'read:addons', 'write:addons']),
  );
  stored = SEATS;
  writes = [];
  bodies = [];
  server.use(
    handleGetAddon(() => HttpResponse.json(stored)),
    handleUpdateAddon(async ({ params, request }) => {
      const body = (await request.json()) as AddonChanges;
      writes.push(`version:${String(params.addonSlug)}`);
      bodies.push(body);

      return HttpResponse.json({ ...stored, ...body } as Addon);
    }),
  );
});

const renderSave = (addon: Addon = SEATS) => {
  const client = createTestClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );

  return renderHook(() => useSaveAddonFields(addon), { wrapper });
};

// The values of a version are edited in place, one at a time: the version's on top
// of the version as the API holds it, how a mid-period increase is billed on the
// family, alone.
describe('useSaveAddonFields', () => {
  it('restates the version with the one member changed, the default flag as it stands', async () => {
    const { result } = renderSave();

    await act(() => result.current.saveFields({ maxQuantity: 5 }));

    expect(bodies).toEqual([
      {
        description: 'Five more named users a unit',
        isDefault: true,
        maxQuantity: 5,
        name: 'Extra seats',
        versionName: '2026',
      },
    ]);
  });

  it('keeps the default and the description another tab saved meanwhile, and applies the name that was edited', async () => {
    const { result } = renderSave();
    // Another tab made another version the default and rewrote the description.
    stored = {
      ...SEATS,
      description: 'Edited in another tab',
      isDefault: false,
    };

    await act(() => result.current.saveFields({ name: 'Extra seats pro' }));

    expect(bodies).toEqual([
      {
        description: 'Edited in another tab',
        isDefault: false,
        maxQuantity: 10,
        name: 'Extra seats pro',
        versionName: '2026',
      },
    ]);
  });

  it('lifts the maximum, and gives the version back the name the API makes, when they are emptied', async () => {
    const { result } = renderSave();

    await act(() =>
      result.current.saveFields({
        maxQuantity: undefined,
        versionName: undefined,
      }),
    );

    expect(bodies).toHaveLength(1);
    expect(bodies[0]).not.toHaveProperty('maxQuantity');
    expect(bodies[0]).not.toHaveProperty('versionName');
  });

  it('writes nothing for a version deleted since the page read it, and rejects', async () => {
    server.use(
      handleGetAddon(() =>
        refusal(404, {
          code: 'GetAddon.NotFound',
          detail: 'The add-on does not exist',
        }),
      ),
    );
    const { result } = renderSave();

    await expect(
      act(() => result.current.saveFields({ description: 'More' })),
    ).rejects.toBeDefined();
    expect(writes).toEqual([]);
  });

  it('sets how a mid-period increase is billed on the family, alone, and writes no version', async () => {
    const familyBodies: AddonFamilyVisibility[] = [];
    server.use(
      handleUpdateAddonFamily(async ({ params, request }) => {
        writes.push(`family:${String(params.familySlug)}`);
        familyBodies.push((await request.json()) as AddonFamilyVisibility);

        return HttpResponse.json({
          currentVersion: null,
          id: 'family',
          increaseBilling: 'NEXT_BOUNDARY',
          isPublic: false,
          lastVersion: 1,
          slug: 'extra-seats',
          versions: [],
        } satisfies AddonFamily);
      }),
    );
    const { result } = renderSave();

    await act(() => result.current.saveIncreaseBilling('NEXT_BOUNDARY'));

    expect(writes).toEqual(['family:extra-seats']);
    expect(familyBodies).toEqual([{ increaseBilling: 'NEXT_BOUNDARY' }]);
  });

  it('rejects with the refusal of the family, and writes no version', async () => {
    server.use(
      handleUpdateAddonFamily(() =>
        refusal(404, {
          code: 'UpdateAddonFamily.NotFound',
          detail: 'The family does not exist',
        }),
      ),
    );
    const { result } = renderSave();

    await expect(
      act(() => result.current.saveIncreaseBilling('NEXT_BOUNDARY')),
    ).rejects.toBeDefined();
    expect(writes).toEqual([]);
  });
});
