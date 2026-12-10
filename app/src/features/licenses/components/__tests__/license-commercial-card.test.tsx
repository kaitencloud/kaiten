import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { License } from '@/api-client';
import {
  handleGetBillingCapabilities,
  handleGetInstances,
  handleGetLicense,
  handleGetLicenseEntitlements,
  handleGetLicenses,
  handleListLicenseFamilies,
  handleUpdateLicense,
} from '@/api-client/msw.gen';
import { type GrantedScopes, grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  createTestClient,
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { billingCapabilitiesProfiles } from '../../../../../e2e/app/_support/model/billing-capabilities';
import { LicenseCommercialCard } from '../commercial';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

const license = (overrides: Partial<License> = {}): License =>
  ({
    description: 'Pro',
    id: 'license-pro-v2',
    isDefault: false,
    name: 'Pro',
    pricingType: 'PAID',
    requiresPaymentMethod: true,
    slug: 'pro-v2',
    trialPeriodDays: 14,
    type: 'PAID',
    version: '2',
    versionName: 'Pro 2',
    ...overrides,
  }) as License;

let stored: License;
let updates: unknown[];

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  stored = license();
  updates = [];
  server.use(
    handleGetLicense(() => HttpResponse.json(stored)),
    // What a save reads again afterwards.
    handleGetLicenses({ body: { hasMore: false, items: [] } }),
    handleGetInstances({ body: { hasMore: false, items: [] } }),
    handleListLicenseFamilies({ body: { hasMore: false, items: [] } }),
    handleGetLicenseEntitlements({ body: { hasMore: false, items: [] } }),
    handleUpdateLicense(async ({ request }) => {
      updates.push(await request.json());

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

type RenderOptions = {
  billing?: boolean;
  /** `null`: the token says nothing of scopes, and every action is offered. */
  scopes?: GrantedScopes;
};

function renderCard(
  value: License,
  { billing = true, scopes = null }: RenderOptions = {},
) {
  server.use(
    handleGetBillingCapabilities({
      body: billing
        ? billingCapabilitiesProfiles.stack()
        : billingCapabilitiesProfiles.disabled(),
    }),
  );
  const client = createTestClient();
  client.setQueryData(grantedScopesQueryKey, scopes);

  return renderWithClient(<LicenseCommercialCard license={value} />, client);
}

async function editTrial(days: string) {
  await userEvent.click(
    await screen.findByRole('button', { description: 'Edit free trial' }),
  );
  const input = await screen.findByRole('textbox', { name: 'Free trial' });
  await userEvent.clear(input);
  await userEvent.type(input, `${days}{Enter}`);
}

describe('LicenseCommercialCard', () => {
  it('says how the version is sold', async () => {
    renderCard(license({ selfServeCtaUrl: 'https://acme.test/contact' }));

    expect(await screen.findByText('Commercial terms')).toBeInTheDocument();
    expect(screen.getByText('Paid')).toBeInTheDocument();
    expect(screen.getByText('14 days')).toBeInTheDocument();
    expect(screen.getByText('Captured at sign-up')).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'https://acme.test/contact' }),
    ).toHaveAttribute('href', 'https://acme.test/contact');
  });

  it('reads a version with no trial and no URL as having none', async () => {
    renderCard(
      license({
        pricingType: 'CUSTOM',
        requiresPaymentMethod: false,
        selfServeCtaUrl: undefined,
        trialPeriodDays: 0,
      }),
    );

    expect(await screen.findByText('No trial')).toBeInTheDocument();
    expect(screen.getByText('Custom')).toBeInTheDocument();
    expect(screen.getByText('Not required')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /^https?:/ }),
    ).not.toBeInTheDocument();
  });

  // The API only takes an http(s) URL, and a link is made of nothing else: what
  // the API sent in any other scheme is shown, and cannot be followed.
  it('does not make a link of a URL that is not http or https', async () => {
    renderCard(license({ selfServeCtaUrl: 'javascript:alert(1)' }));

    expect(await screen.findByText('javascript:alert(1)')).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'javascript:alert(1)' }),
    ).not.toBeInTheDocument();
  });

  it('saves a trial typed in place on top of the version as the API holds it, and says so', async () => {
    renderCard(license());
    // Another tab renamed the version after the page read it.
    stored = license({ name: 'Pro (renamed)' });

    await editTrial('30');

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates).toEqual([
      {
        description: 'Pro',
        isDefault: false,
        name: 'Pro (renamed)',
        pricingType: 'PAID',
        requiresPaymentMethod: true,
        trialPeriodDays: 30,
        type: 'PAID',
        versionName: 'Pro 2',
      },
    ]);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Free trial',
        expect.anything(),
      ),
    );
  });

  it('refuses a trial the form refused, and sends nothing', async () => {
    renderCard(license());

    await editTrial('366');

    expect(await screen.findByText('Must be 365 or less')).toBeInTheDocument();
    expect(updates).toHaveLength(0);
  });

  it('says the version is gone when it was deleted meanwhile, and writes nothing', async () => {
    renderCard(license());
    server.use(
      handleGetLicense(() =>
        refusal(404, {
          code: 'GetLicense.NotFound',
          detail: 'The license does not exist',
        }),
      ),
    );

    await editTrial('30');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The license does not exist'),
    );
    expect(updates).toHaveLength(0);
    // The trial the version has is shown again.
    expect(await screen.findByText('14 days')).toBeInTheDocument();
  });

  it('reads as plain text for a session that may not write licenses', async () => {
    renderCard(license(), { scopes: ['read:licenses'] });

    expect(await screen.findByText('14 days')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { description: 'Edit free trial' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('is not there where billing is not', async () => {
    const { client } = renderCard(license(), { billing: false });

    // Billing is read once: the answer has to be in before saying nothing.
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByText('Commercial terms')).not.toBeInTheDocument();
  });
});
