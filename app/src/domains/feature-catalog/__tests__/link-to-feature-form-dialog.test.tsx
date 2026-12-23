import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature } from '@/api-client';
import { handleListFeatures } from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { renderWithScopes } from '@/test-fixtures/linked-features-test-support';
import { buildFeature } from '../../../../e2e/app/_support/fixtures';
import { type LinkedFeaturesFilter, LinkToFeatureFormDialog } from '..';

// The dialog that links a flag, an entitlement or a Release to a Feature, as their pages hold it: what
// it offers, what it sends, and what it says when there is nothing to send. The words and the
// request of each page are read in the tests of its feature, the refusals in the hook's.

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

const WRITER = ['read:features', 'write:features'];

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
const RETIRED = buildFeature({
  name: 'Retired importer',
  slug: 'retired-importer',
  stage: 'ARCHIVED',
});

const FLAG: LinkedFeaturesFilter = { flag: 'checkout-gate' };
const ENTITLEMENT: LinkedFeaturesFilter = { entitlement: 'seats' };
const RELEASE: LinkedFeaturesFilter = { release: 'release-1-4-0' };

const TEXTS = {
  description: 'Choose a feature for this object.',
  featureDescription: 'Archived features are not listed.',
  linked: (name: string) => `Linked to ${name}`,
  nothingLeft: 'Every feature has this object already.',
};

/** Serves the Features of the organization, and those linked to the object. */
function serve({
  catalogue = [CHECKOUT, EXPORTS, RETIRED],
  linked = [],
}: { catalogue?: Feature[]; linked?: Feature[] } = {}) {
  server.use(
    handleListFeatures(({ request }) => {
      const query = new URL(request.url).searchParams;
      const narrowed = ['flag', 'entitlement', 'release'].some((filter) =>
        query.has(filter),
      );

      return HttpResponse.json({
        hasMore: false,
        items: narrowed ? linked : catalogue,
      });
    }),
  );
}

type DialogOptions = {
  linking?: boolean;
  role?: boolean;
  scopes?: string[];
  target?: LinkedFeaturesFilter;
};

function renderDialog({
  linking = false,
  role = false,
  scopes = WRITER,
  target = ENTITLEMENT,
}: DialogOptions = {}) {
  const link = vi.fn(async () => undefined);
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = renderWithScopes(
    <Suspense fallback={null}>
      <LinkToFeatureFormDialog
        link={link}
        linking={linking}
        onOpenChange={onOpenChange}
        open
        target={target}
        texts={{
          ...TEXTS,
          roleDescription: role ? 'How the feature uses it.' : undefined,
        }}
      />
    </Suspense>,
    scopes,
  );

  return { ...view, link, onOpenChange };
}

const theDialog = () =>
  screen.findByRole('dialog', { name: 'Link to a feature' });
const picker = () => screen.findByRole('button', { name: /^Feature / });
const submit = () => screen.getByRole('button', { name: 'Link' });
const optionTexts = async () =>
  (await screen.findAllByRole('option')).map((option) => option.textContent);

describe('the dialog that links to a Feature', () => {
  it('opens on the picker, which offers the Features that are not archived nor linked, by name with their stage', async () => {
    const user = userEvent.setup();
    serve({ linked: [CHECKOUT] });
    renderDialog();
    const dialog = await theDialog();

    await waitFor(async () => expect(await picker()).toHaveFocus());
    expect(dialog).toHaveTextContent(TEXTS.description);
    expect(within(dialog).queryByRole('combobox', { name: 'Role' })).toBeNull();
    await user.click(await picker());

    expect(await optionTexts()).toEqual([
      'Report exports · Generally available',
    ]);
  });

  it('offers a Release, as an entitlement, every Feature it is not named for, however many it has', async () => {
    const user = userEvent.setup();
    serve({ linked: [CHECKOUT] });
    renderDialog({ target: RELEASE });
    await theDialog();

    await user.click(await picker());

    expect(await optionTexts()).toEqual([
      'Report exports · Generally available',
    ]);
  });

  it('offers the Features in the order of their names, whatever their stage, which a search keeps', async () => {
    const user = userEvent.setup();
    const feature = (name: string, slug: string, stage: Feature['stage']) =>
      buildFeature({ name, slug, stage });
    serve({
      catalogue: [
        feature('Report 10', 'report-10', 'ALPHA'),
        feature('Zones', 'zones', 'ALPHA'),
        feature('report 2', 'report-2', 'GA'),
        feature('Écrans', 'ecrans', 'PLANNED'),
      ],
    });
    renderDialog();
    await theDialog();

    await user.click(await picker());
    expect(await optionTexts()).toEqual([
      'Écrans · Planned',
      'report 2 · Generally available',
      'Report 10 · Alpha',
      'Zones · Alpha',
    ]);

    await user.type(screen.getByPlaceholderText('Search by name'), 'report');
    await waitFor(async () =>
      expect(await optionTexts()).toEqual([
        'report 2 · Generally available',
        'Report 10 · Alpha',
      ]),
    );
  });

  it('asks for a role only where the link has one, and sends what was chosen before it closes', async () => {
    const user = userEvent.setup();
    serve();
    const { link, onOpenChange } = renderDialog({ role: true, target: FLAG });
    await theDialog();

    await user.click(await picker());
    await user.click(await screen.findByRole('option', { name: /Report/ }));
    expect(screen.getByRole('combobox', { name: 'Role' })).toHaveTextContent(
      'None',
    );
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(link).toHaveBeenCalledWith({
      featureSlug: 'report-exports',
      role: 'none',
    });
    expect(toast.success).toHaveBeenCalledWith('Linked to Report exports');
  });

  it('cannot be sent before a Feature is chosen, nor closed while the request is out', async () => {
    const user = userEvent.setup();
    serve();
    const { onOpenChange } = renderDialog({ linking: true });
    const dialog = await theDialog();
    await picker();

    expect(submit()).toBeDisabled();
    expect(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    ).toBeDisabled();
    await user.keyboard('{Escape}');

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it.each([
    [
      'a flag that serves a Feature already',
      FLAG,
      { linked: [CHECKOUT] },
      'This flag already serves the feature “New checkout”.',
    ],
    [
      'an organization with no Feature',
      FLAG,
      { catalogue: [] },
      'Your organization has no feature yet.',
    ],
    [
      'an organization whose every Feature is archived',
      ENTITLEMENT,
      { catalogue: [RETIRED], linked: [RETIRED] },
      'Every feature is archived, and an archived feature is not offered.',
    ],
    [
      'an object every Feature has already',
      ENTITLEMENT,
      { catalogue: [CHECKOUT, RETIRED], linked: [CHECKOUT] },
      TEXTS.nothingLeft,
    ],
    [
      'a Release named for every Feature that is not archived',
      RELEASE,
      { catalogue: [CHECKOUT, RETIRED], linked: [CHECKOUT] },
      TEXTS.nothingLeft,
    ],
  ])(
    'says why there is nothing to send to %s, and asks to choose nothing',
    async (_who, target, served, sentence) => {
      serve(served);
      renderDialog({ target });
      const dialog = await theDialog();

      expect(await within(dialog).findByText(sentence)).toBeVisible();
      expect(dialog).not.toHaveTextContent(TEXTS.description);
      expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
    },
  );

  it('keeps a failed read in the dialog, and draws the form once it is read again', async () => {
    const user = userEvent.setup();
    server.use(
      handleListFeatures(() => refusal(503, { detail: 'Features are down.' })),
    );
    renderDialog();
    const problem = await screen.findByTestId('link-to-feature-problem');
    expect(problem).toHaveTextContent('Features are down.');

    serve();
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    await waitFor(async () => expect(await picker()).toHaveFocus());
  });

  it('draws nothing for a session that may not write a Feature, and asks to close', async () => {
    serve();
    const { onOpenChange } = renderDialog({ scopes: ['read:features'] });

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(toast.error).toHaveBeenCalledWith(
      "You don't have access to this action.",
      expect.anything(),
    );
  });
});
