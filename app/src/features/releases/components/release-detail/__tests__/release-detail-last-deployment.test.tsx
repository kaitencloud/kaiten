import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import { delay } from 'msw';
import { http } from 'msw/http';
import { type ReactNode, Suspense } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { DeploymentZone, Release } from '@/api-client';
import { handleListDeploymentZones } from '@/api-client/msw.gen';
import { releaseManagementOverviewBaseQueryKey } from '@/domains/release-management';
import {
  graphqlOperationHandler,
  problemJson,
} from '@/e2e/msw/handler-factory';
import en from '@/lib/i18n/locales/en';
import { ReleaseDetailPageContent } from '../release-detail-page-content';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => vi.fn(),
  useRouteContext: () => ({ queryClient: {} }),
  useRouterState: ({
    select,
  }: {
    select: (state: { location: { pathname: string } }) => string;
  }) => select({ location: { pathname: '/releases/v1-0-0' } }),
}));

const actor = { id: 'user-1', name: 'Jane Doe' };

const release: Release = {
  components: [],
  createdAt: '2026-01-01T12:00:00.000Z',
  createdBy: actor,
  id: 'release-1',
  slug: 'v1-0-0',
  version: 'v1.0.0',
};

// A zone as it is after a later edit: its `updatedAt` is not when anything was
// deployed on it.
const zoneRunning = (releaseId: string): DeploymentZone => ({
  createdAt: '2026-01-01T12:00:00.000Z',
  createdBy: actor,
  description: 'European production cluster.',
  id: 'zone-1',
  metadata: {},
  name: 'Production EU',
  releaseId,
  slug: 'production-eu',
  type: 'production',
  updatedAt: '2026-06-15T12:00:00.000Z',
  updatedBy: actor,
});

const deployment = (createdAt: string, deploymentZoneId = 'zone-1') => ({
  createdAt,
  createdBy: actor,
  deploymentZoneId,
});

// The zone and the overview of the release, as every screen of releases reads
// them: the overview lists the zone because the release once reached it.
const serveZone = (zone: DeploymentZone) => {
  server.use(
    handleListDeploymentZones({ body: { hasMore: false, items: [zone] } }),
    graphqlOperationHandler({
      GetReleaseManagementOverview: () => ({
        releases: {
          hasMore: false,
          nextCursor: null,
          items: [
            {
              ...release,
              components: [],
              deploymentZones: [zone],
              instances: [],
            },
          ],
        },
      }),
    }),
  );
};

// The log is the release's own: the API knows no release for another id.
const serveDeployments = (deployments: ReturnType<typeof deployment>[]) => {
  server.use(
    graphqlOperationHandler({
      GetReleaseDeployments: (variables) => ({
        release: variables?.id === release.id ? { deployments } : null,
      }),
    }),
  );
};

// The answer to the read of the deployments alone, whatever it is.
const answerDeploymentsWith = (answer: () => Promise<Response> | Response) => {
  server.use(
    http.post('*/api/graphql', async ({ request }) => {
      const { query } = (await request.clone().json()) as { query: string };

      return query.includes('GetReleaseDeployments') ? answer() : undefined;
    }),
  );
};

const renderPage = () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  render(
    <QueryClientProvider client={client}>
      <Suspense fallback={null}>
        <ReleaseDetailPageContent release={release} releaseSlug="v1-0-0">
          {null}
        </ReleaseDetailPageContent>
      </Suspense>
    </QueryClientProvider>,
  );

  return client;
};

const lastDeploymentCard = async () => {
  const label = await screen.findByText('Last deployment update');
  const card = label.closest<HTMLElement>('[data-slot="stat-card"]');

  if (!card) {
    throw new Error('Expected the card of the last deployment');
  }

  return card;
};

describe('the last deployment of a release', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en', 'translation', en, true, true);
  });

  it('dates the latest deployment, not the last edit of a zone that runs the release', async () => {
    serveZone(zoneRunning(release.id));
    serveDeployments([deployment('2026-01-15T12:00:00.000Z')]);
    renderPage();

    const card = await lastDeploymentCard();

    // Mid-month at noon UTC: the month holds in the zone of any runner.
    await waitFor(() => expect(card).toHaveTextContent(/Jan 1[56], 2026/));
    expect(card).not.toHaveTextContent('Jun');
  });

  it('dates a release every zone has left by when it was last deployed', async () => {
    serveZone(zoneRunning('release-2'));
    serveDeployments([
      deployment('2026-03-15T12:00:00.000Z', 'zone-2'),
      deployment('2026-01-15T12:00:00.000Z'),
    ]);
    renderPage();

    const card = await lastDeploymentCard();

    await waitFor(() => expect(card).toHaveTextContent(/Mar 1[56], 2026/));
    expect(card).not.toHaveTextContent('Never');
  });

  it('does not say Never while the deployments are not read', async () => {
    serveZone(zoneRunning('release-2'));
    answerDeploymentsWith(async () => {
      await delay('infinite');
      return new Response();
    });
    renderPage();

    const card = await lastDeploymentCard();

    // A skeleton, so neither "Never" nor the dash of a read that failed.
    expect(card.querySelector('[data-slot="skeleton"]')).toBeInTheDocument();
    expect(card).toHaveAttribute('aria-busy', 'true');
    expect(card).toHaveTextContent(/^Last deployment update$/);
  });

  it('does not say Never when the read of the deployments is refused', async () => {
    serveZone(zoneRunning('release-2'));
    answerDeploymentsWith(() =>
      problemJson(
        403,
        'missing required scope: read:releases',
        'Auth.MissingScope',
      ),
    );
    renderPage();

    const card = await lastDeploymentCard();

    // A dash, and so not "Never": nobody knows. A read that is still out draws
    // a skeleton, so the dash also says the read is over.
    await waitFor(() =>
      expect(card).toHaveTextContent(/^Last deployment update-$/),
    );
  });

  it('says Never for a release that was never deployed', async () => {
    serveZone(zoneRunning('release-2'));
    serveDeployments([]);
    renderPage();

    const card = await lastDeploymentCard();

    await waitFor(() => expect(card).toHaveTextContent('Never'));
  });

  it('dates a new deployment once the releases are read again', async () => {
    serveZone(zoneRunning(release.id));
    serveDeployments([deployment('2026-01-15T12:00:00.000Z')]);
    const client = renderPage();

    const card = await lastDeploymentCard();
    await waitFor(() => expect(card).toHaveTextContent(/Jan 1[56], 2026/));

    serveDeployments([
      deployment('2026-03-15T12:00:00.000Z'),
      deployment('2026-01-15T12:00:00.000Z'),
    ]);
    // What a deployment invalidates: the log is read under this key.
    await act(() =>
      client.invalidateQueries({
        queryKey: releaseManagementOverviewBaseQueryKey,
      }),
    );

    await waitFor(() => expect(card).toHaveTextContent(/Mar 1[56], 2026/));
  });
});
