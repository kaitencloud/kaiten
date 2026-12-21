import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, createRootRoute, createRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import i18n from '@/lib/i18n/config';
import type { ApiWebhook } from '../../types';
import { readWebhooksPageSearch } from '../../schemas/webhook-matrix-search.schema';
import { SUBSCRIBABLE_WEBHOOK_EVENTS } from '../../utils/webhook-events';
import { WEBHOOK_EVENTS } from '../../utils/webhook-event-catalogue';
import { WebhookList } from '../webhook-list/webhook-list';

let webhooks: ApiWebhook[] = [];
vi.mock('@tanstack/react-query', async (original) => ({
  ...await original<typeof import('@tanstack/react-query')>(),
  useSuspenseQuery: () => ({ data: webhooks }),
}));
vi.mock('../../hooks/use-webhook-mutations', () => ({ useWebhookMutations: () => ({ deleteWebhook: { mutate: vi.fn() } }) }));
vi.mock('../webhook-deliveries', () => ({ WebhookDeliveriesDialog: () => null, WebhookDeliveriesCell: () => null }));

const sample: ApiWebhook[] = [{ id: 'ep_one', url: 'https://example.com/target?token=never-show-this', eventTypes: [WEBHOOK_EVENTS.CUSTOMER_CREATED.type] }];

async function setup(data = sample, entry = '/integrations/webhooks?view=matrix') {
  await i18n.changeLanguage('en');
  webhooks = data;
  const root = createRootRoute();
  const route = createRoute({
    getParentRoute: () => root, path: '/integrations/webhooks', validateSearch: readWebhooksPageSearch,
    component: function TestPage() {
      const search = route.useSearch();
      const navigate = route.useNavigate();
      return <WebhookList search={search} onViewChange={(view) => void navigate({ search: view === 'matrix' ? { view } : {} })} onUnheardChange={(unheard) => void navigate({ search: { view: 'matrix', ...(unheard ? { unheard: true } : {}) } })} />;
    },
  });
  const editLoader = vi.fn(() => ({}));
  const editRoute = createRoute({ getParentRoute: () => root, path: '/integrations/webhooks/$webhookId/edit', loader: editLoader, component: () => <div>Edit page</div> });
  const router = createRouter({ routeTree: root.addChildren([route, editRoute]), history: createMemoryHistory({ initialEntries: [entry] }), defaultPreload: 'intent', defaultPreloadDelay: 20 });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>);
  await screen.findByRole('button', { name: 'Matrix' });
  return { router, editLoader, user: userEvent.setup() };
}

afterEach(cleanup);

function group(name: string) { return screen.getByRole('button', { name: new RegExp(`^${name} ·`) }); }
function grid() { return screen.getByRole('table', { name: 'Webhook event matrix' }); }

describe('webhook matrix', () => {
  it('keeps whole-group headings, counts and coverage while drawing only matching rows', async () => {
    const { user } = await setup();
    const total = SUBSCRIBABLE_WEBHOOK_EVENTS.find((entry) => entry.group === 'customer')!.events.length;
    const assertGroup = () => {
      expect(group('Customers')).toHaveAccessibleName(`Customers · ${total} events`);
      expect(within(group('Customers')).getByText(String(total), { exact: true })).toBeInTheDocument();
      const row = group('Customers').closest('tr')!;
      expect(within(row).getByText(`1 / ${total}`)).toBeInTheDocument();
      expect(within(row).getByText(`1 of ${total} events received`)).toBeInTheDocument();
      expect(within(row).getByText(`${total - 1} without a webhook`)).toBeInTheDocument();
      expect(within(row).queryByText('All received')).toBeNull();
    };
    const offered = SUBSCRIBABLE_WEBHOOK_EVENTS.flatMap((entry) => entry.events).length;
    const status = within(grid()).getByRole('status');
    expect(status).toHaveTextContent(`${offered - 1} of ${offered} without a webhook`);
    const head = within(grid()).getByRole('link', { name: 'Edit webhook example.com' }).closest('th')!;
    expect(within(head).getByText('1 event')).toBeVisible();
    expect(within(head).queryByText('/target')).toBeNull();
    expect(head.querySelector('span.font-mono')).toBeNull();
    await user.type(screen.getByPlaceholderText('Search events'), 'CUSTOMER_CREATED');
    assertGroup();
    expect(within(grid()).queryByText('CUSTOMER_DELETED')).toBeNull();
    await user.clear(screen.getByPlaceholderText('Search events'));
    await user.click(screen.getByRole('switch'));
    assertGroup();
    expect(within(grid()).getByText('CUSTOMER_DELETED')).toBeVisible();
    expect(within(grid()).getAllByText('Without a webhook').length).toBeGreaterThan(0);
    expect(status).toHaveTextContent(`${offered - 1} of ${offered} without a webhook`);
  });

  it('describes unknown and unoffered types and counts their receivers, without group coverage', async () => {
    const { user } = await setup([{ ...sample[0], eventTypes: [WEBHOOK_EVENTS.FEATURE_FLAG_EVALUATED.type, 'future.event'] }]);
    await user.click(group('Other events'));
    const heading = group('Other events').closest('tr')!;
    expect(within(heading).getAllByRole('cell')[0]).toBeEmptyDOMElement();
    const unknown = within(grid()).getByRole('row', { name: /future.event/ });
    expect(within(unknown).getByText('1 webhook')).toBeVisible();
    expect(within(unknown).getByRole('button', { name: 'Unknown type' })).toHaveAccessibleDescription('This build does not know this event type. A webhook can still receive it.');
    const evaluated = within(grid()).getByRole('row', { name: /FEATURE_FLAG_EVALUATED/ });
    expect(within(evaluated).getByText('1 webhook')).toBeVisible();
    expect(within(evaluated).getByRole('button', { name: 'Not offered' })).toHaveAccessibleDescription(/fires on every read or evaluation/);
    expect(screen.getByRole('group', { name: 'Matrix legend' })).toBeInTheDocument();
  });

  it('shows only applicable optional marks in the legend', async () => {
    await setup();
    const legend = screen.getByRole('group', { name: 'Matrix legend' });
    expect(legend).toHaveTextContent('Received');
    expect(legend).toHaveTextContent('Not received');
    expect(legend).toHaveTextContent('Without a webhook');
    expect(within(legend).getByRole('button', { name: 'Not offered' })).toBeInTheDocument();
    expect(legend).not.toHaveTextContent('Received (every event)');
    expect(within(legend).queryByRole('button', { name: 'Unknown type' })).toBeNull();
  });

  it('includes every-event and unknown marks when those cases exist', async () => {
    await setup([{ ...sample[0], eventTypes: null }, { ...sample[0], id: 'ep_unknown', eventTypes: ['future.event'] }]);
    const legend = screen.getByRole('group', { name: 'Matrix legend' });
    expect(legend).toHaveTextContent('Received (every event)');
    expect(within(legend).getByRole('button', { name: 'Unknown type' })).toBeInTheDocument();
  });

  it('does not preload the edit route after the router intent delay', async () => {
    const { user, editLoader } = await setup();
    await user.hover(within(grid()).getByRole('link', { name: 'Edit webhook example.com' }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(editLoader).not.toHaveBeenCalled();
  });

  it('resets filtered folding when the URL goes back and forward', async () => {
    const { user, router } = await setup();
    await user.type(screen.getByPlaceholderText('Search events'), 'CUSTOMER_DELETED');
    await user.click(screen.getByRole('switch'));
    await user.click(group('Customers'));
    expect(group('Customers')).toHaveAttribute('aria-expanded', 'false');
    router.history.back();
    await waitFor(() => expect(screen.getByRole('switch')).not.toBeChecked());
    expect(group('Customers')).toHaveAttribute('aria-expanded', 'true');
    router.history.forward();
    await waitFor(() => expect(screen.getByRole('switch')).toBeChecked());
    expect(group('Customers')).toHaveAttribute('aria-expanded', 'true');
  });

  it('reveals a focused head link inside the pinned grid frame', async () => {
    await setup();
    const table = grid();
    const frame = table.closest<HTMLElement>('[data-slot="table-container"]')!;
    const head = table.querySelector('thead')!;
    const corner = head.querySelector('th')!;
    const link = within(table).getByRole('link', { name: 'Edit webhook example.com' });
    Object.defineProperty(frame, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 400, 200) });
    Object.defineProperty(corner, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 200, 50) });
    Object.defineProperty(head, 'getBoundingClientRect', { value: () => new DOMRect(0, 0, 800, 50) });
    Object.defineProperty(link.closest('th')!, 'getBoundingClientRect', { value: () => new DOMRect(600, 0, 180, 50) });
    frame.scrollLeft = 0;
    link.focus();
    expect(frame.scrollLeft).toBe(380);
  });
  it('reads the view in the address, switches to table and drops unheard', async () => {
    const { router, user } = await setup(sample, '/integrations/webhooks?view=matrix&unheard=true');
    expect(grid()).toBeVisible();
    expect(screen.getByRole('button', { name: 'Matrix' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Table' }));
    await screen.findByPlaceholderText('Search webhooks');
    expect(router.state.location.search).toEqual({});
    expect(screen.queryByRole('table', { name: 'Webhook event matrix' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Matrix' }));
    await screen.findByPlaceholderText('Search events');
    expect(router.state.location.search).toEqual({ view: 'matrix' });
  });

  it('opens and folds a group, restores manual groups after both filters clear', async () => {
    const { user } = await setup();
    expect(group('Customers')).toHaveAttribute('aria-expanded', 'false');
    await user.click(group('Customers'));
    expect(within(grid()).getByText('CUSTOMER_CREATED')).toBeVisible();
    const field = screen.getByPlaceholderText('Search events');
    await user.type(field, 'INSTANCE_UPDATED');
    expect(group('Instances')).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('button', { name: /^Customers ·/ })).toBeNull();
    await user.click(group('Instances'));
    expect(group('Instances')).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('switch'));
    expect(group('Instances')).toHaveAttribute('aria-expanded', 'true');
    await user.clear(field);
    await user.click(screen.getByRole('switch'));
    expect(group('Customers')).toHaveAttribute('aria-expanded', 'true');
    expect(group('Instances')).toHaveAttribute('aria-expanded', 'false');
  });

  it('names cells and edit links, never renders a whole URL, query or chat credential', async () => {
    const slack = 'https://hooks.slack.com/services/T000/B000/credential1234';
    const { user } = await setup([...sample, { id: 'ep_slack1', url: slack, eventTypes: null }, { id: 'ep_slack2', url: slack.replace('B000', 'B111'), eventTypes: [WEBHOOK_EVENTS.CUSTOMER_CREATED.type] }]);
    expect(within(grid()).getAllByRole('link', { name: /^Edit webhook hooks.slack.com \(…/ })).toHaveLength(2);
    expect(grid().outerHTML).not.toMatch(/https:|never-show-this|credential|\/services\//);
    expect(within(grid()).getAllByText('…1234')).toHaveLength(2);
    const names = within(grid()).getAllByRole('link', { name: /^Edit webhook hooks.slack.com/ }).map((link) => link.getAttribute('aria-label'));
    expect(new Set(names).size).toBe(2);
    expect(names).toEqual(expect.arrayContaining(['Edit webhook hooks.slack.com (…1234 · ep_slack1)', 'Edit webhook hooks.slack.com (…1234 · ep_slack2)']));
    await user.click(group('Customers'));
    const row = within(grid()).getByRole('row', { name: /CUSTOMER_CREATED/ });
    expect(within(row).getByText('Received (every event)')).toBeInTheDocument();
    expect(within(row).getAllByText('Received')).toHaveLength(2);
    const rejected = within(grid()).getByRole('row', { name: /CUSTOMER_DELETED/ });
    expect(within(rejected).getAllByText('Not received')).toHaveLength(2);
    await user.click(group('Other events'));
    const tooltip = within(grid()).getAllByRole('button', { name: 'Not offered' })[0];
    tooltip.focus();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('every read or evaluation');
  });

  it('uses the table empty state without a grid, switch or status', async () => {
    await setup([]);
    expect(screen.getByText('No webhooks configured yet.')).toBeVisible();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows truthful empty messages for search, unheard and their intersection', async () => {
    const { user } = await setup([{ ...sample[0], eventTypes: null }]);
    const field = screen.getByPlaceholderText('Search events');
    await user.type(field, 'zzzz');
    expect(within(grid()).getByText('No event matches “zzzz”.')).toBeVisible();
    await user.click(screen.getByRole('switch'));
    expect(within(grid()).getByText('No event without a webhook matches “zzzz”.')).toBeVisible();
    await user.clear(field);
    expect(within(grid()).getByText('All offered events are received by a webhook.')).toBeVisible();
  });

  it('defaults an unknown view to the unchanged table and keeps searches separate', async () => {
    const { user } = await setup(sample, '/integrations/webhooks?view=unexpected&unheard=true');
    const tableSearch = await screen.findByPlaceholderText('Search webhooks');
    await user.type(tableSearch, 'table query');
    await user.click(screen.getByRole('button', { name: 'Matrix' }));
    const matrixSearch = await screen.findByPlaceholderText('Search events');
    expect(matrixSearch).toHaveValue('');
    await user.type(matrixSearch, 'CUSTOMER_CREATED');
    await user.click(screen.getByRole('button', { name: 'Table' }));
    expect(await screen.findByPlaceholderText('Search webhooks')).toHaveValue('table query');
  });
});
