import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Entitlement } from '@/api-client';
import { handleListFeatures } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  letRequestsGoOut,
  renderWithScopes,
  serveLinkedFeatures,
} from '@/test-fixtures/linked-features-test-support';
import { buildFeature } from '../../../../../../e2e/app/_support/fixtures';
import { EntitlementDetailFeaturesCard } from '../entitlement-detail-features-card';

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/test-fixtures/linked-features-test-support')
  ).createFeatureLinkRouterModule(),
);

useBillingTexts();

// The card of an entitlement's page that lists the Features linked to the entitlement.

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
      stage: index % 2 === 0 ? 'GA' : 'ALPHA',
    }),
  );

// The names of the Features listed: the card also holds the link that offers another.
const listedLinks = () =>
  within(screen.getByTestId('linked-features')).getAllByRole('link');

const renderCard = (scopes?: string[], entitlement = SEATS, combined = false) =>
  renderWithScopes(
    <EntitlementDetailFeaturesCard
      combined={combined}
      entitlement={entitlement}
    />,
    scopes,
  );

describe('the card of the Features of an entitlement', () => {
  it('has a title and says in a line what it shows', async () => {
    serveLinkedFeatures([]);
    renderCard();

    expect(await screen.findByText('Features')).toBeVisible();
    expect(
      screen.getByText('The features this entitlement grants.'),
    ).toBeVisible();
  });

  it('names the Feature as a link to its page, with its stage', async () => {
    const asked = serveLinkedFeatures(features(1));
    renderCard();

    const link = await screen.findByRole('link', { name: 'Feature 1' });
    expect(link).toHaveAttribute('href', '/catalog/features/feature-1');
    expect(
      within(link.closest('li') as HTMLElement).getByText('Generally available'),
    ).toBeVisible();
    expect(asked).toEqual([{ entitlement: 'seats', limit: '200' }]);
  });

  it('lists several Features, with the stage of each', async () => {
    serveLinkedFeatures(features(3));
    renderCard();

    await screen.findByRole('link', { name: 'Feature 1' });
    expect(listedLinks().map((link) => link.textContent)).toEqual([
      'Feature 1',
      'Feature 2',
      'Feature 3',
    ]);
    const stages = screen
      .getAllByTestId('linked-feature')
      .map((row) => row.querySelector('[data-stage]')?.getAttribute('data-stage'));
    expect(stages).toEqual(['GA', 'ALPHA', 'GA']);
  });

  it('shows five and folds the rest behind "Show n more", as the licenses do', async () => {
    const user = userEvent.setup();
    serveLinkedFeatures(features(8));
    renderCard();

    await screen.findByRole('link', { name: 'Feature 1' });
    expect(listedLinks()).toHaveLength(5);
    await user.click(
      screen.getByRole('button', { name: 'Show 3 more features' }),
    );

    expect(listedLinks()).toHaveLength(8);
  });

  it('says in a muted sentence that none is linked', async () => {
    serveLinkedFeatures([]);
    renderCard();

    const empty = await screen.findByTestId('linked-features-empty');
    expect(empty).toHaveTextContent(
      'No feature is linked to this entitlement yet.',
    );
    expect(empty).toHaveClass('text-muted-foreground');
  });

  it('shows a skeleton while the Features are read', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatures(async () => {
        await held;

        return HttpResponse.json({ hasMore: false, items: features(1) });
      }),
    );
    renderCard();

    expect(
      await screen.findByRole('status', { name: 'Loading the linked features' }),
    ).toBeVisible();
    release();
    await screen.findByRole('link', { name: 'Feature 1' });
  });

  it('keeps a failed read inside the card, with a way to read again', async () => {
    const user = userEvent.setup();
    server.use(
      handleListFeatures(() => refusal(500, { detail: 'Features are down.' })),
    );
    renderCard();

    const problem = await screen.findByTestId('linked-features-problem');
    expect(problem).toHaveTextContent('Features are down.');
    expect(screen.getByText('Features')).toBeVisible();

    server.resetHandlers();
    serveLinkedFeatures(features(1));
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('link', { name: 'Feature 1' }),
    ).toBeVisible();
  });

  it('says a session without the read of Features may not, and asks for nothing', async () => {
    const asked = serveLinkedFeatures(features(2));
    renderCard(['read:entitlements']);

    expect(
      await screen.findByTestId('linked-features-needs-scope'),
    ).toHaveTextContent(
      'Showing the features of this entitlement needs the read:features scope, which your session does not hold.',
    );
    await letRequestsGoOut();
    expect(asked).toEqual([]);
  });

  it('lets a long name wrap, with its stage beside it', async () => {
    serveLinkedFeatures([
      buildFeature({
        name: `${'Unbroken'.repeat(30)} export`,
        slug: 'long',
        stage: 'DEPRECATED',
      }),
    ]);
    renderCard();

    const link = await screen.findByRole('link', { name: /Unbroken/ });
    expect(link).toHaveClass('min-w-0', 'break-words');
  });

  it('says a combined entitlement is never linked, and asks for nothing', async () => {
    const asked = serveLinkedFeatures(features(2));
    renderCard(undefined, { ...SEATS, usageSource: 'COMBINED_USAGE' }, true);

    expect(
      await screen.findByText(
        'A combined entitlement is never granted, so no feature is linked to it. Features are linked to its sources.',
      ),
    ).toBeVisible();
    await letRequestsGoOut();
    expect(asked).toEqual([]);
  });
});
