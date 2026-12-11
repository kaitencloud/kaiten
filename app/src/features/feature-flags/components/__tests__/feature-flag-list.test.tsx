import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { FeatureFlag } from '@/api-client';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import type { FlagEvaluations } from '../../hooks/use-flag-evaluations';
import { FeatureFlagList } from '../feature-flag-list';

vi.mock('@tanstack/react-router', async () => {
  const { createRouterModule } = await import('@/test-fixtures/billing-test-support');
  return createRouterModule(vi.fn());
});
const state = vi.hoisted(() => ({ evaluations: { status: 'unavailable' } as FlagEvaluations, vouchers: false }));
vi.mock('../../hooks/use-flag-evaluations', () => ({ useFlagEvaluations: () => state.evaluations }));
vi.mock('@/domains/billing', async (original) => ({ ...await original<object>(), useVouchers: () => state.vouchers ? { status: 'ready', vouchers: [] } : { status: 'unavailable' } }));
vi.mock('@/domains/instance-standing', async (original) => ({ ...await original<object>(), useDashboardSummaryAccess: () => ({ allowed: true, isPending: false }) }));
vi.mock('../feature-flag-card', () => ({ FeatureFlagCard: ({ flag }: { flag: FeatureFlag }) => <div data-testid="test-flag-card">{flag.name}</div> }));
useBillingTexts();
useFixedDate('2026-12-11T10:00:00Z');
const flags: FeatureFlag[] = [
  { id: 'quiet', name: 'Quiet', slug: 'quiet', type: 'boolean', enabled: true, metadata: {}, description: null, event_name: '', default_variant: { type: 'basic', value: 'off' }, variants: [{ name: 'off', value: false, description: '' }], targetings: [] },
  { id: 'disabled', name: 'Disabled flag', slug: 'disabled', type: 'boolean', enabled: false, metadata: {}, description: null, event_name: '', default_variant: { type: 'basic', value: 'off' }, variants: [{ name: 'off', value: false, description: '' }], targetings: [] },
];
const onSignalChange = vi.fn();
function mount(viewMode: 'list' | 'table' = 'table') {
  const client = new QueryClient();
  return render(<QueryClientProvider client={client}><FeatureFlagList featureFlags={flags} viewMode={viewMode} onViewModeChange={vi.fn()} range="30d" onRangeChange={vi.fn()} onSignalChange={onSignalChange} /></QueryClientProvider>);
}
beforeEach(() => { state.evaluations = { status: 'unavailable' }; state.vouchers = false; onSignalChange.mockReset(); });

describe('optional readings on the flag list', () => {
  it.each(['table', 'list'] as const)('keeps %s without summary or vouchers, hiding their controls', (view) => {
    mount(view);
    expect(screen.queryByTestId('flag-signal-never-evaluated')).not.toBeInTheDocument();
    expect(screen.queryByTestId('flag-signal-voucher')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Evaluation period' })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: /Evaluations/ })).not.toBeInTheDocument();
    if (view === 'list') {
      expect(screen.getAllByTestId('test-flag-card').find((card) => card.textContent === 'Disabled flag')).toBeVisible();
    } else {
      expect(screen.getByText('Disabled flag')).toBeVisible();
    }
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
  it('a pressed zero remains actionable, and a count sends the same URL filter', async () => {
    mount();
    const user = userEvent.setup();
    await user.click(within(screen.getByTestId('flag-signal-disabled')).getByRole('button'));
    expect(onSignalChange).toHaveBeenCalledWith('disabled');
    expect(within(screen.getByTestId('flag-signal-rollout')).getByRole('button')).toBeDisabled();
  });
});
