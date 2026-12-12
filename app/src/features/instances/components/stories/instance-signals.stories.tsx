import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, within } from 'storybook/test';
import { metadataFieldsHandler } from '@/test-fixtures/storybook-handlers';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import {
  day,
  METER,
  reading,
  signalsOf,
  subscription,
  WINDOW,
} from '@/test-fixtures/instance-signals-fixtures';
import { storyInstanceRows } from '@/test-fixtures/storybook-fixtures';
import { StandingPeriodControl } from '@/domains/instance-signals';
import {
  columnChoiceId,
  resetColumnVisibilityForTests,
  writeColumnChoice,
} from '@/lib/column-choice-store';
import { SignalCounts } from '../instance-signals/signal-counts';
import { InstancesTable } from '../instance-table';

// The dates and the standing of the list of instances. The clock of the stories is
// the fixture's, 7 October 2026 at noon UTC, so that every distance reads the same
// on every run: each row's term and subscription are given relative to it.

const meta = {
  title: 'Features/Instances/Signals',
  parameters: {
    layout: 'fullscreen',
    msw: { handlers: [metadataFieldsHandler()] },
  },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const [first, second] = storyInstanceRows;

// One instance past its term, past due and at a limit; one on a trial, ending
// soon, to watch; one that was just created, which the summary does not list.
const rows = [
  { ...first, endLicenseDate: day(-6), name: 'Acme Production', slug: 'acme-production' },
  { ...second, endLicenseDate: day(12), name: 'Beta Trial', slug: 'beta-trial' },
  { ...first, endLicenseDate: day(300), name: 'Gamma New', slug: 'gamma-new' },
];

const seeds = [
  {
    ...rows[0],
    reading: reading('atLimit', {
      headline: METER,
      lastReadAt: day(0),
      lastReportAt: day(0),
    }),
    subscription: subscription({
      pastDueSince: day(-30),
      rawStatus: 'PAST_DUE',
      status: 'PAST_DUE',
    }),
  },
  {
    ...rows[1],
    reading: reading('watch', {
      headline: { ...METER, limitReached: false, aboveWarning: true, used: 45, ratio: 0.9 },
      lastReportAt: day(-2),
    }),
    subscription: subscription({
      rawStatus: 'TRIAL',
      status: 'TRIAL',
      trialEndsAt: day(6),
    }),
  },
  { ...rows[2], reading: null, subscription: null },
];

const billing = { available: true, isPending: false, summaryOf: () => null };

export const Columns: Story = {
  render: () => (
    <StorybookRouter>
      <div className="min-h-screen p-6">
        <InstancesTable
          billing={billing}
          instances={rows as unknown as typeof storyInstanceRows}
          signals={signalsOf(seeds)}
        />
      </div>
    </StorybookRouter>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByRole('columnheader', { name: /Term end/ })).toBeVisible();
    await expect(await canvas.findByText('expired 6 days ago')).toBeVisible();
    await expect(await canvas.findByText('in 12 days')).toBeVisible();
    await expect(await canvas.findByText('Past due since Sep 7, 2026')).toBeVisible();
  },
  parameters: {
    docs: {
      description: {
        story:
          'The end of the term, the trial end and next due date of the subscription, the standing with its meter, and the last activity. An instance the summary does not list has an empty standing.',
      },
    },
  },
};

export const WithoutTheStanding: Story = {
  // Trial end is hidden until the person shows it: this story shows it.
  beforeEach: () => {
    resetColumnVisibilityForTests();
    writeColumnChoice(columnChoiceId('', 'instances'), {
      hidden: [],
      shown: ['trialEnd'],
    });

    return () => resetColumnVisibilityForTests();
  },
  render: () => (
    <StorybookRouter>
      <div className="min-h-screen p-6">
        <InstancesTable
          billing={billing}
          instances={rows as unknown as typeof storyInstanceRows}
          signals={signalsOf(seeds, { billing: true, standing: false })}
        />
      </div>
    </StorybookRouter>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByRole('columnheader', { name: /Trial end/ })).toBeVisible();
    await expect(canvas.queryByRole('columnheader', { name: /Standing/ })).toBeNull();
  },
  parameters: {
    docs: {
      description: {
        story:
          'The session may not read the dashboard summary: the standing and the last activity are left out, with no error or note, and the rest of the list stays.',
      },
    },
  },
};

export const Counts: Story = {
  render: () => (
    <div className="p-6">
      <SignalCounts
        active="expired"
        instances={rows}
        onChange={fn()}
        signals={signalsOf(seeds)}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByTestId('instance-signal-expired')).toHaveAttribute('data-count', '1');
    await expect(canvas.getByTestId('instance-signal-trial')).toHaveAttribute('data-count', '1');
  },
  parameters: {
    docs: {
      description: {
        story:
          'The counts above the list; the one the list is narrowed to is pressed, a count of zero leads nowhere.',
      },
    },
  },
};

export const PeriodWithRetentionCut: Story = {
  render: () => (
    <div className="p-6">
      <StandingPeriodControl
        onChange={fn()}
        value="30d"
        window={{ ...WINDOW, usageHistoryDays: 10, usageHistoryFrom: '2026-09-28T00:00:00.000Z' }}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    await expect(
      await within(canvasElement).findByText(/reports from Sep 28, 2026 only/),
    ).toBeVisible();
  },
  parameters: {
    docs: {
      description: {
        story:
          'The period the standing is read over, and the window really read when the organization keeps its usage history for less than the period.',
      },
    },
  },
};
