import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { InstanceDetailActionsMenu } from '../instance-detail-actions-menu';

const navigate = vi.fn();

vi.mock('@tanstack/react-router', async (original) => ({
  ...(await original<typeof import('@tanstack/react-router')>()),
  useNavigate: () => navigate,
}));

const props = {
  instanceId: 'acme-production',
  instanceName: 'Acme Production',
  mayUpdate: true,
  mayDelete: true,
  isDeleting: false,
};

// The test i18n returns the keys.
const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(
    screen.getByRole('button', {
      name: 'Pages.Customers.Instances.Detail.actionsMenu',
    }),
  );

  return screen.findByRole('menu');
};

describe('InstanceDetailActionsMenu', () => {
  beforeEach(() => {
    navigate.mockReset();
  });

  it('renders nothing when the person may neither edit nor delete', () => {
    const { container } = render(
      <InstanceDetailActionsMenu
        {...props}
        mayUpdate={false}
        mayDelete={false}
        onDelete={vi.fn()}
      />,
    );

    expect(container).toBeEmptyDOMElement();
  });

  it('offers only what the person may do', async () => {
    const user = userEvent.setup();
    render(
      <InstanceDetailActionsMenu
        {...props}
        mayDelete={false}
        onDelete={vi.fn()}
      />,
    );

    await openMenu(user);

    expect(
      screen.getByRole('menuitem', { name: 'Common.edit' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Common.delete' }),
    ).not.toBeInTheDocument();
  });

  it('opens the configure dialog of the instance', async () => {
    const user = userEvent.setup();
    render(<InstanceDetailActionsMenu {...props} onDelete={vi.fn()} />);

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Common.edit' }));

    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({
        to: '/customers/instances/$instanceSlug',
        params: { instanceSlug: 'acme-production' },
        search: { mode: 'configure' },
      }),
    );
  });

  it('deletes only once the deletion is confirmed', async () => {
    const user = userEvent.setup();
    const onDelete = vi.fn().mockResolvedValue(undefined);
    render(<InstanceDetailActionsMenu {...props} onDelete={onDelete} />);

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Common.delete' }));

    const confirmation = await screen.findByRole('alertdialog');
    expect(onDelete).not.toHaveBeenCalled();

    await user.click(
      screen.getByRole('button', { name: 'Common.confirm' }),
    );

    expect(onDelete).toHaveBeenCalledOnce();
    await waitFor(() => expect(confirmation).not.toBeInTheDocument());
  });
});
