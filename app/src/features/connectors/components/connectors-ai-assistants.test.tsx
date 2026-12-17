import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import {
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { ConnectorsPageContent } from './connectors-page-content';

// What the container substituted for VITE_MCP_URL and VITE_MCP_OAUTH: each
// test sets its own. The rest of the configuration is the real one, which the
// billing capabilities' client reads.
const mockEnv = vi.hoisted(() => ({ MCP_URL: '', MCP_OAUTH: false }));

vi.mock('@/env', async (importOriginal) => {
  const actual = await importOriginal<{ default: object }>();
  const read = (target: object, key: string | symbol) =>
    key in mockEnv
      ? mockEnv[key as keyof typeof mockEnv]
      : Reflect.get(target, key);

  return { default: new Proxy(actual.default, { get: read }) };
});

useBillingTexts();

const HOSTED = 'https://app.kaiten.test/mcp';

function renderCatalog(onOpenMcpServer = vi.fn()) {
  renderWithClient(
    <ConnectorsPageContent
      attioSettings={null}
      onOpenDetail={() => {}}
      onOpenMcpServer={onOpenMcpServer}
      onOpenStripe={() => {}}
    />,
  );

  return onOpenMcpServer;
}

function section(name: string | RegExp) {
  const element = screen.getByRole('heading', { name }).closest('section');
  if (!(element instanceof HTMLElement)) {
    throw new Error(`The section ${String(name)} is missing`);
  }

  return element;
}

function card(name: string) {
  const element = within(section('AI assistants'))
    .getByText(name)
    .closest('[data-slot="card"]');
  if (!(element instanceof HTMLElement)) {
    throw new Error(`The card of ${name} is missing`);
  }

  return element;
}

const claudeLink = () =>
  within(card('Claude')).getByRole('link', {
    name: 'Connect Claude (opens in a new tab)',
  });

describe('the AI assistants of the catalog', () => {
  afterEach(() => {
    mockEnv.MCP_URL = '';
    mockEnv.MCP_OAUTH = false;
  });

  it('lists Claude, ChatGPT, Gemini and the MCP server, in that order, after billing', () => {
    renderCatalog();

    const headings = screen
      .getAllByRole('heading', { level: 2 })
      .map((heading) => heading.textContent);
    expect(headings.slice(-2)).toEqual(['Billing', 'AI assistants']);

    const names = within(section('AI assistants'))
      .getAllByText(/^(Claude|ChatGPT|Gemini|MCP server)$/)
      .map((name) => name.textContent);
    expect(names).toEqual(['Claude', 'ChatGPT', 'Gemini', 'MCP server']);
    expect(within(card('ChatGPT')).getByText(/ChatGPT or Codex/)).toBeVisible();
    expect(
      within(card('MCP server')).getByText(/any other MCP client/),
    ).toBeVisible();
  });

  it('shows no status, and counts none of them as connected', () => {
    renderCatalog();

    for (const name of ['Claude', 'ChatGPT', 'Gemini', 'MCP server']) {
      const tile = card(name);
      expect(within(tile).queryByText('Available')).toBeNull();
      expect(within(tile).queryByText('Connected')).toBeNull();
      expect(tile.querySelector('img')).toHaveAttribute('alt', '');
    }
    const connected = section(/^Connected/);
    expect(connected).toHaveTextContent('Connected (0)');
    expect(within(connected).queryByText('Claude')).toBeNull();
    expect(within(connected).queryByText('MCP server')).toBeNull();
  });

  it("opens Claude's own dialog, filled with the server, where a client can sign in with its URL", () => {
    mockEnv.MCP_URL = HOSTED;
    mockEnv.MCP_OAUTH = true;
    renderCatalog();

    const link = claudeLink();
    expect(link).toHaveAttribute(
      'href',
      'https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=Kaiten&connectorUrl=https%3A%2F%2Fapp.kaiten.test%2Fmcp',
    );
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it.each([
    ['a hosted server without sign-in', HOSTED, false],
    ['no hosted server', '', true],
  ])('leads Claude to its documentation with %s', (_, url, oauth) => {
    mockEnv.MCP_URL = url;
    mockEnv.MCP_OAUTH = oauth;
    renderCatalog();

    expect(claudeLink()).toHaveAttribute(
      'href',
      'https://docs.kaiten.sh/docs/mcp-server/claude',
    );
  });

  it.each([
    ['ChatGPT', 'https://docs.kaiten.sh/docs/mcp-server/chatgpt'],
    ['Gemini', 'https://docs.kaiten.sh/docs/mcp-server/gemini'],
  ])('leads %s to its documentation in a new tab', (name, href) => {
    mockEnv.MCP_URL = HOSTED;
    mockEnv.MCP_OAUTH = true;
    renderCatalog();

    const link = within(card(name)).getByRole('link', {
      name: `Connect ${name} (opens in a new tab)`,
    });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('opens the page of the MCP server', async () => {
    const open = renderCatalog();

    await userEvent.click(
      within(card('MCP server')).getByRole('button', { name: 'Connect' }),
    );

    expect(open).toHaveBeenCalledTimes(1);
  });
});
