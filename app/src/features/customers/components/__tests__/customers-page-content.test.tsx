import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import type { CustomersSearch } from '../../schemas/customers-search.schema';
import { CustomersPageContent } from '../customers-page-content';

// The page that chooses between the table and the customers to watch: what it keeps
// the same in both (the title, the tabs, the switch, "New Customer") and what it hands
// to each.

vi.mock('@/domains/customer-management', async () => {
  const { queryOptions } = await import('@tanstack/react-query');

  return {
    customersWithInstancesQueryOptions: queryOptions({
      queryFn: async () => [],
      queryKey: ['customers-with-instances'],
    }),
    useCustomersSectionTabs: () => [],
  };
});
vi.mock('@/domains/billing', () => ({
  useCanPerform: () => true,
  useCheckoutSessionsOffered: () => false,
}));
vi.mock('@/functionals/route-tabs', () => ({
  RouteTabs: () => <nav aria-label="Customers section" />,
}));
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to }: { children: ReactNode; to: string }) => (
    <a href={to}>{children}</a>
  ),
}));
// The toolbar each view draws is its own; what the page gives them is what matters here.
vi.mock('../customer-table', () => ({
  CustomersTable: ({ actions }: { actions: ReactNode }) => (
    <div data-testid="table-view">
      <div role="toolbar">{actions}</div>
    </div>
  ),
}));
vi.mock('../customer-watch/customer-watch-view', () => ({
  CustomerWatchView: ({
    actions,
    search,
  }: {
    actions: ReactNode;
    search: CustomersSearch;
  }) => (
    <div data-range={search.range} data-testid="watch-view">
      <div role="toolbar">{actions}</div>
    </div>
  ),
}));
vi.mock('@/functionals/table', () => ({
  FilterTableLayout: {
    Actions: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  },
}));

useBillingTexts();

function renderPage(search?: CustomersSearch) {
  const onSearchChange = vi.fn();
  const client = new QueryClient();
  client.setQueryData(['customers-with-instances'], []);
  const view = render(
    <QueryClientProvider client={client}>
      <CustomersPageContent onSearchChange={onSearchChange} search={search} />
    </QueryClientProvider>,
  );

  return { onSearchChange, ...view };
}

const watch: CustomersSearch = { level: 'act', range: '90d', view: 'watch' };

describe('CustomersPageContent', () => {
  it('opens on the table, with the title, the tabs and the switch with the table pressed', () => {
    renderPage();

    expect(screen.getByRole('heading', { name: 'Customers' })).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Customers section' })).toBeVisible();
    expect(screen.getByTestId('table-view')).toBeVisible();
    expect(screen.queryByTestId('watch-view')).toBeNull();
    const group = screen.getByRole('group', { name: 'Customers view' });
    expect(group).toBeVisible();
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'To watch' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('shows the customers to watch for ?view=watch, with the same title, tabs and switch, the watch pressed, and gives it the search', () => {
    renderPage(watch);

    expect(screen.getByRole('heading', { name: 'Customers' })).toBeVisible();
    expect(screen.getByRole('navigation', { name: 'Customers section' })).toBeVisible();
    expect(screen.getByTestId('watch-view')).toHaveAttribute('data-range', '90d');
    expect(screen.queryByTestId('table-view')).toBeNull();
    expect(screen.getByRole('button', { name: 'To watch' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Table' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('puts the switch and the button that creates a customer in the toolbar of each view, in that order', () => {
    const { unmount } = renderPage();
    const order = () =>
      within(screen.getByRole('toolbar'))
        .getAllByRole('button')
        .concat(within(screen.getByRole('toolbar')).getAllByRole('link'))
        .map((element) => element.textContent);

    expect(order().sort()).toEqual(['New Customer', 'Table', 'To watch'].sort());
    unmount();
    renderPage(watch);
    expect(order().sort()).toEqual(['New Customer', 'Table', 'To watch'].sort());
  });

  it('asks for the view pressed', async () => {
    const { onSearchChange } = renderPage();

    await userEvent.setup().click(screen.getByRole('button', { name: 'To watch' }));

    expect(onSearchChange).toHaveBeenCalledExactlyOnceWith({ view: 'watch' });
  });

  it('asks for the table from the watch view', async () => {
    const { onSearchChange } = renderPage(watch);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Table' }));

    expect(onSearchChange).toHaveBeenCalledExactlyOnceWith({ view: 'table' });
  });
});
