import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { delay, type RequestHandler } from 'msw';
import { http } from 'msw/http';
import { type ReactNode, Suspense } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { DeploymentZone } from '@/api-client';
import { handleListDeploymentZones } from '@/api-client/msw.gen';
import {
  graphqlOperationHandler,
  problemJson,
} from '@/e2e/msw/handler-factory';
import en from '@/lib/i18n/locales/en';
import {
  storyDeploymentZones,
  storyInstances,
} from '@/test-fixtures/storybook-fixtures';
import { instanceDetailHandlers } from '@/test-fixtures/storybook-handlers';
import { InstanceDetailProvider } from '../../../instance-detail-context';
import { InstanceDetailOverviewTab } from '../instance-detail-overview-tab';

const { queryClientRef } = vi.hoisted(() => ({
  queryClientRef: { current: undefined as unknown },
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useNavigate: () => vi.fn(),
  useRouteContext: () => ({ queryClient: queryClientRef.current }),
}));

const instance = storyInstances[0];
const [storyZone] = storyDeploymentZones;

// The zone of the instance, edited by someone else after its deployment.
const editedZone: DeploymentZone = {
  ...storyZone,
  updatedAt: '2026-06-15T12:00:00.000Z',
  updatedBy: { id: 'user-editor', name: 'Eddie Editor' },
};

// Newest first, as the API lists them: the first entry is another zone's.
const deployments = [
  {
    createdAt: '2026-03-15T12:00:00.000Z',
    createdBy: { id: 'user-other', name: 'Olga Other' },
    deploymentZoneId: 'zone-staging',
  },
  {
    createdAt: '2026-01-15T12:00:00.000Z',
    createdBy: { id: 'user-deployer', name: 'Dana Deployer' },
    deploymentZoneId: editedZone.id,
  },
  // The same release on the same zone before, as a rollback leaves it.
  {
    createdAt: '2025-11-15T12:00:00.000Z',
    createdBy: { id: 'user-former', name: 'Frank Former' },
    deploymentZoneId: editedZone.id,
  },
];

// The answer to the read of the deployments alone, whatever it is.
const answerDeploymentsWith = (answer: () => Promise<Response> | Response) =>
  http.post('*/api/graphql', async ({ request }) => {
    const { query } = (await request.clone().json()) as { query: string };

    return query.includes('GetReleaseDeployments') ? answer() : undefined;
  });

const renderTab = (zone: DeploymentZone, ...overrides: RequestHandler[]) => {
  server.use(
    ...overrides,
    handleListDeploymentZones({ body: { hasMore: false, items: [zone] } }),
    // The log of the release the zone runs: none for another id.
    graphqlOperationHandler({
      GetReleaseDeployments: (variables) => ({
        release:
          variables?.id === storyZone.releaseId ? { deployments } : null,
      }),
    }),
    ...instanceDetailHandlers,
  );
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  queryClientRef.current = client;

  render(
    <QueryClientProvider client={client}>
      <Suspense fallback={null}>
        <InstanceDetailProvider instanceId={instance.slug!}>
          <InstanceDetailOverviewTab />
        </InstanceDetailProvider>
      </Suspense>
    </QueryClientProvider>,
  );

  return client;
};

// The label "Deployed at", the date under it and the "by" line.
const deployedBlock = async () => {
  const label = await screen.findByText('Deployed at');
  const block = label.parentElement;

  if (!block) {
    throw new Error('Expected the block of the deployment date');
  }

  return block;
};

describe('the deployment on the Release card of an instance', () => {
  beforeAll(() => {
    testI18n.addResourceBundle('en', 'translation', en, true, true);
  });

  it('dates and names the deployment of the release on the zone, not the last edit of the zone', async () => {
    renderTab(editedZone);

    const block = await deployedBlock();

    await waitFor(() => expect(block).toHaveTextContent('by Dana Deployer'));
    // Mid-month at noon UTC: the month holds in the zone of any runner.
    expect(block).toHaveTextContent(/Jan 1[56], 2026/);
    expect(block).not.toHaveTextContent('Eddie Editor');
    expect(block).not.toHaveTextContent('Olga Other');
    expect(block).not.toHaveTextContent('Frank Former');
  });

  it('draws a skeleton, and no dash, while the deployment log is read', async () => {
    renderTab(
      editedZone,
      answerDeploymentsWith(async () => {
        await delay('infinite');
        return new Response();
      }),
    );

    const block = await deployedBlock();

    await waitFor(() =>
      expect(block.querySelector('[data-slot="skeleton"]')).toBeInTheDocument(),
    );
    expect(block).toHaveAttribute('aria-busy', 'true');
    expect(block).toHaveTextContent(/^Deployed at$/);
  });

  it('shows no date and no author when the read of the deployments is refused', async () => {
    renderTab(
      editedZone,
      answerDeploymentsWith(() =>
        problemJson(
          403,
          'missing required scope: read:releases',
          'Auth.MissingScope',
        ),
      ),
    );

    const block = await deployedBlock();

    // A read that is still out draws a skeleton: the dash says it is over.
    await waitFor(() => expect(block).toHaveTextContent(/^Deployed at-$/));
  });

  it('shows no date and no author for a zone without a release', async () => {
    renderTab({ ...editedZone, releaseId: undefined });

    const block = await deployedBlock();

    expect(block).toHaveTextContent(/^Deployed at-$/);
  });
});
