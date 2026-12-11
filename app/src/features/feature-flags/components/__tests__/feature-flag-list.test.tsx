import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FeatureFlag } from '@/api-client';
import { testI18n } from '@/__tests__/test-i18n';
import { useState } from 'react';
import type { DashboardSummaryRange } from '@/domains/instance-standing';
import type { SignalFilter } from '../../logic/flag-signals';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import type { FlagEvaluations } from '../../hooks/use-flag-evaluations';
import { FeatureFlagList } from '../feature-flag-list';

vi.mock('@tanstack/react-router', async () => {
  const { createRouterModule } = await import('@/test-fixtures/billing-test-support');
  return createRouterModule(vi.fn());
});
const state = vi.hoisted(() => ({ evaluations: { status: 'unavailable' } as FlagEvaluations, vouchers: false, allowed: true }));
vi.mock('../../hooks/use-flag-evaluations', () => ({ useFlagEvaluations: () => state.evaluations }));
vi.mock('@/domains/billing', async (original) => ({ ...await original<object>(), useVouchers: () => state.vouchers ? { status: 'ready', vouchers: [] } : { status: 'unavailable' } }));
vi.mock('@/domains/instance-standing', async (original) => ({ ...await original<object>(), useDashboardSummaryAccess: () => ({ allowed: state.allowed, isPending: false }) }));
vi.mock('../feature-flag-card', () => ({ FeatureFlagCard: ({ flag }: { flag: FeatureFlag }) => <div data-testid="test-flag-card">{flag.name}</div> }));
useBillingTexts();
useFixedDate('2026-12-11T10:00:00Z');
const flags: FeatureFlag[] = [
  { id: 'quiet', name: 'Quiet', slug: 'quiet', type: 'boolean', enabled: true, metadata: {}, description: null, event_name: '', default_variant: { type: 'basic', value: 'off' }, variants: [{ name: 'off', value: false, description: '' }], targetings: [] },
  { id: 'disabled', name: 'Disabled flag', slug: 'disabled', type: 'boolean', enabled: false, metadata: {}, description: null, event_name: '', default_variant: { type: 'basic', value: 'off' }, variants: [{ name: 'off', value: false, description: '' }], targetings: [] },
];
const onSignalChange = vi.fn();
function mount(viewMode: 'list' | 'table' | 'calendar' = 'table', signal?: SignalFilter) {
  const client = new QueryClient();
  return render(<QueryClientProvider client={client}><FeatureFlagList featureFlags={flags} viewMode={viewMode} onViewModeChange={vi.fn()} range="30d" onRangeChange={vi.fn()} onSignalChange={onSignalChange} signal={signal} /></QueryClientProvider>);
}
beforeEach(async () => { await testI18n.changeLanguage('en'); state.evaluations = { status: 'unavailable' }; state.vouchers = false; state.allowed = true; onSignalChange.mockReset(); });

describe('optional readings on the flag list', () => {
  it.each([['en', 'only 1 day,'], ['fr', 'que 1 jour,']])('uses the singular retained day in %s', async (language, text) => {
    await testI18n.changeLanguage(language);
    state.evaluations = { status: 'ready', isRefreshing: false, window: { range: '30d', days: 30, auditTrailDays: 1, auditTrailFrom: '2026-12-11T00:00:00Z', from: '', to: '', usageHistoryDays: 30, usageHistoryFrom: '' }, evaluationOf: () => undefined };
    mount();
    expect(screen.getByTestId('flag-period-30d')).toHaveTextContent(text);
  });
  it('hides the period only when the session may not read the summary', () => {
    state.allowed = false;
    mount();
    expect(screen.queryByRole('group', { name: 'Evaluation period' })).not.toBeInTheDocument();
  });
  it('shows only temporal controls on the calendar, even with list filters supplied', () => {
    mount('calendar', 'disabled');
    expect(screen.queryByRole('group', { name: 'Evaluation period' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Columns/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Filter flags by signal' })).not.toBeInTheDocument();
    expect(screen.getAllByTestId(/^rollout-count-/)).toHaveLength(3);
    expect(screen.getByRole('status')).toHaveTextContent('No dated rollout configured.');
  });
  it('a pressed zero count is enabled and releases its filter', async () => {
    mount('table', 'rollout');
    const card = screen.getByTestId('flag-signal-rollout');
    const button = within(card).getByRole('button');
    expect(card).toHaveAttribute('data-count', '0');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toBeEnabled();
    await userEvent.click(button);
    expect(onSignalChange).toHaveBeenCalledTimes(1);
    expect(onSignalChange).toHaveBeenCalledWith(undefined);
  });
  it.each(['table', 'list'] as const)('keeps %s without figures or vouchers, retaining the permitted period control', (view) => {
    mount(view);
    expect(screen.queryByTestId('flag-signal-never-evaluated')).not.toBeInTheDocument();
    expect(screen.queryByTestId('flag-signal-voucher')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Evaluation period' })).toBeVisible();
    expect(screen.queryByRole('columnheader', { name: /Evaluations/ })).not.toBeInTheDocument();
    if (view === 'list') {
      expect(screen.getAllByTestId('test-flag-card').find((card) => card.textContent === 'Disabled flag')).toBeVisible();
    } else {
      expect(screen.getByText('Disabled flag')).toBeVisible();
    }
  });
  it('keeps the period after a failure and recovers figures when thirty days is pressed', async () => {
    const recovered: FlagEvaluations = { status: 'ready', isRefreshing: false, window: { range: '30d', days: 30, auditTrailDays: 30, auditTrailFrom: '2026-11-12T00:00:00Z', from: '', to: '', usageHistoryDays: 30, usageHistoryFrom: '' }, evaluationOf: () => ({ count: 0, ratio: 0, since: '2026-11-12T00:00:00Z' }) };
    function RecoveringList() {
      const [range, setRange] = useState<DashboardSummaryRange>('90d');
      const changeRange = (next: DashboardSummaryRange) => { if (next === '30d') state.evaluations = recovered; setRange(next); };
      return <FeatureFlagList featureFlags={flags} viewMode="table" onViewModeChange={vi.fn()} range={range} onRangeChange={changeRange} onSignalChange={onSignalChange} />;
    }
    render(<QueryClientProvider client={new QueryClient()}><RecoveringList /></QueryClientProvider>);
    expect(screen.getByRole('group', { name: 'Evaluation period' })).toBeVisible();
    expect(screen.queryByRole('columnheader', { name: /Evaluations/ })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: '30 days' }));
    expect(screen.getByRole('columnheader', { name: /Evaluations/ })).toBeVisible();
    expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
  });
  it('uses attention by default, every table column still sorts', () => {
    mount();
    const body = screen.getAllByRole('rowgroup')[1];
    expect(within(body).getAllByRole('row')[0]).toHaveTextContent('Disabled flag');
    screen.getAllByRole('columnheader').forEach((header) => expect(within(header).getByRole('button')).toBeInTheDocument());
  });
  it('draws ready figures, unknown counts stay blank, and vouchers are an independent read', () => {
    state.evaluations = { status: 'ready', isRefreshing: false, window: { range: '30d', days: 30, auditTrailDays: 20, auditTrailFrom: '2026-11-22T00:00:00Z', from: '', to: '', usageHistoryDays: 30, usageHistoryFrom: '' }, evaluationOf: (slug) => slug === 'quiet' ? { count: 0, ratio: 0, since: '2026-11-22T00:00:00Z' } : undefined };
    state.vouchers = true;
    mount();
    expect(screen.getByTestId('flag-signal-never-evaluated')).toHaveAttribute('data-count', '1');
    expect(screen.getAllByTestId('flag-evaluations')).toHaveLength(1);
    expect(screen.getByTestId('flag-signal-voucher')).toHaveAttribute('data-count', '0');
    expect(screen.getByTestId('flag-period-30d')).toHaveTextContent('only 20 days');
  });
  it('a positive count sends its URL filter and an unpressed zero is disabled', async () => {
    mount();
    const user = userEvent.setup();
    await user.click(within(screen.getByTestId('flag-signal-disabled')).getByRole('button'));
    expect(onSignalChange).toHaveBeenCalledWith('disabled');
    expect(within(screen.getByTestId('flag-signal-rollout')).getByRole('button')).toBeDisabled();
  });
});
