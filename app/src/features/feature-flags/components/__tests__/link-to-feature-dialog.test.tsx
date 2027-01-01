import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import {
  handleLinkFeatureToFlag,
  handleListFeatures,
} from '@/api-client/msw.gen';
import { featuresLinkedToFlagQueryOptions } from '@/domains/feature-catalog';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { renderWithScopes } from '@/test-fixtures/linked-features-test-support';
import { buildFeatureFlagLink } from '../../../../../e2e/app/_support/fixtures';
import { LinkToFeatureDialog } from '../link-to-feature/link-to-feature-dialog';
import {
  CHECKOUT,
  EXPORTS,
  FLAG,
  READER,
  RETIRED,
  serveFeatureOfFlag,
  WRITER,
} from './feature-of-flag-test-support';

// The dialog that links a flag to a Feature, as its route holds it: open until it asks to be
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

type User = ReturnType<typeof userEvent.setup>;

function renderDialog(scopes: string[] = WRITER) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = renderWithScopes(
    <LinkToFeatureDialog
      flagSlug="checkout-gate"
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

async function chooseRole(user: User, role: string) {
  await user.click(screen.getByRole('combobox', { name: 'Role' }));
  await user.click(await screen.findByRole('option', { name: role }));
}

describe('the dialog that links a flag to a Feature', () => {
  it('offers the Features by name with their stage, the archived ones left out, and opens on the picker', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag();
    renderDialog();

    await waitFor(async () => expect(await picker()).toHaveFocus());
    await user.click(await picker());

    expect(await optionTexts()).toEqual([
      'New checkout · Beta',
      'Report exports · Generally available',
    ]);
    expect(RETIRED.stage).toBe('ARCHIVED');
  });

  it('searches the Features by name', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag();
    renderDialog();
    await user.click(await picker());

    await user.type(
      await screen.findByPlaceholderText('Search by name'),
      'report',
    );

    await waitFor(async () =>
      expect(await optionTexts()).toEqual([
        'Report exports · Generally available',
      ]),
    );
  });

  it('cannot be sent before a Feature is chosen', async () => {
    const served = serveFeatureOfFlag();
    renderDialog();
    await picker();

    expect(submit()).toBeDisabled();
    expect(served.writes).toEqual([]);
  });

  it.each([
    ['Kill switch', '{"role":"KILL_SWITCH"}'],
    [null, ''],
  ])(
    'links the Feature with the role %s, says so, and asks to close once the Features of the flag are read again',
    async (role, body) => {
      const user = userEvent.setup();
      const served = serveFeatureOfFlag();
      const { client, onOpenChange } = renderDialog();
      const { queryKey } = featuresLinkedToFlagQueryOptions('checkout-gate');
      let servedAtClose: string[] = [];
      onOpenChange.mockImplementation(() => {
        servedAtClose = (client.getQueryData(queryKey)?.items ?? []).map(
          (feature) => feature.slug,
        );
      });

      await chooseFeature(user, /Report exports/);
      if (role) {
        await chooseRole(user, role);
      }
      await user.click(submit());

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(servedAtClose).toEqual(['report-exports']);
      expect(served.writes).toEqual([
        {
          body,
          feature: 'report-exports',
          flag: 'checkout-gate',
          method: 'PUT',
        },
      ]);
      expect(toast.success).toHaveBeenCalledWith('Linked to Report exports');
      // The form stays while it leaves: it does not turn into the notice of a flag that serves one.
      expect(screen.getByRole('button', { name: 'Link' })).toBeInTheDocument();
    },
  );

  it('names the Feature that has the flag when another one took it meanwhile, and stays open', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag();
    let taken = false;
    server.use(
      handleLinkFeatureToFlag(() => {
        taken = true;

        return refusal(409, {
          code: 'LinkFeatureToFlag.FlagLinkedElsewhere',
          detail:
            'Feature flag "checkout-gate" is already linked to Feature "new-checkout"',
        });
      }),
      handleListFeatures(({ request }) => {
        const flag = new URL(request.url).searchParams.get('flag');

        return HttpResponse.json({
          hasMore: false,
          items: flag ? (taken ? [CHECKOUT] : []) : [CHECKOUT, EXPORTS],
        });
      }),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseFeature(user, /Report exports/);
    await user.click(submit());

    expect(
      await within(dialog).findByText(
        'This flag already serves the feature “New checkout”.',
      ),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('"new-checkout"');
    expect(await picker()).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('says on the Feature field, by its name, that a Feature deleted meanwhile is gone', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag();
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, {
          code: 'LinkFeatureToFlag.NotFound',
          detail: 'Feature "report-exports" not found',
        }),
      ),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseFeature(user, /Report exports/);
    await user.click(submit());

    expect(
      await within(dialog).findByText(
        'The feature “Report exports” no longer exists.',
      ),
    ).toBeVisible();
    expect(submit()).toBeDisabled();
    expect(onOpenChange).not.toHaveBeenCalled();

    // The refusal goes with the Feature it was about.
    await chooseFeature(user, /New checkout/);
    expect(
      within(dialog).queryByText(
        'The feature “Report exports” no longer exists.',
      ),
    ).toBeNull();
  });

  // The list is read again on a return to the window: the Feature chosen can have been deleted or
  // archived by then, and it is still spoken of by its name.
  it('keeps the name of the Feature chosen, in the picker and in its refusal, once the list no longer holds it', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag();
    const { client } = renderDialog();
    const dialog = await theDialog();
    await chooseFeature(user, /Report exports/);

    serveFeatureOfFlag({ catalogue: [CHECKOUT] });
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, {
          code: 'LinkFeatureToFlag.NotFound',
          detail: 'Feature "report-exports" not found',
        }),
      ),
    );
    await act(() => client.refetchQueries());

    expect(await picker()).toHaveAccessibleName('Feature Report exports');
    await user.click(await picker());
    expect(await optionTexts()).toEqual(['New checkout · Beta']);
    await user.keyboard('{Escape}');

    await user.click(submit());

    expect(
      await within(dialog).findByText(
        'The feature “Report exports” no longer exists.',
      ),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('report-exports');
  });

  it('says by its name that a Feature is linked when the list stopped holding it', async () => {
    const user = userEvent.setup();
    serveFeatureOfFlag();
    const { client, onOpenChange } = renderDialog();
    await chooseFeature(user, /Report exports/);

    serveFeatureOfFlag({ catalogue: [CHECKOUT] });
    server.use(
      handleLinkFeatureToFlag(() =>
        HttpResponse.json(
          buildFeatureFlagLink({
            flag: {
              id: FLAG.id,
              name: FLAG.name,
              slug: FLAG.slug!,
              type: FLAG.type,
            },
            role: null,
          }),
        ),
      ),
    );
    await act(() => client.refetchQueries());
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(toast.success).toHaveBeenCalledWith('Linked to Report exports');
  });

  it.each([
    [
      'LinkFeatureToFlag.FlagNotFound',
      404,
      'This flag no longer exists.',
    ],
    [
      'LinkFeatureToFlag.InvalidRole',
      422,
      'A feature cannot give a flag this role.',
    ],
  ])('says %s in the console words', async (code, status, sentence) => {
    const user = userEvent.setup();
    serveFeatureOfFlag();
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(status, { code, detail: 'Feature flag "checkout-gate" says' }),
      ),
    );
    renderDialog();
    const dialog = await theDialog();

    await chooseFeature(user, /Report exports/);
    await user.click(submit());

    expect(await within(dialog).findByText(sentence)).toBeVisible();
  });

  it('says of a flag that already serves a Feature which one, with no picker and nothing to send', async () => {
    serveFeatureOfFlag({ serving: CHECKOUT });
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    expect(
      await within(dialog).findByText(
        'This flag already serves the feature “New checkout”.',
      ),
    ).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
    expect(
      within(dialog).queryByRole('button', { name: /^Feature / }),
    ).toBeNull();

    // The footer's button, after the cross of the dialog.
    await userEvent
      .setup()
      .click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it.each([
    [
      'every Feature is archived',
      [RETIRED],
      'Every feature is archived, and an archived feature is not offered.',
    ],
    [
      'the organization has no Feature',
      [],
      'Your organization has no feature yet.',
    ],
  ])(
    'says why there is nothing to send when %s, and asks to choose nothing',
    async (_why, catalogue, sentence) => {
      serveFeatureOfFlag({ catalogue });
      renderDialog();
      const dialog = await theDialog();

      expect(await within(dialog).findByText(sentence)).toBeVisible();
      expect(dialog).not.toHaveTextContent('Choose');
      expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
    },
  );

  it('keeps a failed read in the dialog, with a way to read again', async () => {
    const user = userEvent.setup();
    server.use(
      handleListFeatures(() => refusal(503, { detail: 'Features are down.' })),
    );
    renderDialog();

    const problem = await screen.findByTestId('link-to-feature-problem');
    expect(problem).toHaveTextContent('Features are down.');

    serveFeatureOfFlag();
    await user.click(within(problem).getByRole('button', { name: 'Retry' }));

    expect(await picker()).toBeVisible();
  });

  it.each([
    ['may only read', READER],
    ['may not list Features', ['read:feature_flags', 'write:feature_flags']],
  ])(
    'draws nothing for a session that %s, says so, and asks to close',
    async (_who, scopes) => {
      const served = serveFeatureOfFlag();
      const { onOpenChange } = renderDialog(scopes);

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(toast.error).toHaveBeenCalledWith(
        "You don't have access to this action.",
        expect.anything(),
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(served.featureReads).toEqual([]);
    },
  );

  it('is written in French', async () => {
    await testI18n.changeLanguage('fr');
    serveFeatureOfFlag();
    renderDialog();

    const dialog = await screen.findByRole('dialog', {
      name: 'Lier à une fonctionnalité',
    });
    await within(dialog).findByRole('button', { name: /^Fonctionnalité / });
    expect(dialog).toHaveTextContent(
      'Choisissez la fonctionnalité que ce flag déploie, et le rôle qu’elle lui donne s’il en a un.',
    );
    expect(dialog).toHaveTextContent(
      'Les fonctionnalités archivées ne sont pas proposées.',
    );
  });
});
