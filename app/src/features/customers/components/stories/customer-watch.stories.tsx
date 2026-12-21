import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import {
  watchOf,
  watchSignals,
} from '@/test-fixtures/customer-watch-fixtures';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import { toEntries } from '../customer-watch/watch-entries';
import { WatchCounts } from '../customer-watch/watch-counts';
import { WatchTable } from '../customer-watch/watch-table';

// The customers to watch, on five customers over seven instances. The clock of the
// stories is the fixture's, 7 October 2026 at noon UTC.

const meta = {
  title: 'Features/Customers/CustomersToWatch',
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

function Page({
  level,
  pending,
  reads = { billing: true, standing: true },
}: {
  level?: 'act' | 'look' | 'calm';
  pending?: { billing?: boolean; standing?: boolean };
  reads?: { billing: boolean; standing: boolean };
}) {
  const signals = watchSignals(reads, pending);
  const watch = watchOf(signals);
  const rows = level ? watch.rows.filter((row) => row.level === level) : watch.rows;

  return (
    <StorybookRouter>
      <div className="flex min-h-screen flex-col gap-4 p-6">
        <WatchCounts
          active={level}
          complete={watch.complete}
          counts={watch.counts}
          onChange={fn()}
        />
        <WatchTable
          complete={watch.complete}
          entries={toEntries(rows, signals.rowOf)}
          signals={signals}
        />
      </div>
    </StorybookRouter>
  );
}

const customerNames = (canvas: ReturnType<typeof within>) =>
  canvas
    .getAllByRole('row')
    .slice(1)
    .filter((row: HTMLElement) => row.querySelector('[data-level]'))
    .map((row: HTMLElement) => within(row).getAllByRole('link')[0]?.textContent);

export const MostUrgentFirst: Story = {
  render: () => <Page />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByRole('link', { name: 'Delta' })).toBeVisible();
    await expect(customerNames(canvas)).toEqual(['Delta', 'Hotel', 'Golf', 'Echo', 'Foxtrot']);
    await expect(canvas.getByTestId('customer-level-act')).toHaveAttribute('data-count', '2');
    await expect(canvas.getByTestId('customer-level-look')).toHaveAttribute('data-count', '1');
  },
  parameters: {
    docs: {
      description: {
        story:
          'One row per customer, the most urgent first. Delta gathers signals over three instances; Echo is in maintenance and nothing else, which is shown and never counted; Foxtrot has nothing to report.',
      },
    },
  },
};

export const OneCustomerOpen: Story = {
  render: () => <Page />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await userEvent.click(await canvas.findByRole('button', { name: 'Instances of Delta' }));

    await expect(canvas.getByRole('link', { name: 'Delta Mexico' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Delta Legacy' })).toBeVisible();
  },
  parameters: {
    docs: {
      description: {
        story:
          'A customer opens to list its instances, each with the signals it raises itself and a link to it; the name of the customer links to its page.',
      },
    },
  },
};

export const OnlyThoseToActOn: Story = {
  render: () => <Page level="act" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByRole('link', { name: 'Delta' })).toBeVisible();
    await expect(customerNames(canvas)).toEqual(['Delta', 'Hotel']);
    // The counts read every customer, whatever the table shows.
    await expect(canvas.getByTestId('customer-level-look')).toHaveAttribute('data-count', '1');
  },
};

export const WithoutTheSummary: Story = {
  render: () => <Page reads={{ billing: true, standing: false }} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByRole('link', { name: 'Delta' })).toBeVisible();
    await expect(canvas.queryByRole('columnheader', { name: /Worst standing/ })).toBeNull();
    await expect(canvas.queryByText('At limit')).toBeNull();
    await expect(canvas.getByText('Customers with no known signal')).toBeVisible();
  },
  parameters: {
    docs: {
      description: {
        story:
          'The session may not read the dashboard summary: the consumption signals, the worst standing and the last activity are absent, with no error, and a customer with no signal is "no known signal", never "nothing to report".',
      },
    },
  },
};

export const WithoutBilling: Story = {
  render: () => <Page reads={{ billing: false, standing: true }} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByRole('link', { name: 'Delta' })).toBeVisible();
    await expect(canvas.queryByText('Past due')).toBeNull();
    await expect(canvas.getByText('Customers with no known signal')).toBeVisible();
  },
  parameters: {
    docs: {
      description: {
        story: 'Without billing, past due and the trials are absent, and the third count says so.',
      },
    },
  },
};
