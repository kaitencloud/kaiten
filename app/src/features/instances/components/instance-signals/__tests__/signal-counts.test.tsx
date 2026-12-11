import { render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { SIGNAL_KEYS, type SignalKey } from '@/domains/instance-signals';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { SignalCounts } from '../signal-counts';
import {
  day,
  reading,
  type Seed,
  signalsOf,
  subscription,
} from '@/test-fixtures/instance-signals-fixtures';

useBillingTexts();

const SEEDS: Seed[] = [
  { endLicenseDate: day(-3), reading: reading('silent'), slug: 'a' },
  {
    endLicenseDate: day(-1),
    reading: reading('atLimit'),
    slug: 'b',
    subscription: subscription({
      pastDueSince: day(-9),
      rawStatus: 'PAST_DUE',
      status: 'PAST_DUE',
    }),
  },
  { endLicenseDate: day(12), reading: reading('watch'), slug: 'c' },
  {
    endLicenseDate: day(90),
    reading: reading('healthy'),
    slug: 'd',
    subscription: subscription({
      rawStatus: 'TRIAL',
      status: 'TRIAL',
      trialEndsAt: day(4),
    }),
  },
];

function renderCounts(
  props: Partial<Parameters<typeof SignalCounts>[0]> = {},
  reads = { billing: true, standing: true },
) {
  const onChange = vi.fn();
  const signals = signalsOf(SEEDS, reads);
  render(
    <SignalCounts
      active={undefined}
      instances={SEEDS}
      onChange={onChange}
      signals={signals}
      {...props}
    />,
  );

  return { onChange, signals };
}

const card = (key: string) => screen.getByTestId(`instance-signal-${key}`);

describe('SignalCounts', () => {
  it('draws one card per count, over every instance, in the order of the signals', () => {
    renderCounts();

    const keys = screen
      .getAllByTestId(/^instance-signal-/)
      .map((element) => element.getAttribute('data-signal'));
    expect(keys).toEqual([...SIGNAL_KEYS]);
    expect(card('expired')).toHaveAttribute('data-count', '2');
    expect(card('soon')).toHaveAttribute('data-count', '1');
    expect(card('trial')).toHaveAttribute('data-count', '1');
    expect(card('pastDue')).toHaveAttribute('data-count', '1');
    expect(card('atLimit')).toHaveAttribute('data-count', '1');
    expect(card('watch')).toHaveAttribute('data-count', '1');
    expect(card('silent')).toHaveAttribute('data-count', '1');
  });

  it('says what each counts, in the plural or the singular', () => {
    renderCounts();

    expect(within(card('expired')).getByRole('button')).toHaveTextContent(
      'Terms expired',
    );
    expect(within(card('trial')).getByRole('button')).toHaveTextContent(
      'Trial running',
    );
    expect(within(card('soon')).getByText('Within 30 days')).toBeVisible();
  });

  it.each(SIGNAL_KEYS)(
    'counts %s as the instances the signal is raised for, written out',
    (key) => {
      renderCounts();

      // Each figure is the one a reader of the seeds works out by hand: the rows the
      // table renders for it are checked against it in the table's own tests.
      const expected = {
        atLimit: 1,
        expired: 2,
        pastDue: 1,
        silent: 1,
        soon: 1,
        trial: 1,
        watch: 1,
      } as const;
      expect(Number(card(key).dataset.count)).toBe(expected[key]);
    },
  );

  it('narrows the list to a count when it is pressed, and takes the narrowing off when it is pressed again', async () => {
    const user = userEvent.setup();
    const seen: Array<string | undefined> = [];
    function Narrowed() {
      const [active, setActive] = useState<SignalKey | undefined>();

      return (
        <SignalCounts
          active={active}
          instances={SEEDS}
          onChange={(next) => {
            seen.push(next);
            setActive(next);
          }}
          signals={signalsOf(SEEDS)}
        />
      );
    }
    render(<Narrowed />);
    const expired = () => within(card('expired')).getByRole('button');

    await user.click(expired());
    expect(seen).toEqual(['expired']);
    expect(expired()).toHaveAttribute('aria-pressed', 'true');

    await user.click(expired());
    expect(seen).toEqual(['expired', undefined]);
    expect(expired()).toHaveAttribute('aria-pressed', 'false');
  });

  it('puts the figure in the name of each card, and says the counts cover every instance whatever the other filters say', () => {
    renderCounts();

    expect(
      within(card('expired')).getByRole('button', { name: '2 Terms expired' }),
    ).toBeVisible();
    const section = screen.getByRole('region', { name: 'Instances to follow' });
    expect(section).toHaveAccessibleDescription(
      /every instance of the organization, whatever the other filters/,
    );
  });

  it('shows the count the list is narrowed to as pressed', async () => {
    const user = userEvent.setup();
    const { onChange } = renderCounts({ active: 'soon' });

    const pressed = within(card('soon')).getByRole('button');
    expect(pressed).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(card('expired')).getByRole('button'),
    ).toHaveAttribute('aria-pressed', 'false');
    await user.click(pressed);
    expect(onChange).toHaveBeenCalledWith(undefined);
  });

  it('leads nowhere from a count of zero, unless it is the one the list is narrowed to', () => {
    const none = signalsOf([{ endLicenseDate: day(90), slug: 'z' }]);
    const { unmount } = render(
      <SignalCounts
        active={undefined}
        instances={[{ endLicenseDate: day(90), slug: 'z' }]}
        onChange={() => {}}
        signals={none}
      />,
    );

    expect(within(card('expired')).getByRole('button')).toBeDisabled();
    unmount();
    render(
      <SignalCounts
        active="expired"
        instances={[{ endLicenseDate: day(90), slug: 'z' }]}
        onChange={() => {}}
        signals={none}
      />,
    );
    expect(within(card('expired')).getByRole('button')).toBeEnabled();
  });

  it('has a count of zero that leads nowhere, with its figure in its name', () => {
    const none = [{ endLicenseDate: day(90), slug: 'z' }];
    render(
      <SignalCounts
        active={undefined}
        instances={none}
        onChange={() => {}}
        signals={signalsOf(none)}
      />,
    );

    expect(card('expired')).toHaveAttribute('data-count', '0');
    expect(
      within(card('expired')).getByRole('button', { name: '0 Terms expired' }),
    ).toBeDisabled();
  });

  it('does not draw the counts of billing without billing, nor those of the standing without the summary', () => {
    renderCounts({}, { billing: false, standing: true });
    expect(screen.queryByTestId('instance-signal-trial')).toBeNull();
    expect(screen.queryByTestId('instance-signal-pastDue')).toBeNull();
    expect(card('atLimit')).toBeVisible();
  });

  it('keeps the counts of the terms alone when neither read is there', () => {
    renderCounts({}, { billing: false, standing: false });

    expect(screen.getAllByTestId(/^instance-signal-/)).toHaveLength(2);
    expect(card('expired')).toHaveAttribute('data-count', '2');
    expect(card('soon')).toHaveAttribute('data-count', '1');
  });
});
