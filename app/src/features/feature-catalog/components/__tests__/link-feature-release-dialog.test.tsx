import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import {
  handleLinkFeatureToRelease,
  handleListFeatureLinkedReleases,
  handleListReleases,
} from '@/api-client/msw.gen';
import { featureLinkedReleasesQueryOptions } from '@/domains/feature-catalog';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { LinkFeatureReleaseDialog } from '../links/link-feature-release-dialog';
import { renderScreen } from './feature-catalog-test-support';
import {
  READER,
  RELEASES,
  serveReleaseLinks,
  V140,
  V160,
  WRITER,
  WRITER_WITHOUT_RELEASES,
} from './feature-releases-card-test-support';

// The dialog that links a Release, as its route holds it: open until it asks to be closed. It
// reads what it offers itself. Where the focus goes once it is left, and how its route is left,
// are read end to end and in the tests of the route.

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
});

type User = ReturnType<typeof userEvent.setup>;

function renderDialog(scopes: string[] = WRITER) {
  const onOpenChange = vi.fn<(open: boolean) => void>();
  const view = renderScreen(
    <LinkFeatureReleaseDialog
      featureSlug="new-checkout"
      onOpenChange={onOpenChange}
      open
    />,
    scopes,
  );

  return { ...view, onOpenChange };
}

const theDialog = () =>
  screen.findByRole('dialog', { name: 'Link a release' });
const picker = () => screen.findByRole('button', { name: /^Release / });
const submit = () => screen.getByRole('button', { name: 'Link' });
const NOTHING_LEFT = 'No release is left to link to this feature.';

const optionTexts = () =>
  screen.getAllByRole('option').map((option) => option.textContent);

/** Opens the list of Releases of the dialog and returns the versions it offers. */
async function offeredReleases(user: User) {
  await user.click(await picker());
  await screen.findAllByRole('option');

  return optionTexts();
}

async function chooseRelease(user: User, version: string) {
  await user.click(await picker());
  await user.type(
    await screen.findByPlaceholderText('Search by version'),
    version,
  );
  await user.click(await screen.findByRole('option', { name: version }));
}

describe('linking a Release', () => {
  it('offers the Releases the Feature is not linked to, in the order the API lists them, and none with no slug', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V160, V140] });
    renderDialog();

    // Not the order of the versions: the newest first. v1.6.0 and v1.4.0 are linked, and v0.9.0
    // has no slug the API could be told.
    expect(await offeredReleases(user)).toEqual(['v1.6.1', 'v2.0.0', 'v1.3.0']);
  });

  it('searches the Releases by their version', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V140] });
    renderDialog();
    await user.click(await picker());

    await user.type(
      await screen.findByPlaceholderText('Search by version'),
      '1.6',
    );

    await waitFor(() => expect(optionTexts()).toEqual(['v1.6.1', 'v1.6.0']));
  });

  it('links the Release, says so, and asks to close once the links are read with the new one', async () => {
    const user = userEvent.setup();
    const served = serveReleaseLinks({ links: [V140] });
    const { client, onOpenChange } = renderDialog();
    const { queryKey } = featureLinkedReleasesQueryOptions(
      'new-checkout',
      false,
    );
    let linkedAtClose: string[] = [];
    onOpenChange.mockImplementation(() => {
      linkedAtClose = (client.getQueryData(queryKey) ?? []).map(
        (link) => link.release.slug,
      );
    });

    await chooseRelease(user, 'v2.0.0');
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(linkedAtClose).toContain('release-2-0-0');
    expect(served.writes).toEqual([
      { method: 'PUT', release: 'release-2-0-0' },
    ]);
    expect(toast.success).toHaveBeenCalledWith('Linked to v2.0.0');
  });

  it('cannot be sent before a Release is chosen', async () => {
    const served = serveReleaseLinks({ links: [V140] });
    renderDialog();
    await picker();

    expect(submit()).toBeDisabled();
    expect(served.writes).toEqual([]);
  });

  it('says a Release that is gone no longer exists, on its field and in the console words, and reads the Releases again', async () => {
    const user = userEvent.setup();
    const served = serveReleaseLinks({ links: [V140] });
    server.use(
      handleLinkFeatureToRelease(() =>
        refusal(404, {
          code: 'LinkFeatureToRelease.ReleaseNotFound',
          detail: 'Release "release-2-0-0" not found',
        }),
      ),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();

    await chooseRelease(user, 'v2.0.0');
    await user.click(submit());

    expect(
      await within(dialog).findByText('This release no longer exists.'),
    ).toBeVisible();
    expect(await picker()).toHaveAttribute('aria-invalid', 'true');
    expect(await picker()).toHaveAccessibleDescription(
      /This release no longer exists\./,
    );
    expect(dialog).not.toHaveTextContent('release-2-0-0');
    expect(onOpenChange).not.toHaveBeenCalled();
    await waitFor(() => expect(served.releaseReads.count).toBe(2));
  });

  it.each([
    [
      'LinkFeatureToRelease.NotFound',
      404,
      'Feature "new-checkout" not found',
      'This feature no longer exists.',
    ],
    ['Test.Unknown', 409, 'Something new.', 'Something new.'],
  ])(
    'shows %s, which no field is to blame for, in an alert of the dialog, which stays open',
    async (code, status, detail, sentence) => {
      const user = userEvent.setup();
      serveReleaseLinks({ links: [V140] });
      server.use(
        handleLinkFeatureToRelease(() => refusal(status, { code, detail })),
      );
      const { onOpenChange } = renderDialog();
      const dialog = await theDialog();

      await chooseRelease(user, 'v2.0.0');
      await user.click(submit());

      expect(await within(dialog).findByText(sentence)).toBeVisible();
      expect(await picker()).toHaveAttribute('aria-invalid', 'false');
      expect(dialog).not.toHaveTextContent('"new-checkout"');
      expect(onOpenChange).not.toHaveBeenCalled();
    },
  );

  it('sends once however many times it is submitted before the API has answered', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V140] });
    let answer: () => void = () => undefined;
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    const requests: string[] = [];
    server.use(
      handleLinkFeatureToRelease(async ({ params }) => {
        requests.push(String(params.releaseSlug));
        await answered;

        return undefined;
      }),
    );
    const { onOpenChange } = renderDialog();
    await chooseRelease(user, 'v2.0.0');
    // The button is in the footer of the dialog, outside the form it names. A press would find
    // it disabled from the first submit on, so the form is submitted itself.
    const form = (submit() as HTMLButtonElement).form as HTMLFormElement;

    await act(async () => {
      fireEvent.submit(form);
      fireEvent.submit(form);
      fireEvent.submit(form);
    });

    await waitFor(() => expect(requests).toHaveLength(1));
    answer();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(requests).toEqual(['release-2-0-0']);
  });

  it('is closed by nothing while its request is out', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V140] });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleLinkFeatureToRelease(async () => {
        await held;

        return undefined;
      }),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();
    await chooseRelease(user, 'v2.0.0');
    await user.click(submit());
    await waitFor(() => expect(submit()).toBeDisabled());

    await user.keyboard('{Escape}');
    await user.click(within(dialog).getByRole('button', { name: 'Close' }));

    expect(
      within(dialog).getByRole('button', { name: 'Cancel' }),
    ).toBeDisabled();
    expect(onOpenChange).not.toHaveBeenCalled();

    release();
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('keeps its form until it is closed when the Release linked was the last there was to link', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V140], releases: RELEASES.slice(2, 4) });
    const { onOpenChange } = renderDialog();

    await chooseRelease(user, 'v1.6.0');
    await user.click(submit());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(screen.queryByText(NOTHING_LEFT)).toBeNull();
    expect(submit()).toBeInTheDocument();
  });

  it('shows nothing of a refusal under a Release picked while the write was out', async () => {
    const user = userEvent.setup();
    const served = serveReleaseLinks({ links: [V140] });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let asked = false;
    server.use(
      handleLinkFeatureToRelease(async ({ params }) => {
        if (params.releaseSlug !== 'release-2-0-0') {
          return undefined;
        }
        asked = true;
        await held;

        return refusal(404, {
          code: 'LinkFeatureToRelease.ReleaseNotFound',
          detail: 'Release "release-2-0-0" not found',
        });
      }),
    );
    const { onOpenChange } = renderDialog();
    const dialog = await theDialog();
    await chooseRelease(user, 'v2.0.0');
    await user.click(submit());
    await waitFor(() => expect(asked).toBe(true));

    await chooseRelease(user, 'v1.3.0');
    release();

    await waitFor(() =>
      expect(
        within(dialog).getByRole('button', { name: 'Cancel' }),
      ).toBeEnabled(),
    );
    expect(
      within(dialog).queryByText('This release no longer exists.'),
    ).toBeNull();
    expect(submit()).toBeEnabled();
    await user.click(submit());
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(served.writes.map((write) => write.release)).toEqual([
      'release-1-3-0',
    ]);
  });

  it('tells by a toast of a refusal that comes once the back button has taken the dialog away', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V140] });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      handleLinkFeatureToRelease(async () => {
        await held;

        return refusal(404, {
          code: 'LinkFeatureToRelease.NotFound',
          detail: 'Feature "new-checkout" not found',
        });
      }),
    );
    const { rerender } = renderDialog();
    await chooseRelease(user, 'v2.0.0');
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

  it('keeps the version of the Release chosen in the picker and in the toast, when someone else linked it meanwhile', async () => {
    const user = userEvent.setup();
    serveReleaseLinks({ links: [V140] });
    const { client } = renderDialog();
    await chooseRelease(user, 'v1.6.0');

    serveReleaseLinks({ links: [V140, V160] });
    await act(() => client.refetchQueries());

    expect(await picker()).toHaveAccessibleName('Release v1.6.0');
    await user.click(submit());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith('Linked to v1.6.0'),
    );
  });
});

describe('the dialog that links a Release, opened by its address', () => {
  it('opens on the picker of the Release, the required field', async () => {
    serveReleaseLinks({ links: [V140] });
    renderDialog();

    await waitFor(async () => expect(await picker()).toHaveFocus());
    expect(await picker()).toHaveAccessibleName('Release Choose a release');
  });

  it.each([
    [
      'the links',
      () =>
        handleListFeatureLinkedReleases(() =>
          refusal(503, { detail: 'The links are down.' }),
        ),
      'The linked releases could not be read',
      'The links are down.',
    ],
    [
      'the Releases',
      () =>
        handleListReleases(() =>
          refusal(503, { detail: 'The releases are down.' }),
        ),
      'The releases could not be read, so none can be linked for now.',
      'The releases are down.',
    ],
  ])(
    'says why %s could not be read, and draws the form once they are asked for again',
    async (_what, refused, title, detail) => {
      const user = userEvent.setup();
      serveReleaseLinks({ links: [V140] });
      server.use(refused());
      renderDialog();
      const problem = await screen.findByTestId('link-feature-release-problem');
      expect(problem).toHaveTextContent(title);
      expect(problem).toHaveTextContent(detail);

      serveReleaseLinks({ links: [V140] });
      await user.click(within(problem).getByRole('button', { name: 'Retry' }));

      expect(await picker()).toBeVisible();
    },
  );

  it('says there is nothing left to link, with no picker and nothing to send', async () => {
    serveReleaseLinks({ releases: RELEASES.slice(2, 4) });
    renderDialog();
    const dialog = await theDialog();

    expect(await within(dialog).findByText(NOTHING_LEFT)).toBeVisible();
    // There is nothing to choose, and nothing asks to.
    expect(dialog).not.toHaveTextContent('Choose');
    expect(
      within(dialog).queryByRole('button', { name: /^Release/ }),
    ).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Link' })).toBeNull();
  });

  it('says an organization with no Release has none yet', async () => {
    serveReleaseLinks({ links: [], releases: [] });
    renderDialog();
    const dialog = await theDialog();

    expect(
      await within(dialog).findByText('Your organization has no release yet.'),
    ).toBeVisible();
    expect(dialog).not.toHaveTextContent('Choose');
    expect(dialog).not.toHaveTextContent('left to link');
  });

  it.each([
    ['a session that may not write a Feature', READER],
    ['a session that may write and not read Releases', WRITER_WITHOUT_RELEASES],
  ])(
    'tells %s that it may not and asks to close, with nothing read',
    async (_who, scopes) => {
      const served = serveReleaseLinks({ links: [V140] });
      const { onOpenChange } = renderDialog(scopes);

      await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
      expect(toast.error).toHaveBeenCalledWith(
        "You don't have access to this action.",
        { id: 'restricted-action' },
      );
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(served.linkReads).toEqual([]);
      expect(served.releaseReads.count).toBe(0);
    },
  );
});
