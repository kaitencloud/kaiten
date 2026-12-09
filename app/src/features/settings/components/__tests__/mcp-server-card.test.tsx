import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import '@/lib/i18n/config';
import { MCP_DOCS_URL } from '../../constants';
import { McpServerCard } from '../mcp-server-card';

// What the container substituted for VITE_MCP_URL: each test sets its own.
const mockEnv = vi.hoisted(() => ({ MCP_URL: '' }));

vi.mock('@/env', () => ({ default: mockEnv }));

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    className,
    to,
  }: {
    children: ReactNode;
    className?: string;
    to: string;
  }) => (
    <a className={className} href={to}>
      {children}
    </a>
  ),
}));

vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

const HOSTED = 'https://app.kaiten.test/mcp';

describe('McpServerCard', () => {
  afterEach(() => {
    mockEnv.MCP_URL = '';
    vi.restoreAllMocks();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
  });

  it('offers the hosted endpoint to copy, with how a client authenticates', async () => {
    mockEnv.MCP_URL = HOSTED;
    const user = userEvent.setup();
    const writeText = vi
      .spyOn(navigator.clipboard, 'writeText')
      .mockResolvedValue(undefined);
    render(<McpServerCard />);

    expect(screen.getByText('MCP server')).toBeInTheDocument();
    const field = screen.getByRole('textbox', { name: 'MCP server URL' });
    expect(field).toHaveValue(HOSTED);
    expect(field).toHaveAttribute('readonly');
    expect(
      screen.getByText('Authorization: Bearer ksh_…', { selector: 'code' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Create a token in Service accounts/ }),
    ).toHaveAttribute('href', '/integrations/service-accounts');
    expect(
      screen.queryByText(/does not host the MCP server/),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Copy the MCP server URL' }),
    );

    expect(writeText).toHaveBeenCalledWith(HOSTED);
    expect(toast.success).toHaveBeenCalledWith('MCP server URL copied');
  });

  it('says the deployment does not host the server when no endpoint is named', () => {
    render(<McpServerCard />);

    expect(
      screen.getByText(/This deployment does not host the MCP server/),
    ).toBeInTheDocument();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: /Service accounts/ }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['with an endpoint', HOSTED],
    ['without one', ''],
  ])('links to the documentation in a new tab, %s', (_, url) => {
    mockEnv.MCP_URL = url;
    render(<McpServerCard />);

    const docs = screen.getByRole('link', { name: /Read the documentation/ });
    expect(docs).toHaveAttribute('href', MCP_DOCS_URL);
    expect(docs).toHaveAttribute('target', '_blank');
    expect(docs).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
