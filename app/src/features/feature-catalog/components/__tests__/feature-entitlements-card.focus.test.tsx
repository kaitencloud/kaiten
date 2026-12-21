import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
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
