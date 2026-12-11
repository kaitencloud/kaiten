import { render, renderHook, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import { createRouterModule } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import type { FeatureFlag } from '@/api-client';
import type { RolloutState } from '../../../rollout/logic/flag-serving';
import { CalendarCounts } from '../calendar-counts';
import { formatRolloutPercentage, rolloutDetails } from '../calendar-text';
import { rolloutCalendar } from '../calendar-model';
import { RolloutCalendarView } from '../rollout-calendar-view';
import { useRolloutCalendar } from '../use-rollout-calendar';
import { flag, FLAGS, NOW, ramp } from './calendar-fixtures';

vi.mock('@tanstack/react-router', () => createRouterModule(vi.fn()));
useFixedDate(NOW);
beforeAll(async () => {
  testI18n.addResourceBundle('en', 'translation', en, true, true);
  testI18n.addResourceBundle('fr', 'translation', fr, true, true);
  await testI18n.changeLanguage('en');
});

function Calendar({ flags = FLAGS, visibleFlags = flags, initialState }: { flags?: FeatureFlag[]; visibleFlags?: FeatureFlag[]; initialState?: RolloutState }) {
  const calendar = useRolloutCalendar(flags, NOW);
  const [state, setState] = useState(initialState);
  return <><CalendarCounts counts={calendar.counts} active={state} onChange={setState} /><RolloutCalendarView calendar={calendar} visibleFlags={visibleFlags} state={state} /></>;
}
const rows = () => screen.queryAllByTestId('rollout-calendar-row');

describe('the rollout calendar view', () => {
  it('renders a mixed collection and its default, with accessible state words', () => {
    render(<Calendar />);
    expect(rows()).toHaveLength(8);
    expect(screen.getByRole('table', { name: 'Dated rollout calendar' })).toBeInTheDocument();
    expect(within(rows()[0]!).getByText('Default rollout')).toBeInTheDocument();
    expect(within(rows().find((row) => row.textContent?.includes('half'))!).getByText(/standard → premium, 50% today/, { selector: 'p' })).toBeInTheDocument();
    const scheduled = rows().find((row) => row.getAttribute('data-state') === 'scheduled')!;
    expect(scheduled).toHaveTextContent('starts in 11 days');
    expect(scheduled).not.toHaveTextContent('% today');
    expect(screen.getByRole('region', { name: 'Fixed splits, no date' })).toHaveTextContent('premium: 75%');
  });
  it('narrows with a count, keeps the full count and axis, then clears it', async () => {
    const user = userEvent.setup();
    render(<Calendar />);
    const axis = screen.getByTestId('rollout-calendar-axis');
    const from = axis.getAttribute('data-from');
    const to = axis.getAttribute('data-to');
    const count = screen.getByRole('button', { name: '1 Upcoming' });
    expect(count).toHaveAccessibleDescription(/regardless of the name search and quick filters/);
    await user.click(count);
    expect(rows()).toHaveLength(1);
    expect(within(screen.getByRole('region', { name: 'In the next 30 days' })).getByRole('link', { name: 'half' })).toBeInTheDocument();
    expect(count).toHaveAttribute('aria-pressed', 'true');
    expect(axis).toHaveAttribute('data-from', from);
    expect(axis).toHaveAttribute('data-to', to);
    await user.click(count);
    expect(rows()).toHaveLength(8);
  });
  it('renders a pressed state from the address and disables an unpressed zero', () => {
    render(<Calendar flags={[flag('one')]} initialState="scheduled" />);
    expect(screen.getByRole('status')).toHaveTextContent('No dated rollout in this state.');
    expect(screen.getByRole('button', { name: '0 Upcoming' })).not.toBeDisabled();
    expect(screen.getByRole('button', { name: '0 Complete' })).toBeDisabled();
  });
  it.each([
    { start: 11, end: 31, state: 'Scheduled', days: 'starts in 11 days' },
    { start: -10, end: 10, state: 'Running', days: 'ends in 10 days' },
    { start: -52, end: -32, state: 'Complete', days: 'complete for 32 days' },
  ])('keeps the time state and days of a disabled $state ramp in the row and details', async ({ start, end, state, days }) => {
    const user = userEvent.setup();
    render(<Calendar flags={[flag('off', [ramp(start, end)], { enabled: false })]} />);
    const standing = 'Flag disabled: the ramp does not apply · ' + days;
    expect(rows()[0]).toHaveTextContent(state);
    expect(within(rows()[0]!).getByText(standing, { selector: 'p' })).toBeInTheDocument();
    expect(rows()[0]).not.toHaveTextContent('% today');
    const bar = screen.getByTestId('rollout-calendar-bar');
    expect(bar).toHaveClass('border-dashed');
    expect(bar).toHaveAccessibleDescription(expect.stringContaining(standing));
    await user.hover(bar);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(standing);
    expect(screen.getByRole('region', { name: 'In the next 30 days' })).toHaveTextContent('No enabled ramp');
  });
  it('distinguishes no dated rollout from no search match', () => {
    const view = render(<Calendar flags={[flag('fixed', null)]} />);
    expect(screen.getByRole('status')).toHaveTextContent('No dated rollout configured.');
    view.rerender(<Calendar flags={FLAGS} visibleFlags={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('No dated rollout matches the name search and quick filters.');
    expect(screen.getByRole('button', { name: '6 Running' })).not.toBeDisabled();
  });
  it('opens the same bar details by keyboard focus and hover', async () => {
    const user = userEvent.setup();
    render(<Calendar flags={[FLAGS[4]!]} />);
    const bar = screen.getByTestId('rollout-calendar-bar');
    expect(bar).toHaveAccessibleDescription(/50% today.*50% is reached.*1 rule above.*never enters the ramp/);
    bar.focus();
    await user.tab({ shift: true });
    await user.tab();
    expect(bar).toHaveFocus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('1 rule above');
    await user.keyboard('{Escape}');
    await user.hover(bar);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('50% today');
  });
  it('describes falling, same-variant, reversed and below-full configurations', () => {
    const unusual = ramp(10, -10, 90, 60);
    unusual.end.variant = unusual.start.variant;
    const row = rolloutCalendar([flag('unusual', [unusual])], NOW).rows[0]!;
    const details = rolloutDetails(row, testI18n.t).join(' ');
    expect(details).toContain('Both steps serve the same variant');
    expect(details).toContain('Falling ramp');
    expect(details).toContain('end precedes the start');
    expect(details).toContain('immediately after its end date');
  });
  it('identifies the default rollout that the server still applies on a disabled flag', () => {
    render(<Calendar flags={[flag('off-default', null, { enabled: false, default_variant: ramp() })]} />);
    expect(rows()[0]).toHaveTextContent('Flag disabled: its default rollout still applies');
    expect(rows()[0]).toHaveTextContent('Default rollout');
  });
  it('also identifies a fixed default split that applies on a disabled flag', () => {
    render(<Calendar flags={[flag('off-default-split', null, { enabled: false, default_variant: { type: 'rollout_percentage', distribution: { standard: 1, premium: 3 } } })]} />);
    expect(screen.getByRole('region', { name: 'Fixed splits, no date' })).toHaveTextContent('Flag disabled: its default rollout still applies');
  });
  it('reads the clock once on mount, but follows a supplied now prop', () => {
    const mounted = renderHook(() => useRolloutCalendar(FLAGS));
    expect(mounted.result.current.now.getTime()).toBe(NOW.getTime());
    vi.setSystemTime(new Date(NOW.getTime() + 86_400_000));
    mounted.rerender();
    expect(mounted.result.current.now.getTime()).toBe(NOW.getTime());
    const supplied = renderHook(({ now }) => useRolloutCalendar(FLAGS, now), { initialProps: { now: NOW } });
    const next = new Date(NOW.getTime() + 86_400_000);
    supplied.rerender({ now: next });
    expect(supplied.result.current.now).toBe(next);
  });
  it('uses the active French locale for shares, dates and state words', async () => {
    await testI18n.changeLanguage('fr');
    try {
      render(<Calendar flags={[FLAGS[1]!]} />);
      expect(rows()[0]).toHaveTextContent('En cours');
      expect(rows()[0]).toHaveTextContent('54,1');
      expect(screen.getByText(/Aujourd’hui : 20 nov. 2026/)).toBeInTheDocument();
    } finally { await testI18n.changeLanguage('en'); }
  });
  it('formats a share through one helper with at most one decimal', () => {
    expect(formatRolloutPercentage(54.054)).toBe('54.1%');
    expect(formatRolloutPercentage(50)).toBe('50%');
  });
});
