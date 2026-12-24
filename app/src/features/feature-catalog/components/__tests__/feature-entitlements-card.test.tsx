import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleListEntitlements,
  handleListFeatureLinkedEntitlements,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { FeatureEntitlementsCard } from '../links/feature-entitlements-card';
import { renderScreen } from './feature-catalog-test-support';
import {
  DELETED,
  ENTITLEMENTS,
  READER,
  renderEntitlementsCard,
  RETENTION,
  SEATS,
  serveEntitlementLinks,
  SSO,
  UNLINKED,
  WRITER,
  WRITER_WITHOUT_ENTITLEMENTS,
} from './feature-entitlements-card-test-support';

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

const rowOf = async (name: string) =>
  (await screen.findByText(name, { exact: true })).closest(
    'tr',
  ) as HTMLElement;

const cellsOf = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim());

describe('the card of the entitlements of a Feature', () => {
  it('draws each live link with its entitlement, its type and its date, the newest link first as the API gives them', async () => {
    serveEntitlementLinks();
    renderEntitlementsCard();

    expect(cellsOf(await rowOf('Seats'))).toEqual([
      'Seatsseats',
      'Number',
      'Mar 3, 2026',
      'Unlink',
    ]);
    expect(cellsOf(await rowOf('Single sign-on'))[1]).toBe('Boolean');
    expect(cellsOf(await rowOf('Audit retention'))[1]).toBe('Config');
  });

  it('has no role and no beta stage: the entitlement, its type, when it was linked and the action', async () => {
    serveEntitlementLinks();
    renderEntitlementsCard();

    await rowOf('Seats');
    expect(
      screen.getAllByRole('columnheader').map((header) => header.textContent),
    ).toEqual(['Entitlement', 'Type', 'Linked', 'Actions']);
  });

  it('names the entitlement as a link to its page while it exists', async () => {
    serveEntitlementLinks();
    renderEntitlementsCard();

    expect(await screen.findByRole('link', { name: 'Seats' })).toHaveAttribute(
      'href',
      '/catalog/entitlements/seats',
    );
  });

  it('words the type of an AI credit entitlement as the entitlements do', async () => {
    serveEntitlementLinks({
      links: [
        {
          ...SEATS,
          entitlement: {
            ...SEATS.entitlement,
            name: 'AI credits',
            slug: 'ai-credits',
            type: 'NUMBER_AI_CREDIT',
          },
        },
      ],
    });
    renderEntitlementsCard();

    expect(cellsOf(await rowOf('AI credits'))[1]).toBe('AI Credit');
  });
});

describe('the links that ended', () => {
  it('are shown from the first read when the card is told to show them', async () => {
    const served = serveEntitlementLinks({ ended: [UNLINKED] });
    renderEntitlementsCard(WRITER, { showEnded: true });

    await rowOf('Import rows');

    expect(served.linkReads).toEqual([true]);
    expect(screen.getByRole('switch', { name: 'Show ended links' })).toBeChecked();
  });

  it('are asked for by whoever draws the card: the switch says it was turned and the card holds nothing', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ ended: [UNLINKED] });
    const onShowEndedChange = vi.fn();
    renderScreen(
      <FeatureEntitlementsCard
        featureSlug="new-checkout"
        onShowEndedChange={onShowEndedChange}
        showEnded={false}
      />,
      WRITER,
    );
    await rowOf('Seats');

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    expect(onShowEndedChange).toHaveBeenCalledTimes(1);
    expect(onShowEndedChange.mock.lastCall?.[0]).toBe(true);
    expect(screen.getByRole('switch', { name: 'Show ended links' })).not.toBeChecked();
    expect(served.linkReads).toEqual([false]);
    expect(screen.queryByText('Import rows')).toBeNull();
  });

  it('are not asked for until the switch is on, and then follow the live ones, muted', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ ended: [UNLINKED, DELETED] });
    renderEntitlementsCard();
    await rowOf('Seats');
    expect(served.linkReads).toEqual([false]);
    expect(screen.queryByText('Import rows')).toBeNull();

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    await screen.findByText('Import rows');
    expect(served.linkReads).toContain(true);
    const names = screen
      .getAllByRole('row')
      .slice(1)
      .map(
        (row) =>
          within(row).getAllByRole('cell')[0]?.querySelector('p')?.textContent,
      );
    expect(names).toEqual([
      'Seats',
      'Single sign-on',
      'Audit retention',
      'Import rows',
      'Import quota',
    ]);
    expect(await rowOf('Import rows')).toHaveClass('text-muted-foreground');
    expect(await rowOf('Seats')).not.toHaveClass('text-muted-foreground');
  });

  it('say when the link was made, when it ended and why, with no action', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ ended: [UNLINKED, DELETED] });
    renderEntitlementsCard();
    await user.click(
      await screen.findByRole('switch', { name: 'Show ended links' }),
    );

    expect(cellsOf(await rowOf('Import rows'))).toEqual([
      'Import rowsimport-rows',
      '—',
      'Feb 10, 2026Unlinked Feb 20, 2026',
      '',
    ]);
    expect(cellsOf(await rowOf('Import quota'))).toEqual([
      'Import quotaimport-quota',
      '—',
      'Jan 21, 2026Entitlement deleted Feb 25, 2026',
      '',
    ]);
    expect(within(await rowOf('Import rows')).queryByRole('button')).toBeNull();
  });

  it('link to the page of an entitlement that exists, and not of one that was deleted', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ ended: [UNLINKED, DELETED] });
    renderEntitlementsCard();
    await user.click(
      await screen.findByRole('switch', { name: 'Show ended links' }),
    );

    expect(
      await screen.findByRole('link', { name: 'Import rows' }),
    ).toHaveAttribute('href', '/catalog/entitlements/import-rows');
    await rowOf('Import quota');
    expect(screen.queryByRole('link', { name: 'Import quota' })).toBeNull();
  });

  it('keep the live rows on screen while the other read is on its way', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ ended: [UNLINKED] });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatureLinkedEntitlements(async ({ request }) => {
        if (new URL(request.url).searchParams.get('includeEnded') === 'true') {
          await held;
          return HttpResponse.json([SEATS, UNLINKED]);
        }

        return HttpResponse.json([SEATS]);
      }),
    );
    renderEntitlementsCard();
    await rowOf('Seats');

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    expect(screen.getByText('Seats')).toBeVisible();
    expect(
      screen.queryByRole('status', { name: 'Loading the entitlements' }),
    ).toBeNull();
    release();
    await screen.findByText('Import rows');
  });
});

describe('the states of the card', () => {
  it('shows rows to be while the links are on their way', async () => {
    serveEntitlementLinks();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatureLinkedEntitlements(async () => {
        await held;
        return HttpResponse.json([SEATS]);
      }),
    );
    renderEntitlementsCard();

    expect(
      await screen.findByRole('status', { name: 'Loading the entitlements' }),
    ).toBeVisible();
    release();
    await rowOf('Seats');
    expect(
      screen.queryByRole('status', { name: 'Loading the entitlements' }),
    ).toBeNull();
  });

  it('says in the API words why the links could not be read, and reads them again on a retry', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks();
    server.use(
      handleListFeatureLinkedEntitlements(() =>
        refusal(503, { detail: 'The links are down.' }),
      ),
    );
    renderEntitlementsCard();

    const problem = await screen.findByTestId('feature-entitlements-error');
    expect(problem).toHaveTextContent(
      'The linked entitlements could not be read',
    );
    expect(problem).toHaveTextContent('The links are down.');

    server.resetHandlers();
    serveEntitlementLinks();
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    await rowOf('Seats');
    expect(screen.queryByTestId('feature-entitlements-error')).toBeNull();
  });

  it('offers no retry to a session the API refuses', async () => {
    serveEntitlementLinks();
    server.use(
      handleListFeatureLinkedEntitlements(() =>
        refusal(403, {
          code: 'Auth.MissingScope',
          detail: 'Missing scope read:features',
        }),
      ),
    );
    renderEntitlementsCard();

    const problem = await screen.findByTestId('feature-entitlements-error');
    expect(within(problem).queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('says a Feature linked to no entitlement is, and offers a reader nothing', async () => {
    serveEntitlementLinks({ links: [] });
    renderEntitlementsCard(READER);

    const empty = await screen.findByTestId('feature-entitlements-empty');
    expect(empty).toHaveTextContent(
      'This feature is linked to no entitlement.',
    );
    expect(
      screen.queryByRole('link', { name: 'Link an entitlement' }),
    ).toBeNull();
  });

  it('invites a writer to link one, from the empty state as from the header, by the same link', async () => {
    serveEntitlementLinks({ links: [] });
    renderEntitlementsCard();

    const empty = await screen.findByTestId('feature-entitlements-empty');
    const invited = await within(empty).findByRole('link', {
      name: 'Link an entitlement',
    });
    const links = screen.getAllByRole('link', { name: 'Link an entitlement' });

    expect(links).toHaveLength(2);
    expect(links).toContain(invited);
    for (const link of links) {
      expect(link).toHaveAttribute(
        'href',
        '/catalog/features/new-checkout/link-entitlement',
      );
    }
  });

  it('keeps the actions away from a session that may only read', async () => {
    serveEntitlementLinks();
    renderEntitlementsCard(READER);

    expect(cellsOf(await rowOf('Seats'))).toEqual([
      'Seatsseats',
      'Number',
      'Mar 3, 2026',
    ]);
    expect(screen.queryByRole('button', { name: /^Unlink/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
  });
});

describe('the sentence of a session that may link and not read entitlements', () => {
  it('says linking needs the right to read entitlements, in place of the button, and asks for none', async () => {
    const served = serveEntitlementLinks();
    renderEntitlementsCard(WRITER_WITHOUT_ENTITLEMENTS);

    expect(
      await screen.findByText(
        'Linking an entitlement needs the right to read entitlements, which your session does not have.',
      ),
    ).toHaveAttribute('role', 'status');
    expect(
      screen.queryByRole('link', { name: 'Link an entitlement' }),
    ).toBeNull();
    // The links are read, and the rows can still be unlinked.
    await rowOf('Seats');
    expect(screen.getByRole('button', { name: 'Unlink Seats' })).toBeVisible();
    expect(served.entitlementReads.count).toBe(0);
  });

  it('is not said to a session that may not write', async () => {
    serveEntitlementLinks();
    renderEntitlementsCard(['read:features']);

    await rowOf('Seats');
    expect(screen.queryByText(/needs the right to read entitlements/)).toBeNull();
  });

  it('says the entitlements could not be read, with a way to ask again, and the card stays what it is', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks();
    server.use(
      handleListEntitlements(() =>
        refusal(503, { detail: 'The entitlements are down.' }),
      ),
    );
    renderEntitlementsCard();

    expect(
      await screen.findByText(
        'The entitlements could not be read, so none can be linked for now.',
      ),
    ).toBeVisible();
    expect(
      screen.queryByRole('link', { name: 'Link an entitlement' }),
    ).toBeNull();
    expect(screen.queryByTestId('feature-entitlements-error')).toBeNull();
    await rowOf('Seats');

    serveEntitlementLinks();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('link', { name: 'Link an entitlement' }),
    ).toBeVisible();
  });
});

describe('a writer', () => {
  it.each([
    ['every entitlement that can be linked is linked', ENTITLEMENTS.slice(0, 2), [SEATS, SSO]],
    ['the only one left is a combined one', [ENTITLEMENTS[0]!, ENTITLEMENTS[6]!], [SEATS]],
  ])('is offered no link once %s', async (_case, entitlements, links) => {
    serveEntitlementLinks({ entitlements, links });
    renderEntitlementsCard();

    await rowOf('Seats');
    expect(
      screen.queryByRole('link', { name: 'Link an entitlement' }),
    ).toBeNull();
  });

  it('has the unlink and the link offered when the scopes are all there', async () => {
    serveEntitlementLinks();
    renderEntitlementsCard(WRITER);

    await rowOf('Seats');
    expect(
      await screen.findByRole('link', { name: 'Link an entitlement' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Unlink Seats' })).toBeVisible();
  });

  it('reads the entitlements of the organization once', async () => {
    const served = serveEntitlementLinks({ links: [SEATS, SSO, RETENTION] });
    renderEntitlementsCard(WRITER);

    await waitFor(() => expect(served.entitlementReads.count).toBe(1));
    await rowOf('Seats');
    expect(served.entitlementReads.count).toBe(1);
  });
});
