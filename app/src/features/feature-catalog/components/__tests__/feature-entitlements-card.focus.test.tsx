import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleUnlinkFeatureFromEntitlement } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  ENTITLEMENTS,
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

// Where the focus is, when a person works the card with the keyboard.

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

describe('the focus in the dialog that links an entitlement', () => {
  it('opens on the picker of the entitlement, the required field', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ entitlements: ENTITLEMENTS, links: [SEATS] });
    renderEntitlementsCard();

    await user.click(
      await screen.findByRole('button', { name: 'Link an entitlement' }),
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Link an entitlement',
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: /^Entitlement / }),
      ).toHaveFocus(),
    );
  });
});

describe('the focus after an entitlement is unlinked', () => {
  it('goes to the button that links an entitlement when the keyboard confirmed, for the row that had it is gone', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderEntitlementsCard();
    await press(user, await unlinkButton('Seats'));
    const dialog = await screen.findByRole('alertdialog');

    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Seats')).toBeNull());
    expect(
      screen.getByRole('button', { name: 'Link an entitlement' }),
    ).toHaveFocus();
  });

  it('goes to the switch of the ended links when no button links, since that stays on the card', async () => {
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

describe('the focus when the button that links an entitlement goes away', () => {
  const [seats, , , , apiCalls] = ENTITLEMENTS;

  async function linkApiCalls(user: ReturnType<typeof userEvent.setup>) {
    await press(
      user,
      await screen.findByRole('button', { name: 'Link an entitlement' }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: 'Link an entitlement',
    });
    await user.click(
      await within(dialog).findByRole('button', { name: /^Entitlement / }),
    );
    await user.click(await screen.findByRole('option', { name: /API calls/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Link' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Link an entitlement' }),
      ).toBeNull(),
    );
  }

  it('goes to the switch of the ended links once the last entitlement there was to link is linked', async () => {
    const user = userEvent.setup();
    // Two entitlements in the organization, one of them linked already: linking the other leaves
    // nothing to link, so the button that opened the dialog is gone when the dialog closes.
    serveEntitlementLinks({ entitlements: [seats!, apiCalls!], links: [SEATS] });
    renderEntitlementsCard();

    await linkApiCalls(user);

    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Link an entitlement' }),
      ).toBeNull(),
    );
    expect(
      screen.getByRole('switch', { name: 'Show ended links' }),
    ).toHaveFocus();
  });

  it('goes to the button that links an entitlement when others are left', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    renderEntitlementsCard();

    await linkApiCalls(user);

    expect(
      screen.getByRole('button', { name: 'Link an entitlement' }),
    ).toHaveFocus();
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
      screen.getByRole('button', { name: 'Link an entitlement' }),
    ).toHaveFocus();
  });
});
