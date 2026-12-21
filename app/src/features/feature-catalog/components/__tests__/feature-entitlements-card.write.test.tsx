import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleLinkFeatureToEntitlement,
  handleUnlinkFeatureFromEntitlement,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  ENTITLEMENTS,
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

type User = ReturnType<typeof userEvent.setup>;

async function openDialog(user: User) {
  await user.click(
    await screen.findByRole('button', { name: 'Link an entitlement' }),
  );

  return screen.findByRole('dialog', { name: 'Link an entitlement' });
}

/** Opens the list of entitlements of the dialog and returns the names it offers. */
async function offeredEntitlements(user: User) {
  await user.click(
    await screen.findByRole('button', { name: /^Entitlement / }),
  );

  return (await screen.findAllByRole('option')).map(
    (option) => option.textContent,
  );
}

async function chooseEntitlement(user: User, search: string, name: RegExp) {
  await user.click(
    await screen.findByRole('button', { name: /^Entitlement / }),
  );
  await user.type(
    await screen.findByPlaceholderText('Search by name or slug'),
    search,
  );
  await user.click(await screen.findByRole('option', { name }));
}

describe('linking an entitlement', () => {
  it('offers the entitlements the Feature is not linked to, by name and slug, and neither a combined one nor one with no slug', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard();
    await openDialog(user);

    expect(await offeredEntitlements(user)).toEqual([
      'Audit retention (audit-retention)',
      'AI credits (ai-credits)',
      'API calls (api-calls)',
      'Import rows (import-rows)',
    ]);
  });

  it('leaves out the AI credit entitlements while AI is not available, as the API does not list them then', async () => {
    const user = userEvent.setup();
    rollout.available = false;
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard();
    await openDialog(user);

    expect(await offeredEntitlements(user)).toEqual([
      'Audit retention (audit-retention)',
      'API calls (api-calls)',
      'Import rows (import-rows)',
    ]);
  });

  it('searches the entitlements by name or by slug', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    renderEntitlementsCard();
    await openDialog(user);
    await user.click(
      await screen.findByRole('button', { name: /^Entitlement / }),
    );

    await user.type(
      await screen.findByPlaceholderText('Search by name or slug'),
      'import-r',
    );

    await waitFor(() =>
      expect(
        screen.getAllByRole('option').map((option) => option.textContent),
      ).toEqual(['Import rows (import-rows)']),
    );
  });

  it('is not offered when every entitlement that can be linked is linked already', async () => {
    serveEntitlementLinks({
      entitlements: ENTITLEMENTS.slice(0, 2),
      links: [SEATS, SSO],
    });
    renderEntitlementsCard();

    await screen.findByText('Seats');
    await screen.findByText('Single sign-on');
    expect(
      screen.queryByRole('button', { name: 'Link an entitlement' }),
    ).toBeNull();
  });

  it('is not offered when the only entitlement left is a combined one', async () => {
    serveEntitlementLinks({
      entitlements: [ENTITLEMENTS[0]!, ENTITLEMENTS[6]!],
      links: [SEATS],
    });
    renderEntitlementsCard();

    await screen.findByText('Seats');
    expect(
      screen.queryByRole('button', { name: 'Link an entitlement' }),
    ).toBeNull();
  });

  it('links the entitlement, closes, says so and shows the new row at once', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    renderEntitlementsCard();
    await openDialog(user);

    await chooseEntitlement(user, 'audit', /Audit retention/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Link an entitlement' }),
      ).toBeNull(),
    );
    expect(served.writes).toEqual([
      { entitlement: 'audit-retention', method: 'PUT' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Linked to Audit retention');
    expect(await screen.findByText('Audit retention')).toBeVisible();
  });

  it('cannot be sent before an entitlement is chosen', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    renderEntitlementsCard();
    await openDialog(user);

    expect(screen.getByRole('button', { name: 'Link' })).toBeDisabled();
    expect(served.writes).toEqual([]);
  });

  it('keeps an AI credit entitlement refused because AI was switched off since the picker was read in the dialog, in the API words, which stays open', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    server.use(
      handleLinkFeatureToEntitlement(({ params }) =>
        params.entitlementSlug === 'ai-credits'
          ? refusal(403, {
              code: 'AIUsage.Disabled',
              detail: 'AI usage is disabled for this organization',
            })
          : undefined,
      ),
    );
    renderEntitlementsCard();
    const dialog = await openDialog(user);

    await chooseEntitlement(user, 'ai', /AI credits/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      await within(dialog).findByText(
        'AI usage is disabled for this organization',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('dialog', { name: 'Link an entitlement' }),
    ).toBeVisible();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.queryByText('AI credits')).toBeNull();

    // Another entitlement can be chosen and sent from the same dialog.
    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Link an entitlement' }),
      ).toBeNull(),
    );
    expect(served.writes.map((write) => write.entitlement)).toEqual([
      'api-calls',
    ]);
  });

  it('shows a combined entitlement the API refuses on the field, in the API words', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    server.use(
      handleLinkFeatureToEntitlement(() =>
        refusal(422, {
          code: 'LinkFeatureToEntitlement.EntitlementIsCombined',
          detail:
            'a combined entitlement is not granted, so a Feature cannot be linked to it: link its sources',
        }),
      ),
    );
    renderEntitlementsCard();
    const dialog = await openDialog(user);

    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      await within(dialog).findByText(
        'a combined entitlement is not granted, so a Feature cannot be linked to it: link its sources',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('dialog', { name: 'Link an entitlement' }),
    ).toBeVisible();
  });

  it('says an entitlement that is gone no longer exists, in the console words, and reads the entitlements again', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    server.use(
      handleLinkFeatureToEntitlement(() =>
        refusal(404, {
          code: 'LinkFeatureToEntitlement.EntitlementNotFound',
          detail: 'Entitlement "api-calls" not found',
        }),
      ),
    );
    renderEntitlementsCard();
    const dialog = await openDialog(user);

    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      await within(dialog).findByText('This entitlement no longer exists.'),
    ).toBeVisible();
    await waitFor(() => expect(served.entitlementReads.count).toBe(2));
  });

  it('shows a refusal no field is to blame for in an alert of the dialog, which stays open', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    server.use(
      handleLinkFeatureToEntitlement(() =>
        refusal(404, {
          code: 'LinkFeatureToEntitlement.NotFound',
          detail: 'Feature "new-checkout" not found',
        }),
      ),
    );
    renderEntitlementsCard();
    const dialog = await openDialog(user);

    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      await within(dialog).findByText('Feature "new-checkout" not found'),
    ).toBeVisible();
    expect(
      screen.getByRole('dialog', { name: 'Link an entitlement' }),
    ).toBeVisible();
  });

  it('sends once when the button is pressed twice in a frame', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    renderEntitlementsCard();
    await openDialog(user);
    await chooseEntitlement(user, 'api', /API calls/);

    await user.dblClick(screen.getByRole('button', { name: 'Link' }));

    await waitFor(() => expect(served.writes).toHaveLength(1));
  });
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
