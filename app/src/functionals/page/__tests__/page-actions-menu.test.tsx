import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Pencil, Trash } from 'lucide-react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PageActionsMenu, type PageMenuAction } from '../page-actions-menu';
import { PageActionsSlot, PageActionsSlotProvider } from '../page-actions-slot';

// The test i18n returns the keys.
const openMenu = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(
    screen.getByRole('button', { name: 'Functionals.Page.actionsMenu' }),
  );

  return screen.findByRole('menu');
};

const edit = (onSelect = vi.fn()): PageMenuAction => ({
  id: 'edit',
  label: 'Edit',
  icon: Pencil,
  onSelect,
});

const remove = (onSelect = vi.fn()): PageMenuAction => ({
  id: 'delete',
  label: 'Delete',
  icon: Trash,
  destructive: true,
  confirm: {
    title: 'Delete it?',
    description: 'This cannot be undone.',
    cancelLabel: 'Cancel',
    confirmLabel: 'Confirm',
  },
  onSelect,
});

describe('PageActionsMenu', () => {
  it('renders nothing without an action', () => {
    const { container } = render(<PageActionsMenu actions={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it('lists the actions it is given', async () => {
    const user = userEvent.setup();
    render(<PageActionsMenu actions={[edit(), remove()]} />);

    await openMenu(user);

    expect(
      screen.getAllByRole('menuitem').map((item) => item.textContent),
    ).toEqual(['Edit', 'Delete']);
  });

  it('runs an action once the menu has closed', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<PageActionsMenu actions={[edit(onSelect)]} />);

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));

    await waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
  });

  it('runs a destructive action only once it is confirmed', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<PageActionsMenu actions={[remove(onSelect)]} />);

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));

    const confirmation = await screen.findByRole('alertdialog');
    expect(confirmation).toHaveTextContent('Delete it?');
    expect(onSelect).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    expect(onSelect).toHaveBeenCalledOnce();
    await waitFor(() => expect(confirmation).not.toBeInTheDocument());
  });

  it('runs nothing when the confirmation is cancelled', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(<PageActionsMenu actions={[remove(onSelect)]} />);

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Delete' }));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));

    await waitFor(() =>
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
    );
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('shows why an action is disabled, and does not run it', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <PageActionsMenu
        actions={[
          {
            ...remove(onSelect),
            disabled: true,
            hint: 'It still has active instances.',
          },
        ]}
      />,
    );

    await openMenu(user);
    const item = screen.getByRole('menuitem', { name: /Delete/ });

    expect(item).toHaveAttribute('aria-disabled', 'true');
    expect(item).toHaveTextContent('It still has active instances.');
  });

  it("goes to the top bar's slot when the shell has one", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <PageActionsSlotProvider>
        <header data-testid="top-bar">
          <PageActionsSlot />
        </header>
        <main data-testid="page">
          <PageActionsMenu actions={[edit(onSelect)]} />
        </main>
      </PageActionsSlotProvider>,
    );

    const button = await screen.findByRole('button', {
      name: 'Functionals.Page.actionsMenu',
    });
    expect(screen.getByTestId('top-bar')).toContainElement(button);
    expect(screen.getByTestId('page')).not.toContainElement(button);

    await openMenu(user);
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    await waitFor(() => expect(onSelect).toHaveBeenCalledOnce());
  });

  it('leaves the slot empty, so it takes no room, without an action', () => {
    render(
      <PageActionsSlotProvider>
        <header data-testid="top-bar">
          <PageActionsSlot />
        </header>
        <PageActionsMenu actions={[]} />
      </PageActionsSlotProvider>,
    );

    const slot = screen
      .getByTestId('top-bar')
      .querySelector('[data-slot="page-actions-slot"]');
    expect(slot).toBeEmptyDOMElement();
    expect(slot).toHaveClass('empty:hidden');
  });
});
