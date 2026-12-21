import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleLinkFeatureToFlag,
  handleUnlinkFeatureFromFlag,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { choose } from './feature-form-test-support';
import {
  BANNER,
  FLAGS,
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

type User = ReturnType<typeof userEvent.setup>;

async function openDialog(user: User) {
  await user.click(await screen.findByRole('button', { name: 'Link a flag' }));

  return screen.findByRole('dialog', { name: 'Link a flag' });
}

/** Opens the list of flags of the dialog and returns the names it offers. */
async function offeredFlags(user: User) {
  await user.click(await screen.findByRole('button', { name: /^Flag / }));

  return (await screen.findAllByRole('option')).map(
    (option) => option.textContent,
  );
}

async function chooseFlag(user: User, search: string, name: RegExp) {
  await user.click(await screen.findByRole('button', { name: /^Flag / }));
  await user.type(
    await screen.findByPlaceholderText('Search by name or slug'),
    search,
  );
  await user.click(await screen.findByRole('option', { name }));
}

describe('linking a flag', () => {
  it('offers the flags of the organization the Feature is not linked to, by name and slug, and not one with no slug', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE, ROLLOUT] });
    renderFlagsCard();
    await openDialog(user);

    expect(await offeredFlags(user)).toEqual([
      'Checkout banner (checkout-banner)',
      'Dark theme toggle (dark-theme-toggle)',
      'Import wizard (import-wizard)',
    ]);
  });

  it('searches the flags by name or by slug', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    renderFlagsCard();
    await openDialog(user);
    await user.click(await screen.findByRole('button', { name: /^Flag / }));

    await user.type(
      await screen.findByPlaceholderText('Search by name or slug'),
      'theme-tog',
    );

    await waitFor(() =>
      expect(
        screen.getAllByRole('option').map((option) => option.textContent),
      ).toEqual(['Dark theme toggle (dark-theme-toggle)']),
    );
  });

  it('is not offered when every flag is linked already', async () => {
    serveFlagLinks({
      flags: FLAGS.slice(0, 2),
      links: [GATE, ROLLOUT],
    });
    renderFlagsCard();

    await screen.findByText('Checkout gate');
    await screen.findByText('Checkout rollout');
    expect(screen.queryByRole('button', { name: 'Link a flag' })).toBeNull();
  });

  it('links the flag with the role chosen, closes, says so and shows the new row at once', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderFlagsCard();
    await openDialog(user);

    await chooseFlag(user, 'dark', /Dark theme toggle/);
    await choose(user, 'Role', 'Kill switch');
    await user.click(screen.getByRole('button', { name: 'Link' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Link a flag' })).toBeNull(),
    );
    expect(served.writes).toEqual([
      { body: '{"role":"KILL_SWITCH"}', flag: 'dark-theme-toggle', method: 'PUT' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Linked to Dark theme toggle');
    expect(await screen.findByText('Dark theme toggle')).toBeVisible();
  });

  it('sends no body for a flag linked with no role', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderFlagsCard();
    await openDialog(user);

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    await waitFor(() => expect(served.writes).toHaveLength(1));
    expect(served.writes[0]).toEqual({
      body: '',
      flag: 'import-wizard',
      method: 'PUT',
    });
  });

  it('cannot be sent before a flag is chosen', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderFlagsCard();
    await openDialog(user);

    expect(screen.getByRole('button', { name: 'Link' })).toBeDisabled();
    expect(served.writes).toEqual([]);
  });

  it('keeps a flag that serves another Feature refused in the dialog, in the API words, and sends the next one from it', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    server.use(
      handleLinkFeatureToFlag(({ params }) =>
        params.featureFlagSlug === 'import-wizard'
          ? refusal(409, {
              code: 'LinkFeatureToFlag.FlagLinkedElsewhere',
              detail:
                'Feature flag "import-wizard" is already linked to Feature "bulk-import"',
            })
          : undefined,
      ),
    );
    renderFlagsCard();
    const dialog = await openDialog(user);

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      await within(dialog).findByText(
        'Feature flag "import-wizard" is already linked to Feature "bulk-import"',
      ),
    ).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Link a flag' })).toBeVisible();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.queryByText('Import wizard')).toBeNull();

    // The refusal goes with the flag it was about.
    await chooseFlag(user, 'dark', /Dark theme toggle/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Link a flag' })).toBeNull(),
    );
    expect(served.writes.map((write) => write.flag)).toEqual([
      'dark-theme-toggle',
    ]);
  });

  it('says a flag that is gone no longer exists, in the console words, and reads the flags again', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, {
          code: 'LinkFeatureToFlag.FlagNotFound',
          detail: 'Feature flag "import-wizard" not found',
        }),
      ),
    );
    renderFlagsCard();
    const dialog = await openDialog(user);

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      await within(dialog).findByText('This flag no longer exists.'),
    ).toBeVisible();
    await waitFor(() => expect(served.flagReads.count).toBe(2));
  });

  it('shows a refusal no field is to blame for in an alert of the dialog, which stays open', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, {
          code: 'LinkFeatureToFlag.NotFound',
          detail: 'Feature "new-checkout" not found',
        }),
      ),
    );
    renderFlagsCard();
    const dialog = await openDialog(user);

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(screen.getByRole('button', { name: 'Link' }));

    expect(
      await within(dialog).findByText('Feature "new-checkout" not found'),
    ).toBeVisible();
    expect(screen.getByRole('dialog', { name: 'Link a flag' })).toBeVisible();
  });

  it('sends once when the button is pressed twice in a frame', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderFlagsCard();
    await openDialog(user);
    await chooseFlag(user, 'import', /Import wizard/);

    const send = screen.getByRole('button', { name: 'Link' });
    await user.dblClick(send);

    await waitFor(() => expect(served.writes).toHaveLength(1));
  });
});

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

  it('shows the API reason in a toast when the change is refused, and keeps the role it had', async () => {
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
      expect(toast.error).toHaveBeenCalledWith(
        'Feature flag "checkout-gate" not found',
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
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
        'Feature "new-checkout" is not linked to flag "checkout-gate"',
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
