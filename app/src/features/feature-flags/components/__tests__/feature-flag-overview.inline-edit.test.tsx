import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import { useTranslation } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { FeatureFlag } from '@/api-client';
import {
  handleGetFeatureFlag,
  handleUpdateFeatureFlag,
} from '@/api-client/msw.gen';
import {
  createTestClient,
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { FeatureFlagDetailContext } from '../feature-flag-detail/context';
import { FeatureFlagDetailOverviewTab } from '../feature-flag-detail/overview-tab';
import { useFeatureFlagDetailContextValue } from '../feature-flag-detail/use-feature-flag-detail-context-value';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const client = vi.hoisted(() => ({ current: undefined as never }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', () => ({
  // The card of the Feature the flag serves offers a link to the dialog that links one.
  Link: () => null,
  useRouteContext: () => ({ queryClient: client.current }),
}));

useBillingTexts();

const rule = {
  name: 'EU rollout',
  rule: 'instance.region == "eu"',
  type: 'basic',
  variant: 'on',
};

const opened = {
  default_variant: { type: 'basic', value: 'on' },
  description: 'Checkout',
  enabled: true,
  event_name: 'feature_flag.evaluated',
  id: 'flag-1',
  metadata: { owner: 'team-checkout' },
  name: 'New checkout',
  slug: 'new-checkout',
  targetings: [],
  type: 'boolean',
  variants: [
    { description: 'On', name: 'on', value: true },
    { description: 'Off', name: 'off', value: false },
  ],
} as unknown as FeatureFlag;

let stored: FeatureFlag;
let updates: unknown[];

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  client.current = createTestClient() as never;
  stored = opened;
  updates = [];
  server.use(
    handleGetFeatureFlag(() => HttpResponse.json(stored)),
    handleUpdateFeatureFlag(async ({ request }) => {
      updates.push(await request.json());

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

function Overview({ featureFlag }: { featureFlag: FeatureFlag }) {
  const { t } = useTranslation();
  const { contextValue } = useFeatureFlagDetailContextValue(
    featureFlag,
    'en-US',
    t,
  );

  return (
    <FeatureFlagDetailContext.Provider value={contextValue}>
      <FeatureFlagDetailOverviewTab />
    </FeatureFlagDetailContext.Provider>
  );
}

const renderOverview = () =>
  renderWithClient(<Overview featureFlag={opened} />, client.current);

async function rename(name: string) {
  await userEvent.click(
    await screen.findByRole('button', { description: 'Edit name' }),
  );
  const input = await screen.findByRole('textbox', { name: 'Name' });
  await userEvent.clear(input);
  await userEvent.type(input, `${name}{Enter}`);
}

// What a flag is, its status and its beta stage are edited in place on its
// Overview tab, one field at a time, on top of the flag as the API holds it.
describe('the Overview tab of a flag', () => {
  it('sends the name on top of the flag as the API holds it now, and says so', async () => {
    renderOverview();
    // Another tab turned the flag off and saved a rule after the page read it.
    stored = {
      ...opened,
      enabled: false,
      targetings: [rule],
    } as unknown as FeatureFlag;

    await rename('Checkout v2');

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toEqual(
      expect.objectContaining({
        enabled: false,
        name: 'Checkout v2',
        slug: 'new-checkout',
        targetings: [rule],
      }),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Name',
        expect.anything(),
      ),
    );
  });

  it('refuses an empty name, and sends nothing', async () => {
    renderOverview();

    await rename(' ');

    expect(await screen.findByText('Name is required.')).toBeInTheDocument();
    expect(updates).toHaveLength(0);
  });

  it('says the flag is gone when it was deleted meanwhile, and does not create it again', async () => {
    renderOverview();
    server.use(
      handleGetFeatureFlag(() =>
        refusal(404, {
          code: 'GetFeatureFlag.NotFound',
          detail: 'The feature flag does not exist',
        }),
      ),
    );

    await rename('Checkout v2');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The feature flag does not exist',
      ),
    );
    expect(updates).toHaveLength(0);
  });

  it('sets the beta stage at the first click, as a key of the metadata', async () => {
    renderOverview();

    await userEvent.click(
      await screen.findByRole('button', { description: 'Edit beta stage' }),
    );
    await userEvent.click(
      await screen.findByRole('button', { name: 'Public beta' }),
    );

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates[0]).toEqual(
      expect.objectContaining({
        metadata: { owner: 'team-checkout', stage: 'public_beta' },
      }),
    );
  });

  it('shows the type and the slug as they are, with no way to change them', async () => {
    renderOverview();

    expect(await screen.findByText('new-checkout')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { description: /slug|type/i }),
    ).not.toBeInTheDocument();
  });
});
