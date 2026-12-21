import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { toast } from 'sonner';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import '@/lib/i18n/config';
import { MCP_DOCS_URL } from '../../constants';
import { McpServerDetail } from '../mcp-server-detail';

// What the container substituted for VITE_MCP_URL and VITE_MCP_OAUTH: each
// test sets its own.
const mockEnv = vi.hoisted(() => ({ MCP_URL: '', MCP_OAUTH: false }));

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

describe('McpServerDetail', () => {
  afterEach(() => {
    mockEnv.MCP_URL = '';
    mockEnv.MCP_OAUTH = false;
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
    render(<McpServerDetail />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'MCP server' }),
    ).toBeInTheDocument();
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
      screen.getByText(
        'Each request carries a service account token in its header:',
        { exact: false },
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/does not host the MCP server/),
    ).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: 'Copy the MCP server URL' }),
    );

    expect(writeText).toHaveBeenCalledWith(HOSTED);
    expect(toast.success).toHaveBeenCalledWith('MCP server URL copied');
  });

  it('describes the token alone when the gateway offers no sign-in, even with an endpoint', () => {
    mockEnv.MCP_URL = HOSTED;
    mockEnv.MCP_OAUTH = false;
    render(<McpServerDetail />);

    expect(screen.queryByTestId('mcp-sign-in')).not.toBeInTheDocument();
    expect(screen.queryByTestId('mcp-token')).not.toBeInTheDocument();
    expect(
      screen.queryByText('Sign in from your client'),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText('Or use a service account token'),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('Authorization: Bearer ksh_…', { selector: 'code' }),
    ).toBeInTheDocument();
  });

  it('offers sign-in first, then the token, when the gateway offers sign-in', () => {
    mockEnv.MCP_URL = HOSTED;
    mockEnv.MCP_OAUTH = true;
    render(<McpServerDetail />);

    expect(
      screen.getByRole('textbox', { name: 'MCP server URL' }),
    ).toHaveValue(HOSTED);

    const signIn = screen.getByTestId('mcp-sign-in');
    expect(
      within(signIn).getByRole('heading', { name: 'Sign in from your client' }),
    ).toBeInTheDocument();
    expect(
      within(signIn).getByText(/opens a Kaiten sign-in window/),
    ).toBeInTheDocument();

    const token = screen.getByTestId('mcp-token');
    expect(
      within(token).getByRole('heading', {
        name: 'Or use a service account token',
      }),
    ).toBeInTheDocument();
    expect(
      within(token).getByText(/For automation, or a client that does not sign in/),
    ).toBeInTheDocument();
    expect(
      within(token).getByText('Authorization: Bearer ksh_…', {
        selector: 'code',
      }),
    ).toBeInTheDocument();
    expect(
      within(token).getByRole('link', {
        name: /Create a token in Service accounts/,
      }),
    ).toHaveAttribute('href', '/integrations/service-accounts');

    // Sign-in comes before the token.
    expect(
      signIn.compareDocumentPosition(token) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    // The sentence of the card without sign-in is not repeated.
    expect(
      screen.queryByText(/^Each request carries a service account token/),
    ).not.toBeInTheDocument();
  });

  it.each([false, true])(
    'says the deployment does not host the server when no endpoint is named (sign-in %s)',
    (oauth) => {
      mockEnv.MCP_OAUTH = oauth;
      render(<McpServerDetail />);

      expect(screen.queryByTestId('mcp-sign-in')).not.toBeInTheDocument();
      expect(screen.queryByTestId('mcp-token')).not.toBeInTheDocument();
      expect(screen.queryByText(/Sign in from your client/)).not.toBeInTheDocument();
      expect(
        screen.queryByText('Authorization: Bearer ksh_…'),
      ).not.toBeInTheDocument();
      expect(
        screen.getByText(/This deployment does not host the MCP server/),
      ).toBeInTheDocument();
    },
  );

  it('says the deployment does not host the server when no endpoint is named', () => {
    render(<McpServerDetail />);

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
    render(<McpServerDetail />);

    const docs = screen.getByRole('link', { name: /Read the documentation/ });
    expect(docs).toHaveAttribute('href', MCP_DOCS_URL);
    expect(MCP_DOCS_URL).toBe('https://docs.kaiten.sh/docs/mcp-server');
    expect(docs).toHaveAttribute('target', '_blank');
    expect(docs).toHaveAttribute('rel', 'noopener noreferrer');
  });
});
