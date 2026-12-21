import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { handleListFeatures } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  letRequestsGoOut,
  renderWithScopes,
  serveLinkedFeatures,
} from '@/test-fixtures/linked-features-test-support';
import {
  buildFeature,
  buildFeatureFlag,
} from '../../../../../e2e/app/_support/fixtures';
import { FeatureFlagFeatureCard } from '../feature-flag-detail/feature-flag-feature-card';

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/test-fixtures/linked-features-test-support')
  ).createFeatureLinkRouterModule(),
);

useBillingTexts();

// The card of a flag's page that says which Feature the flag serves.

const FLAG = buildFeatureFlag({ name: 'Checkout gate', slug: 'checkout-gate' });
const CHECKOUT = buildFeature({
  name: 'New checkout',
  slug: 'new-checkout',
  stage: 'BETA',
});

const renderCard = (scopes?: string[]) =>
  renderWithScopes(<FeatureFlagFeatureCard featureFlag={FLAG} />, scopes);

describe('the card of the Feature a flag serves', () => {
  it('has a title and says in a line what it shows', async () => {
    serveLinkedFeatures([]);
    renderCard();

    expect(await screen.findByText('Feature')).toBeVisible();
    expect(
      screen.getByText('The feature this flag releases to customers.'),
    ).toBeVisible();
  });

  it('names the Feature the flag serves as a link to its page, with its stage', async () => {
    const asked = serveLinkedFeatures([CHECKOUT]);
    renderCard();

    const link = await screen.findByRole('link', { name: 'New checkout' });
    expect(link).toHaveAttribute('href', '/catalog/features/new-checkout');
    expect(
      within(link.closest('li') as HTMLElement).getByText('Beta'),
    ).toBeVisible();
    expect(asked).toEqual([{ flag: 'checkout-gate', limit: '200' }]);
  });

  it('shows every Feature if the API ever answers several, rather than hide data', async () => {
    serveLinkedFeatures([
      CHECKOUT,
      buildFeature({ name: 'Report exports', slug: 'report-exports' }),
    ]);
    renderCard();

    await screen.findByRole('link', { name: 'New checkout' });
    expect(screen.getByRole('link', { name: 'Report exports' })).toBeVisible();
  });

  it('says in a muted sentence that the flag serves no Feature', async () => {
    serveLinkedFeatures([]);
    renderCard();

    const empty = await screen.findByTestId('linked-features-empty');
    expect(empty).toHaveTextContent('This flag releases no feature.');
    expect(empty).toHaveClass('text-muted-foreground');
  });

  it('shows a skeleton while the Feature is read', async () => {
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleListFeatures(async () => {
        await held;

        return HttpResponse.json({ hasMore: false, items: [CHECKOUT] });
      }),
    );
    renderCard();

    expect(
      await screen.findByRole('status', { name: 'Loading the linked features' }),
    ).toBeVisible();
    release();
    await screen.findByRole('link', { name: 'New checkout' });
  });

  it('keeps a failed read inside the card, with a way to read again', async () => {
    const user = userEvent.setup();
    server.use(
      handleListFeatures(() => refusal(503, { detail: 'Features are down.' })),
    );
    renderCard();

    const problem = await screen.findByTestId('linked-features-problem');
    expect(problem).toHaveTextContent('Features are down.');
    // The card's own title is still there: the page is not broken.
    expect(screen.getByText('Feature')).toBeVisible();

    server.resetHandlers();
    serveLinkedFeatures([CHECKOUT]);
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    expect(
      await screen.findByRole('link', { name: 'New checkout' }),
    ).toBeVisible();
  });

  it('says a session without the read of Features may not, and asks for nothing', async () => {
    const asked = serveLinkedFeatures([CHECKOUT]);
    renderCard(['read:feature_flags', 'write:feature_flags']);

    expect(
      await screen.findByTestId('linked-features-needs-scope'),
    ).toHaveTextContent(
      'Showing the feature of this flag needs the read:features scope, which your session does not hold.',
    );
    await letRequestsGoOut();
    expect(asked).toEqual([]);
  });

  it('lets a long name wrap, with its stage beside it', async () => {
    const long = buildFeature({
      name: `${'Unbroken'.repeat(30)} checkout`,
      slug: 'long',
      stage: 'GA',
    });
    serveLinkedFeatures([long]);
    renderCard();

    const link = await screen.findByRole('link', { name: long.name });
    expect(link).toHaveClass('min-w-0', 'break-words');
  });

  it('draws nothing for a flag the API sent without a slug', () => {
    const asked = serveLinkedFeatures([CHECKOUT]);
    const { container } = renderWithScopes(
      <FeatureFlagFeatureCard featureFlag={{ ...FLAG, slug: undefined }} />,
    );

    expect(container).toBeEmptyDOMElement();
    expect(asked).toEqual([]);
  });
});
