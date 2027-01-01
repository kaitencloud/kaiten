import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleUnlinkFeatureFromRelease } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  renderReleasesCard,
  serveReleaseLinks,
  V140,
  V160,
  WRITER_WITHOUT_RELEASES,
} from './feature-releases-card-test-support';

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

// Where the focus is, when a person works the card with the keyboard. The dialog that links is a
// route, and where the focus goes after it is read end to end, in a browser that lays the page out.

const unlinkButton = (version: string) =>
  screen.findByRole('button', { name: `Unlink ${version}` });

/** Presses Enter on a button the keyboard has reached. */
async function press(
  user: ReturnType<typeof userEvent.setup>,
  button: HTMLElement,
) {
  button.focus();
  await user.keyboard('{Enter}');
}

describe('the focus after a Release is unlinked', () => {
  it('goes to the link to the dialog that links a Release when the keyboard confirmed, for the row that had it is gone', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V160, V140] });
    renderReleasesCard();
    await press(user, await unlinkButton('v1.6.0'));
    const dialog = await screen.findByRole('alertdialog');

    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.queryByText('v1.6.0')).toBeNull());
    expect(screen.getByRole('link', { name: 'Link a release' })).toHaveFocus();
  });

  it('goes to the switch of the ended links when the card offers no link, since that stays on the card', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V160, V140] });
    renderReleasesCard(WRITER_WITHOUT_RELEASES);
    await press(user, await unlinkButton('v1.6.0'));
    const dialog = await screen.findByRole('alertdialog');

    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(screen.queryByText('v1.6.0')).toBeNull());
    expect(
      screen.getByRole('switch', { name: 'Show ended links' }),
    ).toHaveFocus();
  });

  it('stays on the button of the row when the confirmation is cancelled, or left with Escape', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V160, V140] });
    renderReleasesCard();

    await press(user, await unlinkButton('v1.6.0'));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Unlink v1.6.0' }),
      ).toHaveFocus(),
    );

    await press(user, screen.getByRole('button', { name: 'Unlink v1.4.0' }));
    await screen.findByRole('alertdialog');
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Unlink v1.4.0' }),
      ).toHaveFocus(),
    );
  });
});

describe('the focus after an unlink of a Release refused because the link was gone', () => {
  it('goes to the control of the card that stays when the confirmation is cancelled, for the row that had the button is gone', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V160, V140] });
    renderReleasesCard();
    await press(user, await unlinkButton('v1.6.0'));
    // Someone else unlinked it first: the list no longer holds it.
    serveReleaseLinks({ links: [V140] });
    server.use(
      handleUnlinkFeatureFromRelease(() =>
        refusal(404, {
          code: 'UnlinkFeatureFromRelease.NotLinked',
          detail:
            'Release "release-1-6-0" is not named for Feature "new-checkout"',
        }),
      ),
    );
    const dialog = await screen.findByRole('alertdialog');
    await press(user, within(dialog).getByRole('button', { name: 'Unlink' }));
    await within(dialog).findByText(
      'This release is no longer linked to this feature.',
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Unlink v1.6.0' }),
      ).toBeNull(),
    );

    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('link', { name: 'Link a release' })).toHaveFocus();
  });
});
