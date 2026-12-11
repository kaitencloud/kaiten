import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { InstanceStatus } from '@/domains/customer-management';
import type { InstanceSignals } from '@/domains/instance-signals';
import { InstancesTable } from '../instance-table';
import {
  day,
  reading,
  type Seed,
  signalsOf,
  subscription,
} from '@/test-fixtures/instance-signals-fixtures';

// The table of the list of instances with the dates and the standing of each
// instance: which columns it has for which read, what narrows it, and what sorts it.

vi.mock('@/domains/metadata-fields', () => ({
  metadataFieldsActiveQueryOptions: () => ({
    queryFn: async () => [],
    queryKey: ['stub', 'metadata-fields', 'INSTANCE'],
  }),
}));

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
  useRouter: () => ({
    buildLocation: ({ params }: { params: { instanceSlug: string } }) => ({
      pathname: `/customers/instances/${params.instanceSlug}`,
    }),
  }),
}));

const { t } = vi.hoisted(() => ({
  t: (key: string, fallback?: unknown) =>
    typeof fallback === 'string' ? fallback : key,
}));

vi.mock('react-i18next', () => ({ useTranslation: () => ({ t }) }));

vi.mock('@/components/gradient-button', () => ({
  GradientButton: ({ label }: { label: string }) => <span>{label}</span>,
}));

vi.mock('../instance-table-actions', () => ({
  InstanceTableActions: () => <span>actions</span>,
}));

type Row = {
  customer: { name: string };
  description: string;
  endLicenseDate: string;
  id: string;
  license: { name: string };
  metadata: null;
  name: string;
  slug: string;
  status: InstanceStatus;
};

const row = (slug: string, name: string, endLicenseDate: string): Row => ({
  customer: { name: 'Acme' },
  description: '',
  endLicenseDate,
  id: slug,
  license: { name: 'Pro' },
  metadata: null,
  name,
  slug,
  status: 'HEALTHY',
});

const ROWS = [
  row('late', 'Late', day(-6)),
  row('soon', 'Soon', day(12)),
  row('later', 'Later', day(200)),
  row('trial', 'On trial', day(300)),
];

const SEEDS: Seed[] = [
  {
    ...ROWS[0],
    reading: reading('atLimit'),
    subscription: subscription({
      pastDueSince: day(-9),
      rawStatus: 'PAST_DUE',
      status: 'PAST_DUE',
    }),
  },
  { ...ROWS[1], reading: reading('watch') },
  { ...ROWS[2], reading: reading('healthy'), subscription: subscription() },
  {
    ...ROWS[3],
    reading: null,
    subscription: subscription({
      rawStatus: 'TRIAL',
      status: 'TRIAL',
      trialEndsAt: day(4),
    }),
  },
];

const BILLING = {
  available: true,
  isPending: false,
  summaryOf: () => null,
};

function renderTable(
  signals: InstanceSignals | undefined,
  options: { activeSignal?: Parameters<typeof InstancesTable>[0]['activeSignal']; billing?: boolean } = {},
) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <InstancesTable
        activeSignal={options.activeSignal}
        billing={options.billing === false ? undefined : BILLING}
        instances={ROWS as unknown as React.ComponentProps<typeof InstancesTable>['instances']}
        signals={signals}
      />
    </QueryClientProvider>,
  );
}

const headers = () =>
  screen.getAllByRole('columnheader').map((header) => header.textContent);
const names = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map((tableRow) => within(tableRow).getAllByRole('cell')[0]?.textContent);

beforeEach(() => {
  window.localStorage.clear();
});

describe('the dates and the standing of the table', () => {
  it('has the columns it had without the signals', async () => {
    renderTable(undefined);

    await screen.findByText('Late');
    expect(headers().join('|')).not.toMatch(/Term end|Trial end|Standing/);
  });

  it('has the end of the term, the dates of the subscription and the standing when every read is there', async () => {
    renderTable(signalsOf(SEEDS));

    await screen.findByText('Late');
    const order = headers().filter((header) =>
      /Term end|Billing|Trial end|Next due date|Standing|Last activity/.test(
        header ?? '',
      ),
    );
    expect(order).toEqual([
      'Term end',
      'Billing',
      'Trial end',
      'Next due date',
      'Standing',
      'Last activity',
    ]);
  });

  it('drops the dates of the subscription where the Billing column is dropped, and keeps the rest', async () => {
    renderTable(signalsOf(SEEDS, { billing: false, standing: true }), {
      billing: false,
    });

    await screen.findByText('Late');
    expect(headers()).toContain('Term end');
    expect(headers()).toContain('Standing');
    expect(headers()).not.toContain('Trial end');
    expect(headers()).not.toContain('Next due date');
  });

  it('drops the standing and the last activity where the summary cannot be read, and keeps the rest', async () => {
    renderTable(signalsOf(SEEDS, { billing: true, standing: false }));

    await screen.findByText('Late');
    expect(headers()).toContain('Trial end');
    expect(headers()).not.toContain('Standing');
    expect(headers()).not.toContain('Last activity');
  });

  it('has only the end of the term when neither read is there', async () => {
    renderTable(signalsOf(SEEDS, { billing: false, standing: false }), {
      billing: false,
    });

    await screen.findByText('Late');
    expect(headers()).toContain('Term end');
    expect(headers()).not.toContain('Trial end');
    expect(headers()).not.toContain('Standing');
  });

  it('holds the place of the cells of a read that is under way', async () => {
    renderTable(
      signalsOf(SEEDS, { billing: false, standing: false }, { standing: true }),
    );

    await screen.findByText('Late');
    expect(headers()).toContain('Standing');
    expect(screen.getAllByTestId('signal-cell-pending').length).toBeGreaterThan(0);
  });

  it('narrows the rows to a count, by the predicate that counts them', async () => {
    renderTable(signalsOf(SEEDS), { activeSignal: 'expired' });

    await screen.findByText('Late');
    await waitFor(() => expect(names()).toEqual(['Late']));
  });

  it.each([
    ['soon', ['Soon']],
    ['trial', ['On trial']],
    ['pastDue', ['Late']],
    ['atLimit', ['Late']],
    ['watch', ['Soon']],
  ] as const)('narrows to %s', async (signal, expected) => {
    renderTable(signalsOf(SEEDS), { activeSignal: signal });

    await waitFor(() => expect(names()).toEqual(expected));
  });

  it('narrows nothing for a count whose read is missing', async () => {
    renderTable(signalsOf(SEEDS, { billing: true, standing: false }), {
      activeSignal: 'atLimit',
    });

    await waitFor(() => expect(names()).toHaveLength(4));
  });
});
