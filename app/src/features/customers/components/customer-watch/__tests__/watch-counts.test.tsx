import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { WatchCounts } from '../watch-counts';

useBillingTexts();

const card = (level: string) => screen.getByTestId(`customer-level-${level}`);

function renderCounts(props: Partial<React.ComponentProps<typeof WatchCounts>> = {}) {
  const onChange = vi.fn();
  render(
    <WatchCounts
      active={undefined}
      complete
      counts={{ act: 3, calm: 1, look: 2 }}
      onChange={onChange}
      {...props}
    />,
  );

  return onChange;
}

describe('WatchCounts', () => {
  it('shows the customers of each level', () => {
    renderCounts();

    expect(card('act')).toHaveAttribute('data-count', '3');
    expect(card('look')).toHaveAttribute('data-count', '2');
    expect(card('calm')).toHaveAttribute('data-count', '1');
    expect(within(card('act')).getByRole('button')).toHaveTextContent('Customers to act on');
    expect(within(card('look')).getByRole('button')).toHaveTextContent('Customers to look at');
    expect(within(card('calm')).getByRole('button')).toHaveTextContent('Customer with nothing to report');
  });

  it('says "no known signal" for the third count while a read is missing', () => {
    renderCounts({ complete: false, counts: { act: 0, calm: 4, look: 0 } });

    expect(within(card('calm')).getByRole('button')).toHaveTextContent('Customers with no known signal');
  });

  it('narrows the table to a level when it is pressed, and takes the narrowing off when it is pressed again', async () => {
    const user = userEvent.setup();
    const onChange = renderCounts({ active: 'look' });

    await user.click(within(card('act')).getByRole('button'));
    expect(onChange).toHaveBeenLastCalledWith('act');
    expect(within(card('look')).getByRole('button')).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(card('look')).getByRole('button'));
    expect(onChange).toHaveBeenLastCalledWith(undefined);
  });

  it('leads nowhere from a level with no customer, unless the table is narrowed to it', () => {
    renderCounts({ counts: { act: 0, calm: 1, look: 0 } });
    expect(within(card('act')).getByRole('button')).toBeDisabled();
  });
});
