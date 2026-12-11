import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import type { InstanceStatus } from '@/domains/customer-management';
import {
  type InstanceSignals,
  SIGNAL_KEYS,
  type SignalInstance,
} from '@/domains/instance-signals';
import { SignalCounts } from '../instance-signals/signal-counts';
import {
  columnChoiceId,
  writeColumnChoice,
} from '@/lib/column-choice-store';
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

// Trial end and Last activity are hidden until the person shows them.
const showHiddenColumns = () =>
  writeColumnChoice(columnChoiceId('', 'instances'), {
    hidden: [],
    shown: ['trialEnd', 'lastActivity'],
  });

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

  it('hides the trial end and the last activity until the person shows them, and lists them in the column chooser', async () => {
    renderTable(signalsOf(SEEDS));

    await screen.findByText('Late');
    expect(headers()).toContain('Term end');
    expect(headers()).toContain('Next due date');
    expect(headers()).toContain('Standing');
    expect(headers()).not.toContain('Trial end');
    expect(headers()).not.toContain('Last activity');

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: /TableColumns\.button/ }));
    const menu = within(await screen.findByRole('menu'));
    expect(menu.getByRole('menuitemcheckbox', { name: 'Trial end' })).toHaveAttribute('aria-checked', 'false');
    expect(menu.getByRole('menuitemcheckbox', { name: 'Last activity' })).toHaveAttribute('aria-checked', 'false');
    expect(menu.getByRole('menuitemcheckbox', { name: 'Standing' })).toHaveAttribute('aria-checked', 'true');
  });

  it('has the end of the term, the dates of the subscription and the standing when every read is there', async () => {
    showHiddenColumns();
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
    showHiddenColumns();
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

  it.each(SIGNAL_KEYS)(
    'narrows to as many rows as the %s count says, and to those rows',
    async (key) => {
      // What the count card reads, over the same instances...
      const signals = signalsOf(SEEDS);
      const counts = render(
        <SignalCounts
          active={undefined}
          instances={ROWS as unknown as SignalInstance[]}
          onChange={() => {}}
          signals={signals}
        />,
      );
      const count = Number(
        screen.getByTestId(`instance-signal-${key}`).getAttribute('data-count'),
      );
      counts.unmount();

      // ...and what the table renders when it is narrowed to it.
      renderTable(signals, { activeSignal: key });
      await screen.findAllByRole('columnheader');
      const rendered = () =>
        names().filter((name) => ROWS.some((candidate) => candidate.name === name));

      await waitFor(() => expect(rendered()).toHaveLength(count));
      expect(rendered()).toHaveLength(count);
    },
  );

  it('narrows nothing for a count whose read is missing', async () => {
    renderTable(signalsOf(SEEDS, { billing: true, standing: false }), {
      activeSignal: 'atLimit',
    });

    await waitFor(() => expect(names()).toHaveLength(4));
  });
});
