import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { HttpResponse } from 'msw/http';
import { expect, within } from 'storybook/test';
import { handleGetBillingCapabilities, handleGetDashboardSummary, handleListVouchers } from '@/api-client/msw.gen';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { createFeatureFlagAttentionSeed, FLAG_LIST_NOW } from '@/test-fixtures/feature-flag-list-fixtures';
import { ALL_BILLING_FEATURES, billingCapabilities } from '../../../../../e2e/app/_support/model/billing-capabilities';
import type { SignalFilter } from '../../logic/flag-signals';
import type { DashboardSummaryRange } from '@/domains/instance-standing';
import { FeatureFlagsPageContent } from '../feature-flags-page-content';

const seed = createFeatureFlagAttentionSeed();
const readings = seed.listReadings!;
function handlers(summary = true, vouchers = true) {
  return [
    handleGetBillingCapabilities({ body: billingCapabilities({ enabled: vouchers, features: ALL_BILLING_FEATURES }) }),
    handleGetDashboardSummary(({ request }) => {
      const range = new URL(request.url).searchParams.get('range') as DashboardSummaryRange;
      return summary ? HttpResponse.json(readings.summaries[range ?? '30d']) : HttpResponse.json({ status: 403, code: 'Auth.MissingScope', title: 'Refused', detail: 'Refused' }, { status: 403 });
    }),
    handleListVouchers({ body: { hasMore: false, items: readings.vouchers } }),
  ];
}
function FlagListStory({ initialView }: { initialView: 'list' | 'table' }) {
  const [view, setView] = useState<'list' | 'table' | 'calendar'>(initialView);
  const [range, setRange] = useState<DashboardSummaryRange>('30d');
  const [signal, setSignal] = useState<SignalFilter>();
  return <StorybookRouter><div className="h-screen p-6"><FeatureFlagsPageContent featureFlags={seed.featureFlags!} viewMode={view} onViewModeChange={setView} range={range} onRangeChange={setRange} signal={signal} onSignalChange={setSignal} now={FLAG_LIST_NOW} /></div></StorybookRouter>;
}
const meta = {
  title: 'Features/FeatureFlags/List',
  component: FlagListStory,
  parameters: { layout: 'fullscreen', msw: { handlers: handlers() } },
  args: { initialView: 'table' },
} satisfies Meta<typeof FlagListStory>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Table: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('Historical Access')).toBeVisible();
    await expect(await canvas.findByTestId('flag-signal-never-evaluated')).toHaveAttribute('data-count', '2');
  },
};
export const List: Story = { args: { initialView: 'list' } };
export const WithoutSummary: Story = { parameters: { msw: { handlers: handlers(false, true) } } };
export const WithoutVouchers: Story = { parameters: { msw: { handlers: handlers(true, false) } } };
export const NeitherReading: Story = { parameters: { msw: { handlers: handlers(false, false) } } };
export const ListWithoutReadings: Story = { args: { initialView: 'list' }, parameters: { msw: { handlers: handlers(false, false) } } };
