import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { StandingPeriodControl } from '../components/standing-period-control';
import { WINDOW } from '@/test-fixtures/instance-signals-fixtures';

useBillingTexts();

const renderControl = (window = WINDOW, value: '7d' | '30d' | '90d' = '30d') => {
  const onChange = vi.fn();
  render(
    <StandingPeriodControl onChange={onChange} value={value} window={window} />,
  );

  return onChange;
};

describe('StandingPeriodControl', () => {
  it('offers 7, 30 and 90 days with the period asked for pressed', () => {
    renderControl();

    expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('button', { name: '90 days' })).toBeVisible();
  });

  it('asks for the period pressed', async () => {
    const onChange = renderControl();

    await userEvent.setup().click(screen.getByRole('button', { name: '7 days' }));

    expect(onChange).toHaveBeenCalledWith('7d');
  });

  it('says since when the records are read when nothing shortens them', () => {
    renderControl();

    expect(screen.getByTestId('standing-window')).toHaveTextContent(
      'Reports and reads from Sep 8, 2026',
    );
  });

  it('says which record a retention cuts, and from when each is read', () => {
    renderControl({
      ...WINDOW,
      usageHistoryDays: 10,
      usageHistoryFrom: '2026-09-28T00:00:00.000Z',
    });
    expect(screen.getByTestId('standing-window')).toHaveTextContent(
      'Reads and refusals from Sep 8, 2026; reports from Sep 28, 2026 only, as the usage history is not kept further back.',
    );
  });

  it('says it for the audit trail, and for both', () => {
    const { unmount } = render(
      <StandingPeriodControl
        onChange={() => {}}
        value="30d"
        window={{
          ...WINDOW,
          auditTrailDays: 12,
          auditTrailFrom: '2026-09-26T00:00:00.000Z',
        }}
      />,
    );
    expect(screen.getByTestId('standing-window')).toHaveTextContent(
      'Reports from Sep 8, 2026; reads and refusals from Sep 26, 2026 only',
    );
    unmount();
    render(
      <StandingPeriodControl
        onChange={() => {}}
        value="30d"
        window={{
          ...WINDOW,
          auditTrailDays: 12,
          auditTrailFrom: '2026-09-26T00:00:00.000Z',
          usageHistoryDays: 10,
          usageHistoryFrom: '2026-09-28T00:00:00.000Z',
        }}
      />,
    );
    expect(screen.getByTestId('standing-window')).toHaveTextContent(
      'Reports from Sep 28, 2026 only, as the usage history is not kept further back; reads and refusals from Sep 26, 2026 only',
    );
  });

  it('is drawn from the period of the address alone: with no window known there are the buttons and no sentence', () => {
    const onChange = vi.fn();
    render(<StandingPeriodControl onChange={onChange} value="90d" window={null} />);

    expect(screen.getByRole('button', { name: '90 days' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(screen.queryByTestId('standing-window')).toBeNull();
  });

  it('marks itself busy while a period is read, and keeps its buttons, enabled and focusable', async () => {
    const { rerender } = render(
      <StandingPeriodControl onChange={() => {}} value="30d" window={WINDOW} />,
    );
    const button = screen.getByRole('button', { name: '90 days' });
    button.focus();

    rerender(
      <StandingPeriodControl isPending onChange={() => {}} value="90d" window={WINDOW} />,
    );

    expect(screen.getByRole('button', { name: '90 days' })).toBe(button);
    expect(button).toHaveFocus();
    expect(button).toBeEnabled();
    expect(screen.getByRole('group')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('standing-period-pending')).toBeInTheDocument();
  });
});
