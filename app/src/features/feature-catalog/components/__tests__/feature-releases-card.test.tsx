import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleListFeatureLinkedReleases,
  handleListReleases,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { FeatureReleasesCard } from '../links/feature-releases-card';
import { renderScreen } from './feature-catalog-test-support';
import {
  DELETED,
  READER,
  RELEASES,
  renderReleasesCard,
  serveReleaseLinks,
  UNLINKED,
  V140,
  V160,
  WRITER,
  WRITER_WITHOUT_RELEASES,
} from './feature-releases-card-test-support';

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

const rowOf = async (version: string) =>
  (await screen.findByText(version, { exact: true })).closest(
    'tr',
  ) as HTMLElement;

const cellsOf = (row: HTMLElement) =>
  within(row)
    .getAllByRole('cell')
    .map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim());

const versions = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map(
      (row) =>
        within(row).getAllByRole('cell')[0]?.querySelector('p')?.textContent,
    );

describe('the card of the Releases of a Feature', () => {
  it('draws each live link with its version, its slug and its date, in the order the API gives them', async () => {
    serveReleaseLinks();
    renderReleasesCard();

    expect(cellsOf(await rowOf('v1.6.0'))).toEqual([
      'v1.6.0release-1-6-0',
      'Mar 25, 2026',
      'Unlink',
    ]);
    expect(versions()).toEqual(['v1.6.0', 'v1.4.0']);
    expect(
      screen.getAllByRole('columnheader').map((header) => header.textContent),
    ).toEqual(['Release', 'Linked', 'Actions']);
  });

  it('says what a link means', async () => {
    serveReleaseLinks();
    renderReleasesCard();

    expect(
      await screen.findByText('The releases that carry this feature.'),
    ).toBeVisible();
    expect(screen.getByText('Releases', { exact: true })).toBeVisible();
  });

  it('names the Release as a link to its page while it exists', async () => {
    serveReleaseLinks();
    renderReleasesCard();

    expect(
      await screen.findByRole('link', { name: 'v1.6.0' }),
    ).toHaveAttribute('href', '/releases/release-1-6-0');
  });
});

describe('the links to Releases that ended', () => {
  it('are shown from the first read when the card is told to show them', async () => {
    const served = serveReleaseLinks({ ended: [UNLINKED] });
    renderReleasesCard(WRITER, { showEnded: true });

    await rowOf('v1.3.0');

    expect(served.linkReads).toEqual([true]);
    expect(
      screen.getByRole('switch', { name: 'Show ended links' }),
    ).toBeChecked();
  });

  it('are asked for by whoever draws the card: the switch says it was turned and the card holds nothing', async () => {
    const user = userEvent.setup();
    const served = serveReleaseLinks({ ended: [UNLINKED] });
    const onShowEndedChange = vi.fn();
    renderScreen(
      <FeatureReleasesCard
        featureSlug="new-checkout"
        onShowEndedChange={onShowEndedChange}
        showEnded={false}
      />,
      WRITER,
    );
    await rowOf('v1.6.0');

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    expect(onShowEndedChange).toHaveBeenCalledTimes(1);
    expect(onShowEndedChange.mock.lastCall?.[0]).toBe(true);
    expect(
      screen.getByRole('switch', { name: 'Show ended links' }),
    ).not.toBeChecked();
    expect(served.linkReads).toEqual([false]);
    expect(screen.queryByText('v1.3.0')).toBeNull();
  });

  it('follow the live ones, muted, once the switch is on, with both dates, why, and nothing to do', async () => {
    const user = userEvent.setup();
    const served = serveReleaseLinks({ ended: [UNLINKED, DELETED] });
    renderReleasesCard();
    await rowOf('v1.6.0');
    expect(served.linkReads).toEqual([false]);
    expect(screen.queryByText('v1.3.0')).toBeNull();

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    await screen.findByText('v1.3.0');
    expect(versions()).toEqual(['v1.6.0', 'v1.4.0', 'v1.3.0', 'v1.2.0']);
    expect(await rowOf('v1.3.0')).toHaveClass('text-muted-foreground');
    expect(await rowOf('v1.6.0')).not.toHaveClass('text-muted-foreground');
    expect(cellsOf(await rowOf('v1.3.0'))).toEqual([
      'v1.3.0release-1-3-0',
      'Feb 21, 2026Unlinked Mar 14, 2026',
      '',
    ]);
    expect(cellsOf(await rowOf('v1.2.0'))).toEqual([
      'v1.2.0release-1-2-0',
      'Jan 23, 2026Release deleted Feb 27, 2026',
      '',
    ]);
    expect(within(await rowOf('v1.3.0')).queryByRole('button')).toBeNull();
  });

  it('link to the page of a Release that exists, and write the version of a deleted one as plain text', async () => {
    serveReleaseLinks({ ended: [UNLINKED, DELETED] });
    renderReleasesCard(WRITER, { showEnded: true });

    expect(
      await screen.findByRole('link', { name: 'v1.3.0' }),
    ).toHaveAttribute('href', '/releases/release-1-3-0');
    const gone = await rowOf('v1.2.0');
    expect(within(gone).queryByRole('link')).toBeNull();
  });

  it('keep the live rows on screen while the other read is on its way', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ ended: [UNLINKED] });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatureLinkedReleases(async ({ request }) => {
        if (new URL(request.url).searchParams.get('includeEnded') === 'true') {
          await held;
          return HttpResponse.json([V160, UNLINKED]);
        }

        return HttpResponse.json([V160]);
      }),
    );
    renderReleasesCard();
    await rowOf('v1.6.0');

    await user.click(screen.getByRole('switch', { name: 'Show ended links' }));

    expect(screen.getByText('v1.6.0')).toBeVisible();
    expect(
      screen.queryByRole('status', { name: 'Loading the releases' }),
    ).toBeNull();
    release();
    await screen.findByText('v1.3.0');
  });
});

describe('the states of the card of the Releases', () => {
  it('shows rows to be while the links are on their way', async () => {
    serveReleaseLinks();
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatureLinkedReleases(async () => {
        await held;

        return HttpResponse.json([V160]);
      }),
    );
    renderReleasesCard();

    expect(
      await screen.findByRole('status', { name: 'Loading the releases' }),
    ).toBeVisible();
    release();
    await rowOf('v1.6.0');
    expect(
      screen.queryByRole('status', { name: 'Loading the releases' }),
    ).toBeNull();
  });

  it('says in the API words why the links could not be read, and reads them again on a retry', async () => {
    const user = userEvent.setup();
    serveReleaseLinks();
    server.use(
      handleListFeatureLinkedReleases(() =>
        refusal(503, { detail: 'The links are down.' }),
      ),
    );
    renderReleasesCard();

    const problem = await screen.findByTestId('feature-releases-error');
    expect(problem).toHaveTextContent(
      'The linked releases could not be read',
    );
    expect(problem).toHaveTextContent('The links are down.');

    server.resetHandlers();
    serveReleaseLinks();
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    await rowOf('v1.6.0');
    expect(screen.queryByTestId('feature-releases-error')).toBeNull();
  });

  it('offers no retry to a session the API refuses', async () => {
    serveReleaseLinks();
    server.use(
      handleListFeatureLinkedReleases(() =>
        refusal(403, {
          code: 'Auth.MissingScope',
          detail: 'Missing scope read:features',
        }),
      ),
    );
    renderReleasesCard();

    const problem = await screen.findByTestId('feature-releases-error');
    expect(within(problem).queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('says to a reader that no Release is linked, and offers nothing', async () => {
    serveReleaseLinks({ links: [] });
    renderReleasesCard(READER);

    const empty = await screen.findByTestId('feature-releases-empty');
    expect(empty).toHaveTextContent('No release linked');
    expect(empty).toHaveTextContent('No release is linked to this feature.');
    expect(screen.queryByRole('link', { name: 'Link a release' })).toBeNull();
  });

  it('invites a writer to link one, from the empty state as from the header, by the same link', async () => {
    serveReleaseLinks({ links: [] });
    renderReleasesCard();

    const empty = await screen.findByTestId('feature-releases-empty');
    const invited = await within(empty).findByRole('link', {
      name: 'Link a release',
    });
    const links = screen.getAllByRole('link', { name: 'Link a release' });

    expect(links).toHaveLength(2);
    expect(links).toContain(invited);
    for (const link of links) {
      expect(link).toHaveAttribute(
        'href',
        '/catalog/features/new-checkout/link-release',
      );
    }
  });

  it('keeps the actions away from a session that may only read, which asks for no Release', async () => {
    const served = serveReleaseLinks();
    renderReleasesCard(READER);

    expect(cellsOf(await rowOf('v1.6.0'))).toEqual([
      'v1.6.0release-1-6-0',
      'Mar 25, 2026',
    ]);
    expect(screen.queryByRole('button', { name: /^Unlink/ })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Link a release' })).toBeNull();
    expect(served.releaseReads.count).toBe(0);
  });
});

describe('the sentence of a session that may link and not read Releases', () => {
  it('says linking needs the right to read releases, in place of the button, and asks for none', async () => {
    const served = serveReleaseLinks();
    renderReleasesCard(WRITER_WITHOUT_RELEASES);

    expect(
      await screen.findByText(
        'Linking a release needs the right to read releases, which your session does not have.',
      ),
    ).toHaveAttribute('role', 'status');
    expect(screen.queryByRole('link', { name: 'Link a release' })).toBeNull();
    // The links are read, and the rows can still be unlinked.
    await rowOf('v1.6.0');
    expect(
      screen.getByRole('button', { name: 'Unlink v1.6.0' }),
    ).toBeVisible();
    expect(served.releaseReads.count).toBe(0);
  });

  it('is not said to a session that may not write', async () => {
    serveReleaseLinks();
    renderReleasesCard(['read:features']);

    await rowOf('v1.6.0');
    expect(screen.queryByText(/needs the right to read releases/)).toBeNull();
  });

  it('says the releases could not be read, with a way to ask again, and the card stays what it is', async () => {
    const user = userEvent.setup();
    serveReleaseLinks();
    server.use(
      handleListReleases(() =>
        refusal(503, { detail: 'The releases are down.' }),
      ),
    );
    renderReleasesCard();

    expect(
      await screen.findByText(
        'The releases could not be read, so none can be linked for now.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Link a release' })).toBeNull();
    expect(screen.queryByTestId('feature-releases-error')).toBeNull();
    await rowOf('v1.6.0');

    serveReleaseLinks();
    await user.click(screen.getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('link', { name: 'Link a release' }),
    ).toBeVisible();
  });
});

describe('a writer of the Releases of a Feature', () => {
  it('is offered no link once every Release that can be linked is linked', async () => {
    serveReleaseLinks({
      // The third has no slug.
      releases: [RELEASES[2]!, RELEASES[3]!, RELEASES[5]!],
    });
    renderReleasesCard();

    await rowOf('v1.6.0');
    expect(screen.queryByRole('link', { name: 'Link a release' })).toBeNull();
  });

  it('has the unlink and the link offered when the scopes are all there', async () => {
    const served = serveReleaseLinks({ links: [V140] });
    renderReleasesCard(WRITER);

    await rowOf('v1.4.0');
    expect(
      await screen.findByRole('link', { name: 'Link a release' }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Unlink v1.4.0' }),
    ).toBeVisible();
    await waitFor(() => expect(served.releaseReads.count).toBe(1));
  });
});
