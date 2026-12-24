import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Suspense } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleLinkFeatureToEntitlement,
  handleListEntitlements,
  handleListFeatureLinkedEntitlements,
} from '@/api-client/msw.gen';
import { featureLinkedEntitlementsQueryOptions } from '@/domains/feature-catalog';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { LinkFeatureEntitlementDialog } from '../links/link-feature-entitlement-dialog';
import { renderScreen } from './feature-catalog-test-support';
import {
  ENTITLEMENTS,
  READER,
  RETENTION,
  SEATS,
  serveEntitlementLinks,
  SSO,
  WRITER,
  WRITER_WITHOUT_ENTITLEMENTS,
} from './feature-entitlements-card-test-support';

// The dialog that links an entitlement, as its route holds it: open until it asks to be closed. It
// reads what it offers itself. Where the focus goes once it is left, and how its route is left,
// are read end to end and in the tests of the route.

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
const rollout = vi.hoisted(() => ({ available: true, isPending: false }));

vi.mock('@/domains/ai-credits/use-ai-access', () => ({
  useAiAccess: () => ({
    allows: () => rollout.available,
    available: rollout.available,
    isPending: rollout.isPending,
  }),
}));

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();

beforeEach(() => {
  rollout.available = true;
  rollout.isPending = false;
  toast.error.mockReset();
  toast.success.mockReset();
});

type User = ReturnType<typeof userEvent.setup>;

const dialogOf = (onOpenChange: (open: boolean) => void) => (
  <LinkFeatureEntitlementDialog
    featureSlug="new-checkout"
    onOpenChange={onOpenChange}
    open
  />
);

function renderDialog(scopes: string[] = WRITER) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = renderScreen(dialogOf(onOpenChange), scopes);
  // Draws the dialog again in place, under the boundary `renderScreen` puts around it, so that
  // it is not mounted anew.
  const drawAgain = () =>
    view.rerender(
      <Suspense fallback={null}>{dialogOf(onOpenChange)}</Suspense>,
    );

  return { ...view, drawAgain, onOpenChange };
}

const theDialog = () =>
  screen.findByRole('dialog', { name: 'Link an entitlement' });
const picker = () => screen.findByRole('button', { name: /^Entitlement / });
const submit = () => screen.getByRole('button', { name: 'Link' });
const NOTHING_LEFT = 'No entitlement is left to link to this feature.';
const [seats, , , , apiCalls] = ENTITLEMENTS;

/** Opens the list of entitlements of the dialog and returns the names it offers. */
async function offeredEntitlements(user: User) {
  await user.click(await picker());

  return (await screen.findAllByRole('option')).map(
    (option) => option.textContent,
  );
}

async function chooseEntitlement(user: User, search: string, name: RegExp) {
  await user.click(await picker());
  await user.type(
    await screen.findByPlaceholderText('Search by name or slug'),
    search,
  );
  await user.click(await screen.findByRole('option', { name }));
}

describe('linking an entitlement', () => {
  it('offers the entitlements the Feature is not linked to, by name and slug in the order of the names, and neither a combined one nor one with no slug', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderDialog();

    expect(await offeredEntitlements(user)).toEqual([
      'AI credits (ai-credits)',
      'API calls (api-calls)',
      'Audit retention (audit-retention)',
      'Import rows (import-rows)',
    ]);
  });

  it('leaves out the AI credit entitlements while AI is not available, as the API does not list them then', async () => {
    const user = userEvent.setup();
    rollout.available = false;
    serveEntitlementLinks({ links: [SEATS, SSO] });
    renderDialog();

    expect(await offeredEntitlements(user)).toEqual([
      'API calls (api-calls)',
      'Audit retention (audit-retention)',
      'Import rows (import-rows)',
    ]);
  });

  it('searches the entitlements by name or by slug', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    renderDialog();
    await user.click(await picker());

    await user.type(
      await screen.findByPlaceholderText('Search by name or slug'),
      'import-r',
    );

    await waitFor(() =>
      expect(
        screen.getAllByRole('option').map((option) => option.textContent),
      ).toEqual(['Import rows (import-rows)']),
    );
  });

  it('links the entitlement, says so, and asks to close once the links are read with the new one', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    const { client, onOpenChange } = renderDialog();
    const { queryKey } = featureLinkedEntitlementsQueryOptions(
      'new-checkout',
      false,
    );
    let linkedAtClose: string[] = [];
    onOpenChange.mockImplementation(() => {
      linkedAtClose = (client.getQueryData(queryKey) ?? []).map(
        (link) => link.entitlement.slug,
      );
    });

    await chooseEntitlement(user, 'audit', /Audit retention/);
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(linkedAtClose).toContain('audit-retention');
    expect(served.writes).toEqual([
      { entitlement: 'audit-retention', method: 'PUT' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Linked to Audit retention');
  });

  it('cannot be sent before an entitlement is chosen', async () => {
    const served = serveEntitlementLinks({ links: [SEATS] });
    renderDialog();
    await picker();

    expect(submit()).toBeDisabled();
    expect(served.writes).toEqual([]);
  });

  it('keeps an AI credit entitlement refused because AI was switched off since the picker was read in the dialog, in the console words, which stays open', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    server.use(
      handleLinkFeatureToEntitlement(({ params }) =>
        params.entitlementSlug === 'ai-credits'
          ? refusal(403, {
              code: 'AIUsage.Disabled',
              detail: 'AI usage is disabled for this organization',
            })
          : undefined,
      ),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseEntitlement(user, 'ai', /AI credits/);
    await user.click(submit());

    expect(
      await within(dialog).findByText(
        'AI functionality is currently unavailable.',
      ),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('AI usage is disabled');
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();

    // Another entitlement can be chosen and sent from the same dialog.
    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(served.writes.map((write) => write.entitlement)).toEqual([
      'api-calls',
    ]);
  });

  it('shows a combined entitlement the API refuses on the field, in the console words', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    server.use(
      handleLinkFeatureToEntitlement(() =>
        refusal(422, {
          code: 'LinkFeatureToEntitlement.EntitlementIsCombined',
          detail:
            'a combined entitlement is not granted, so a Feature cannot be linked to it: link its sources',
        }),
      ),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(submit());

    expect(
      await within(dialog).findByText(
        'This entitlement is combined: it is never granted, so link the entitlements it sums.',
      ),
    ).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('says an entitlement that is gone no longer exists, in the console words, and reads the entitlements again', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    server.use(
      handleLinkFeatureToEntitlement(() =>
        refusal(404, {
          code: 'LinkFeatureToEntitlement.EntitlementNotFound',
          detail: 'Entitlement "api-calls" not found',
        }),
      ),
    );
    renderDialog();
    const dialog = await theDialog();

    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(submit());

    expect(
      await within(dialog).findByText('This entitlement no longer exists.'),
    ).toBeVisible();
    await waitFor(() => expect(served.entitlementReads.count).toBe(2));
  });

  it('shows a refusal no field is to blame for in an alert of the dialog, which stays open', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    server.use(
      handleLinkFeatureToEntitlement(() =>
        refusal(404, {
          code: 'LinkFeatureToEntitlement.NotFound',
          detail: 'Feature "new-checkout" not found',
        }),
      ),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(submit());

    expect(
      await within(dialog).findByText('This feature no longer exists.'),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('"new-checkout"');
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('sends once when the button is pressed twice in a frame', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    renderDialog();
    await chooseEntitlement(user, 'api', /API calls/);

    await user.dblClick(submit());

    await waitFor(() => expect(served.writes).toHaveLength(1));
  });

  it('keeps its form until it is closed when the entitlement linked was the last there was to link', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ entitlements: [seats!, apiCalls!], links: [SEATS] });
    const { onOpenChange } = renderDialog();

    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByText(NOTHING_LEFT)).toBeNull();
    expect(submit()).toBeInTheDocument();
  });

  it('shows nothing of a refusal under an entitlement picked while the write was out', async () => {
    const user = userEvent.setup();
    const served = serveEntitlementLinks({ links: [SEATS] });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = false;
    server.use(
      handleLinkFeatureToEntitlement(async ({ params }) => {
        if (params.entitlementSlug !== 'audit-retention') {
          return undefined;
        }
        asked = true;
        await held;

        return refusal(404, {
          code: 'LinkFeatureToEntitlement.EntitlementNotFound',
          detail: 'Entitlement "audit-retention" not found',
        });
      }),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();
    await chooseEntitlement(user, 'audit', /Audit retention/);
    await user.click(submit());
    await waitFor(() => expect(asked).toBe(true));

    await chooseEntitlement(user, 'import-r', /Import rows/);
    release();

    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: 'Cancel' }),
      ).toBeEnabled(),
    );
    expect(
      within(dialog).queryByText('This entitlement no longer exists.'),
    ).toBeNull();
    expect(submit()).toBeEnabled();
    await user.click(submit());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(served.writes.map((write) => write.entitlement)).toEqual([
      'import-rows',
    ]);
  });

  it('tells by a toast of a refusal that comes once the back button has taken the dialog away', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleLinkFeatureToEntitlement(async () => {
        await held;

        return refusal(404, {
          code: 'LinkFeatureToEntitlement.NotFound',
          detail: 'Feature "new-checkout" not found',
        });
      }),
    );
    const { rerender } = renderDialog();
    await chooseEntitlement(user, 'api', /API calls/);
    await user.click(submit());
    await waitFor(() => expect(submit()).toBeDisabled());

    rerender(<></>);
    release();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'This feature no longer exists.',
      ),
    );
    expect(toast.success).not.toHaveBeenCalled();
  });
});

describe('an entitlement that leaves the list while the dialog is open', () => {
  it('keeps its name in the picker and in the toast, when someone else linked it meanwhile', async () => {
    const user = userEvent.setup();
    serveEntitlementLinks({ links: [SEATS] });
    const { client } = renderDialog();
    await chooseEntitlement(user, 'audit', /Audit retention/);

    serveEntitlementLinks({ links: [SEATS, RETENTION] });
    await act(() => client.refetchQueries());

    expect(await picker()).toHaveAccessibleName(
      'Entitlement Audit retention (audit-retention)',
    );
    await user.click(submit());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Linked to Audit retention'),
    );
  });
});

describe('the dialog that links an entitlement, opened by its address', () => {
  it('opens on the picker of the entitlement, the required field', async () => {
    serveEntitlementLinks({ links: [SEATS] });
    renderDialog();

    await waitFor(async () => expect(await picker()).toHaveFocus());
  });

  it('draws its form without waiting to know whether AI is available, and offers the credits once it is', async () => {
    const user = userEvent.setup();
    rollout.isPending = true;
    rollout.available = false;
    serveEntitlementLinks({ links: [SEATS, SSO] });
    const { drawAgain } = renderDialog();

    await waitFor(async () => expect(await picker()).toHaveFocus());
    expect(await offeredEntitlements(user)).not.toContain(
      'AI credits (ai-credits)',
    );
    await user.keyboard('{Escape}');

    rollout.isPending = false;
    rollout.available = true;
    drawAgain();

    expect(await offeredEntitlements(user)).toContain(
      'AI credits (ai-credits)',
    );
  });

  it('keeps what it has drawn while the capability is asked for again', async () => {
    serveEntitlementLinks({ entitlements: ENTITLEMENTS.slice(0, 2), links: [SEATS, SSO] });
    const { drawAgain } = renderDialog();
    const dialog = await theDialog();
    expect(await within(dialog).findByText(NOTHING_LEFT)).toBeVisible();

    // A read that failed and is made again is pending once more.
    rollout.isPending = true;
    drawAgain();

    expect(within(dialog).getByText(NOTHING_LEFT)).toBeVisible();
    expect(within(dialog).queryByRole('status')).toBeNull();
  });

  it.each([
    [
      'the links',
      () =>
        handleListFeatureLinkedEntitlements(() =>
          refusal(503, { detail: 'The links are down.' }),
        ),
      'The linked entitlements could not be read',
      'The links are down.',
    ],
    [
      'the entitlements',
      () =>
        handleListEntitlements(() =>
          refusal(503, { detail: 'The entitlements are down.' }),
        ),
      'The entitlements could not be read, so none can be linked for now.',
      'The entitlements are down.',
    ],
  ])(
    'says why %s could not be read, and draws the form once they are asked for again',
    async (_what, refused, title, detail) => {
      const user = userEvent.setup();
      serveEntitlementLinks({ links: [SEATS] });
      server.use(refused());
      renderDialog();
      const problem = await screen.findByTestId(
        'link-feature-entitlement-problem',
      );
      expect(problem).toHaveTextContent(title);
      expect(problem).toHaveTextContent(detail);

      serveEntitlementLinks({ links: [SEATS] });
      await user.click(within(problem).getByRole('button', { name: 'Retry' }));

      expect(await picker()).toBeVisible();
    },
  );

  it('says there is nothing left to link, with no picker and nothing to send', async () => {
    serveEntitlementLinks({
      entitlements: ENTITLEMENTS.slice(0, 2),
      links: [SEATS, SSO],
    });
    renderDialog();
    const dialog = await theDialog();

    expect(await within(dialog).findByText(NOTHING_LEFT)).toBeVisible();
    // There is nothing to choose, and nothing asks to.
    expect(dialog).not.toHaveTextContent('Choose');
    expect(
      within(dialog).queryByRole('button', { name: /^Entitlement/ }),
    ).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
  });

  it('says an organization with no entitlement has none yet', async () => {
    serveEntitlementLinks({ entitlements: [], links: [] });
    renderDialog();
    const dialog = await theDialog();

    expect(
      await within(dialog).findByText(
        'Your organization has no entitlement yet.',
      ),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('Choose');
    expect(dialog).not.toHaveTextContent('left to link');
  });

  it.each([
    ['a session that may not write a Feature', READER],
    [
      'a session that may write and not read entitlements',
      WRITER_WITHOUT_ENTITLEMENTS,
    ],
  ])(
    'tells %s that it may not and asks to close, with nothing read',
    async (_who, scopes) => {
      const served = serveEntitlementLinks({ links: [SEATS] });
      const { onOpenChange } = renderDialog(scopes);

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(toast.error).toHaveBeenCalledWith(
        "You don't have access to this action.",
        { id: 'restricted-action' },
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(served.linkReads).toEqual([]);
      expect(served.entitlementReads.count).toBe(0);
    },
  );
});
