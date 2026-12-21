import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  renderWithClient,
  useBillingTexts,
} from '@/test-fixtures/billing-test-support';
import { ConnectorsPageContent } from './connectors-page-content';

useBillingTexts();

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
  return screen.getByRole('region', { name });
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

describe('the AI assistants of the catalog', () => {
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

  it.each([
    ['Claude', 'https://docs.kaiten.sh/docs/mcp-server/claude'],
    ['ChatGPT', 'https://docs.kaiten.sh/docs/mcp-server/chatgpt'],
    ['Gemini', 'https://docs.kaiten.sh/docs/mcp-server/gemini'],
  ])('leads %s to its documentation in a new tab', (name, href) => {
    renderCatalog();

    const link = within(card(name)).getByRole('link', {
      name: `Connect ${name} (opens in a new tab)`,
    });
    expect(link).toHaveAttribute('href', href);
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('opens the page of the MCP server', async () => {
    const open = renderCatalog();

    await userEvent.click(
      within(card('MCP server')).getByRole('button', { name: 'Connect' }),
    );

    expect(open).toHaveBeenCalledTimes(1);
  });
});
