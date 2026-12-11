import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { useTranslation } from 'react-i18next';
import { formatUsageOutlook } from '../../usage-outlook-text';
import { getUsageOutlook } from '../../usage-projection';
import { getUsageStatus } from '../../entitlement-usage-status';
import { UsageMeter } from '../usage-meter';
import { UsageStatusBadge } from '../usage-status-badge';

const meta = {
  title: 'Domains/EntitlementUsage/UsageMeter',
  component: UsageMeter,
  parameters: {
    layout: 'padded',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof UsageMeter>;

export default meta;
type Story = StoryObj<typeof meta>;

// The same entitlement under the contracts a grant can carry: the two
// numbers on the grant decide the wall, not a flag on the catalogue.
const contracts = [
  { label: 'Hard limit, at the wall', overage: 0, threshold: 250, value: 250 },
  {
    label: 'Soft limit, in allowance',
    overage: 20,
    threshold: 250,
    value: 274,
  },
  {
    label: 'Soft limit, past the wall',
    overage: 20,
    threshold: 250,
    value: 312,
  },
  {
    label: 'Soft limit, under the grant',
    overage: 20,
    threshold: 250,
    value: 160,
  },
  { label: 'Unlimited, no meter', overage: -1, threshold: -1, value: 1840 },
];

export const Contracts: Story = {
  args: { limitCapExceededOveragePercent: 20, threshold: 250, value: 274 },
  render: () => (
    <div className="grid max-w-xl gap-5">
      {contracts.map((contract) => {
        const status = getUsageStatus(
          contract.value,
          contract.threshold,
          contract.overage,
        );

        return (
          <div key={contract.label} className="space-y-2">
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-medium">{contract.label}</span>
              <div className="flex items-center gap-2">
                <span className="tabular-nums text-muted-foreground">
                  {contract.value.toLocaleString('en-US')} /{' '}
                  {contract.threshold < 0
                    ? 'Unlimited'
                    : contract.threshold.toLocaleString('en-US')}
                </span>
                <UsageStatusBadge status={status} />
              </div>
            </div>
            <UsageMeter
              limitCapExceededOveragePercent={contract.overage}
              threshold={contract.threshold}
              value={contract.value}
            />
          </div>
        );
      })}
    </div>
  ),
};

export const InATableCell: Story = {
  args: {
    className: 'w-16',
    limitCapExceededOveragePercent: 20,
    size: 'sm',
    threshold: 250,
    value: 274,
  },
};
const NOW = Date.parse('2026-11-11T00:00:00Z');
function WindowOutlook({ value, threshold, overage = 0, now = NOW }: { value: number; threshold: number; overage?: number; now?: number }) {
  const { t, i18n } = useTranslation();
  const outlook = getUsageOutlook({ used: value, limit: threshold, limitCapExceededOveragePercent: overage, aggregationMethod: 'SUM', windowStart: '2026-11-01T00:00:00Z', windowEnd: '2026-12-01T00:00:00Z', now });
  return <div className="max-w-xl space-y-2">
    <UsageMeter threshold={threshold} value={value} limitCapExceededOveragePercent={overage} warningThresholdPercent={80} />
    <p className="text-xs text-muted-foreground">{t('Features.EntitlementUsage.warning', { percent: 80 })}</p>
    <p className="text-sm">{formatUsageOutlook(outlook, { t, locale: i18n.resolvedLanguage ?? 'en' })}</p>
  </div>;
}

export const WarningAndDatedOutlook: Story = {
  args: { threshold: 1000, value: 600, warningThresholdPercent: 80, limitCapExceededOveragePercent: 25 },
  render: () => <WindowOutlook threshold={1000} value={600} overage={25} now={NOW} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Warning threshold 80 %')).toBeVisible();
    await expect(canvas.getByText(/At the present pace, the limit will be reached on November 17, 13 days before the reset/)).toBeVisible();
    await expect(canvasElement.querySelector<HTMLElement>('[data-segment="warning"]')?.style.left).toBe('64%');
  },
};
export const ToleranceOutlook: Story = {
  args: { threshold: 1000, value: 1050, limitCapExceededOveragePercent: 10, warningThresholdPercent: 80 },
  render: () => <WindowOutlook threshold={1000} value={1050} overage={10} now={NOW} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText(/the tolerated ceiling will be reached on November 11/)).toBeVisible();
  },
};
export const HoldsUntilReset: Story = {
  args: { threshold: 1000, value: 100, warningThresholdPercent: 80 },
  render: () => <WindowOutlook threshold={1000} value={100} now={NOW} />,
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getByText('At the present pace, the reset will arrive before the limit is reached')).toBeVisible();
  },
};
