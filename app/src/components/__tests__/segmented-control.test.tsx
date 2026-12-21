import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SegmentedControl } from '../segmented-control';

type Status = 'active' | 'all';

function renderControl(
  props: Partial<React.ComponentProps<typeof SegmentedControl<Status>>> = {},
) {
  const onChange = vi.fn();
  render(
    <TooltipProvider delay={0}>
      <SegmentedControl<Status>
        label="Model status"
        onChange={onChange}
        options={[
          { label: 'All statuses', value: 'all' },
          { label: 'Hide archived', value: 'active' },
        ]}
        value="all"
        {...props}
      />
    </TooltipProvider>,
  );

  return onChange;
}

describe('SegmentedControl', () => {
  it('is a group named after what it chooses, with a button per option and the chosen one pressed', () => {
    renderControl();

    expect(screen.getByRole('group', { name: 'Model status' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'All statuses' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Hide archived' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('has the height of the controls of a toolbar, not the small one', () => {
    renderControl();

    const group = screen.getByRole('group', { name: 'Model status' });
    expect(group).toHaveAttribute('data-size', 'default');
    expect(group).toHaveAttribute('data-variant', 'outline');
    expect(screen.getByRole('button', { name: 'All statuses' })).toHaveClass('h-9');
  });

  it('calls back with the option pressed, and stays on the chosen one when it is pressed again', async () => {
    const user = userEvent.setup();
    const onChange = renderControl();

    await user.click(screen.getByRole('button', { name: 'Hide archived' }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('active');
    await user.click(screen.getByRole('button', { name: 'All statuses' }));
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('is operated from the keyboard', async () => {
    const user = userEvent.setup();
    const onChange = renderControl();

    await user.tab();
    expect(screen.getByRole('button', { name: 'All statuses' })).toHaveFocus();
    await user.keyboard('{ArrowRight}');
    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith('active');
  });

  it('says it is busy while a choice is applied, and keeps its buttons', () => {
    renderControl({ busy: true });

    expect(screen.getByRole('group', { name: 'Model status' })).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByRole('button', { name: 'All statuses' })).toBeEnabled();
  });

  it('has no tooltip and no description for an option that gives none', async () => {
    const user = userEvent.setup();
    renderControl();

    await user.hover(screen.getByRole('button', { name: 'All statuses' }));

    expect(screen.queryByRole('tooltip')).toBeNull();
    expect(screen.getByRole('button', { name: 'All statuses' })).not.toHaveAttribute('aria-describedby');
  });

  it('gives an option with a description a tooltip on hover and on keyboard focus, and the same text as its accessible description', async () => {
    const user = userEvent.setup();
    renderControl({
      options: [
        { description: 'Every model, archived ones too', label: 'All statuses', value: 'all' },
        { label: 'Hide archived', value: 'active' },
      ],
    });
    const all = screen.getByRole('button', { name: 'All statuses' });

    expect(all).toHaveAccessibleDescription('Every model, archived ones too');
    await user.hover(all);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Every model, archived ones too');
    await user.unhover(all);
    await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());

    await user.tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Every model, archived ones too');
  });

  it('keeps the buttons the first and last children of the group, whatever the descriptions', () => {
    renderControl({
      options: [
        { description: 'One', label: 'All statuses', value: 'all' },
        { description: 'Two', label: 'Hide archived', value: 'active' },
      ],
    });

    const group = screen.getByRole('group', { name: 'Model status' });
    expect(group.firstElementChild).toBe(screen.getByRole('button', { name: 'All statuses' }));
    expect(group.lastElementChild).toBe(screen.getByRole('button', { name: 'Hide archived' }));
  });
});
