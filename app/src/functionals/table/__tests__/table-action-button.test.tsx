import { render, screen, within } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { TableActionButton, TableForbiddenDeleteButton } from '..';

describe('TableActionButton', () => {
  it('should render with tooltip', async () => {
    const user = userEvent.setup();
    render(
      <TableActionButton tooltip="Edit item">
        <span>Edit</span>
      </TableActionButton>,
    );

    const button = screen.getByRole('button');
    expect(button).toBeInTheDocument();

    await user.hover(button);
    // Tooltip appears multiple times (visible + hidden for accessibility)
    const tooltips = await screen.findAllByText('Edit item');
    expect(tooltips.length).toBeGreaterThan(0);
  });

  it('should show tooltip even when disabled', async () => {
    const user = userEvent.setup();
    render(
      <TableActionButton tooltip="Cannot delete yet" disabled>
        <span>Delete</span>
      </TableActionButton>,
    );

    const trigger = screen.getByRole('button').parentElement;
    expect(trigger).toBeInTheDocument();

    await user.hover(trigger!);

    const tooltips = await screen.findAllByText('Cannot delete yet');
    expect(tooltips.length).toBeGreaterThan(0);
  });

  it.each([
    ['enabled', false],
    ['disabled', true],
  ])(
    'is named by its tooltip, and has no description, without an aria-label of its own: %s',
    (_state, disabled) => {
      render(
        <TableActionButton disabled={disabled} tooltip="Edit item">
          <span>Edit</span>
        </TableActionButton>,
      );

      const button = screen.getByRole('button');
      expect(button).toHaveAccessibleName('Edit item');
      expect(button).toHaveAccessibleDescription('');
      expect(button).not.toHaveAttribute('aria-describedby');
    },
  );

  it.each([
    ['enabled', false],
    ['disabled', true],
  ])(
    'is named by its aria-label and described by its tooltip, which is not a name then: %s',
    (_state, disabled) => {
      render(
        <TableActionButton
          aria-label="Delete item"
          disabled={disabled}
          tooltip="Cannot delete yet"
        >
          <span>Delete</span>
        </TableActionButton>,
      );

      const button = screen.getByRole('button');
      expect(button).toHaveAccessibleName('Delete item');
      expect(button).toHaveAccessibleDescription('Cannot delete yet');
      expect(screen.queryByRole('button', { name: 'Cannot delete yet' })).toBeNull();
    },
  );

  it('keeps the words of the tooltip ahead of an enabled named button, so that the button is the last child of its row', () => {
    const { container } = render(
      <TableActionButton aria-label="Delete item" tooltip="Cannot delete yet">
        <span>Delete</span>
      </TableActionButton>,
    );
    const button = screen.getByRole('button', { name: 'Delete item' });

    // `space-x-2` gives every child of a row but the last a margin: the last one is the button.
    expect(button.previousElementSibling).toHaveClass('sr-only');
    expect(container.lastElementChild).toBe(button);
  });

  it('takes an empty aria-label for none: the tooltip names the button', () => {
    render(
      <TableActionButton aria-label="" tooltip="Edit item">
        <span>Edit</span>
      </TableActionButton>,
    );

    const button = screen.getByRole('button');
    expect(button).toHaveAccessibleName('Edit item');
    expect(button).toHaveAccessibleDescription('');
  });

  it('keeps the description a caller gives the button, ahead of its tooltip', () => {
    render(
      <>
        <p id="hint">Needs the write scope.</p>
        <TableActionButton
          aria-describedby="hint"
          aria-label="Delete item"
          tooltip="Cannot delete yet"
        >
          <span>Delete</span>
        </TableActionButton>
        <TableActionButton aria-describedby="hint" tooltip="Edit item">
          <span>Edit</span>
        </TableActionButton>
      </>,
    );

    expect(screen.getByRole('button', { name: 'Delete item' })).toHaveAccessibleDescription(
      'Needs the write scope. Cannot delete yet',
    );
    expect(screen.getByRole('button', { name: 'Edit item' })).toHaveAccessibleDescription(
      'Needs the write scope.',
    );
  });

  it('keeps the words of the tooltip out of sight beside a named button, and shows them as a tooltip on hover', async () => {
    const user = userEvent.setup();
    render(
      <TableActionButton aria-label="Delete item" disabled tooltip="Cannot delete yet">
        <span>Delete</span>
      </TableActionButton>,
    );
    const button = screen.getByRole('button', { name: 'Delete item' });
    const wrapper = button.parentElement as HTMLElement;

    // The words are in the wrapper of the button, which is what a keyboard stops on, not in a tooltip yet.
    expect(wrapper).toHaveAttribute('tabindex', '0');
    expect(within(wrapper).getByText('Cannot delete yet')).toHaveClass('sr-only');
    expect(screen.queryByRole('tooltip')).toBeNull();

    await user.hover(wrapper);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Cannot delete yet');
  });

  it('names a forbidden delete by its label when it has one, and says why in its description and its tooltip', async () => {
    const user = userEvent.setup();
    render(
      <>
        <TableForbiddenDeleteButton label="Delete Dark mode" message="It can only be archived." />
        <TableForbiddenDeleteButton message="Cannot delete yet" />
      </>,
    );

    const named = screen.getByRole('button', { name: 'Delete Dark mode' });
    expect(named).toBeDisabled();
    expect(named).toHaveAccessibleDescription('It can only be archived.');
    // Without a label the message names the button.
    const unnamed = screen.getByRole('button', { name: 'Cannot delete yet' });
    expect(unnamed).toBeDisabled();
    expect(unnamed).toHaveAccessibleDescription('');

    await user.hover(named.parentElement as HTMLElement);

    expect(await screen.findByRole('tooltip')).toHaveTextContent('It can only be archived.');
  });

  it('should render children', () => {
    render(
      <TableActionButton tooltip="Test tooltip">
        <span>Test Content</span>
      </TableActionButton>,
    );

    expect(screen.getByText('Test Content')).toBeInTheDocument();
  });

  it('should apply correct button styles', () => {
    render(
      <TableActionButton tooltip="Test">
        <span>Content</span>
      </TableActionButton>,
    );

    const button = screen.getByRole('button');
    expect(button).toHaveClass('h-8', 'w-8', 'p-0');
  });

  it('should call onClick when clicked and not asChild', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(
      <TableActionButton tooltip="Click me" onClick={handleClick}>
        <span>Click</span>
      </TableActionButton>,
    );

    const button = screen.getByRole('button');
    await user.click(button);

    expect(handleClick).toHaveBeenCalledTimes(1);
  });

  it('should not call onClick when asChild is true', async () => {
    const user = userEvent.setup();
    const handleClick = vi.fn();

    render(
      <TableActionButton tooltip="Click me" onClick={handleClick} asChild nativeButton role="button">
        <button type="button">Custom Button</button>
      </TableActionButton>,
    );

    const button = screen.getByRole('button');
    await user.click(button);

    expect(handleClick).not.toHaveBeenCalled();
  });

  it('should stop propagation on wrapper click', async () => {
    const user = userEvent.setup();
    const parentClick = vi.fn();

    render(
      <div onClick={parentClick} role="presentation">
        <TableActionButton tooltip="Test">
          <span>Content</span>
        </TableActionButton>
      </div>,
    );

    const button = screen.getByRole('button');
    await user.click(button);

    expect(parentClick).not.toHaveBeenCalled();
  });

  it('should apply custom className', () => {
    render(
      <TableActionButton tooltip="Test" className="custom-class">
        <span>Content</span>
      </TableActionButton>,
    );

    const button = screen.getByRole('button');
    expect(button).toHaveClass('custom-class');
  });

  it('should forward ref correctly', () => {
    const ref = vi.fn();

    render(
      <TableActionButton tooltip="Test" ref={ref}>
        <span>Content</span>
      </TableActionButton>,
    );

    expect(ref).toHaveBeenCalled();
  });
});
