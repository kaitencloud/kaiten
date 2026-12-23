import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { Feature } from '@/api-client';
import {
  handleLinkFeatureToRelease,
  handleListFeatures,
} from '@/api-client/msw.gen';
import { featuresLinkedToReleaseQueryOptions } from '@/domains/feature-catalog';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import {
  letRequestsGoOut,
  renderWithScopes,
} from '@/test-fixtures/linked-features-test-support';
import { buildFeature } from '../../../../../../e2e/app/_support/fixtures';
import { LinkToFeatureDialog } from '../link-to-feature-dialog';

// The dialog that links a release to a Feature, as its route holds it: open until it asks to be
// closed. It reads what it offers itself. How its route is left is read in the test of the route
// and end to end.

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

const WRITER = ['read:features', 'write:features', 'read:releases'];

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
 * Serves the Features of the organization and those that name the release, and accepts a link,
 * changing what is read next.
 */
function serveFeatures({
  catalogue = [CHECKOUT, EXPORTS, WORKSPACES, RETIRED],
  linked = [WORKSPACES],
}: { catalogue?: Feature[]; linked?: Feature[] } = {}) {
  let held = linked;
  const reads: string[] = [];
  const writes: Array<{ body: string; feature: string; release: string }> = [];
  server.use(
    handleListFeatures(({ request }) => {
      const query = new URL(request.url).searchParams;
      reads.push(query.toString());

      return HttpResponse.json({
        hasMore: false,
        items: query.has('release') ? held : catalogue,
      });
    }),
    handleLinkFeatureToRelease(async ({ params, request }) => {
      const slug = String(params.featureSlug);
      writes.push({
        body: await request.text(),
        feature: slug,
        release: String(params.releaseSlug),
      });
      held = [...held, catalogue.find((feature) => feature.slug === slug)!];

      return HttpResponse.json({
        linkedAt: '2026-03-04T09:00:00.000Z',
        release: { id: RELEASE, slug: RELEASE, version: 'v1.4.0' },
      });
    }),
  );

  return { reads, writes };
}

type User = ReturnType<typeof userEvent.setup>;

function renderDialog(scopes: string[] = WRITER) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = renderWithScopes(
    <LinkToFeatureDialog
      onOpenChange={onOpenChange}
      open
      releaseSlug={RELEASE}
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

describe('the dialog that links a release to a Feature', () => {
  it('offers the Features by name with their stage, without the archived ones nor those already linked, opens on the picker and asks no role', async () => {
    const user = userEvent.setup();
    serveFeatures();
    renderDialog();
    const dialog = await theDialog();

    await waitFor(async () => expect(await picker()).toHaveFocus());
    expect(dialog).toHaveTextContent('Choose a feature this release carries.');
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
    const { writes } = serveFeatures();
    renderDialog();
    await picker();

    expect(submit()).toBeDisabled();
    expect(writes).toEqual([]);
  });

  it('links the Feature with no body, says so, and asks to close once the Features of the release are read again', async () => {
    const user = userEvent.setup();
    const { writes } = serveFeatures();
    const { client, onOpenChange } = renderDialog();
    const { queryKey } = featuresLinkedToReleaseQueryOptions(RELEASE);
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
      { body: '', feature: 'report-exports', release: RELEASE },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Linked to Report exports');
  });

  it('says that the release is linked to every Feature when none is left to offer', async () => {
    serveFeatures({ catalogue: [CHECKOUT, RETIRED], linked: [CHECKOUT] });
    renderDialog();
    const dialog = await theDialog();

    expect(
      await within(dialog).findByText(
        'This release is already linked to every feature that is not archived.',
      ),
    ).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
  });

  it.each([
    [
      'LinkFeatureToRelease.NotFound',
      404,
      'The feature “Report exports” no longer exists.',
    ],
    [
      'LinkFeatureToRelease.ReleaseNotFound',
      404,
      'This release no longer exists.',
    ],
  ])(
    'reads the refusal %s in the dialog, in words that fit the page of a release',
    async (code, status, sentence) => {
      const user = userEvent.setup();
      serveFeatures();
      server.use(
        handleLinkFeatureToRelease(() =>
          refusal(status, { code, detail: 'Release "release-1-4-0" says' }),
        ),
      );
      const { onOpenChange } = renderDialog();
      const dialog = await theDialog();

      await chooseFeature(user, /Report exports/);
      await user.click(submit());

      expect(await within(dialog).findByText(sentence)).toBeVisible();
      expect(dialog).not.toHaveTextContent('"release-1-4-0"');
      expect(dialog).not.toHaveTextContent('this feature');
      expect(onOpenChange).not.toHaveBeenCalled();
      expect(toast.success).not.toHaveBeenCalled();
    },
  );

  it('keeps a refusal the console has no words for in the words of the API', async () => {
    const user = userEvent.setup();
    serveFeatures();
    server.use(
      handleLinkFeatureToRelease(() =>
        refusal(403, {
          code: 'CurrentUser.NotInOrganization',
          detail: 'You are not in this organization.',
        }),
      ),
    );
    renderDialog();
    const dialog = await theDialog();

    await chooseFeature(user, /Report exports/);
    await user.click(submit());

    expect(
      await within(dialog).findByText('You are not in this organization.'),
    ).toBeVisible();
  });

  it('is not closed by Escape, by a press outside nor by Cancel while the request is out', async () => {
    const user = userEvent.setup();
    serveFeatures();
    let answer: () => void = () => undefined;
    server.use(
      handleLinkFeatureToRelease(async () => {
        await new Promise<void>((resolve) => {
          answer = resolve;
        });

        return HttpResponse.json({
          linkedAt: '2026-03-04T09:00:00.000Z',
          release: { id: RELEASE, slug: RELEASE, version: 'v1.4.0' },
        });
      }),
    );
    const { onOpenChange } = renderDialog();
    await theDialog();
    await chooseFeature(user, /Report exports/);

    await user.click(submit());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel' })).toBeDisabled(),
    );
    await user.keyboard('{Escape}');
    await user.click(document.body);
    await letRequestsGoOut();

    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog')).toBeVisible();

    answer();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it.each([
    ['may only read Features', ['read:features', 'read:releases']],
    ['may not list them', ['read:releases', 'write:releases']],
  ])(
    'draws nothing for a session that %s, says so and asks to close',
    async (_who, scopes) => {
      const { reads } = serveFeatures();
      const { onOpenChange } = renderDialog(scopes);

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(toast.error).toHaveBeenCalledWith(
        "You don't have access to this action.",
        { id: 'restricted-action' },
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      await letRequestsGoOut();
      expect(reads).toEqual([]);
    },
  );

  it('says the whole of it in French', async () => {
    await testI18n.changeLanguage('fr');
    serveFeatures();
    renderDialog();

    const dialog = await screen.findByRole('dialog', {
      name: 'Lier à une fonctionnalité',
    });
    expect(dialog).toHaveTextContent(
      'Choisissez une fonctionnalité que cette release livre.',
    );
    expect(
      await within(dialog).findByText(
        'Les fonctionnalités archivées et celles déjà liées ne sont pas proposées.',
      ),
    ).toBeVisible();
  });
});
