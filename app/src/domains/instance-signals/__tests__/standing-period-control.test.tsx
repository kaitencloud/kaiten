import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { TooltipProvider } from '@/components/ui/tooltip';
import { dashboardSummaryQueryOptions } from '@/domains/instance-standing';
import { WINDOW } from '@/test-fixtures/instance-signals-fixtures';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { buildDashboardSummary } from '../../../../e2e/app/_support/model/dashboard-summary';
import { StandingPeriodControl } from '../components/standing-period-control';

useBillingTexts();

const NOW = new Date('2026-10-07T12:00:00.000Z');

const renderControl = ({
  client = new QueryClient(),
  value = '30d',
  window = WINDOW,
  isPending = false,
}: {
  client?: QueryClient;
  isPending?: boolean;
  value?: '7d' | '30d' | '90d';
  window?: typeof WINDOW | null;
} = {}) => {
  const onChange = vi.fn();
  const tree = (props: { isPending?: boolean; value: '7d' | '30d' | '90d' }) => (
    <QueryClientProvider client={client}>
      <TooltipProvider delay={0}>
        <StandingPeriodControl
          isPending={props.isPending}
          onChange={onChange}
          value={props.value}
          window={window}
        />
      </TooltipProvider>
    </QueryClientProvider>
  );
  const view = render(tree({ isPending, value }));

  return {
    onChange,
    ...view,
    update: (props: { isPending?: boolean; value: '7d' | '30d' | '90d' }) =>
      view.rerender(tree(props)),
  };
};

const group = () =>
  screen.getByRole('group', { name: 'Period read for the standing' });
const segment = (name: string) => screen.getByRole('button', { name });

const FULL = 'Reports and reads from Sep 8, 2026';
const USAGE_SHORT =
  'Reads and refusals from Sep 8, 2026; reports from Sep 28, 2026 only, as the usage history is not kept further back.';
const AUDIT_SHORT =
  'Reports from Sep 8, 2026; reads and refusals from Sep 26, 2026 only, as the audit trail is not kept further back.';
const BOTH =
  'Reports from Sep 28, 2026 only, as the usage history is not kept further back; reads and refusals from Sep 26, 2026 only, as the audit trail is not kept further back.';
const VARIANTS = [
  ['nothing shortens the records', WINDOW, FULL],
  [
    'the usage history is cut',
    {
      ...WINDOW,
      usageHistoryDays: 10,
      usageHistoryFrom: '2026-09-28T00:00:00.000Z',
    },
    USAGE_SHORT,
  ],
  [
    'the audit trail is cut',
    {
      ...WINDOW,
      auditTrailDays: 12,
      auditTrailFrom: '2026-09-26T00:00:00.000Z',
    },
    AUDIT_SHORT,
  ],
  [
    'both are cut',
    {
      ...WINDOW,
      auditTrailDays: 12,
      auditTrailFrom: '2026-09-26T00:00:00.000Z',
      usageHistoryDays: 10,
      usageHistoryFrom: '2026-09-28T00:00:00.000Z',
    },
    BOTH,
  ],
] as const;

describe('StandingPeriodControl', () => {
  it('is the console toggle group: one bordered group of three buttons, the period of the address pressed', () => {
    renderControl();

    expect(group()).toHaveAttribute('data-slot', 'toggle-group');
    expect(group()).toHaveAttribute('data-variant', 'outline');
    expect(within(group()).getAllByRole('button')).toHaveLength(3);
    expect(segment('30 days')).toHaveAttribute('aria-pressed', 'true');
    expect(segment('7 days')).toHaveAttribute('aria-pressed', 'false');
    expect(segment('90 days')).toHaveAttribute('aria-pressed', 'false');
  });

  it('asks for the period pressed, and stays on the period when it is pressed again', async () => {
    const user = userEvent.setup();
    const { onChange } = renderControl();

    await user.click(segment('7 days'));
    expect(onChange).toHaveBeenCalledExactlyOnceWith('7d');
    await user.click(segment('30 days'));
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('is operated from the keyboard', async () => {
    const user = userEvent.setup();
    const { onChange } = renderControl();

    await user.tab();
    expect(segment('7 days')).toHaveFocus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith('7d');
  });

  it('draws no visible sentence: the window is in the tooltips and the descriptions only', () => {
    renderControl();

    expect(screen.queryByRole('tooltip')).toBeNull();
    // The selected period's description is the window; the others' are theirs.
    for (const id of ['standing-window', 'standing-window-7d', 'standing-window-90d']) {
      expect(screen.getByTestId(id)).toHaveClass('sr-only');
    }
  });

  describe('the selected period', () => {
    it.each(VARIANTS)(
      'is described with the window really read, tooltip closed, when %s',
      (_name, window, text) => {
        renderControl({ window });

        expect(segment('30 days')).toHaveAccessibleDescription(text);
        expect(screen.queryByRole('tooltip')).toBeNull();
      },
    );

    it.each(VARIANTS)(
      'says the window in its tooltip on hover, when %s',
      async (_name, window, text) => {
        renderControl({ window });

        await userEvent.setup().hover(segment('30 days'));

        expect(await screen.findByRole('tooltip')).toHaveTextContent(text);
      },
    );

    it.each(VARIANTS)(
      'says the window in its tooltip on keyboard focus, when %s',
      async (_name, window, text) => {
        const user = userEvent.setup();
        renderControl({ window });

        // One tab stop, as in every toggle group: the first period, and the arrows move
        // between the periods.
        await user.tab();
        await user.keyboard('{ArrowRight}');
        expect(segment('30 days')).toHaveFocus();

        expect(await screen.findByRole('tooltip')).toHaveTextContent(text);
      },
    );

    it('keeps its description while its tooltip is open, and closes it on Escape', async () => {
      const user = userEvent.setup();
      renderControl();
      await user.tab();
      await user.keyboard('{ArrowRight}');
      await screen.findByRole('tooltip');

      expect(segment('30 days')).toHaveAccessibleDescription(FULL);
      await user.keyboard('{Escape}');
      await waitFor(() => expect(screen.queryByRole('tooltip')).toBeNull());
    });
  });

  describe('a period that is not selected', () => {
    it('says the days it reads, with no date and no retention, when its summary is not loaded', async () => {
      renderControl();

      expect(segment('7 days')).toHaveAccessibleDescription(
        'Reports and reads over the last 7 days',
      );
      expect(segment('90 days')).toHaveAccessibleDescription(
        'Reports and reads over the last 90 days',
      );
      await userEvent.setup().hover(segment('90 days'));
      const tip = await screen.findByRole('tooltip');
      expect(tip).toHaveTextContent('Reports and reads over the last 90 days');
      expect(tip).not.toHaveTextContent(/2026|only|kept/);
    });

    it('says its real window, as the selected one does, when its summary is already in the cache', async () => {
      const client = new QueryClient();
      client.setQueryData(
        dashboardSummaryQueryOptions('90d').queryKey,
        buildDashboardSummary({ now: NOW, range: '90d' }),
      );
      renderControl({ client });

      expect(segment('90 days')).toHaveAccessibleDescription(
        'Reports and reads from Jul 10, 2026',
      );
      await userEvent.setup().hover(segment('90 days'));
      expect(await screen.findByRole('tooltip')).toHaveTextContent(
        'Reports and reads from Jul 10, 2026',
      );
      // The other one, not cached, still says only what it reads.
      expect(segment('7 days')).toHaveAccessibleDescription(
        'Reports and reads over the last 7 days',
      );
    });

    it('never asks for a period to say it', () => {
      const client = new QueryClient();
      const fetch = vi.spyOn(client, 'fetchQuery');
      renderControl({ client });

      expect(fetch).not.toHaveBeenCalled();
      expect(client.isFetching()).toBe(0);
    });

    it('says the cached window of a period once it is read, while it is not selected', async () => {
      const client = new QueryClient();
      renderControl({ client });
      expect(segment('7 days')).toHaveAccessibleDescription(
        'Reports and reads over the last 7 days',
      );

      client.setQueryData(
        dashboardSummaryQueryOptions('7d').queryKey,
        buildDashboardSummary({ now: NOW, range: '7d' }),
      );

      await waitFor(() =>
        expect(segment('7 days')).toHaveAccessibleDescription(
          'Reports and reads from Oct 1, 2026',
        ),
      );
    });
  });

  it('is drawn from the period of the address alone: with no window known there are the buttons and the days each reads', () => {
    renderControl({ value: '90d', window: null });

    expect(segment('90 days')).toHaveAttribute('aria-pressed', 'true');
    expect(segment('90 days')).toHaveAccessibleDescription(
      'Reports and reads over the last 90 days',
    );
  });

  it('marks itself busy while a period is read, and keeps its buttons, enabled and focusable', () => {
    const { update } = renderControl();
    segment('90 days').focus();
    const button = segment('90 days');

    update({ isPending: true, value: '90d' });

    expect(segment('90 days')).toBe(button);
    expect(button).toHaveFocus();
    expect(button).toBeEnabled();
    expect(group()).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByTestId('standing-period-pending')).toBeInTheDocument();
  });
});
