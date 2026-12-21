import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleUnlinkFeatureFromFlag } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  GATE,
  renderFlagsCard,
  ROLLOUT,
  serveFlagLinks,
  WRITER_WITHOUT_FLAGS,
} from './feature-flags-card-test-support';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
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
async function press(user: ReturnType<typeof userEvent.setup>, button: HTMLElement) {
  button.focus();
  await user.keyboard('{Enter}');
}

describe('the focus after a flag is unlinked', () => {
  it('goes to the link to the dialog that links a flag when the keyboard confirmed, for the row that had it is gone', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE, ROLLOUT] });
    renderFlagsCard();
    await press(user, await unlinkButton('Checkout gate'));
    const dialog = await screen.findByRole('alertdialog');

    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Checkout gate')).toBeNull());
    expect(screen.getByRole('link', { name: 'Link a flag' })).toHaveFocus();
  });

  it('goes to the switch of the ended links when the card offers no link, since that stays on the card', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE, ROLLOUT] });
    renderFlagsCard(WRITER_WITHOUT_FLAGS);
    await press(user, await unlinkButton('Checkout gate'));
    const dialog = await screen.findByRole('alertdialog');

    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.queryByText('Checkout gate')).toBeNull());
    expect(
      screen.getByRole('switch', { name: 'Show ended links' }),
    ).toHaveFocus();
  });

  it('stays on the button of the row when the confirmation is cancelled, or left with Escape', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE, ROLLOUT] });
    renderFlagsCard();

    await press(user, await unlinkButton('Checkout gate'));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Unlink Checkout gate' })).toHaveFocus(),
    );

    await press(user, screen.getByRole('button', { name: 'Unlink Checkout rollout' }));
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Unlink Checkout rollout' })).toHaveFocus(),
    );
  });
});

describe('the focus after an unlink refused because the link was gone', () => {
  it('goes to the control of the card that stays when the confirmation is cancelled, for the row that had the button is gone', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE, ROLLOUT] });
    renderFlagsCard();
    await press(user, await unlinkButton('Checkout gate'));
    // Someone else unlinked it first: the list no longer holds it.
    serveFlagLinks({ links: [ROLLOUT] });
    server.use(
      handleUnlinkFeatureFromFlag(() =>
        refusal(404, {
          code: 'UnlinkFeatureFromFlag.NotLinked',
          detail: 'Feature "new-checkout" is not linked to flag "checkout-gate"',
        }),
      ),
    );
    const dialog = await screen.findByRole('alertdialog');
    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));
    await within(dialog).findByText(
      'Feature "new-checkout" is not linked to flag "checkout-gate"',
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Unlink Checkout gate' }),
      ).toBeNull(),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('link', { name: 'Link a flag' })).toHaveFocus();
  });
});
