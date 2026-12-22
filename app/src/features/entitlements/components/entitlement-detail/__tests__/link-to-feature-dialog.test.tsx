import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { Feature } from '@/api-client';
import {
  handleLinkFeatureToEntitlement,
  handleListFeatures,
} from '@/api-client/msw.gen';
import { featuresLinkedToEntitlementQueryOptions } from '@/domains/feature-catalog';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { renderWithScopes } from '@/test-fixtures/linked-features-test-support';
import { buildFeature } from '../../../../../../e2e/app/_support/fixtures';
import { LinkToFeatureDialog } from '../link-to-feature-dialog';

// The dialog that links an entitlement to a Feature, as its route holds it: open until it asks to
// be closed. It reads what it offers itself. How its route is left is read in the test of the
// route and end to end.

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

afterEach(async () => {
  await testI18n.changeLanguage('en');
});

const WRITER = ['read:features', 'write:features', 'read:entitlements'];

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
const WORKSPACES = buildFeature({
  name: 'Team workspaces',
  slug: 'team-workspaces',
  stage: 'GA',
});
const RETIRED = buildFeature({
  name: 'Retired importer',
  slug: 'retired-importer',
  stage: 'ARCHIVED',
});

/**
 * Serves the Features of the organization and those of the entitlement, and accepts a link,
 * changing what is read next.
 */
function serveFeatures({
  catalogue = [CHECKOUT, EXPORTS, WORKSPACES, RETIRED],
  linked = [WORKSPACES],
}: { catalogue?: Feature[]; linked?: Feature[] } = {}) {
  let held = linked;
  const writes: Array<{ body: string; entitlement: string; feature: string }> =
    [];
  server.use(
    handleListFeatures(({ request }) => {
      const narrowed = new URL(request.url).searchParams.has('entitlement');

      return HttpResponse.json({
        hasMore: false,
        items: narrowed ? held : catalogue,
      });
    }),
    handleLinkFeatureToEntitlement(async ({ params, request }) => {
      const slug = String(params.featureSlug);
      writes.push({
        body: await request.text(),
        entitlement: String(params.entitlementSlug),
        feature: slug,
      });
      held = [...held, catalogue.find((feature) => feature.slug === slug)!];

      return HttpResponse.json({
        entitlement: {
          id: 'entitlement-seats',
          name: 'Seats',
          slug: 'seats',
          type: 'NUMBER',
        },
        linkedAt: '2026-03-04T09:00:00.000Z',
      });
    }),
  );

  return writes;
}

type User = ReturnType<typeof userEvent.setup>;

function renderDialog(scopes: string[] = WRITER) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = renderWithScopes(
    <LinkToFeatureDialog
      entitlementSlug="seats"
      onOpenChange={onOpenChange}
      open
    />,
    scopes,
  );

  return { ...view, onOpenChange };
}

const theDialog = () =>
  screen.findByRole('dialog', { name: 'Link to a feature' });
const picker = () => screen.findByRole('button', { name: /^Feature / });
const submit = () => screen.getByRole('button', { name: 'Link' });

const optionTexts = async () =>
  (await screen.findAllByRole('option')).map((option) => option.textContent);

async function chooseFeature(user: User, name: RegExp) {
  await user.click(await picker());
  await user.click(await screen.findByRole('option', { name }));
}

describe('the dialog that links an entitlement to a Feature', () => {
  it('offers the Features by name with their stage, without the archived ones nor those already linked, opens on the picker and asks no role', async () => {
    const user = userEvent.setup();
    serveFeatures();
    renderDialog();
    const dialog = await theDialog();

    await waitFor(async () => expect(await picker()).toHaveFocus());
    expect(dialog).toHaveTextContent('Choose a feature this entitlement grants.');
    expect(dialog).toHaveTextContent(
      'Archived features and those already linked are not listed.',
    );
    expect(within(dialog).queryByRole('combobox', { name: 'Role' })).toBeNull();
    await user.click(await picker());

    expect(await optionTexts()).toEqual([
      'New checkout · Beta',
      'Report exports · Generally available',
    ]);
  });

  it('cannot be sent before a Feature is chosen', async () => {
    const writes = serveFeatures();
    renderDialog();
    await picker();

    expect(submit()).toBeDisabled();
    expect(writes).toEqual([]);
  });

  it('links the Feature with no body, says so, and asks to close once the Features of the entitlement are read again', async () => {
    const user = userEvent.setup();
    const writes = serveFeatures();
    const { client, onOpenChange } = renderDialog();
    const { queryKey } = featuresLinkedToEntitlementQueryOptions('seats');
    let servedAtClose: string[] = [];
    onOpenChange.mockImplementation(() => {
      servedAtClose = (client.getQueryData(queryKey)?.items ?? []).map(
        (feature) => feature.slug,
      );
    });

    await chooseFeature(user, /Report exports/);
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(servedAtClose).toEqual(['team-workspaces', 'report-exports']);
    expect(writes).toEqual([
      { body: '', entitlement: 'seats', feature: 'report-exports' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Linked to Report exports');
    // The Feature chosen is no longer offered once it is linked, and keeps its name meanwhile.
    expect(await picker()).toHaveAccessibleName('Feature Report exports');
  });

  it.each([
    [
      'LinkFeatureToEntitlement.NotFound',
      404,
      'The feature “Report exports” no longer exists.',
    ],
    [
      'LinkFeatureToEntitlement.EntitlementNotFound',
      404,
      'This entitlement no longer exists.',
    ],
    [
      'LinkFeatureToEntitlement.EntitlementIsCombined',
      422,
      'This entitlement is combined: it is never granted, so link the entitlements it sums.',
    ],
    ['AIUsage.Disabled', 403, 'AI functionality is currently unavailable.'],
  ])('says %s in the console words, and stays open', async (code, status, sentence) => {
    const user = userEvent.setup();
    serveFeatures();
    server.use(
      handleLinkFeatureToEntitlement(() =>
        refusal(status, { code, detail: 'Entitlement "seats" says' }),
      ),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseFeature(user, /Report exports/);
    await user.click(submit());

    expect(await within(dialog).findByText(sentence)).toBeVisible();
    expect(dialog).not.toHaveTextContent('"seats"');
    expect(dialog).not.toHaveTextContent('this feature');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('keeps the name of the Feature chosen, in the picker and in its refusal, once the list no longer holds it', async () => {
    const user = userEvent.setup();
    serveFeatures();
    const { client } = renderDialog();
    const dialog = await theDialog();
    await chooseFeature(user, /Report exports/);

    serveFeatures({ catalogue: [CHECKOUT] });
    server.use(
      handleLinkFeatureToEntitlement(() =>
        refusal(404, { code: 'LinkFeatureToEntitlement.NotFound', detail: 'x' }),
      ),
    );
    await act(() => client.refetchQueries());

    expect(await picker()).toHaveAccessibleName('Feature Report exports');
    await user.click(submit());

    expect(
      await within(dialog).findByText(
        'The feature “Report exports” no longer exists.',
      ),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('report-exports');
  });

  it.each([
    [
      'every Feature is linked or archived',
      [WORKSPACES, RETIRED],
      [WORKSPACES],
      'This entitlement is already linked to every feature that is not archived.',
    ],
    [
      'every Feature is archived',
      [RETIRED],
      [],
      'Every feature is archived, and an archived feature is not offered.',
    ],
    [
      'the organization has no Feature',
      [],
      [],
      'Your organization has no feature yet.',
    ],
  ])('says why there is nothing to send when %s', async (_why, catalogue, linked, sentence) => {
    serveFeatures({ catalogue, linked });
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    expect(await within(dialog).findByText(sentence)).toBeVisible();
    expect(dialog).not.toHaveTextContent('Choose');
    expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
    // The footer's button, after the cross of the dialog.
    await userEvent
      .setup()
      .click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('keeps a failed read in the dialog, with a way to read again', async () => {
    const user = userEvent.setup();
    server.use(
      handleListFeatures(() => refusal(503, { detail: 'Features are down.' })),
    );
    renderDialog();

    const problem = await screen.findByTestId('link-to-feature-problem');
    expect(problem).toHaveTextContent('Features are down.');

    serveFeatures();
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    expect(await picker()).toBeVisible();
  });

  it.each([
    ['may only read', ['read:features', 'read:entitlements']],
    ['may not list Features', ['read:entitlements', 'write:entitlements']],
  ])(
    'draws nothing for a session that %s, says so, and asks to close',
    async (_who, scopes) => {
      serveFeatures();
      const { onOpenChange } = renderDialog(scopes);

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(toast.error).toHaveBeenCalledWith(
        "You don't have access to this action.",
        expect.anything(),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
    },
  );

  it('is written in French', async () => {
    await testI18n.changeLanguage('fr');
    serveFeatures();
    renderDialog();

    const dialog = await screen.findByRole('dialog', {
      name: 'Lier à une fonctionnalité',
    });
    await within(dialog).findByRole('button', { name: /^Fonctionnalité / });
    expect(dialog).toHaveTextContent(
      'Choisissez une fonctionnalité que ce droit accorde.',
    );
    expect(dialog).toHaveTextContent(
      'Les fonctionnalités archivées et celles déjà liées ne sont pas proposées.',
    );
  });
});
