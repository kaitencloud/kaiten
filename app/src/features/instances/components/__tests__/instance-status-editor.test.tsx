import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { InstanceStatusEditor } from '../instance-status-editor';

vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string) => key,
  }),
}));

describe('InstanceStatusEditor', () => {
  it('hands over the status it showed, so the change can be undone', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();

    render(<InstanceStatusEditor status="HEALTHY" onSelect={onSelect} />);

    await user.click(
      screen.getByRole('button', {
        // The visible status first, then what the button edits.
        name: 'Pages.Customers.Instances.Detail.status.healthy Pages.Customers.Instances.Detail.statusEditor.title',
      }),
    );
    await user.click(
      screen.getByRole('button', {
        name: 'Pages.Customers.Instances.Detail.status.maintenance',
      }),
    );

    expect(onSelect).toHaveBeenCalledWith('MAINTENANCE', 'HEALTHY');
  });

  it('marks its hover with a tint, never by opacity', () => {
    render(<InstanceStatusEditor status="HEALTHY" onSelect={vi.fn()} />);

    const trigger = screen.getByRole('button');
    expect(trigger).toHaveClass(
      'hover:bg-foreground/10',
      'hover:ring-4',
      'hover:ring-foreground/10',
    );
    expect(trigger.className).not.toContain('hover:opacity-');
  });

  it('keeps the colours of a degraded status under the pointer', () => {
    render(<InstanceStatusEditor status="DEGRADED" onSelect={vi.fn()} />);

    const badge = screen.getByText(
      'Pages.Customers.Instances.Detail.status.degraded',
    );
    expect(badge).toHaveClass('bg-warning-subtle');
    expect(badge.className).not.toContain('hover:');
  });
});
