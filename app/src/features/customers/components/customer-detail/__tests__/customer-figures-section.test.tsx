import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import {
  day,
  signalsOf,
} from '@/test-fixtures/instance-signals-fixtures';
import { CustomerFiguresSection } from '../customer-figures-section';

useBillingTexts();
useFixedDate(new Date('2026-10-07T12:00:00.000Z'));

const read = vi.hoisted(() => ({
  state: { data: undefined as unknown, isPending: true },
}));

vi.mock('@/domains/customer-management', () => ({
  useInstancesWithRelations: () => read.state,
}));
vi.mock('@/domains/billing', () => ({
  useInstancesBilling: () => ({
    available: false,
    isPending: false,
    summaryOf: () => null,
  }),
}));
vi.mock('@/domains/instance-signals', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/domains/instance-signals')>()),
  useInstanceSignals: () => signalsOf([], { billing: false, standing: false }),
}));

const INSTANCES = {
  instances: {
    items: [
      { customer: { slug: 'acme' }, endLicenseDate: day(40), name: 'Acme Prod', slug: 'acme-prod' },
      { customer: { slug: 'other' }, endLicenseDate: day(10), name: 'Other Prod', slug: 'other-prod' },
    ],
  },
};

beforeEach(() => {
  read.state = { data: undefined, isPending: true };
});

describe('CustomerFiguresSection', () => {
  it('draws placeholders, and no figure, while the instances are being read', () => {
    render(<CustomerFiguresSection customerSlug="acme" />);

    expect(screen.getAllByTestId('customer-figure-pending')).toHaveLength(2);
    expect(screen.queryByTestId('customer-figure-instances')).toBeNull();
    expect(screen.queryByText('No date')).toBeNull();
    expect(screen.queryByText('0')).toBeNull();
  });

  it('draws nothing where the read failed, rather than "0 instances" and "No date"', () => {
    read.state = { data: undefined, isPending: false };

    const { container } = render(<CustomerFiguresSection customerSlug="acme" />);

    expect(container).toBeEmptyDOMElement();
  });

  it('draws the figures of the customer once the instances are read, over its own instances', () => {
    read.state = { data: INSTANCES, isPending: false };

    render(<CustomerFiguresSection customerSlug="acme" />);

    expect(screen.queryByTestId('customer-figure-pending')).toBeNull();
    expect(screen.getByTestId('customer-figure-instances')).toHaveTextContent('1');
    expect(screen.getByTestId('customer-figure-nearestTerm')).toHaveTextContent('Acme Prod');
  });

  it('says "0 instances" for a customer that has none, once the read is in', () => {
    read.state = { data: INSTANCES, isPending: false };

    render(<CustomerFiguresSection customerSlug="nobody" />);

    expect(screen.getByTestId('customer-figure-instances')).toHaveTextContent('0');
  });
});
