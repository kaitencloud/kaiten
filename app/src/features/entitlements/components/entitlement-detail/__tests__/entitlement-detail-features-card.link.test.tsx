import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { Entitlement, Feature } from '@/api-client';
import {
  handleListFeatures,
  handleUnlinkFeatureFromEntitlement,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  letRequestsGoOut,
  renderWithScopes,
} from '@/test-fixtures/linked-features-test-support';
import { buildFeature } from '../../../../../../e2e/app/_support/fixtures';
import { EntitlementDetailFeaturesCard } from '../entitlement-detail-features-card';

// What the card of the Features of an entitlement offers and writes: the link to the dialog that
// links one, and the unlink of each with its confirmation.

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

const WRITER = ['read:features', 'write:features', 'read:entitlements'];
const READER = ['read:features', 'read:entitlements'];

const SEATS: Entitlement = {
  createdAt: '2026-03-01T09:00:00.000Z',
  description: '',
  id: 'entitlement-seats',
  name: 'Seats',
  slug: 'seats',
  type: 'NUMBER',
  updatedAt: '2026-03-01T09:00:00.000Z',
  usageSource: 'CALCULATED_USAGE',
};

const features = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    buildFeature({
      name: `Feature ${index + 1}`,
      slug: `feature-${index + 1}`,
      stage: 'GA',
    }),
  );

/** Serves the Features of the entitlement, and accepts an unlink, changing what is read next. */
function serveFeaturesOfSeats(initial: Feature[]) {
  let linked = initial;
  const writes: Array<{ entitlement: string; feature: string }> = [];
  server.use(
    handleListFeatures(() =>
      HttpResponse.json({ hasMore: false, items: linked }),
    ),
    handleUnlinkFeatureFromEntitlement(({ params }) => {
      const feature = String(params.featureSlug);
      writes.push({
        entitlement: String(params.entitlementSlug),
        feature,
      });
      linked = linked.filter(({ slug }) => slug !== feature);

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return writes;
}

const renderCard = (scopes: string[] = WRITER, combined = false) =>
  renderWithScopes(
    <EntitlementDetailFeaturesCard combined={combined} entitlement={SEATS} />,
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

describe('two linked Features that carry the same name', () => {
  const [first, second] = ['exports', 'exports-v2'].map((slug) =>
    buildFeature({ name: 'Report exports', slug, stage: 'GA' }),
  ) as [Feature, Feature];
  const other = buildFeature({
    name: 'Team workspaces',
    slug: 'team-workspaces',
    stage: 'GA',
  });

  it('are told apart by their slug in the action that unlinks each, its confirmation and its toast, and the other reads as before', async () => {
    const user = userEvent.setup();
    const writes = serveFeaturesOfSeats([first, second, other]);
    renderCard();

    await screen.findByRole('button', {
      name: 'Unlink from Team workspaces',
    });
    expect(unlinkButton('Report exports (exports)')).toBeInTheDocument();
    expect(unlinkButton('Report exports')).toBeNull();

    await unlink(user, 'Report exports (exports-v2)');

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Unlinked from Report exports (exports-v2)',
      ),
    );
    expect(writes).toEqual([{ entitlement: 'seats', feature: 'exports-v2' }]);
    // Alone with its name again, it reads as any other.
    expect(
      await screen.findByRole('button', {
        name: 'Unlink from Report exports',
      }),
    ).toBeVisible();
  });
});

describe('the opener on the card of the Features of an entitlement', () => {
  it.each([
    ['holds no Feature', 0],
    ['holds one', 1],
    ['holds several, folded', 8],
  ])('is offered to a session that may write when the card %s', async (_what, count) => {
    serveFeaturesOfSeats(features(count));
    renderCard();

    expect(
      await screen.findByRole('link', { name: 'Link to a feature' }),
    ).toHaveAttribute('href', '/catalog/entitlements/seats/link-feature');
  });

  it('is offered without reading every Feature: only those of the entitlement are asked for', async () => {
    const asked: string[] = [];
    server.use(
      handleListFeatures(({ request }) => {
        asked.push(new URL(request.url).search);

        return HttpResponse.json({ hasMore: false, items: [] });
      }),
    );
    renderCard();

    await screen.findByRole('link', { name: 'Link to a feature' });
    await letRequestsGoOut();
    expect(asked).toEqual(['?entitlement=seats&limit=200']);
  });

  it.each([
    ['may only read', READER, 'linked-features'],
    [
      'may not list Features',
      ['read:entitlements', 'write:entitlements'],
      'linked-features-needs-scope',
    ],
  ])('is not offered to a session that %s, nor is an unlink', async (_who, scopes, testId) => {
    serveFeaturesOfSeats(features(2));
    renderCard(scopes);

    await screen.findByTestId(testId);
    expect(opener()).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('is not offered while the Features of the entitlement could not be read', async () => {
    server.use(
      handleListFeatures(() => refusal(503, { detail: 'Features are down.' })),
    );
    renderCard();

    await screen.findByTestId('linked-features-problem');
    expect(opener()).toBeNull();
  });

  it('is not offered for a combined entitlement, which gets no control', async () => {
    serveFeaturesOfSeats(features(2));
    renderCard(WRITER, true);

    await screen.findByText(/A combined entitlement is never granted/);
    await letRequestsGoOut();
    expect(opener()).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('unlinking a Feature from the card of an entitlement', () => {
  it('has an action on each Feature, named by it', async () => {
    serveFeaturesOfSeats(features(3));
    renderCard();

    await screen.findByRole('button', { name: 'Unlink from Feature 1' });
    expect(unlinkButton('Feature 2')).toBeVisible();
    expect(unlinkButton('Feature 3')).toBeVisible();
  });

  it('asks first, then ends the link, says so, and gives the focus to the link that offers another', async () => {
    const user = userEvent.setup();
    const writes = serveFeaturesOfSeats(features(2));
    renderCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink from Feature 1' }),
    );
    const confirmation = await screen.findByRole('alertdialog', {
      name: 'Unlink from Feature 1?',
    });
    expect(confirmation).toHaveTextContent(
      'The link ends. It stays in the history of the feature, and the entitlement can be linked again.',
    );
    expect(writes).toEqual([]);
    await user.click(
      within(confirmation).getByRole('button', { name: 'Unlink' }),
    );

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Unlinked from Feature 1'),
    );
    expect(writes).toEqual([{ entitlement: 'seats', feature: 'feature-1' }]);
    await waitFor(() => expect(rows()).toHaveLength(1));
    await waitFor(() => expect(opener()).toHaveFocus());
  });

  it('writes nothing for a confirmation that is cancelled, and gives the focus back to the button', async () => {
    const user = userEvent.setup();
    const writes = serveFeaturesOfSeats(features(2));
    renderCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink from Feature 2' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    await waitFor(() => expect(unlinkButton('Feature 2')).toHaveFocus());
    expect(writes).toEqual([]);
  });

  it('keeps a folded list folded', async () => {
    const user = userEvent.setup();
    serveFeaturesOfSeats(features(8));
    renderCard();
    await screen.findByRole('button', { name: 'Show 3 more features' });

    await unlink(user, 'Feature 2');

    expect(
      await screen.findByRole('button', { name: 'Show 2 more features' }),
    ).toBeVisible();
    expect(rows()).toHaveLength(5);
  });

  it('keeps an unfolded list unfolded', async () => {
    const user = userEvent.setup();
    serveFeaturesOfSeats(features(8));
    renderCard();
    await user.click(
      await screen.findByRole('button', { name: 'Show 3 more features' }),
    );

    await unlink(user, 'Feature 7');

    await waitFor(() => expect(rows()).toHaveLength(7));
    expect(screen.queryByRole('button', { name: /^Show / })).toBeNull();
    await waitFor(() => expect(opener()).toHaveFocus());
  });

  it('shows the sentence of none once the last one is unlinked', async () => {
    const user = userEvent.setup();
    serveFeaturesOfSeats(features(1));
    renderCard();

    await unlink(user, 'Feature 1');

    expect(await screen.findByTestId('linked-features-empty')).toBeVisible();
    await waitFor(() => expect(opener()).toHaveFocus());
  });

  it.each([
    [
      'UnlinkFeatureFromEntitlement.NotLinked',
      404,
      'This entitlement is no longer linked to the feature “Feature 1”.',
    ],
    [
      'UnlinkFeatureFromEntitlement.NotFound',
      404,
      'The feature “Feature 1” no longer exists.',
    ],
    [
      'UnlinkFeatureFromEntitlement.EntitlementNotFound',
      404,
      'This entitlement no longer exists.',
    ],
    ['AIUsage.Disabled', 403, 'AI functionality is currently unavailable.'],
  ])(
    'reads the refusal %s in the confirmation, in words that fit the page of an entitlement',
    async (code, status, sentence) => {
      const user = userEvent.setup();
      serveFeaturesOfSeats(features(1));
      server.use(
        handleUnlinkFeatureFromEntitlement(() =>
          refusal(status, { code, detail: 'Entitlement "seats" says' }),
        ),
      );
      renderCard();

      const confirmation = await unlink(user, 'Feature 1');

      expect(await within(confirmation).findByText(sentence)).toBeVisible();
      expect(confirmation).not.toHaveTextContent('"seats"');
      expect(confirmation).not.toHaveTextContent('this feature');
      expect(toast.success).not.toHaveBeenCalled();
    },
  );

  it('says the whole of it in French', async () => {
    await testI18n.changeLanguage('fr');
    const user = userEvent.setup();
    serveFeaturesOfSeats(features(1));
    server.use(
      handleUnlinkFeatureFromEntitlement(() =>
        refusal(404, { code: 'UnlinkFeatureFromEntitlement.NotLinked', detail: 'x' }),
      ),
    );
    renderCard();

    expect(
      await screen.findByRole('link', { name: 'Lier à une fonctionnalité' }),
    ).toBeVisible();
    await user.click(
      screen.getByRole('button', {
        name: 'Délier de la fonctionnalité Feature 1',
      }),
    );
    const confirmation = await screen.findByRole('alertdialog', {
      name: 'Délier de « Feature 1 » ?',
    });
    expect(confirmation).toHaveTextContent(
      'Le lien prend fin. Il reste dans l’historique de la fonctionnalité, et le droit pourra être lié de nouveau.',
    );
    await user.click(
      within(confirmation).getByRole('button', { name: 'Délier' }),
    );

    expect(
      await within(confirmation).findByText(
        'Ce droit n’est plus lié à la fonctionnalité « Feature 1 ».',
      ),
    ).toBeVisible();
  });
});
