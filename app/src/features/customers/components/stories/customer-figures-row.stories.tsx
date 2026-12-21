import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { buildSignalRow, customerFigures } from '@/domains/instance-signals';
import {
  day,
  NOW,
  reading,
  subscription,
} from '@/test-fixtures/instance-signals-fixtures';
import { CustomerFiguresRow } from '../customer-detail/customer-figures-row';

// The row of figures under the header of a customer. The clock is the fixture's, 7
// October 2026 at noon UTC.

const meta = {
  title: 'Features/Customers/CustomerFiguresRow',
  parameters: { layout: 'padded' },
  tags: ['autodocs'],
} satisfies Meta;

export default meta;
type Story = StoryObj;

const instances = [
  { endLicenseDate: day(-6), name: 'Acme Legacy', slug: 'acme-legacy' },
  { endLicenseDate: day(120), name: 'Acme Production', slug: 'acme-production' },
  { endLicenseDate: day(20), name: 'Acme Trial', slug: 'acme-trial' },
];

const readings = {
  'acme-legacy': reading('silent'),
  'acme-production': reading('atLimit'),
  'acme-trial': reading('watch'),
} as const;

const subscriptions = {
  'acme-legacy': subscription({ pastDueSince: day(-12), rawStatus: 'PAST_DUE', status: 'PAST_DUE' }),
  'acme-trial': subscription({ rawStatus: 'TRIAL', status: 'TRIAL', trialEndsAt: day(5) }),
} as const;

const figuresOf = (reads: { billing: boolean; standing: boolean }) =>
  customerFigures(
    instances,
    (instance) =>
      buildSignalRow(instance, {
        now: NOW,
        reading: reads.standing ? readings[instance.slug as keyof typeof readings] : null,
        subscription: reads.billing
          ? (subscriptions[instance.slug as keyof typeof subscriptions] ?? null)
          : null,
      }),
    reads,
  );

export const EveryRead: Story = {
  render: () => <CustomerFiguresRow figures={figuresOf({ billing: true, standing: true })} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByTestId('customer-figure-atLimit')).toHaveTextContent('1');
    await expect(canvas.getByTestId('customer-figure-nearestTerm')).toHaveTextContent('expired 6 days ago');
    await expect(canvas.getByTestId('customer-figure-pastDue')).toHaveTextContent('1');
  },
  parameters: {
    docs: {
      description: {
        story:
          'The instances of the customer, how many are at a limit, to watch and silent, the nearest term end (the most overdue one), the trials running and the subscriptions past due.',
      },
    },
  },
};

export const WithoutTheSummaryNorBilling: Story = {
  render: () => <CustomerFiguresRow figures={figuresOf({ billing: false, standing: false })} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);

    await expect(await canvas.findByTestId('customer-figure-instances')).toHaveTextContent('3');
    await expect(canvas.queryByTestId('customer-figure-atLimit')).toBeNull();
    await expect(canvas.queryByTestId('customer-figure-trial')).toBeNull();
  },
  parameters: {
    docs: {
      description: {
        story:
          'A session that can read neither the dashboard summary nor billing: the figures the instances alone give, with no error.',
      },
    },
  },
};
