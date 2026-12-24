import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import {
  handleLinkFeatureToFlag,
  handleListFeatureLinkedFlags,
  handleListFeatures,
  handleUnlinkFeatureFromFlag,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { renderWithScopes } from '@/test-fixtures/linked-features-test-support';
import { FeatureFlagFeatureCard } from '../feature-flag-detail/feature-flag-feature-card';
import {
  CHECKOUT,
  EXPORTS,
  FLAG,
  READER,
  serveFeatureOfFlag,
  WRITER,
} from './feature-of-flag-test-support';

// What the card of the Feature a flag serves offers and writes: the link to the dialog that links
// one, the role where it is shown, and the unlink with its confirmation.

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

const renderCard = (scopes: string[] = WRITER) =>
  renderWithScopes(<FeatureFlagFeatureCard featureFlag={FLAG} />, scopes);

const opener = () => screen.queryByRole('link', { name: 'Link to a feature' });
const unlinkButton = () =>
  screen.queryByRole('button', { name: 'Unlink from New checkout' });
const roleTrigger = () =>
  screen.findByRole('button', {
    description: 'Edit the role of Checkout gate',
  });

describe('the card of a flag that serves no Feature', () => {
  it('offers a session that may write a link to the dialog that links one', async () => {
    const served = serveFeatureOfFlag();
    renderCard();

    expect(
      await screen.findByRole('link', { name: 'Link to a feature' }),
    ).toHaveAttribute('href', '/feature-flags/checkout-gate/link-feature');
    // Offered without reading every Feature: only those of the flag were asked for.
    expect(served.featureReads).toEqual(['checkout-gate']);
  });

  it.each([
    ['may only read', READER],
    ['may not list Features', ['read:feature_flags', 'write:feature_flags']],
  ])('offers nothing to a session that %s', async (_who, scopes) => {
    serveFeatureOfFlag();
    renderCard(scopes);

    await screen.findByTestId(
      scopes === READER
        ? 'linked-features-empty'
        : 'linked-features-needs-scope',
    );
    expect(opener()).toBeNull();
  });

  it('offers nothing while the Features of the flag could not be read', async () => {
    server.use(
      handleListFeatures(() => refusal(503, { detail: 'Features are down.' })),
    );
    renderCard();

    await screen.findByTestId('linked-features-problem');
    expect(opener()).toBeNull();
  });
});

describe('the card of a flag that serves a Feature', () => {
  it.each([
    ['GATING', 'Gating'],
    ['ROLLOUT', 'Rollout'],
    ['AB_TEST', 'A/B test'],
    ['KILL_SWITCH', 'Kill switch'],
    [null, 'None'],
  ] as const)('shows the role %s of the link as %s', async (role, label) => {
    serveFeatureOfFlag({ role, serving: CHECKOUT });
    renderCard();

    expect(await roleTrigger()).toHaveTextContent(label);
    expect(screen.getByText('Role')).toBeVisible();
    expect(unlinkButton()).toBeVisible();
    // A flag serves one Feature: there is nothing to link.
    expect(opener()).toBeNull();
  });

  it('shows a session that may only read the role as text, and no action', async () => {
    serveFeatureOfFlag({ role: 'ROLLOUT', serving: CHECKOUT });
    renderCard(READER);

    expect(await screen.findByText('Rollout')).toBeVisible();
    expect(screen.queryByRole('button')).toBeNull();
    expect(opener()).toBeNull();
    expect(
      screen.getByRole('link', { name: 'New checkout' }),
    ).toBeVisible();
  });

  it('keeps a failed read of the role in its row, with the rest of the card and a way to read again', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag({ role: 'ROLLOUT', serving: CHECKOUT });
    server.use(
      handleListFeatureLinkedFlags(() =>
        refusal(503, { detail: 'The links are down.' }),
      ),
    );
    renderCard();

    const problem = await screen.findByTestId('flag-link-role-problem');
    expect(problem).toHaveTextContent('The role could not be read');
    expect(problem).toHaveTextContent('The links are down.');
    expect(unlinkButton()).toBeVisible();

    serveFeatureOfFlag({ role: 'ROLLOUT', serving: CHECKOUT });
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    expect(await roleTrigger()).toHaveTextContent('Rollout');
  });

  it.each([
    ['A/B test', '{"role":"AB_TEST"}'],
    ['None', ''],
  ])('saves the role %s where it is shown', async (label, body) => {
    const user = userEvent.setup();
    const served = serveFeatureOfFlag({ role: 'ROLLOUT', serving: CHECKOUT });
    renderCard();

    await user.click(await roleTrigger());
    await user.click(await screen.findByRole('button', { name: label }));

    await waitFor(() =>
      expect(served.writes).toEqual([
        { body, feature: 'new-checkout', flag: 'checkout-gate', method: 'PUT' },
      ]),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Role',
        expect.anything(),
      ),
    );
  });

  it('names the Feature in the refusal of a role, since the page is not its own', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag({ role: 'ROLLOUT', serving: CHECKOUT });
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, {
          code: 'LinkFeatureToFlag.NotFound',
          detail: 'Feature "new-checkout" not found',
        }),
      ),
    );
    renderCard();

    await user.click(await roleTrigger());
    await user.click(await screen.findByRole('button', { name: 'Gating' }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The feature “New checkout” no longer exists.',
      ),
    );
  });

  // The row that held the editor goes away with its Feature: the focus must not fall to the page.
  it('keeps the focus in the card when a refused role shows that the flag now serves another Feature', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag({ role: 'ROLLOUT', serving: CHECKOUT });
    let moved = false;
    server.use(
      handleListFeatures(() =>
        HttpResponse.json({
          hasMore: false,
          items: [moved ? EXPORTS : CHECKOUT],
        }),
      ),
      handleLinkFeatureToFlag(() => {
        moved = true;

        return refusal(409, {
          code: 'LinkFeatureToFlag.FlagLinkedElsewhere',
          detail: 'Feature flag "checkout-gate" is already linked',
        });
      }),
    );
    renderCard();

    await user.click(await roleTrigger());
    await user.click(await screen.findByRole('button', { name: 'Gating' }));

    expect(
      await screen.findByRole('link', { name: 'Report exports' }),
    ).toBeVisible();
    await waitFor(() =>
      expect(screen.getByRole('group', { name: 'Feature' })).toHaveFocus(),
    );
  });

  it('unlinks after a confirmation, says so, and offers to link again', async () => {
    const user = userEvent.setup();
    const served = serveFeatureOfFlag({ serving: CHECKOUT });
    renderCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink from New checkout' }),
    );
    const confirmation = await screen.findByRole('alertdialog', {
      name: 'Unlink from New checkout?',
    });
    expect(confirmation).toHaveTextContent(
      'The link ends. It stays in the history of the feature, and the flag can be linked again.',
    );
    expect(served.writes).toEqual([]);
    await user.click(
      within(confirmation).getByRole('button', { name: 'Unlink' }),
    );

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Unlinked from New checkout'),
    );
    expect(served.writes).toEqual([
      {
        body: '',
        feature: 'new-checkout',
        flag: 'checkout-gate',
        method: 'DELETE',
      },
    ]);
    expect(await screen.findByTestId('linked-features-empty')).toBeVisible();
    // The row and its button are gone: the focus goes to the link that offers another Feature.
    await waitFor(() =>
      expect(
        screen.getByRole('link', { name: 'Link to a feature' }),
      ).toHaveFocus(),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('writes nothing for a confirmation that is cancelled', async () => {
    const user = userEvent.setup();
    const served = serveFeatureOfFlag({ serving: CHECKOUT });
    renderCard();

    await user.click(
      await screen.findByRole('button', { name: 'Unlink from New checkout' }),
    );
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).toBeNull(),
    );
    expect(served.writes).toEqual([]);
  });

  it.each([
    [
      'UnlinkFeatureFromFlag.NotLinked',
      'This flag is no longer linked to the feature “New checkout”.',
    ],
    [
      'UnlinkFeatureFromFlag.NotFound',
      'The feature “New checkout” no longer exists.',
    ],
    ['UnlinkFeatureFromFlag.FlagNotFound', 'This flag no longer exists.'],
  ])(
    'reads the refusal %s in the confirmation, in words that fit the page of a flag',
    async (code, sentence) => {
      const user = userEvent.setup();
      serveFeatureOfFlag({ serving: CHECKOUT });
      server.use(
        handleUnlinkFeatureFromFlag(() =>
          refusal(404, { code, detail: 'Feature flag "checkout-gate" says' }),
        ),
      );
      renderCard();

      await user.click(
        await screen.findByRole('button', { name: 'Unlink from New checkout' }),
      );
      const confirmation = await screen.findByRole('alertdialog');
      await user.click(
        within(confirmation).getByRole('button', { name: 'Unlink' }),
      );

      expect(
        await within(confirmation).findByText(sentence),
      ).toBeVisible();
      expect(confirmation).not.toHaveTextContent('"checkout-gate"');
      expect(toast.success).not.toHaveBeenCalled();
    },
  );

  it('says the whole of it in French', async () => {
    await testI18n.changeLanguage('fr');
    const user = userEvent.setup();
    serveFeatureOfFlag({ role: 'KILL_SWITCH', serving: CHECKOUT });
    renderCard();

    expect(
      await screen.findByRole('button', {
        description: 'Modifier le rôle de Checkout gate',
      }),
    ).toHaveTextContent('Coupe-circuit');
    await user.click(
      screen.getByRole('button', {
        name: 'Délier de la fonctionnalité New checkout',
      }),
    );

    expect(
      await screen.findByRole('alertdialog', {
        name: 'Délier de « New checkout » ?',
      }),
    ).toHaveTextContent(
      'Le lien prend fin. Il reste dans l’historique de la fonctionnalité, et le flag pourra être lié de nouveau.',
    );
  });
});
