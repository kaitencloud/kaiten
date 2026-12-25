import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { CreateServiceAccountDialog } from '../create-dialog';

describe('CreateServiceAccountDialog', () => {
  it("says an emptied name is required, in the console's words", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    render(
      <CreateServiceAccountDialog
        onOpenChange={vi.fn()}
        onSubmit={onSubmit}
        open
      />,
    );
    const name = screen.getByRole('textbox', { name: /nameLabel/ });

    await user.type(name, 'x');
    await user.clear(name);

    expect(name).toHaveAccessibleDescription(
      expect.stringContaining(
        'Pages.Integrations.ServiceAccounts.Dialog.nameRequired',
      ),
    );
    expect(screen.queryByText(/Too small/)).not.toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
