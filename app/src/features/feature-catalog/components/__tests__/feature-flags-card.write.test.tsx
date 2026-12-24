import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleLinkFeatureToFlag,
  handleListFeatures,
  handleUnlinkFeatureFromFlag,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import {
  BANNER,
  GATE,
  renderFlagsCard,
  ROLLOUT,
  serveFlagLinks,
} from './feature-flags-card-test-support';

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

const refuseAsLinkedElsewhere = () =>
  handleLinkFeatureToFlag(() =>
    refusal(409, {
      code: 'LinkFeatureToFlag.FlagLinkedElsewhere',
      detail:
        'Feature flag "checkout-gate" is already linked to Feature "bulk-import"',
    }),
  );

// The Features the flag serves, which the refusal's words are read from.
const serveHolder = () =>
  handleListFeatures(() =>
    HttpResponse.json({
      hasMore: false,
      items: [buildFeature({ name: 'Bulk import', slug: 'bulk-import' })],
    }),
  );

describe('the role of a link, in its cell', () => {
  const trigger = (name: string) =>
    screen.findByRole('button', {
      description: `Edit the role of ${name}`,
    });

  it('sends the link with the role picked, and says the change was saved', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE, BANNER] });
    renderFlagsCard();

    await user.click(await trigger('Checkout banner'));
    await user.click(await screen.findByRole('button', { name: 'A/B test' }));

    await waitFor(() => expect(served.writes).toHaveLength(1));
    expect(served.writes[0]).toEqual({
      body: '{"role":"AB_TEST"}',
      flag: 'checkout-banner',
      method: 'PUT',
    });
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Role',
        expect.anything(),
      ),
    );
  });

  it('sends the link with no role for None', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderFlagsCard();

    await user.click(await trigger('Checkout gate'));
    await user.click(await screen.findByRole('button', { name: 'None' }));

    await waitFor(() => expect(served.writes).toHaveLength(1));
    expect(served.writes[0]).toEqual({
      body: '',
      flag: 'checkout-gate',
      method: 'PUT',
    });
  });

  it('lists None and the four roles, with the one the link has marked', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [ROLLOUT] });
    renderFlagsCard();

    await user.click(await trigger('Checkout rollout'));

    const group = await screen.findByRole('group', { name: 'Role' });
    expect(
      within(group)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['None', 'Gating', 'Rollout', 'A/B test', 'Kill switch']);
    expect(within(group).getByRole('button', { name: 'Rollout' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('puts the previous role back from the toast', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderFlagsCard();
    await user.click(await trigger('Checkout gate'));
    await user.click(await screen.findByRole('button', { name: 'Kill switch' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());

    const action = toast.success.mock.calls[0]?.[1].action;
    action.onClick();

    await waitFor(() => expect(served.writes).toHaveLength(2));
    expect(served.writes[1]?.body).toBe('{"role":"GATING"}');
  });

  it('says in a toast why the change is refused, in the console words, and keeps the role it had', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, {
          code: 'LinkFeatureToFlag.FlagNotFound',
          detail: 'Feature flag "checkout-gate" not found',
        }),
      ),
    );
    renderFlagsCard();
    await user.click(await trigger('Checkout gate'));
    await user.click(await screen.findByRole('button', { name: 'Rollout' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('This flag no longer exists.'),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('names the Feature that has the flag meanwhile when the change is refused', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    server.use(refuseAsLinkedElsewhere(), serveHolder());
    renderFlagsCard();
    await user.click(await trigger('Checkout gate'));
    await user.click(await screen.findByRole('button', { name: 'Rollout' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This flag already serves the feature “Bulk import”.',
      ),
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('says the same of an Undo that is refused', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    renderFlagsCard();
    await user.click(await trigger('Checkout gate'));
    await user.click(await screen.findByRole('button', { name: 'Kill switch' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    // The flag was unlinked and linked to another Feature since the role was saved.
    server.use(refuseAsLinkedElsewhere(), serveHolder());

    toast.success.mock.calls[0]?.[1].action.onClick();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This flag already serves the feature “Bulk import”.',
      ),
    );
  });

  it('keeps the words of the API for a refusal the console has none for', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(500, { detail: 'The database is away.' }),
      ),
    );
    renderFlagsCard();
    await user.click(await trigger('Checkout gate'));
    await user.click(await screen.findByRole('button', { name: 'Rollout' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('The database is away.'),
    );
  });
});

describe('unlinking a flag', () => {
  it('asks first, and says the link ends and stays in the history of the Feature', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderFlagsCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink Checkout gate' }),
    );

    const dialog = await screen.findByRole('alertdialog', {
      name: 'Unlink Checkout gate?',
    });
    expect(dialog).toHaveTextContent(
      'The link ends. It stays in the history of this feature, and the flag can be linked again.',
    );
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(served.writes).toEqual([]);
  });

  it('unlinks the flag once confirmed, says so, and takes the row away', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE, ROLLOUT] });
    renderFlagsCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink Checkout gate' }),
    );
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Unlink',
      }),
    );

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(served.writes).toEqual([
      { body: '', flag: 'checkout-gate', method: 'DELETE' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Unlinked from Checkout gate');
    await waitFor(() => expect(screen.queryByText('Checkout gate')).toBeNull());
    expect(screen.getByText('Checkout rollout')).toBeVisible();
  });

  it('shows a refusal in the confirmation, which stays open, even when the row is gone behind it', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE, ROLLOUT] });
    renderFlagsCard();
    await user.click(
      await screen.findByRole('button', { name: 'Unlink Checkout gate' }),
    );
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

    await user.click(within(dialog).getByRole('button', { name: 'Unlink' }));

    expect(
      await within(dialog).findByText(
        'This flag is no longer linked to this feature.',
      ),
    ).toBeVisible();
    expect(screen.getByRole('alertdialog')).toBeVisible();
    expect(toast.success).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Unlink Checkout gate' }),
      ).toBeNull(),
    );
  });
});
