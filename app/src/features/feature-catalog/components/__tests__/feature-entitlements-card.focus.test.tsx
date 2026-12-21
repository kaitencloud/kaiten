import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleUnlinkFeatureFromEntitlement } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  renderEntitlementsCard,
  SEATS,
  serveEntitlementLinks,
  SSO,
  WRITER_WITHOUT_ENTITLEMENTS,
} from './feature-entitlements-card-test-support';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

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

// Where the focus is, when a person works the card with the keyboard. The dialog that links is a
// route, and where the focus goes after it is read end to end, in a browser that lays the page out.

const unlinkButton = (name: string) =>
  screen.findByRole('button', { name: `Unlink ${name}` });

/** Presses Enter on a button the keyboard has reached. */
async function press(
  user: ReturnType<typeof userEvent.setup>,
  button: HTMLElement,
) {
  button.focus();
  await user.keyboard('{Enter}');
}

describe('the focus after an entitlement is unlinked', () => {
  it('goes to the link to the dialog that links an entitlement when the keyboard confirmed, for the row that had it is gone', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard();
    await press(user, await unlinkButton('Seats'));
    const dialog = await screen.findByRole('alertdialog');

    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Seats')).toBeNull());
    expect(
      screen.getByRole('link', { name: 'Link an entitlement' }),
    ).toHaveFocus();
  });

  it('goes to the switch of the ended links when the card offers no link, since that stays on the card', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard(WRITER_WITHOUT_ENTITLEMENTS);
    await press(user, await unlinkButton('Seats'));
    const dialog = await screen.findByRole('alertdialog');

    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Seats')).toBeNull());
    expect(
      screen.getByRole('switch', { name: 'Show ended links' }),
    ).toHaveFocus();
  });

  it('stays on the button of the row when the confirmation is cancelled, or left with Escape', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard();

    await press(user, await unlinkButton('Seats'));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Unlink Seats' })).toHaveFocus(),
    );

    await press(
      user,
      screen.getByRole('button', { name: 'Unlink Single sign-on' }),
    );
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Unlink Single sign-on' }),
      ).toHaveFocus(),
    );
  });
});

describe('the focus after an unlink refused because the link was gone', () => {
  it('goes to the control of the card that stays when the confirmation is cancelled, for the row that had the button is gone', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard();
    await press(user, await unlinkButton('Seats'));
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
    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));
    await within(dialog).findByText(
      'Feature "new-checkout" is not linked to entitlement "seats"',
    );
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Unlink Seats' })).toBeNull(),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(
      screen.getByRole('link', { name: 'Link an entitlement' }),
    ).toHaveFocus();
  });
});
