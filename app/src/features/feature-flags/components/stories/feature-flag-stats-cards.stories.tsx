import type { Meta, StoryObj } from '@storybook/react-vite';
import type { FC } from 'react';
import { I18nextProvider } from 'react-i18next';
import type { FeatureFlag } from '@/api-client';
import i18n from '@/lib/i18n/config';
import { FeatureFlagStatsCards } from '../feature-flag-stats-cards';
import { readFlag, SIGNAL_FILTERS } from '../../logic/flag-signals';

const NOW = new Date('2026-12-11T10:00:00Z');
const rowsOf = (flags: FeatureFlag[]) => flags.map((flag) => readFlag({ flag, now: NOW, vouchers: [] }));

// --- Mock Data ---

const makeFlag = (overrides: Partial<FeatureFlag> = {}): FeatureFlag => ({
  id: 'flag-1',
  name: 'test-flag',
  description: null,
  enabled: true,
  type: 'boolean',
  slug: 'test-flag',
  event_name: '',
  metadata: {},
  variants: null,
  targetings: null,
  default_variant: { type: 'basic', value: 'false' },
  ...overrides,
});

const mockFlags: FeatureFlag[] = [
  makeFlag({
    id: 'flag-1',
    name: 'new-checkout-flow',
    enabled: true,
    targetings: [
      {
        type: 'basic',
        name: 'beta-users',
        rule: 'user.beta == true',
        variant: 'true',
      },
    ],
  }),
  makeFlag({
    id: 'flag-2',
    name: 'ai-recommendations',
    enabled: false,
  }),
  makeFlag({
    id: 'flag-3',
    name: 'dark-mode',
    enabled: true,
    targetings: [
      {
        type: 'basic',
        name: 'all-users',
        rule: 'user.active == true',
        variant: 'true',
      },
    ],
  }),
  makeFlag({
    id: 'flag-4',
    name: 'experimental-search',
    enabled: true,
  }),
  makeFlag({
    id: 'flag-5',
    name: 'legacy-api',
    enabled: false,
  }),
];

// --- Meta ---

const meta = {
  title: 'Features/FeatureFlags/StatsCards',
  component: FeatureFlagStatsCards,
  decorators: [
    (Story: FC) => (
      <I18nextProvider i18n={i18n}>
        <div style={{ padding: 24, maxWidth: 1200 }}>
          <Story />
        </div>
      </I18nextProvider>
    ),
  ],
  parameters: {
    layout: 'fullscreen',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof FeatureFlagStatsCards>;

export default meta;
type Story = StoryObj<typeof FeatureFlagStatsCards>;

// --- Stories ---

export const Default: Story = {
  args: {
    rows: rowsOf(mockFlags),
    keys: SIGNAL_FILTERS,
    onChange: () => {},
  },
  parameters: {
    docs: {
      description: {
        story:
          'Signal counts over the complete flag catalogue, each narrowing to what it counts.',
      },
    },
  },
};

export const Empty: Story = {
  args: {
    rows: [],
    keys: SIGNAL_FILTERS,
    onChange: () => {},
  },
  parameters: {
    docs: {
      description: {
        story: 'All-zero signal counts are disabled when the catalogue is empty.',
      },
    },
  },
};

export const AllEnabled: Story = {
  args: {
    rows: rowsOf(mockFlags.map((f) => ({ ...f, enabled: true }))),
    keys: SIGNAL_FILTERS,
    onChange: () => {},
  },
  parameters: {
    docs: {
      description: {
        story: 'Signal counts when no flag is disabled.',
      },
    },
  },
};
