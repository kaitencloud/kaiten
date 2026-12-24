import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import {
  handleGetFeatureFlags,
  handleLinkFeatureToFlag,
  handleListFeatureLinkedFlags,
  handleListFeatures,
} from '@/api-client/msw.gen';
import { featureLinkedFlagsQueryOptions } from '@/domains/feature-catalog';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  buildFeature,
  buildFeatureFlagLink,
} from '../../../../../e2e/app/_support/fixtures';
import {
  createTestClient,
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { LinkFeatureFlagDialog } from '../links/link-feature-flag-dialog';
import { renderScreen } from './feature-catalog-test-support';
import { choose } from './feature-form-test-support';
import {
  FLAGS,
  GATE,
  READER,
  ROLLOUT,
  serveFlagLinks,
  WRITER,
  WRITER_WITHOUT_FLAGS,
} from './feature-flags-card-test-support';

// The dialog that links a flag, as its route holds it: open until it asks to be closed. It reads
// what it offers itself. Where the focus goes once it is left, and how its route is left, are read
// end to end and in the tests of the route.

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();

afterEach(async () => {
  await testI18n.changeLanguage('en');
});

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

type User = ReturnType<typeof userEvent.setup>;

const dialogOf = (onOpenChange: (open: boolean) => void) => (
  <LinkFeatureFlagDialog
    featureSlug="new-checkout"
    onOpenChange={onOpenChange}
    open
  />
);

function renderDialog(scopes: string[] = WRITER) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = renderScreen(dialogOf(onOpenChange), scopes);

  return { ...view, onOpenChange };
}

const theDialog = () => screen.findByRole('dialog', { name: 'Link a flag' });
const picker = () => screen.findByRole('button', { name: /^Flag / });
const submit = () => screen.getByRole('button', { name: 'Link' });
const NOTHING_LEFT = 'No feature flag is left to link to this feature.';

/** A read or a write that answers when the test says so. */
function hold() {
  let release: () => void = () => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });

  return { held, release: () => release() };
}

/** Another Feature has the flag `import-wizard`: the refusal the API answers, in its words. */
const refuseImportWizard = () =>
  handleLinkFeatureToFlag(({ params }) =>
    params.featureFlagSlug === 'import-wizard'
      ? refusal(409, {
          code: 'LinkFeatureToFlag.FlagLinkedElsewhere',
          detail:
            'Feature flag "import-wizard" is already linked to Feature "bulk-import"',
        })
      : undefined,
  );

/** Serves the Features a flag serves, and records the flag each read asked for. */
function serveHolder(names: string[]): Array<string | null> {
  const asked: Array<string | null> = [];
  server.use(
    handleListFeatures(({ request }) => {
      asked.push(new URL(request.url).searchParams.get('flag'));

      return HttpResponse.json({
        hasMore: false,
        items: names.map((name) => buildFeature({ name, slug: 'bulk-import' })),
      });
    }),
  );

  return asked;
}

const NAMED = 'This flag already serves the feature “Bulk import”.';
const UNNAMED = 'This flag already serves another feature.';

async function chooseFlag(user: User, search: string, name: RegExp) {
  await user.click(await picker());
  await user.type(
    await screen.findByPlaceholderText('Search by name or slug'),
    search,
  );
  await user.click(await screen.findByRole('option', { name }));
}

describe('linking a flag', () => {
  it('offers the flags of the organization the Feature is not linked to, by name and slug, and not one with no slug', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE, ROLLOUT] });
    renderDialog();

    await user.click(await picker());

    expect(
      (await screen.findAllByRole('option')).map((option) => option.textContent),
    ).toEqual([
      'Checkout banner (checkout-banner)',
      'Dark theme toggle (dark-theme-toggle)',
      'Import wizard (import-wizard)',
    ]);
  });

  it('offers the flags in the order of their names, not in the order of the API, which a search keeps', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ flags: [...FLAGS].reverse(), links: [GATE] });
    renderDialog();
    const offered = () =>
      screen.getAllByRole('option').map((option) => option.textContent);

    await user.click(await picker());
    await screen.findAllByRole('option');
    expect(offered()).toEqual([
      'Checkout banner (checkout-banner)',
      'Checkout rollout (checkout-rollout)',
      'Dark theme toggle (dark-theme-toggle)',
      'Import wizard (import-wizard)',
    ]);

    await user.type(
      screen.getByPlaceholderText('Search by name or slug'),
      'checkout',
    );
    await waitFor(() =>
      expect(offered()).toEqual([
        'Checkout banner (checkout-banner)',
        'Checkout rollout (checkout-rollout)',
      ]),
    );
  });

  it('searches the flags by name or by slug', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    renderDialog();
    await user.click(await picker());

    await user.type(
      await screen.findByPlaceholderText('Search by name or slug'),
      'theme-tog',
    );

    await waitFor(() =>
      expect(
        screen.getAllByRole('option').map((option) => option.textContent),
      ).toEqual(['Dark theme toggle (dark-theme-toggle)']),
    );
  });

  it('links the flag with the role chosen, says so, and asks to close once the links are read with the new one', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    const { client, onOpenChange } = renderDialog();
    const { queryKey } = featureLinkedFlagsQueryOptions('new-checkout', false);
    let linkedAtClose: string[] = [];
    onOpenChange.mockImplementation(() => {
      linkedAtClose = (client.getQueryData(queryKey) ?? []).map(
        (link) => link.flag.slug,
      );
    });

    await chooseFlag(user, 'dark', /Dark theme toggle/);
    await choose(user, 'Role', 'Kill switch');
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(linkedAtClose).toContain('dark-theme-toggle');
    expect(served.writes).toEqual([
      { body: '{"role":"KILL_SWITCH"}', flag: 'dark-theme-toggle', method: 'PUT' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Linked to Dark theme toggle');
  });

  it('sends no body for a flag linked with no role', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderDialog();

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(submit());

    await waitFor(() => expect(served.writes).toHaveLength(1));
    expect(served.writes[0]).toEqual({
      body: '',
      flag: 'import-wizard',
      method: 'PUT',
    });
  });

  it('cannot be sent before a flag is chosen', async () => {
    const served = serveFlagLinks({ links: [GATE] });
    renderDialog();
    await picker();

    expect(submit()).toBeDisabled();
    expect(served.writes).toEqual([]);
  });

  it('keeps a flag that serves another Feature refused in the dialog, naming that Feature, and sends the next one from it', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    server.use(refuseImportWizard());
    const asked = serveHolder(['Bulk import']);
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(submit());

    expect(await within(dialog).findByText(NAMED)).toBeVisible();
    // The name is read after the refusal, from the Features the flag serves.
    expect(asked).toEqual(['import-wizard']);
    // Neither the API's sentence nor the slug it quotes is shown.
    expect(dialog).not.toHaveTextContent('already linked');
    expect(dialog).not.toHaveTextContent('"bulk-import"');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    // The refusal goes with the flag it was about.
    await chooseFlag(user, 'dark', /Dark theme toggle/);
    expect(within(dialog).queryByText(NAMED)).toBeNull();
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(served.writes.map((write) => write.flag)).toEqual([
      'dark-theme-toggle',
    ]);
  });

  it.each([
    [
      'fails',
      () =>
        handleListFeatures(() =>
          refusal(503, { detail: 'The Features are down.' }),
        ),
    ],
    [
      'finds no Feature any more',
      () =>
        handleListFeatures(() =>
          HttpResponse.json({ hasMore: false, items: [] }),
        ),
    ],
  ])(
    'names no Feature when the read of the one that has the flag %s',
    async (_how, read) => {
      const user = userEvent.setup();
      serveFlagLinks({ links: [GATE] });
      server.use(refuseImportWizard(), read());
      renderDialog();
      const dialog = await theDialog();

      await chooseFlag(user, 'import', /Import wizard/);
      await user.click(submit());

      expect(await within(dialog).findByText(UNNAMED)).toBeVisible();
      expect(dialog).not.toHaveTextContent('bulk-import');
      expect(dialog).not.toHaveTextContent('The Features are down.');
    },
  );

  it('keeps a name that holds braces and tags as it is written', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    server.use(refuseImportWizard());
    serveHolder(['<b>Bulk</b> {{name}} {import}']);
    renderDialog();
    const dialog = await theDialog();

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(submit());

    expect(
      await within(dialog).findByText(
        'This flag already serves the feature “<b>Bulk</b> {{name}} {import}”.',
      ),
    ).toBeVisible();
  });

  it('says in French that the flag serves another Feature', async () => {
    await testI18n.changeLanguage('fr');
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    server.use(refuseImportWizard());
    serveHolder(['Bulk import']);
    renderDialog();
    const dialog = await screen.findByRole('dialog', { name: 'Lier un flag' });

    await user.click(await screen.findByRole('button', { name: /^Flag / }));
    await user.click(
      await screen.findByRole('option', { name: /Import wizard/ }),
    );
    await user.click(within(dialog).getByRole('button', { name: 'Lier' }));

    expect(
      await within(dialog).findByText(
        'Ce flag sert déjà la fonctionnalité « Bulk import ».',
      ),
    ).toBeVisible();
  });

  it('says a flag that is gone no longer exists, in the console words, and reads the flags again', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, {
          code: 'LinkFeatureToFlag.FlagNotFound',
          detail: 'Feature flag "import-wizard" not found',
        }),
      ),
    );
    renderDialog();
    const dialog = await theDialog();

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(submit());

    expect(
      await within(dialog).findByText('This flag no longer exists.'),
    ).toBeVisible();
    await waitFor(() => expect(served.flagReads.count).toBe(2));
  });

  it('shows a refusal no field is to blame for in an alert of the dialog, which stays open', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    server.use(
      handleLinkFeatureToFlag(() =>
        refusal(404, {
          code: 'LinkFeatureToFlag.NotFound',
          detail: 'Feature "new-checkout" not found',
        }),
      ),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(submit());

    expect(
      await within(dialog).findByText('This feature no longer exists.'),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('"new-checkout"');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('sends once when the button is pressed twice in a frame', async () => {
    const user = userEvent.setup();
    const served = serveFlagLinks({ links: [GATE] });
    renderDialog();
    await chooseFlag(user, 'import', /Import wizard/);

    await user.dblClick(submit());

    await waitFor(() => expect(served.writes).toHaveLength(1));
  });

  it('keeps its form until it is closed when the flag linked was the last there was to link', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ flags: FLAGS.slice(0, 2), links: [GATE] });
    const { onOpenChange } = renderDialog();

    await chooseFlag(user, 'rollout', /Checkout rollout/);
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByText(NOTHING_LEFT)).toBeNull();
    expect(submit()).toBeInTheDocument();
  });
});

describe('a flag that leaves the list while the dialog is open', () => {
  it('keeps its name in the picker and in the toast, when someone else linked it meanwhile', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    const { client } = renderDialog();
    await chooseFlag(user, 'import', /Import wizard/);

    serveFlagLinks({
      links: [
        GATE,
        buildFeatureFlagLink({
          flag: { name: 'Import wizard', slug: 'import-wizard' },
        }),
      ],
    });
    await act(() => client.refetchQueries());

    expect(await picker()).toHaveAccessibleName(
      'Flag Import wizard (import-wizard)',
    );
    await user.click(submit());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Linked to Import wizard'),
    );
  });
});

describe('while the request that links a flag is out', () => {
  it('is closed neither by Cancel nor by Escape', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    const write = hold();
    server.use(
      handleLinkFeatureToFlag(async () => {
        await write.held;

        return HttpResponse.json(ROLLOUT);
      }),
    );
    const { onOpenChange } = renderDialog();
    await chooseFlag(user, 'import', /Import wizard/);

    await user.click(submit());

    const cancel = screen.getByRole('button', { name: 'Cancel' });
    await waitFor(() => expect(cancel).toBeDisabled());
    await user.keyboard('{Escape}');
    expect(onOpenChange).not.toHaveBeenCalled();

    write.release();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it.each(['the write', 'the read of the name'] as const)(
    'shows nothing of a refusal under a flag picked during %s, and links that one',
    async (during) => {
      const user = userEvent.setup();
      const served = serveFlagLinks({ links: [GATE] });
      const answer = hold();
      const asked: string[] = [];
      const reach = async (step: typeof during) => {
        asked.push(step);
        if (step === during) {
          await answer.held;
        }
      };
      server.use(
        handleLinkFeatureToFlag(async ({ params }) => {
          if (params.featureFlagSlug !== 'import-wizard') {
            return undefined;
          }
          await reach('the write');

          return refusal(409, {
            code: 'LinkFeatureToFlag.FlagLinkedElsewhere',
            detail: 'Feature flag "import-wizard" is already linked',
          });
        }),
        handleListFeatures(async () => {
          await reach('the read of the name');

          return HttpResponse.json({
            hasMore: false,
            items: [buildFeature({ name: 'Bulk import', slug: 'bulk-import' })],
          });
        }),
      );
      const { onOpenChange } = renderDialog();
      const dialog = await theDialog();
      await chooseFlag(user, 'import', /Import wizard/);
      await user.click(submit());
      await waitFor(() => expect(asked).toContain(during));

      await chooseFlag(user, 'dark', /Dark theme toggle/);
      answer.release();

      await waitFor(() =>
        expect(
          within(dialog).getByRole('button', { name: 'Cancel' }),
        ).toBeEnabled(),
      );
      expect(within(dialog).queryByText(NAMED)).toBeNull();
      expect(submit()).toBeEnabled();
      await user.click(submit());
      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(served.writes.map((write) => write.flag)).toEqual([
        'dark-theme-toggle',
      ]);
    },
  );

  it('tells by a toast of a refusal that comes once the back button has taken the dialog away', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    const write = hold();
    server.use(
      handleLinkFeatureToFlag(async () => {
        await write.held;

        return refusal(404, {
          code: 'LinkFeatureToFlag.NotFound',
          detail: 'Feature "new-checkout" not found',
        });
      }),
    );
    const { rerender } = renderDialog();
    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(submit());
    await waitFor(() => expect(submit()).toBeDisabled());

    rerender(<></>);
    write.release();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This feature no longer exists.',
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('names the Feature that has the flag in the toast of a refusal that comes once the dialog is gone', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ links: [GATE] });
    const write = hold();
    server.use(
      handleLinkFeatureToFlag(async () => {
        await write.held;

        return refusal(409, {
          code: 'LinkFeatureToFlag.FlagLinkedElsewhere',
          detail:
            'Feature flag "import-wizard" is already linked to Feature "bulk-import"',
        });
      }),
    );
    serveHolder(['Bulk import']);
    const { rerender } = renderDialog();
    await chooseFlag(user, 'import', /Import wizard/);
    await user.click(submit());
    await waitFor(() => expect(submit()).toBeDisabled());

    rerender(<></>);
    write.release();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(NAMED));
  });
});

describe('the dialog that links a flag, opened by its address', () => {
  it('opens on the picker of the flag, the required field, and not on the role', async () => {
    serveFlagLinks({ links: [GATE] });
    renderDialog();

    const dialog = await theDialog();

    await waitFor(async () => expect(await picker()).toHaveFocus());
    expect(
      within(dialog).getByRole('combobox', { name: 'Role' }),
    ).not.toHaveFocus();
  });

  it('shows the shape of its fields, with a way out, while the lists are read, and gives the picker the focus when they come', async () => {
    serveFlagLinks({ links: [GATE] });
    const read = hold();
    server.use(
      handleListFeatureLinkedFlags(async () => {
        await read.held;

        return HttpResponse.json([GATE]);
      }),
    );
    const user = userEvent.setup();
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    expect(within(dialog).getByRole('status')).toHaveAttribute(
      'aria-busy',
      'true',
    );
    expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);

    read.release();

    await waitFor(async () => expect(await picker()).toHaveFocus());
  });

  it.each([
    [
      'the links',
      () =>
        handleListFeatureLinkedFlags(() =>
          refusal(503, { detail: 'The links are down.' }),
        ),
      'The linked feature flags could not be read',
      'The links are down.',
    ],
    [
      'the flags',
      () =>
        handleGetFeatureFlags(() =>
          refusal(503, { detail: 'The flags are down.' }),
        ),
      'The feature flags could not be read, so none can be linked for now.',
      'The flags are down.',
    ],
  ])(
    'says why %s could not be read, and draws the form once they are asked for again',
    async (_what, refused, title, detail) => {
      const user = userEvent.setup();
      serveFlagLinks({ links: [GATE] });
      server.use(refused());
      renderDialog();
      const problem = await screen.findByTestId('link-feature-flag-problem');
      expect(problem).toHaveTextContent(title);
      expect(problem).toHaveTextContent(detail);
      expect(screen.queryByRole('button', { name: 'Link' })).toBeNull();

      serveFlagLinks({ links: [GATE] });
      await user.click(within(problem).getByRole('button', { name: 'Retry' }));

      expect(await picker()).toBeVisible();
    },
  );

  it('says there is nothing left to link, with no picker and nothing to send', async () => {
    const user = userEvent.setup();
    serveFlagLinks({ flags: FLAGS.slice(0, 2), links: [GATE, ROLLOUT] });
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    expect(await within(dialog).findByText(NOTHING_LEFT)).toBeVisible();
    // There is nothing to choose, and nothing asks to.
    expect(dialog).not.toHaveTextContent('Choose');
    expect(within(dialog).queryByRole('button', { name: /^Flag/ })).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
    // The one in the footer, before the cross.
    await user.click(
      within(dialog).getAllByRole('button', { name: 'Close' })[0]!,
    );
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('says an organization with no flag has none yet', async () => {
    serveFlagLinks({ flags: [], links: [] });
    renderDialog();
    const dialog = await theDialog();

    expect(
      await within(dialog).findByText(
        'Your organization has no feature flag yet.',
      ),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('Choose');
    expect(dialog).not.toHaveTextContent('left to link');
  });

  it.each([
    ['a session that may not write a Feature', READER],
    ['a session that may write and not read flags', WRITER_WITHOUT_FLAGS],
  ])(
    'tells %s that it may not and asks to close, with nothing read',
    async (_who, scopes) => {
      const served = serveFlagLinks({ links: [GATE] });
      const { onOpenChange } = renderDialog(scopes);

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(toast.error).toHaveBeenCalledWith(
        "You don't have access to this action.",
        { id: 'restricted-action' },
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(served.linkReads).toEqual([]);
      expect(served.flagReads.count).toBe(0);
    },
  );

  it('draws and says nothing while the token is still being read', () => {
    const served = serveFlagLinks({ links: [GATE] });
    const client = createTestClient();
    void client.prefetchQuery({
      queryFn: () => new Promise<null>(() => undefined),
      queryKey: grantedScopesQueryKey,
    });
    const onOpenChange = vi.fn();

    renderWithClient(dialogOf(onOpenChange), client);

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
    expect(served.linkReads).toEqual([]);
  });
});
