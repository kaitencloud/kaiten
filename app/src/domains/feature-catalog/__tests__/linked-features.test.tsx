import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature } from '@/api-client';
import { handleListFeatures } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  type FeatureListReads,
  letRequestsGoOut,
  renderWithScopes,
  serveLinkedFeatures,
} from '@/test-fixtures/linked-features-test-support';
import { buildFeature } from '../../../../e2e/app/_support/fixtures';
import { LinkedFeatures, type LinkedFeaturesFilter } from '..';

// The Features linked to a flag, to an entitlement or to a Release, as the page of that object shows
// them: the states of the read, and what a session without the right to list Features is not asked
// for.

vi.mock('@tanstack/react-router', async () =>
  (
    await import('@/test-fixtures/linked-features-test-support')
  ).createFeatureLinkRouterModule(),
);

useBillingTexts();

const EMPTY = 'No feature is linked.';
const NEEDS_SCOPE = 'Showing features needs the read:features scope.';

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

let asked: FeatureListReads = [];
const serve = (features: Feature[]) => {
  asked = serveLinkedFeatures(features);
};

function renderLinked(
  filter: LinkedFeaturesFilter = { flag: 'checkout-gate' },
  {
    previewSize,
    scopes,
  }: { previewSize?: number; scopes?: string[] } = {},
) {
  return renderWithScopes(
    <LinkedFeatures
      emptyText={EMPTY}
      filter={filter}
      needsScopeText={NEEDS_SCOPE}
      previewSize={previewSize}
    />,
    scopes,
  );
}

describe('the Features linked to a flag, an entitlement or a Release', () => {
  it('draws in the row of each Feature what a screen that manages the link hands on: what it says of the link, then its action', async () => {
    serve([CHECKOUT, EXPORTS]);
    renderWithScopes(
      <LinkedFeatures
        action={(feature) => (
          <button type="button">Unlink {feature.name}</button>
        )}
        emptyText={EMPTY}
        filter={{ flag: 'checkout-gate' }}
        needsScopeText={NEEDS_SCOPE}
      >
        {(feature) => <button type="button">Role of {feature.name}</button>}
      </LinkedFeatures>,
    );

    for (const { name } of [CHECKOUT, EXPORTS]) {
      const link = await screen.findByRole('link', { name });
      const row = within(link.closest('li') as HTMLElement);
      // The order a keyboard goes through them.
      expect(
        row.getAllByRole('button').map((button) => button.textContent),
      ).toEqual([`Role of ${name}`, `Unlink ${name}`]);
    }
    expect(screen.getAllByRole('button')).toHaveLength(4);
  });

  it('names a Feature as a link to its page, with the badge of its stage', async () => {
    serve([CHECKOUT]);
    renderLinked();

    const link = await screen.findByRole('link', { name: 'New checkout' });
    expect(link).toHaveAttribute('href', '/catalog/features/new-checkout');
    // Seen as a link before it is hovered.
    expect(link).toHaveClass('underline', 'underline-offset-4');
    const row = link.closest('li') as HTMLElement;
    expect(row.querySelector('[data-stage]')).toHaveAttribute(
      'data-stage',
      'BETA',
    );
    expect(within(row).getByText('Beta')).toBeVisible();
  });

  it('shows every Feature the API lists, in its order, when it is told to fold none', async () => {
    serve([CHECKOUT, EXPORTS]);
    renderLinked({ flag: 'checkout-gate' });

    await screen.findByRole('link', { name: 'New checkout' });
    expect(
      screen.getAllByRole('link').map((link) => link.textContent),
    ).toEqual(['New checkout', 'Report exports']);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('asks for the Features of the flag, of the entitlement or of the Release, and of nothing else', async () => {
    serve([CHECKOUT]);
    const { unmount } = renderLinked({ flag: 'checkout-gate' });
    await screen.findByRole('link', { name: 'New checkout' });
    expect(asked).toEqual([{ flag: 'checkout-gate', limit: '200' }]);
    unmount();

    const { unmount: leave } = renderLinked({ entitlement: 'seats' });
    await screen.findByRole('link', { name: 'New checkout' });
    expect(asked).toEqual([
      { flag: 'checkout-gate', limit: '200' },
      { entitlement: 'seats', limit: '200' },
    ]);
    leave();

    renderLinked({ release: 'release-1-4-0' });
    await screen.findByRole('link', { name: 'New checkout' });
    expect(asked.at(-1)).toEqual({ limit: '200', release: 'release-1-4-0' });
    expect(asked).toHaveLength(3);
  });

  it('says in the words of its page that it is linked to none', async () => {
    serve([]);
    renderLinked();

    expect(await screen.findByTestId('linked-features-empty')).toHaveTextContent(
      EMPTY,
    );
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('shows rows to be while the Features are on their way', async () => {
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
    renderLinked();

    expect(
      await screen.findByRole('status', { name: 'Loading the linked features' }),
    ).toBeVisible();
    release();
    await screen.findByRole('link', { name: 'New checkout' });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says in the API words why they could not be read, and reads them again on a retry', async () => {
    const user = userEvent.setup();
    server.use(
      handleListFeatures(() => refusal(503, { detail: 'Features are down.' })),
    );
    renderLinked();

    const problem = await screen.findByTestId('linked-features-problem');
    expect(problem).toHaveTextContent('The linked features could not be read');
    expect(problem).toHaveTextContent('Features are down.');

    server.resetHandlers();
    serve([CHECKOUT]);
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    await screen.findByRole('link', { name: 'New checkout' });
    expect(screen.queryByTestId('linked-features-problem')).toBeNull();
  });

  it('offers no retry to a session the API refuses', async () => {
    server.use(
      handleListFeatures(() =>
        refusal(403, {
          code: 'Auth.MissingScope',
          detail: 'Missing scope read:features',
        }),
      ),
    );
    renderLinked();

    const problem = await screen.findByTestId('linked-features-problem');
    expect(within(problem).queryByRole('button', { name: 'Retry' })).toBeNull();
  });

  it('keeps the Features it read when a later read fails', async () => {
    serve([CHECKOUT]);
    const { client } = renderLinked();
    await screen.findByRole('link', { name: 'New checkout' });

    server.use(handleListFeatures(() => refusal(500, { detail: 'Down.' })));
    await client.invalidateQueries();

    await waitFor(() =>
      expect(client.isFetching()).toBe(0),
    );
    expect(screen.getByRole('link', { name: 'New checkout' })).toBeVisible();
    expect(screen.queryByTestId('linked-features-problem')).toBeNull();
  });

  it('asks for nothing and says so when the session may not list Features', async () => {
    serve([CHECKOUT]);
    renderLinked({ flag: 'checkout-gate' }, { scopes: ['read:feature_flags'] });

    expect(
      await screen.findByTestId('linked-features-needs-scope'),
    ).toHaveTextContent(NEEDS_SCOPE);
    // Give a request the time it would take, then count: none was made.
    await letRequestsGoOut();
    expect(asked).toEqual([]);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('reads for a session whose token holds the scope of a write, which reads too', async () => {
    serve([CHECKOUT]);
    renderLinked({ flag: 'checkout-gate' }, { scopes: ['write:features'] });

    expect(
      await screen.findByRole('link', { name: 'New checkout' }),
    ).toBeVisible();
  });

  it('lets a long name wrap inside its row and keeps the stage whole', async () => {
    const long = buildFeature({
      name: `${'Extraordinarily'.repeat(12)} checkout`,
      slug: 'long-name',
      stage: 'GA',
    });
    serve([long]);
    renderLinked();

    const link = await screen.findByRole('link', { name: long.name });
    expect(link).toHaveClass('min-w-0', 'break-words');
    const row = link.closest('li') as HTMLElement;
    expect(row.querySelector('[data-stage]')).toHaveClass('shrink-0');
  });

  describe('when it folds the list', () => {
    const many = Array.from({ length: 7 }, (_, index) =>
      buildFeature({
        name: `Feature ${index + 1}`,
        slug: `feature-${index + 1}`,
      }),
    );

    it('shows the first of them and offers the rest in one step', async () => {
      const user = userEvent.setup();
      serve(many);
      renderLinked({ entitlement: 'seats' }, { previewSize: 5 });

      await screen.findByRole('link', { name: 'Feature 1' });
      expect(screen.getAllByRole('link')).toHaveLength(5);
      await user.click(
        screen.getByRole('button', { name: 'Show 2 more features' }),
      );

      expect(screen.getAllByRole('link')).toHaveLength(7);
      expect(screen.queryByRole('button')).toBeNull();
    });

    it('gives the focus to the first Feature it adds when the button that unfolds it goes away', async () => {
      const user = userEvent.setup();
      serve(many);
      renderLinked({ entitlement: 'seats' }, { previewSize: 5 });
      await screen.findByRole('link', { name: 'Feature 1' });

      await user.click(
        screen.getByRole('button', { name: 'Show 2 more features' }),
      );

      expect(screen.getByRole('link', { name: 'Feature 6' })).toHaveFocus();
    });

    it('does not take the focus when the list opens unfolded', async () => {
      serve(many.slice(0, 3));
      renderLinked({ entitlement: 'seats' }, { previewSize: 5 });

      await screen.findByRole('link', { name: 'Feature 3' });
      expect(document.body).toHaveFocus();
    });

    it('says "one more" in the singular', async () => {
      serve(many.slice(0, 6));
      renderLinked({ entitlement: 'seats' }, { previewSize: 5 });

      expect(
        await screen.findByRole('button', { name: 'Show 1 more feature' }),
      ).toBeVisible();
    });

    it('offers nothing when every Feature fits', async () => {
      serve(many.slice(0, 5));
      renderLinked({ entitlement: 'seats' }, { previewSize: 5 });

      await screen.findByRole('link', { name: 'Feature 5' });
      expect(screen.queryByRole('button')).toBeNull();
    });
  });
});
