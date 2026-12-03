import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Token } from '@/api-client';
import '@/lib/i18n/config';
import { TokenListItem } from '../token-list-item';

const base: Token = {
  createdAt: '2026-03-01T00:00:00.000Z',
  createdBy: { id: 'user-1', name: 'Alice Owner' },
  name: 'CI pipeline',
  scopes: ['read:customers', 'write:instances'],
  slug: 'ci',
};

// Far enough on both sides of today that no run of the suite crosses them.
const past = '2020-01-01T00:00:00.000Z';
const future = '2099-01-01T00:00:00.000Z';

function show(token: Token, onRevoke = vi.fn()) {
  render(<TokenListItem token={token} onRevoke={onRevoke} />);
  return onRevoke;
}

const revokeButton = () => screen.queryByRole('button', { name: 'Revoke' });

describe('TokenListItem', () => {
  describe('an active token', () => {
    it('shows its name, scopes and creator, and offers Revoke', () => {
      show(base);

      expect(screen.getByText('CI pipeline')).toBeVisible();
      expect(screen.getByText('read:customers')).toBeVisible();
      expect(screen.getByText('write:instances')).toBeVisible();
      expect(screen.getByText('Alice Owner')).toBeVisible();
      expect(screen.queryByText('Expired')).not.toBeInTheDocument();
      expect(screen.queryByText('Revoked')).not.toBeInTheDocument();
      expect(revokeButton()).toBeEnabled();
    });

    it('shows when it expires, and still offers Revoke', () => {
      show({ ...base, expiresAt: future });

      expect(screen.getByText(/^Expires/)).toHaveTextContent('2099');
      expect(screen.queryByText('Expired')).not.toBeInTheDocument();
      expect(revokeButton()).toBeEnabled();
    });

    it('revokes only once the confirmation naming it is accepted', async () => {
      const user = userEvent.setup();
      const onRevoke = show(base);

      await user.click(revokeButton()!);
      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('revoke the token "CI pipeline"');
      expect(onRevoke).not.toHaveBeenCalled();

      await user.click(
        dialog.querySelector('button[data-variant="destructive"]')!,
      );
      expect(onRevoke).toHaveBeenCalledOnce();
    });
  });

  describe('an expired token', () => {
    it('says so, hides the expiry date and offers no Revoke', () => {
      show({ ...base, expiresAt: past });

      expect(screen.getByText('Expired')).toBeVisible();
      expect(screen.queryByText(/^Expires/)).not.toBeInTheDocument();
      expect(screen.queryByText('Revoked')).not.toBeInTheDocument();
      expect(revokeButton()).not.toBeInTheDocument();
    });
  });

  describe('a revoked token', () => {
    const revoked: Token = {
      ...base,
      revokedAt: '2026-04-02T00:00:00.000Z',
      revokedBy: { id: 'user-2', name: 'Rita Revoker' },
    };

    it('says so, names who revoked it and offers no Revoke', () => {
      show(revoked);

      // The badge, and the label of the line that says who revoked it.
      expect(screen.getAllByText('Revoked')).toHaveLength(2);
      expect(screen.getByText('Rita Revoker')).toBeVisible();
      expect(screen.getByText('Alice Owner')).toBeVisible();
      expect(revokeButton()).not.toBeInTheDocument();
    });

    it('shows Revoked rather than Expired when it is also past its expiry', () => {
      show({ ...revoked, expiresAt: past });

      expect(screen.getAllByText('Revoked')).toHaveLength(2);
      expect(screen.queryByText('Expired')).not.toBeInTheDocument();
      expect(revokeButton()).not.toBeInTheDocument();
    });
  });
});
