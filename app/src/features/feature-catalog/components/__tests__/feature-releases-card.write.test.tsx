import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleUnlinkFeatureFromRelease } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  renderReleasesCard,
  serveReleaseLinks,
  V140,
  V160,
} from './feature-releases-card-test-support';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

const unlink = async (
  user: ReturnType<typeof userEvent.setup>,
  version: string,
) =>
  user.click(
    await screen.findByRole('button', { name: `Unlink ${version}` }),
  );

describe('unlinking a Release', () => {
  it('asks first, and says the link ends and stays in the history of the Feature', async () => {
    const user = userEvent.setup();
    const served = serveReleaseLinks({ links: [V160] });
    renderReleasesCard();

    await unlink(user, 'v1.6.0');

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Unlink v1.6.0?',
    });
    expect(dialog).toHaveTextContent(
      'The link ends. It stays in the history of this feature, and the release can be linked again.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(served.writes).toEqual([]);
  });

  it('unlinks the Release once confirmed, says so, and takes the row away', async () => {
    const user = userEvent.setup();
    const served = serveReleaseLinks({ links: [V160, V140] });
    renderReleasesCard();

    await unlink(user, 'v1.6.0');
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Unlink',
      }),
    );

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(served.writes).toEqual([
      { method: 'DELETE', release: 'release-1-6-0' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Unlinked from v1.6.0');
    await waitFor(() => expect(screen.queryByText('v1.6.0')).toBeNull());
    expect(screen.getByText('v1.4.0')).toBeVisible();
  });

  it.each([
    [
      'UnlinkFeatureFromRelease.NotLinked',
      'Release "release-1-6-0" is not named for Feature "new-checkout"',
      'This release is no longer linked to this feature.',
    ],
    [
      'UnlinkFeatureFromRelease.ReleaseNotFound',
      'Release "release-1-6-0" not found',
      'This release no longer exists.',
    ],
    [
      'UnlinkFeatureFromRelease.NotFound',
      'Feature "new-checkout" not found',
      'This feature no longer exists.',
    ],
  ])(
    'says %s in the console words in the confirmation, which stays open while the rows are read again',
    async (code, detail, sentence) => {
      const user = userEvent.setup();
      serveReleaseLinks({ links: [V160, V140] });
      renderReleasesCard();
      await unlink(user, 'v1.6.0');
      // Someone else ended it first: the list no longer holds it.
      serveReleaseLinks({ links: [V140] });
      server.use(
        handleUnlinkFeatureFromRelease(() => refusal(404, { code, detail })),
      );
      const dialog = await screen.findByRole('alertdialog');

      await user.click(within(dialog).getByRole('button', { name: 'Unlink' }));

      expect(await within(dialog).findByText(sentence)).toBeVisible();
      expect(dialog).not.toHaveTextContent(detail);
      expect(screen.getByRole('alertdialog')).toBeVisible();
      expect(toast.success).not.toHaveBeenCalled();
      await waitFor(() =>
        expect(
          screen.queryByRole('button', { name: 'Unlink v1.6.0' }),
        ).toBeNull(),
      );
    },
  );

  it('shows a code it does not know as any other error, in the API words', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V160] });
    server.use(
      handleUnlinkFeatureFromRelease(() =>
        refusal(409, { code: 'Test.Unknown', detail: 'Something new.' }),
      ),
    );
    renderReleasesCard();
    await unlink(user, 'v1.6.0');
    const dialog = await screen.findByRole('alertdialog');

    await user.click(within(dialog).getByRole('button', { name: 'Unlink' }));

    expect(await within(dialog).findByText('Something new.')).toBeVisible();
  });
});
