import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleGetFeatureFlags,
  handleListFeatureLinkedFlags,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { FeatureFlagsCard } from '../links/feature-flags-card';
import { renderScreen } from './feature-catalog-test-support';
import {
  DELETED,
  FLAGS,
  GATE,
  READER,
  renderFlagsCard,
  ROLLOUT,
  serveFlagLinks,
  UNLINKED,
  WRITER,
  WRITER_WITHOUT_FLAGS,
} from './feature-flags-card-test-support';

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

const rowOf = async (name: string) =>
  (await screen.findByText(name, { exact: true })).closest(
    'tr',
  ) as HTMLElement;

const cellsOf = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim());

describe('the card of the feature flags of a Feature', () => {
  it('draws each live link with its flag, its type, its role, the beta stage of the flag and its date', async () => {
    serveFlagLinks();
    renderFlagsCard();

    await waitFor(async () =>
      expect(cellsOf(await rowOf('Checkout rollout'))[3]).toBe('Public beta'),
    );
    expect(cellsOf(await rowOf('Checkout rollout'))).toEqual([
      'Checkout rolloutcheckout-rollout',
      'String',
      // The role is a button that says it edits the role, and the cell holds its description.
      'RolloutEdit the role of Checkout rollout',
      'Public beta',
      'Mar 4, 2026',
      'Unlink',
    ]);
    // A flag that names no beta stage has a dash; one that names a stage of its own shows it as written.
    expect(cellsOf(await rowOf('Checkout gate'))[3]).toBe('—');
    expect(cellsOf(await rowOf('Checkout banner'))[3]).toBe('limited_preview');
  });

  it('names the flag as a link to its page while it exists', async () => {
    serveFlagLinks();
    renderFlagsCard();

    expect(
      await screen.findByRole('link', { name: 'Checkout gate' }),
    ).toHaveAttribute('href', '/feature-flags/checkout-gate');
  });

  it('reads the flags of the organization once, and joins them to the links by the id of the flag', async () => {
    const served = serveFlagLinks({
      // The flag was renamed since: its link still names it by the id.
      flags: [{ ...FLAGS[1]!, slug: 'renamed-rollout' }],
      links: [ROLLOUT],
    });
    renderFlagsCard();

    await waitFor(async () =>
      expect(cellsOf(await rowOf('Checkout rollout'))[3]).toBe('Public beta'),
    );
    expect(served.flagReads.count).toBe(1);
    expect(
      screen.getByRole('link', { name: 'Checkout rollout' }),
    ).toHaveAttribute('href', '/feature-flags/renamed-rollout');
  });
});

describe('the beta stage of the flags a session may not read', () => {
  it.each([
    ['a session that may write and not read flags', WRITER_WITHOUT_FLAGS],
    ['a session that reads the Features only', ['read:features']],
  ])('is a dash for %s, and the flags are not asked for', async (_name, scopes) => {
    const served = serveFlagLinks();
    renderFlagsCard(scopes);

    expect(cellsOf(await rowOf('Checkout rollout'))[3]).toBe('—');
    expect(cellsOf(await rowOf('Checkout banner'))[3]).toBe('—');
    expect(served.flagReads.count).toBe(0);
  });

  it('is a dash when the flags cannot be read, and the card stays what it is', async () => {
    serveFlagLinks();
    server.use(
      handleGetFeatureFlags(() => refusal(503, { detail: 'The flags are down.' })),
    );
    renderFlagsCard();

    expect(cellsOf(await rowOf('Checkout rollout'))[3]).toBe('—');
    expect(
      await screen.findByText(
        'The feature flags could not be read, so none can be linked for now.',
      ),
    ).toBeVisible();
    // Roles and the links are there, and no button offers to link.
    expect(cellsOf(await rowOf('Checkout gate'))[2]).toContain('Gating');
    expect(screen.queryByRole('link', { name: 'Link a flag' })).toBeNull();
    expect(screen.queryByTestId('feature-flags-error')).toBeNull();
  });

  it('reads the flags again from the retry that stands beside the sentence', async () => {
    const user = userEvent.setup();
    serveFlagLinks();
    server.use(handleGetFeatureFlags(() => refusal(503, { detail: 'down' })));
    renderFlagsCard();
    await screen.findByText(/could not be read, so none can be linked/);

    serveFlagLinks();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('link', { name: 'Link a flag' }),
    ).toBeVisible();
    expect(cellsOf(await rowOf('Checkout rollout'))[3]).toBe('Public beta');
  });
});

describe('the links that ended', () => {
  it('are shown from the first read when the card is told to show them', async () => {
    const served = serveFlagLinks({ ended: [UNLINKED] });
    renderFlagsCard(WRITER, { showEnded: true });

    await rowOf('Import wizard');

    expect(served.linkReads).toEqual([true]);
    expect(screen.getByRole('switch', { name: 'Show ended links' })).toBeChecked();
  });

  it('are asked for by whoever draws the card: the switch says it was turned and the card holds nothing', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ ended: [UNLINKED] });
    const onShowEndedChange = vi.fn();
    renderScreen(
      <FeatureFlagsCard
        featureSlug="new-checkout"
        onShowEndedChange={onShowEndedChange}
        showEnded={false}
      />,
      WRITER,
    );
    await rowOf('Checkout gate');

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    expect(onShowEndedChange).toHaveBeenCalledTimes(1);
    expect(onShowEndedChange.mock.lastCall?.[0]).toBe(true);
    expect(screen.getByRole('switch', { name: 'Show ended links' })).not.toBeChecked();
    expect(served.linkReads).toEqual([false]);
    expect(screen.queryByText('Import wizard')).toBeNull();
  });

  it('are not asked for until the switch is on, and then follow the live ones, muted', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ ended: [UNLINKED, DELETED] });
    renderFlagsCard();
    await rowOf('Checkout gate');
    expect(served.linkReads).toEqual([false]);
    expect(screen.queryByText('Import wizard')).toBeNull();

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    await screen.findByText('Import wizard');
    expect(served.linkReads).toContain(true);
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[0]?.querySelector('p')?.textContent);
    expect(names).toEqual([
      'Checkout gate',
      'Checkout rollout',
      'Checkout banner',
      'Import wizard',
      'Legacy importer',
    ]);
    expect(await rowOf('Import wizard')).toHaveClass('text-muted-foreground');
    expect(await rowOf('Checkout gate')).not.toHaveClass('text-muted-foreground');
  });

  it('say when the link was made, when it ended and why, and the role it had as text, with no action', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ ended: [UNLINKED, DELETED] });
    renderFlagsCard();
    await user.click(await screen.findByRole('switch', { name: 'Show ended links' }));

    expect(cellsOf(await rowOf('Import wizard'))).toEqual([
      'Import wizardimport-wizard',
      '—',
      'Rollout',
      '—',
      'Feb 10, 2026Unlinked Feb 20, 2026',
      '',
    ]);
    expect(cellsOf(await rowOf('Legacy importer'))).toEqual([
      'Legacy importerlegacy-importer',
      '—',
      'Gating',
      '—',
      'Jan 21, 2026Flag deleted Feb 25, 2026',
      '',
    ]);
    expect(within(await rowOf('Import wizard')).queryByRole('button')).toBeNull();
  });

  it('link to the page of a flag that exists, and not of one that was deleted', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ ended: [UNLINKED, DELETED] });
    renderFlagsCard();
    await user.click(await screen.findByRole('switch', { name: 'Show ended links' }));

    expect(
      await screen.findByRole('link', { name: 'Import wizard' }),
    ).toHaveAttribute('href', '/feature-flags/import-wizard');
    await rowOf('Legacy importer');
    expect(screen.queryByRole('link', { name: 'Legacy importer' })).toBeNull();
  });

  it('keep the live rows on screen while the other read is on its way', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ ended: [UNLINKED] });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatureLinkedFlags(async ({ request }) => {
        if (new URL(request.url).searchParams.get('includeEnded') === 'true') {
          await held;
          return HttpResponse.json([GATE, UNLINKED]);
        }

        return HttpResponse.json([GATE]);
      }),
    );
    renderFlagsCard();
    await rowOf('Checkout gate');

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    expect(screen.getByText('Checkout gate')).toBeVisible();
    expect(screen.queryByRole('status', { name: 'Loading the feature flags' })).toBeNull();
    release();
    await screen.findByText('Import wizard');
  });
});

describe('the states of the card', () => {
  it('shows rows to be while the links are on their way', async () => {
    serveFlagLinks();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatureLinkedFlags(async () => {
        await held;
        return HttpResponse.json([GATE]);
      }),
    );
    renderFlagsCard();

    expect(
      await screen.findByRole('status', { name: 'Loading the feature flags' }),
    ).toBeVisible();
    release();
    await rowOf('Checkout gate');
    expect(screen.queryByRole('status', { name: 'Loading the feature flags' })).toBeNull();
  });

  it('says in the API words why the links could not be read, and reads them again on a retry', async () => {
    const user = userEvent.setup();
    serveFlagLinks();
    server.use(
      handleListFeatureLinkedFlags(() =>
        refusal(503, { detail: 'The links are down.' }),
      ),
    );
    renderFlagsCard();

    const problem = await screen.findByTestId('feature-flags-error');
    expect(problem).toHaveTextContent('The linked feature flags could not be read');
    expect(problem).toHaveTextContent('The links are down.');

    server.resetHandlers();
    serveFlagLinks();
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    await rowOf('Checkout gate');
    expect(screen.queryByTestId('feature-flags-error')).toBeNull();
  });

  it('offers no retry to a session the API refuses', async () => {
    serveFlagLinks();
    server.use(
      handleListFeatureLinkedFlags(() =>
        refusal(403, { code: 'Auth.MissingScope', detail: 'Missing scope read:features' }),
      ),
    );
    renderFlagsCard();

    const problem = await screen.findByTestId('feature-flags-error');
    expect(within(problem).queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('says a Feature linked to no flag is, and offers a reader nothing', async () => {
    serveFlagLinks({ links: [] });
    renderFlagsCard(READER);

    const empty = await screen.findByTestId('feature-flags-empty');
    expect(empty).toHaveTextContent('This feature is linked to no feature flag.');
    expect(screen.queryByRole('link', { name: 'Link a flag' })).toBeNull();
  });

  it('invites a writer to link one, from the empty state as from the header, by the same link', async () => {
    serveFlagLinks({ links: [] });
    renderFlagsCard();

    const empty = await screen.findByTestId('feature-flags-empty');
    const invited = await within(empty).findByRole('link', {
      name: 'Link a flag',
    });
    const links = screen.getAllByRole('link', { name: 'Link a flag' });

    expect(links).toHaveLength(2);
    expect(links).toContain(invited);
    for (const link of links) {
      expect(link).toHaveAttribute(
        'href',
        '/catalog/features/new-checkout/link-flag',
      );
    }
  });

  it('keeps the actions away from a session that may only read: roles are text, a dash for none', async () => {
    serveFlagLinks();
    renderFlagsCard(READER);

    expect(cellsOf(await rowOf('Checkout gate'))).toEqual([
      'Checkout gatecheckout-gate',
      'Boolean',
      'Gating',
      '—',
      'Mar 3, 2026',
    ]);
    expect(cellsOf(await rowOf('Checkout banner'))[2]).toBe('—');
    expect(screen.queryByRole('button', { name: /Edit the role/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Unlink/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
  });
});

describe('the sentence of a session that may link and not read flags', () => {
  it('says linking needs the right to read flags, in place of the button', async () => {
    serveFlagLinks();
    renderFlagsCard(WRITER_WITHOUT_FLAGS);

    expect(
      await screen.findByText(
        'Linking a flag needs the right to read feature flags, which your session does not have.',
      ),
    ).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('link', { name: 'Link a flag' })).toBeNull();
  });

  it('is not said to a session that may not write', async () => {
    serveFlagLinks();
    renderFlagsCard(['read:features']);

    await rowOf('Checkout gate');
    expect(screen.queryByText(/needs the right to read feature flags/)).toBeNull();
  });
});

describe('a writer', () => {
  it('is offered no link once every flag is linked already', async () => {
    serveFlagLinks({ flags: FLAGS.slice(0, 2), links: [GATE, ROLLOUT] });
    renderFlagsCard();

    await rowOf('Checkout gate');
    await rowOf('Checkout rollout');
    expect(screen.queryByRole('link', { name: 'Link a flag' })).toBeNull();
  });

  it('has the roles, the unlink and the link offered when the scopes are all there', async () => {
    serveFlagLinks();
    renderFlagsCard(WRITER);

    await rowOf('Checkout gate');
    expect(
      await screen.findByRole('link', { name: 'Link a flag' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Unlink Checkout gate' })).toBeVisible();
    expect(
      screen.getByRole('button', { name: /^Gating/, description: 'Edit the role of Checkout gate' }),
    ).toBeVisible();
  });
});
