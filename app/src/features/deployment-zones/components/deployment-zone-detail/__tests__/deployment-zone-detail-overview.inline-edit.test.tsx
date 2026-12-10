import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw/http';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { DeploymentZone } from '@/api-client';
import {
  handleGetDeploymentZoneBySlug,
  handleListDeploymentZones,
  handleUpdateDeploymentZone,
} from '@/api-client/msw.gen';
import { metadataFieldsActiveQueryKey } from '@/domains/metadata-fields';
import type { MetadataFieldDescriptor } from '@/functionals/metadata-fields';
import { allReleasesOptions } from '@/lib/api/all-pages-query-options';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import {
  createLoadedPageClient,
  refusal,
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { deploymentZonesQueryOptions } from '../../../queries';
import { DeploymentZoneDetailProvider } from '../deployment-zone-detail-context';
import { DeploymentZoneDetailOverviewTab } from '../deployment-zone-detail-overview-tab';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
const client = vi.hoisted(() => ({ current: undefined as never }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: ReactNode }) => <a href="/">{children}</a>,
  useRouteContext: () => ({ queryClient: client.current }),
}));

useBillingTexts();

const opened = {
  createdAt: '2026-06-11T12:00:00Z',
  description: 'EU production',
  id: 'zone-1',
  metadata: { region: 'eu' },
  name: 'Production EU',
  releaseId: 'release-1',
  slug: 'production-eu',
  type: 'production',
  updatedAt: '2026-06-11T12:00:00Z',
} as unknown as DeploymentZone;

const regionField: MetadataFieldDescriptor = {
  displayOrder: 0,
  id: 'field-region',
  jsonSchema: { type: 'string' },
  key: 'region',
  label: 'Region',
};

let stored: DeploymentZone;
let updates: unknown[];

function renderOverview({
  metadataFields = [],
  scopes,
}: { metadataFields?: MetadataFieldDescriptor[]; scopes?: string[] } = {}) {
  const testClient = createLoadedPageClient();
  // Without scopes the token says nothing of them: every action is offered.
  testClient.setQueryData(grantedScopesQueryKey, scopes ?? null);
  testClient.setQueryData(deploymentZonesQueryOptions.queryKey, {
    hasMore: false,
    items: [opened],
  });
  testClient.setQueryData(allReleasesOptions().queryKey, {
    hasMore: false,
    items: [],
  });
  testClient.setQueryData(
    metadataFieldsActiveQueryKey('DEPLOYMENT_ZONE'),
    metadataFields,
  );
  client.current = testClient as never;

  return renderWithClient(
    <DeploymentZoneDetailProvider
      deploymentZone={opened}
      zoneSlug="production-eu"
    >
      <DeploymentZoneDetailOverviewTab />
    </DeploymentZoneDetailProvider>,
    testClient,
  );
}

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  stored = opened;
  updates = [];
  server.use(
    handleGetDeploymentZoneBySlug(() => HttpResponse.json(stored)),
    // The list is read again once a change is saved.
    handleListDeploymentZones(() =>
      HttpResponse.json({ hasMore: false, items: [stored] }),
    ),
    handleUpdateDeploymentZone(async ({ request }) => {
      updates.push(await request.json());

      return new HttpResponse(null, { status: 204 });
    }),
  );
});

async function editDescription(description: string) {
  await userEvent.click(
    await screen.findByRole('button', { description: 'Edit description' }),
  );
  const input = await screen.findByRole('textbox', { name: 'Description' });
  await userEvent.clear(input);
  await userEvent.type(input, `${description}{Control>}{Enter}{/Control}`);
}

// The fields of a zone are edited in place on its Overview, one at a time, on
// top of the zone as the API holds it when the change is sent.
describe('the Overview of a deployment zone', () => {
  it('sends the field that was changed on top of the zone as the API holds it now, and no release', async () => {
    renderOverview();
    // Another tab renames the zone after the page read it.
    stored = { ...stored, name: 'Production EMEA' };

    await editDescription('Primary EU traffic');

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates).toEqual([
      {
        description: 'Primary EU traffic',
        metadata: { region: 'eu' },
        name: 'Production EMEA',
        type: 'production',
      },
    ]);
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        'Change saved: Description',
        expect.anything(),
      ),
    );
  });

  it('refuses an empty description, as the creation form does, and sends nothing', async () => {
    renderOverview();

    await userEvent.click(
      await screen.findByRole('button', { description: 'Edit description' }),
    );
    await userEvent.clear(
      await screen.findByRole('textbox', { name: 'Description' }),
    );

    expect(await screen.findByText('Enter a description.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(updates).toHaveLength(0);
  });

  it('says the zone is gone when it was deleted meanwhile, and does not create it again', async () => {
    renderOverview();
    server.use(
      handleGetDeploymentZoneBySlug(() =>
        refusal(404, { detail: 'The deployment zone does not exist' }),
      ),
    );

    await editDescription('Primary EU traffic');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The deployment zone does not exist',
      ),
    );
    expect(updates).toHaveLength(0);
  });

  it('saves a declared metadata value alone, with the values of the other active fields', async () => {
    renderOverview({ metadataFields: [regionField] });

    await userEvent.click(
      await screen.findByRole('button', { description: 'Edit Region' }),
    );
    const input = await screen.findByRole('textbox', { name: /Region/ });
    await userEvent.clear(input);
    await userEvent.type(input, 'us');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(updates).toEqual([
      {
        description: 'EU production',
        metadata: { region: 'us' },
        name: 'Production EU',
        type: 'production',
      },
    ]);
  });

  it('shows the values as plain text to a session that may not update zones', async () => {
    renderOverview({ scopes: ['read:deployment_zones'] });

    expect(await screen.findByText('EU production')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { description: 'Edit description' }),
    ).not.toBeInTheDocument();
  });
});
