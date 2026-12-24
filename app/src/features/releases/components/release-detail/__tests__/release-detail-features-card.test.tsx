import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { Feature } from '@/api-client';
import {
  handleListFeatures,
  handleUnlinkFeatureFromRelease,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  letRequestsGoOut,
  renderWithScopes,
} from '@/test-fixtures/linked-features-test-support';
import { buildFeature } from '../../../../../../e2e/app/_support/fixtures';
import { ReleaseDetailFeaturesCard } from '../release-detail-features-card';

// The card of the Features a release is named as carrying: what it shows, what it offers to each
// session, and the unlink of each with its confirmation.

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/test-fixtures/linked-features-test-support')
  ).createFeatureLinkRouterModule(),
);

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

afterEach(async () => {
  await testI18n.changeLanguage('en');
});

const WRITER = ['read:features', 'write:features', 'read:releases'];
const READER = ['read:features', 'read:releases'];

const RELEASE = 'release-1-4-0';

const CHECKOUT = buildFeature({
  name: 'New checkout',
  slug: 'new-checkout',
  stage: 'BETA',
});
const EXPORTS = buildFeature({
  name: 'Report exports',
  slug: 'report-exports',
  stage: 'GA',
});

/** Serves the Features that name the release, and accepts an unlink, changing what is read next. */
function serveFeaturesOfRelease(initial: Feature[]) {
  let linked = initial;
  const reads: Array<Record<string, string>> = [];
  const writes: Array<{ feature: string; release: string }> = [];
  server.use(
    handleListFeatures(({ request }) => {
      reads.push(Object.fromEntries(new URL(request.url).searchParams));

      return HttpResponse.json({ hasMore: false, items: linked });
    }),
    handleUnlinkFeatureFromRelease(({ params }) => {
      const feature = String(params.featureSlug);
      writes.push({ feature, release: String(params.releaseSlug) });
      linked = linked.filter(({ slug }) => slug !== feature);

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return { reads, writes };
}

const renderCard = (scopes: string[] = WRITER) =>
  renderWithScopes(
    <ReleaseDetailFeaturesCard releaseSlug={RELEASE} />,
    scopes,
  );

const opener = () => screen.queryByRole('link', { name: 'Link to a feature' });
const unlinkButton = (name: string) =>
  screen.queryByRole('button', { name: `Unlink from ${name}` });
const rows = () => screen.queryAllByTestId('linked-feature');

async function unlink(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(
    await screen.findByRole('button', { name: `Unlink from ${name}` }),
  );
  const confirmation = await screen.findByRole('alertdialog', {
    name: `Unlink from ${name}?`,
  });
  await user.click(
    within(confirmation).getByRole('button', { name: 'Unlink' }),
  );

  return confirmation;
}

describe('the card of the Features of a release', () => {
  it('names each Feature with its stage as a link to its page, and says what a link means', async () => {
    const { reads } = serveFeaturesOfRelease([CHECKOUT, EXPORTS]);
    renderCard();

    expect(
      await screen.findByRole('link', { name: 'New checkout' }),
    ).toHaveAttribute('href', '/catalog/features/new-checkout');
    expect(rows()).toHaveLength(2);
    expect(within(rows()[0]!).getByText('Beta')).toBeVisible();
    expect(within(rows()[1]!).getByText('Generally available')).toBeVisible();
    expect(
      screen.getByText('The features this release is named as carrying.'),
    ).toBeVisible();
    // One request, narrowed to this release: the card and its rows share it.
    expect(reads).toEqual([{ limit: '200', release: RELEASE }]);
  });

  it('says that none is linked to a release that has none, and still offers one', async () => {
    serveFeaturesOfRelease([]);
    renderCard();

    expect(await screen.findByTestId('linked-features-empty')).toHaveTextContent(
      'No feature is linked to this release yet.',
    );
    expect(opener()).toHaveAttribute(
      'href',
      `/releases/${RELEASE}/link-feature`,
    );
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('offers another Feature and the unlink of each to a session that may write, however many it holds', async () => {
    serveFeaturesOfRelease([CHECKOUT, EXPORTS]);
    renderCard();

    await screen.findByRole('button', { name: 'Unlink from New checkout' });
    expect(unlinkButton('Report exports')).toBeVisible();
    expect(opener()).toBeVisible();
  });

  it('is read-only for a session without write:features', async () => {
    serveFeaturesOfRelease([CHECKOUT, EXPORTS]);
    renderCard(READER);

    await screen.findByRole('link', { name: 'New checkout' });
    expect(opener()).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('tells a session that may not list Features that it may not, and asks for nothing', async () => {
    const { reads } = serveFeaturesOfRelease([CHECKOUT]);
    renderCard(['read:releases', 'write:releases']);

    expect(
      await screen.findByTestId('linked-features-needs-scope'),
    ).toHaveTextContent(
      'Showing the features of this release needs the read:features scope, which your session does not hold.',
    );
    await letRequestsGoOut();
    expect(reads).toEqual([]);
    expect(rows()).toHaveLength(0);
    expect(screen.queryByTestId('linked-features-empty')).toBeNull();
    expect(opener()).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('says a failed read in the card, with a way to ask again, and offers nothing meanwhile', async () => {
    let failing = true;
    server.use(
      handleListFeatures(() =>
        failing
          ? refusal(503, { detail: 'Features are down.' })
          : HttpResponse.json({ hasMore: false, items: [CHECKOUT] }),
      ),
    );
    const user = userEvent.setup();
    renderCard();

    const problem = await screen.findByTestId('linked-features-problem');
    expect(problem).toHaveTextContent('Features are down.');
    expect(opener()).toBeNull();

    failing = false;
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('link', { name: 'New checkout' }),
    ).toBeVisible();
  });

  it('tells two Features of the same name apart in the action that unlinks each', async () => {
    serveFeaturesOfRelease(
      ['exports', 'exports-v2'].map((slug) =>
        buildFeature({ name: 'Report exports', slug, stage: 'GA' }),
      ),
    );
    renderCard();

    await screen.findByRole('button', {
      name: 'Unlink from Report exports (exports-v2)',
    });
    expect(unlinkButton('Report exports (exports)')).toBeVisible();
    expect(unlinkButton('Report exports')).toBeNull();
  });
});

describe('unlinking a Feature from the card of a release', () => {
  it('asks first, then ends the link, says so, and gives the focus to the link that offers another', async () => {
    const user = userEvent.setup();
    const { writes } = serveFeaturesOfRelease([CHECKOUT, EXPORTS]);
    renderCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink from New checkout' }),
    );
    const confirmation = await screen.findByRole('alertdialog', {
      name: 'Unlink from New checkout?',
    });
    expect(confirmation).toHaveTextContent(
      'The link ends. It stays in the history of the feature, and the release can be linked again.',
    );
    expect(writes).toEqual([]);
    await user.click(
      within(confirmation).getByRole('button', { name: 'Unlink' }),
    );

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Unlinked from New checkout'),
    );
    expect(writes).toEqual([{ feature: 'new-checkout', release: RELEASE }]);
    await waitFor(() => expect(rows()).toHaveLength(1));
    await waitFor(() => expect(opener()).toHaveFocus());
  });

  it('writes nothing for a confirmation that is cancelled, and gives the focus back to the button', async () => {
    const user = userEvent.setup();
    const { writes } = serveFeaturesOfRelease([CHECKOUT]);
    renderCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink from New checkout' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(unlinkButton('New checkout')).toHaveFocus());
    expect(writes).toEqual([]);
  });

  it.each([
    [
      'UnlinkFeatureFromRelease.NotLinked',
      404,
      'This release is no longer linked to the feature “New checkout”.',
    ],
    [
      'UnlinkFeatureFromRelease.NotFound',
      404,
      'The feature “New checkout” no longer exists.',
    ],
    [
      'UnlinkFeatureFromRelease.ReleaseNotFound',
      404,
      'This release no longer exists.',
    ],
  ])(
    'reads the refusal %s in the confirmation, in words that fit the page of a release',
    async (code, status, sentence) => {
      const user = userEvent.setup();
      serveFeaturesOfRelease([CHECKOUT]);
      server.use(
        handleUnlinkFeatureFromRelease(() =>
          refusal(status, { code, detail: 'Release "release-1-4-0" says' }),
        ),
      );
      renderCard();

      const confirmation = await unlink(user, 'New checkout');

      expect(await within(confirmation).findByText(sentence)).toBeVisible();
      expect(confirmation).not.toHaveTextContent('"release-1-4-0"');
      expect(confirmation).not.toHaveTextContent('this feature');
      expect(toast.success).not.toHaveBeenCalled();
    },
  );

  it('says the whole of it in French', async () => {
    await testI18n.changeLanguage('fr');
    const user = userEvent.setup();
    serveFeaturesOfRelease([CHECKOUT]);
    server.use(
      handleUnlinkFeatureFromRelease(() =>
        refusal(404, {
          code: 'UnlinkFeatureFromRelease.NotLinked',
          detail: 'x',
        }),
      ),
    );
    renderCard();

    expect(
      await screen.findByRole('link', { name: 'Lier à une fonctionnalité' }),
    ).toBeVisible();
    expect(
      screen.getByText(
        'Les fonctionnalités que l’on a notées comme livrées par cette release.',
      ),
    ).toBeVisible();
    await user.click(
      screen.getByRole('button', {
        name: 'Délier de la fonctionnalité New checkout',
      }),
    );
    const confirmation = await screen.findByRole('alertdialog', {
      name: 'Délier de « New checkout » ?',
    });
    expect(confirmation).toHaveTextContent(
      'Le lien prend fin. Il reste dans l’historique de la fonctionnalité, et la release pourra être liée de nouveau.',
    );
    await user.click(
      within(confirmation).getByRole('button', { name: 'Délier' }),
    );

    expect(
      await within(confirmation).findByText(
        'Cette release n’est plus liée à la fonctionnalité « New checkout ».',
      ),
    ).toBeVisible();
  });
});
