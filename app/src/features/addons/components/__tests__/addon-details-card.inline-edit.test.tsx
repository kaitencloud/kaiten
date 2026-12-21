import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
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
  handleGetBillingCapabilities,
  handleUpdateAddon,
  handleUpdateAddonFamily,
} from '@/api-client/msw.gen';
import {
  refusal,
  renderWithClient,
  sessionToken,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { billingCapabilitiesProfiles } from '../../../../../e2e/app/_support/model/billing-capabilities';
import { AddonDetailsCard } from '../pages/addon-details-card';
import { SEATS_V1 } from './addon-test-support';

const getAuthToken = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast }));

useBillingTexts();

const WRITER = ['read:billing', 'read:addons', 'write:addons'];

// The version as the API holds it: a save reads it again before it writes.
let stored: Addon;
let writes: string[];
let bodies: AddonChanges[];

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  getAuthToken.mockResolvedValue(sessionToken(WRITER));
  stored = SEATS_V1;
  writes = [];
  bodies = [];
  server.use(
    handleGetBillingCapabilities({
      body: billingCapabilitiesProfiles.stackWithAddons(),
    }),
    handleGetAddon(() => HttpResponse.json(stored)),
    handleUpdateAddon(async ({ request }) => {
      const body = (await request.json()) as AddonChanges;
      writes.push('version');
      bodies.push(body);

      return HttpResponse.json({ ...stored, ...body } as Addon);
    }),
  );
});

const renderCard = (addon: Addon = SEATS_V1) =>
  renderWithClient(
    <AddonDetailsCard addon={addon} onDraftDeleted={vi.fn()} />,
  );

const editor = (description: string) =>
  screen.findByRole('button', { description });

async function rename(name: string) {
  await userEvent.click(await editor('Edit name'));
  const input = await screen.findByRole('textbox', { name: 'Name' });
  await userEvent.clear(input);
  await userEvent.type(input, `${name}{Enter}`);
}

// The values of a version are edited in place on its page, one at a time, on top
// of the version as the API holds it when the change is sent.
describe('the details card of an add-on version', () => {
  it('sends the name that was typed on top of the version as the API holds it now, and says it was saved', async () => {
    renderCard();
    // Another tab made another version the default and rewrote the description.
    stored = { ...SEATS_V1, description: 'Edited in another tab', isDefault: false };

    await rename('Extra seats pro');

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      description: 'Edited in another tab',
      isDefault: false,
      maxQuantity: 10,
      name: 'Extra seats pro',
      versionName: '2026',
    });
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Name',
        expect.anything(),
      ),
    );
  });

  it('refuses an empty name in the words of the creation form, and sends nothing', async () => {
    renderCard();

    await userEvent.click(await editor('Edit name'));
    await userEvent.clear(await screen.findByRole('textbox', { name: 'Name' }));

    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(writes).toEqual([]);
  });

  it('says the version is gone when it was deleted meanwhile, and writes nothing', async () => {
    renderCard();
    server.use(
      handleGetAddon(() =>
        refusal(404, {
          code: 'GetAddon.NotFound',
          detail: 'The add-on does not exist',
        }),
      ),
    );

    await rename('Extra seats pro');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The add-on does not exist'),
    );
    expect(writes).toEqual([]);
  });

  it('sends a lower maximum as it is, the API keeping the quantities the instances hold', async () => {
    renderCard();

    await userEvent.click(await editor('Edit maximum quantity'));
    const max = await screen.findByLabelText('Maximum quantity');
    await userEvent.clear(max);
    await userEvent.type(max, '5{Enter}');

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ maxQuantity: 5, name: 'Extra seats' });
  });

  it('lifts the maximum when it is emptied', async () => {
    renderCard();

    await userEvent.click(await editor('Edit maximum quantity'));
    await userEvent.clear(await screen.findByLabelText('Maximum quantity'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).not.toHaveProperty('maxQuantity');
  });

  it('sets how a mid-period increase is billed on the family, and writes no version', async () => {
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
    renderCard();

    await userEvent.click(await editor('Edit mid-period increases'));
    await userEvent.click(
      await screen.findByRole('button', { name: 'Billed from the next boundary' }),
    );

    await waitFor(() => expect(familyBodies).toHaveLength(1));
    expect(familyBodies).toEqual([{ increaseBilling: 'NEXT_BOUNDARY' }]);
    expect(writes).toEqual([`family:${SEATS_V1.familySlug}`]);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Mid-period increases',
        expect.anything(),
      ),
    );
  });

  it('is plain text, with nothing to edit, for a session that may not update add-ons', async () => {
    getAuthToken.mockResolvedValue(sessionToken(['read:billing', 'read:addons']));
    renderCard();

    expect(await screen.findByText('Extra seats')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('button', { description: 'Edit name' })).toBeNull();
    expect(
      screen.queryByRole('button', { description: 'Edit maximum quantity' }),
    ).toBeNull();
  });
});
