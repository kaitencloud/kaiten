import { expect, test } from '../_support/app-test';
import { ConnectorsDriver } from '../_support/drivers/connectors.driver';
import { installConnectorAppMocks } from '../_support/mocks/install-connector-app-mocks';
import { createDisconnectedAttioModel } from './connectors.scenarios';

// The suite's build names no MCP server, so every assistant leads to its page of
// the documentation; Claude's own dialog is covered by the unit tests.
test('lists the AI assistants as links and opens the page of the MCP server', async ({
  page,
}) => {
  const connectors = new ConnectorsDriver(page);

  await installConnectorAppMocks(page, createDisconnectedAttioModel());
  await connectors.goto();

  for (const [name, href] of [
    ['Claude', 'https://docs.kaiten.sh/docs/mcp-server/claude'],
    ['ChatGPT', 'https://docs.kaiten.sh/docs/mcp-server/chatgpt'],
    ['Gemini', 'https://docs.kaiten.sh/docs/mcp-server/gemini'],
  ] as const) {
    const link = connectors.assistantLink(name);
    await expect(link).toHaveAttribute('href', href);
    await expect(link).toHaveAttribute('target', '_blank');
  }
  await expect(connectors.aiAssistants().getByText('Available')).toHaveCount(0);

  await connectors.openMcpServer();
  await expect(page.getByTestId('mcp-server')).toContainText(
    'This deployment does not host the MCP server.',
  );
});
