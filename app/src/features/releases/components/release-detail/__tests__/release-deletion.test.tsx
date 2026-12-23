import { QueryObserver, type QueryClient } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import type { ComponentProps, ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { PageRelease, Release } from '@/api-client';
import {
  getReleaseBySlugQueryKey,
  listFeatureHistoryQueryKey,
  listFeatureLinkedReleasesQueryKey,
  listReleasesQueryKey,
} from '@/api-client/@tanstack/react-query.gen';
import {
  handleDeleteRelease,
  handleGetReleaseBySlug,
  handleListComponents,
  handleListDeploymentZones,
  handleListFeatures,
  handleListReleases,
} from '@/api-client/msw.gen';
import { featuresLinkedToReleaseQueryOptions } from '@/domains/feature-catalog';
import { releaseManagementOverviewQueryOptions } from '@/domains/release-management';
import { allDeploymentZonesOptions } from '@/lib/api/all-pages-query-options';
import {
  createLoadedPageClient,
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { releaseQueryOptions } from '../../../queries';
import { ReleaseTable } from '../../release-overview/tables/release-table';
import { ReleaseTableActions } from '../../release-overview/tables/release-table-actions';
import { ReleaseDetailPageContent } from '../release-detail-page-content';

// Deleting a release, from its page and from its row: the Features that named it are read again,
// the release is dropped once nothing shows it, the request is sent once however it is asked for,
// and a refusal (a release that was deployed, or that somebody else deleted first) is said in the
// console's words.

const { navigate, router, toast } = vi.hoisted(() => ({
  navigate: vi.fn(),
  router: { queryClient: undefined as unknown },
  toast: { error: vi.fn(), success: vi.fn() },
}));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => navigate,
  useRouteContext: () => router,
  useRouter: () => ({
    buildLocation: () => ({ pathname: '/releases/release-1-6-0' }),
  }),
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => string;
  }) => select({ location: { pathname: '/releases/release-1-6-0' } }),
}));

useBillingTexts();

beforeEach(() => {
  navigate.mockReset();
  toast.error.mockReset();
  toast.success.mockReset();
});

afterEach(async () => {
  await testI18n.changeLanguage('en');
});

const RELEASE: Release = {
  createdAt: '2026-03-25T09:00:00.000Z',
  createdBy: { id: 'user-1', name: 'Ada Vendor' },
  id: 'release-1-6-0',
  slug: 'release-1-6-0',
  version: 'v1.6.0',
};

const releaseRead = getReleaseBySlugQueryKey({
  path: { releaseSlug: 'release-1-6-0' },
});

const DEPLOYED_SENTENCE =
  'Release v1.6.0 has been deployed to a zone, so it cannot be deleted.';

// The reads of the Features that a deletion of the release makes stale.
const featuresOfRelease =
  featuresLinkedToReleaseQueryOptions('release-1-6-0');
const releasesOfFeature = listFeatureLinkedReleasesQueryKey({
  path: { featureSlug: 'bulk-import' },
});
const historyOfFeature = listFeatureHistoryQueryKey({
  path: { featureSlug: 'bulk-import' },
});

/**
 * The client of the page once its route has loaded it, holding what the Feature pages read
 * earlier in the session.
 */
function loadedClient() {
  const client = createLoadedPageClient();
  client.setQueryData(allDeploymentZonesOptions().queryKey, {
    hasMore: false,
    items: [],
  });
  client.setQueryData(releaseManagementOverviewQueryOptions.queryKey, []);
  client.setQueryData(releaseRead, RELEASE);
  client.setQueryData(releasesOfFeature, []);
  client.setQueryData(historyOfFeature, {
    hasMore: false,
    items: [],
  });
  router.queryClient = client;

  return client;
}

/** What an accepted deletion reads again, so that the test answers it. */
function serveRefreshedReads() {
  server.use(
    handleListReleases(() =>
      HttpResponse.json({ hasMore: false, items: [] }),
    ),
    handleListComponents(() =>
      HttpResponse.json({ hasMore: false, items: [] }),
    ),
    handleListDeploymentZones(() =>
      HttpResponse.json({ hasMore: false, items: [] }),
    ),
    handleGetReleaseBySlug(() => HttpResponse.json(RELEASE)),
  );
}

const renderPage = (client: QueryClient) =>
  renderWithClient(
    <ReleaseDetailPageContent release={RELEASE} releaseSlug="release-1-6-0">
      {null}
    </ReleaseDetailPageContent>,
    client,
  );

/** A request held until the test answers it. */
function held() {
  let answer = () => {};
  const answered = new Promise<void>((resolve) => {
    answer = resolve;
  });

  return { answer: () => answer(), answered };
}

/** Shows the release as its route does: the query of its detail has an observer until left. */
const showRelease = (client: QueryClient) =>
  new QueryObserver(client, releaseQueryOptions('release-1-6-0')).subscribe(
    () => {},
  );

/** Counts the reads of the release itself, on top of what an accepted deletion reads. */
function countReleaseReads() {
  const count = { reads: 0 };
  server.use(
    handleGetReleaseBySlug(() => {
      count.reads += 1;

      return HttpResponse.json(RELEASE);
    }),
  );

  return count;
}

const accepted = () => new HttpResponse(null, { status: 204 });

const alreadyDeleted = () =>
  refusal(404, {
    code: 'DeleteRelease.NotFound',
    detail: 'Release with slug "release-1-6-0" was not found',
  });

const ALREADY_DELETED_SENTENCE = 'Release v1.6.0 was already deleted.';

/** The Delete button of the header, not the one of the "⋯" menu of a phone. */
const deleteButton = () => screen.getByRole('button', { name: 'Delete' });

/** The "Actions" menu of a phone, its Delete, then the confirmation it opens. */
async function openPhoneConfirmation(
  user: ReturnType<typeof userEvent.setup>,
) {
  await user.click(screen.getByRole('button', { name: 'Actions' }));
  await user.click(await screen.findByRole('menuitem', { name: 'Delete' }));

  return within(await screen.findByRole('alertdialog')).getByRole('button', {
    name: 'Confirm',
  });
}

/** Both presses before anything is painted again. */
const pressTwice = (control: HTMLElement) =>
  act(() => {
    fireEvent.click(control);
    fireEvent.click(control);
  });

/** The release as the overview holds it, which the rows of the two lists show. */
const ROW: ComponentProps<typeof ReleaseTableActions>['release'] = {
  components: [],
  createdAt: RELEASE.createdAt,
  createdBy: { id: 'user-1', name: 'Ada Vendor' },
  deploymentZones: [],
  description: null,
  id: RELEASE.id,
  instances: [],
  slug: 'release-1-6-0',
  version: RELEASE.version,
};

const renderRow = (client: QueryClient) =>
  renderWithClient(<ReleaseTableActions release={ROW} />, client);

async function confirmDeletion(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Delete' }));
  const confirmation = await screen.findByRole('alertdialog');
  await user.click(
    within(confirmation).getByRole('button', { name: 'Confirm' }),
  );
}

const refuseDeletion = (status: number, code: string) =>
  server.use(
    handleDeleteRelease(() =>
      refusal(status, {
        code,
        detail: 'Release with slug "release-1-6-0" is still deployed',
      }),
    ),
  );

describe('deleting a release from its page', () => {
  it('marks what the Features read of it as stale, reads the list of its Features again, says so and leaves', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    let reads = 0;
    server.use(
      handleDeleteRelease(() => new HttpResponse(null, { status: 204 })),
      handleListFeatures(() => {
        reads += 1;

        return HttpResponse.json({ hasMore: false, items: [] });
      }),
    );
    // The list of the Features of the release, as a page read it earlier and no longer shows it.
    await client.fetchQuery(featuresOfRelease);
    renderPage(client);

    await confirmDeletion(user);

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/releases/deployments' }),
    );
    expect(toast.success).toHaveBeenCalledWith('Release deleted successfully');
    expect(client.getQueryState(releasesOfFeature)?.isInvalidated).toBe(true);
    expect(client.getQueryState(historyOfFeature)?.isInvalidated).toBe(true);
    // Nothing shows it, and it is read again all the same.
    await waitFor(() => expect(reads).toBe(2));
    // The release is gone: it is dropped, and not asked for again.
    await waitFor(() =>
      expect(client.getQueryState(releaseRead)).toBeUndefined(),
    );
  });

  it('sends the deletion once when Confirm is pressed twice, and leaves', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    let deletions = 0;
    // As the API answers: the first request deletes the release, another one no longer finds it.
    server.use(
      handleDeleteRelease(() => {
        deletions += 1;

        return deletions === 1
          ? new HttpResponse(null, { status: 204 })
          : refusal(404, {
              code: 'DeleteRelease.NotFound',
              detail: 'Release with slug "release-1-6-0" was not found',
            });
      }),
    );
    renderPage(client);

    await user.click(screen.getByRole('button', { name: 'Delete' }));
    const confirm = within(await screen.findByRole('alertdialog')).getByRole(
      'button',
      { name: 'Confirm' },
    );
    pressTwice(confirm);

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/releases/deployments' }),
    );
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(deletions).toBe(1);
    expect(toast.success).toHaveBeenCalledOnce();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('leaves a person who went elsewhere while the request was out where they are', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    let answer = () => {};
    const answered = new Promise<void>((resolve) => {
      answer = resolve;
    });
    server.use(
      handleDeleteRelease(async () => {
        await answered;

        return new HttpResponse(null, { status: 204 });
      }),
    );
    const page = renderPage(client);

    await confirmDeletion(user);
    page.unmount();
    answer();

    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(navigate).not.toHaveBeenCalled();
  });

  it('says that a release that was deployed cannot be deleted, stays on its page and leaves no rejection', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    refuseDeletion(409, 'DeleteRelease.InUseConflict');
    renderPage(client);

    await confirmDeletion(user);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(DEPLOYED_SENTENCE),
    );
    expect(toast.error).toHaveBeenCalledOnce();
    expect(toast.success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    // The release is still there: what was read of it is kept.
    expect(client.getQueryData(releaseRead)).toEqual(RELEASE);
    // Nothing ended, so nothing the Features read is stale.
    expect(client.getQueryState(releasesOfFeature)?.isInvalidated).toBe(false);
    expect(client.getQueryState(historyOfFeature)?.isInvalidated).toBe(false);
  });

  it('says it in French', async () => {
    await testI18n.changeLanguage('fr');
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    refuseDeletion(409, 'DeleteRelease.InUseConflict');
    renderPage(client);

    await user.click(screen.getByRole('button', { name: 'Supprimer' }));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Confirmer',
      }),
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'La release v1.6.0 a été déployée sur une zone : elle ne peut pas être supprimée.',
      ),
    );
  });

  it('sends again when Confirm is pressed after a refusal', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    refuseDeletion(403, 'CurrentUser.NotInOrganization');
    renderPage(client);

    await confirmDeletion(user);
    await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(deleteButton()).not.toHaveAttribute('aria-disabled', 'true'),
    );
    await confirmDeletion(user);

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(2));
  });

  it('keeps the general sentence for any other failure', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    refuseDeletion(403, 'CurrentUser.NotInOrganization');
    renderPage(client);

    await confirmDeletion(user);

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Failed to delete release'),
    );
    expect(navigate).not.toHaveBeenCalled();
  });

  it('drops the release once its page is left, and not before', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    server.use(handleDeleteRelease(accepted));
    const leaveRelease = showRelease(client);
    let heldWhenLeaving: unknown;
    navigate.mockImplementation(async () => {
      heldWhenLeaving = client.getQueryData(releaseRead);
      leaveRelease();
    });
    renderPage(client);

    await confirmDeletion(user);

    await waitFor(() =>
      expect(client.getQueryState(releaseRead)).toBeUndefined(),
    );
    // Dropped under the page, it would be read again, and answer that it is not there.
    expect(heldWhenLeaving).toEqual(RELEASE);
  });

  it('keeps nothing of the release when its page was left while the lists were read again', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    const lists = held();
    let listReads = 0;
    server.use(
      handleDeleteRelease(accepted),
      handleListDeploymentZones(async () => {
        listReads += 1;
        await lists.answered;

        return HttpResponse.json({ hasMore: false, items: [] });
      }),
    );
    const leaveRelease = showRelease(client);
    const page = renderPage(client);

    await confirmDeletion(user);
    await waitFor(() => expect(listReads).toBe(1));
    page.unmount();
    leaveRelease();
    lists.answer();

    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(client.getQueryState(releaseRead)).toBeUndefined();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('reads the release again when its deletion is refused', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    const release = countReleaseReads();
    refuseDeletion(409, 'DeleteRelease.InUseConflict');
    const leaveRelease = showRelease(client);
    renderPage(client);

    await confirmDeletion(user);

    await waitFor(() => expect(release.reads).toBe(1));
    leaveRelease();
  });

  it('says that a release somebody else deleted first is gone, and leaves without reading it again', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    const release = countReleaseReads();
    server.use(handleDeleteRelease(alreadyDeleted));
    const leaveRelease = showRelease(client);
    navigate.mockImplementation(async () => leaveRelease());
    renderPage(client);

    await confirmDeletion(user);

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/releases/deployments' }),
    );
    await waitFor(() =>
      expect(client.getQueryState(releaseRead)).toBeUndefined(),
    );
    expect(toast.error).toHaveBeenCalledExactlyOnceWith(
      ALREADY_DELETED_SENTENCE,
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(release.reads).toBe(0);
    // Its links ended with it, as with a deletion of this session.
    expect(client.getQueryState(releasesOfFeature)?.isInvalidated).toBe(true);
    expect(client.getQueryState(historyOfFeature)?.isInvalidated).toBe(true);
  });

  it.each([
    ['accepted', accepted],
    ['refused as already made', alreadyDeleted],
  ])(
    'sends nothing for a press between an answer that was %s and the page being left',
    async (_answer, answer) => {
      const user = userEvent.setup();
      const client = loadedClient();
      serveRefreshedReads();
      let deletions = 0;
      server.use(
        handleDeleteRelease(() => {
          deletions += 1;

          return answer();
        }),
      );
      const leaving = held();
      navigate.mockReturnValue(leaving.answered);
      renderPage(client);

      await confirmDeletion(user);
      await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
      await waitFor(() =>
        expect(deleteButton()).not.toHaveAttribute('aria-disabled', 'true'),
      );
      await confirmDeletion(user);
      // Time for a second request to go out and be answered.
      await act(() => new Promise((resolve) => setTimeout(resolve, 50)));

      expect(deletions).toBe(1);
      expect(toast.success.mock.calls.length + toast.error.mock.calls.length).toBe(
        1,
      );
      await act(async () => leaving.answer());
    },
  );

  it('keeps the focus on Delete while the request is out, and after a refusal', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    const deletion = held();
    server.use(
      handleDeleteRelease(async () => {
        await deletion.answered;

        return refusal(409, {
          code: 'DeleteRelease.InUseConflict',
          detail: 'Release with slug "release-1-6-0" is still deployed',
        });
      }),
    );
    renderPage(client);

    await confirmDeletion(user);

    await waitFor(() =>
      expect(deleteButton()).toHaveAttribute('aria-disabled', 'true'),
    );
    // A button with the `disabled` attribute drops the focus in a browser.
    expect(deleteButton()).not.toHaveAttribute('disabled');
    await waitFor(() => expect(deleteButton()).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();

    deletion.answer();

    await waitFor(() =>
      expect(deleteButton()).not.toHaveAttribute('aria-disabled', 'true'),
    );
    expect(deleteButton()).toHaveFocus();
  });

  it('deletes from the Actions menu of a phone, and leaves', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    let deletions = 0;
    server.use(
      handleDeleteRelease(() => {
        deletions += 1;

        return accepted();
      }),
    );
    renderPage(client);

    await user.click(await openPhoneConfirmation(user));

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: '/releases/deployments' }),
    );
    expect(deletions).toBe(1);
    expect(toast.success).toHaveBeenCalledOnce();
  });

  it('sends once from the Actions menu when Confirm is pressed twice', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    let deletions = 0;
    server.use(
      handleDeleteRelease(() => {
        deletions += 1;

        return deletions === 1 ? accepted() : alreadyDeleted();
      }),
    );
    renderPage(client);

    pressTwice(await openPhoneConfirmation(user));

    await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(deletions).toBe(1);
    expect(toast.success).toHaveBeenCalledOnce();
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('deleting a release from its row', () => {
  it('drops what was read of the release that is gone', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    server.use(
      handleDeleteRelease(() => new HttpResponse(null, { status: 204 })),
    );
    renderRow(client);

    await user.click(screen.getByRole('button'));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Confirm',
      }),
    );

    await waitFor(() =>
      expect(client.getQueryState(releaseRead)).toBeUndefined(),
    );
  });

  it('says the same of a release that was deployed', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    refuseDeletion(409, 'DeleteRelease.InUseConflict');
    renderRow(client);

    await user.click(screen.getByRole('button'));
    await user.click(
      within(await screen.findByRole('alertdialog')).getByRole('button', {
        name: 'Confirm',
      }),
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(DEPLOYED_SENTENCE),
    );
  });

  async function confirmFromTheRow(user: ReturnType<typeof userEvent.setup>) {
    await user.click(screen.getByRole('button'));

    return within(await screen.findByRole('alertdialog')).getByRole('button', {
      name: 'Confirm',
    });
  }

  it('sends the deletion once when Confirm is pressed twice', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    let deletions = 0;
    server.use(
      handleDeleteRelease(() => {
        deletions += 1;

        return deletions === 1 ? accepted() : alreadyDeleted();
      }),
    );
    renderRow(client);

    pressTwice(await confirmFromTheRow(user));

    await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
    await waitFor(() => expect(client.isMutating()).toBe(0));
    expect(deletions).toBe(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('says that a release somebody else deleted first is gone, and reads the lists again', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    client.setQueryData(listReleasesQueryKey(), {
      hasMore: false,
      items: [RELEASE],
    });
    server.use(handleDeleteRelease(alreadyDeleted));
    renderRow(client);

    await user.click(await confirmFromTheRow(user));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledExactlyOnceWith(
        ALREADY_DELETED_SENTENCE,
      ),
    );
    await waitFor(() =>
      expect(client.getQueryState(releaseRead)).toBeUndefined(),
    );
    expect(
      client.getQueryState(releaseManagementOverviewQueryOptions.queryKey)
        ?.isInvalidated,
    ).toBe(true);
    // The row is not put back.
    expect(
      client.getQueryData<PageRelease>(listReleasesQueryKey())?.items,
    ).toEqual([]);
    expect(client.getQueryState(releasesOfFeature)?.isInvalidated).toBe(true);
  });

  it('deletes another release that took the place of the first row while its request is out', async () => {
    const user = userEvent.setup();
    const client = loadedClient();
    serveRefreshedReads();
    const first = held();
    const sent: string[] = [];
    server.use(
      handleDeleteRelease(async ({ params }) => {
        sent.push(params.releaseSlug);
        if (params.releaseSlug === 'release-1-6-0') await first.answered;

        return accepted();
      }),
    );
    const other = {
      ...ROW,
      id: 'release-1-4-0',
      slug: 'release-1-4-0',
      version: 'v1.4.0',
    };
    const list = renderWithClient(
      <ReleaseTable releases={[ROW, other]} />,
      client,
    );
    const confirmRow = async (version: string) => {
      const row = screen.getByText(version).closest('tr')!;
      await user.click(within(row).getByRole('button', { name: /delete/i }));
      await user.click(
        within(await screen.findByRole('alertdialog')).getByRole('button', {
          name: 'Confirm',
        }),
      );
    };

    await confirmRow('v1.6.0');
    await waitFor(() => expect(sent).toEqual(['release-1-6-0']));
    // As a search typed meanwhile does.
    list.rerender(<ReleaseTable releases={[other]} />);
    await waitFor(() =>
      expect(screen.queryByText('v1.6.0')).not.toBeInTheDocument(),
    );
    await confirmRow('v1.4.0');

    await waitFor(() =>
      expect(sent).toEqual(['release-1-6-0', 'release-1-4-0']),
    );
    first.answer();
    await waitFor(() => expect(client.isMutating()).toBe(0));
  });
});
