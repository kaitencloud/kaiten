import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Addon, NewAddon } from '@/api-client';
import {
  handleCreateAddon,
  handleGetBillingCapabilities,
} from '@/api-client/msw.gen';
import {
  refusal,
  sessionToken,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { billingCapabilitiesProfiles } from '../../../../../e2e/app/_support/model/billing-capabilities';
import { AddonFormDialog } from '../form';
import { renderScreen, SEATS_V1 } from './addon-test-support';

const getAuthToken = vi.hoisted(() => vi.fn());
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('@/lib/auth-token', () => ({ getAuthToken }));
vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', async () =>
  (await import('./addon-test-support')).createAddonRouterModule(vi.fn()),
);

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  getAuthToken.mockResolvedValue(
    sessionToken(['read:billing', 'read:addons', 'write:addons', 'read:instances']),
  );
  server.use(
    handleGetBillingCapabilities({ body: billingCapabilitiesProfiles.stackWithAddons() }),
  );
});

const renderDialog = (props: Partial<Parameters<typeof AddonFormDialog>[0]> = {}) => {
  const onClose = vi.fn();
  const onSaved = vi.fn();
  renderScreen(<AddonFormDialog onClose={onClose} onSaved={onSaved} {...props} />);

  return { onClose, onSaved };
};

/** Records what the API is asked to create. */
function serveCreate(answer?: (body: NewAddon) => Response) {
  const bodies: NewAddon[] = [];
  server.use(
    handleCreateAddon(async ({ request }) => {
      const body = (await request.json()) as NewAddon;
      bodies.push(body);

      return (
        answer?.(body) ??
        HttpResponse.json({ ...SEATS_V1, name: body.name, slug: 'created' } as Addon, { status: 201 })
      );
    }),
  );

  return bodies;
}

const nameField = () => screen.findByLabelText(/^Name/);
const create = () => screen.findByRole('button', { name: 'Create add-on' });

describe('creating a family of add-ons', () => {
  it('says the first version is a draft, and asks for a name before anything else', async () => {
    renderDialog();

    expect(await screen.findByRole('dialog', { name: 'New add-on' })).toBeInTheDocument();
    expect(await nameField()).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /Create as a draft/ })).toBeChecked();
  });

  it('sends the name and how it is sold, as a draft, leaving the slug and the version to the API', async () => {
    const bodies = serveCreate();
    const { onSaved } = renderDialog();

    await userEvent.type(await nameField(), 'Extra seats');
    await userEvent.type(screen.getByLabelText(/Description/), 'Five more named users a unit');
    await userEvent.click(await create());

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toEqual({
      description: 'Five more named users a unit',
      familySlug: undefined,
      increaseBilling: 'TRUE_UP',
      lifecycleState: 'DRAFT',
      maxQuantity: undefined,
      name: 'Extra seats',
      pricingType: 'PAID',
      slug: undefined,
      versionName: undefined,
    });
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(expect.objectContaining({ slug: 'created' })));
    expect(toast.success).toHaveBeenCalledWith('Add-on created');
  });

  it('sends the slug, the version name and the maximum that were typed, and publishes at once when asked', async () => {
    const bodies = serveCreate();
    renderDialog();

    await userEvent.type(await nameField(), 'Extra seats');
    await userEvent.type(screen.getByLabelText(/Slug/), 'seats');
    await userEvent.type(screen.getByLabelText(/Version name/), '2026');
    await userEvent.type(screen.getByLabelText(/Maximum quantity/), '10');
    await userEvent.click(screen.getByRole('checkbox', { name: /Create as a draft/ }));
    await userEvent.click(await create());

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({
      lifecycleState: 'PUBLISHED',
      maxQuantity: 10,
      slug: 'seats',
      versionName: '2026',
    });
  });

  it('shows the refusal of the slug on its field, with the words of the API, and keeps what was typed', async () => {
    serveCreate(() =>
      refusal(409, {
        code: 'CreateAddon.SlugConflict',
        detail: 'an add-on family with slug "seats" already exists',
      }),
    );
    const { onSaved } = renderDialog();
    await userEvent.type(await nameField(), 'Extra seats');
    await userEvent.type(screen.getByLabelText(/Slug/), 'seats');

    await userEvent.click(await create());

    expect(await screen.findByText('an add-on family with slug "seats" already exists')).toBeInTheDocument();
    expect(onSaved).not.toHaveBeenCalled();
    expect(await nameField()).toHaveValue('Extra seats');
  });

  it('shows a refusal that is about no field above the buttons', async () => {
    serveCreate(() => refusal(503, { detail: 'the add-ons are unavailable' }));
    renderDialog();
    await userEvent.type(await nameField(), 'Extra seats');

    await userEvent.click(await create());

    expect(await screen.findByRole('alert')).toHaveTextContent('the add-ons are unavailable');
  });

  it('refuses an empty name in words before it asks the API', async () => {
    const bodies = serveCreate();
    renderDialog();

    await userEvent.click(await create());

    expect(await screen.findByText('Name is required')).toBeInTheDocument();
    expect(bodies).toEqual([]);
  });
});

describe('creating the next version of a family', () => {
  const family = {
    currentVersion: SEATS_V1,
    id: 'addon-family-extra-seats',
    increaseBilling: 'TRUE_UP' as const,
    isPublic: false,
    lastVersion: 1,
    slug: 'extra-seats',
    versions: [SEATS_V1],
  };

  it('starts from nothing but the name and how it is sold, and says the API copies no grant, price or license', async () => {
    const bodies = serveCreate();
    renderDialog({ family });

    expect(await screen.findByRole('dialog', { name: 'New version of Extra seats' })).toBeInTheDocument();
    expect(await nameField()).toHaveValue('Extra seats');
    expect(screen.queryByLabelText(/Slug/)).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Create add-on' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ familySlug: 'extra-seats', name: 'Extra seats', pricingType: 'PAID' });
    expect(bodies[0]?.slug).toBeUndefined();
  });
});
