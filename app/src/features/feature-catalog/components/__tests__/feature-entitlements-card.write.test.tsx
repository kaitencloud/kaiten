import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleUnlinkFeatureFromEntitlement,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  renderEntitlementsCard,
  SEATS,
  serveEntitlementLinks,
  SSO,
} from './feature-entitlements-card-test-support';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
const rollout = vi.hoisted(() => ({ available: true }));

vi.mock('@/domains/ai-credits/use-ai-access', () => ({
  useAiAccess: () => ({
    allows: () => rollout.available,
    available: rollout.available,
    isPending: false,
  }),
}));

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

beforeEach(() => {
  rollout.available = true;
  toast.error.mockReset();
  toast.success.mockReset();
});

describe('unlinking an entitlement', () => {
  it('asks first, and says the link ends and stays in the history of the Feature', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    renderEntitlementsCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink Seats' }),
    );

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Unlink Seats?',
    });
    expect(dialog).toHaveTextContent(
      'The link ends. It stays in the history of this feature, and the entitlement can be linked again.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(served.writes).toEqual([]);
  });

  it('unlinks the entitlement once confirmed, says so, and takes the row away', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink Seats' }),
    );
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Unlink',
      }),
    );

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(served.writes).toEqual([{ entitlement: 'seats', method: 'DELETE' }]);
    expect(toast.success).toHaveBeenCalledWith('Unlinked from Seats');
    await waitFor(() => expect(screen.queryByText('Seats')).toBeNull());
    expect(screen.getByText('Single sign-on')).toBeVisible();
  });

  it('shows a refusal in the confirmation, which stays open, even when the row is gone behind it', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard();
    await user.click(
      await screen.findByRole('button', { name: 'Unlink Seats' }),
    );
    // Someone else unlinked it first: the list no longer holds it.
    serveEntitlementLinks({ links: [SSO] });
    server.use(
      handleUnlinkFeatureFromEntitlement(() =>
        refusal(404, {
          code: 'UnlinkFeatureFromEntitlement.NotLinked',
          detail: 'Feature "new-checkout" is not linked to entitlement "seats"',
        }),
      ),
    );
    const dialog = await screen.findByRole('alertdialog');

    await user.click(within(dialog).getByRole('button', { name: 'Unlink' }));

    expect(
      await within(dialog).findByText(
        'Feature "new-checkout" is not linked to entitlement "seats"',
      ),
    ).toBeVisible();
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Unlink Seats' })).toBeNull(),
    );
  });
});
