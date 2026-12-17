import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vite-plus/test';
import '@/lib/i18n/config';
import { Route } from './$connectorId';

type Options = {
  context: { queryClient: QueryClient };
  params: { connectorId: string };
};

const beforeLoad = Route.options.beforeLoad as unknown as (
  options: Options,
) => Promise<{ getTitle: () => string }>;
const loader = Route.options.loader as unknown as (
  options: Options,
) => Promise<unknown>;

const options = (connectorId: string): Options => ({
  context: { queryClient: new QueryClient() },
  params: { connectorId },
});

describe('/integrations/connectors/mcp-server', () => {
  it('is titled after the MCP server', async () => {
    const context = await beforeLoad(options('mcp-server'));

    expect(context.getTitle()).toBe('MCP server');
  });

  // The page reads the deployment's configuration only: no settings to load,
  // and no redirect to the catalog as for a connector that is not connected.
  it('opens without asking the API anything', async () => {
    const { context, params } = options('mcp-server');

    await expect(loader({ context, params })).resolves.toBeUndefined();
    expect(context.queryClient.getQueryCache().getAll()).toHaveLength(0);
  });
});
