import type { Meta, StoryObj } from '@storybook/react-vite';
import { useNavigate, useSearch } from '@tanstack/react-router';
import { http, HttpResponse } from 'msw/http';
import { expect, userEvent, within } from 'storybook/test';
import { StorybookRouter } from '@/test-fixtures/storybook-router';
import type { ApiWebhook } from '../../types';
import { readWebhooksPageSearch } from '../../schemas/webhook-matrix-search.schema';
import { WEBHOOK_EVENTS } from '../../utils/webhook-event-catalogue';
import { WebhookList } from '../webhook-list/webhook-list';
import { WebhooksPageContent } from '../webhooks-page-content';

const webhooks: ApiWebhook[] = [
  { id: 'ep_customers', createdAt: '2026-04-20T10:00:00Z', url: 'https://crm.example.com/events', eventTypes: [WEBHOOK_EVENTS.CUSTOMER_CREATED.type, WEBHOOK_EVENTS.CUSTOMER_UPDATED.type] },
  { id: 'ep_ops', createdAt: '2026-04-21T10:00:00Z', url: 'https://ops.example.com/events', eventTypes: [WEBHOOK_EVENTS.INSTANCE_CREATED.type] },
];

function Page() {
  const search = readWebhooksPageSearch(useSearch({ strict: false }));
  const navigate = useNavigate();
  return <WebhooksPageContent><WebhookList search={search} onViewChange={(view) => void navigate({ to: '/integrations/webhooks', search: view === 'matrix' ? { view } : {} })} onUnheardChange={(unheard) => void navigate({ to: '/integrations/webhooks', search: { view: 'matrix', ...(unheard ? { unheard: true } : {}) } })} /></WebhooksPageContent>;
}

function Frame({ initialEntry = '/integrations/webhooks?view=matrix' }: { initialEntry?: string }) {
  return <StorybookRouter initialEntries={[initialEntry]} routePath="/integrations/webhooks"><div className="h-[900px] min-h-0 p-6"><Page /></div></StorybookRouter>;
}

const handlers = (data: ApiWebhook[]) => ({ msw: { handlers: [http.get('*/api/webhooks', () => HttpResponse.json(data))] } });
const meta = {
  title: 'Features/Webhooks/EventMatrix',
  component: WebhookList,
  parameters: { layout: 'fullscreen', ...handlers(webhooks) },
  render: () => <Frame />,
} satisfies Meta<typeof WebhookList>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Overview: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('table', { name: 'Webhook event matrix' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: /^Customers ·/ })).toHaveAttribute('aria-expanded', 'false');
  },
};

export const GroupsOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: /^Customers ·/ }));
    await userEvent.click(canvas.getByRole('button', { name: /^Instances ·/ }));
    await expect(canvas.getByText('CUSTOMER_CREATED')).toBeVisible();
    await expect(canvas.getByText('INSTANCE_UPDATED')).toBeVisible();
  },
};

export const OnlyUnheard: Story = {
  render: () => <Frame initialEntry="/integrations/webhooks?view=matrix&unheard=true" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('switch')).toBeChecked();
    await expect(canvas.queryByText('CUSTOMER_CREATED')).toBeNull();
    await expect(canvas.getByText('CUSTOMER_DELETED')).toBeVisible();
  },
};

export const FilterlessWebhook: Story = {
  parameters: handlers([{ ...webhooks[0], eventTypes: null }]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: /^Customers ·/ }));
    await expect(canvas.getByText('Every event')).toBeVisible();
    const row = canvas.getByRole('row', { name: /CUSTOMER_CREATED/ });
    await expect(within(row).getByText('Received (every event)')).toBeInTheDocument();
  },
};

export const TwoSlackWebhooks: Story = {
  parameters: handlers([
    { ...webhooks[0], id: 'ep_slack1', url: 'https://hooks.slack.com/services/T000/B000/synthetic1234' },
    { ...webhooks[1], id: 'ep_slack2', url: 'https://hooks.slack.com/services/T000/B000/synthetic5678' },
  ]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const grid = await canvas.findByRole('table', { name: 'Webhook event matrix' });
    await expect(within(grid).getByText('…1234')).toBeVisible();
    await expect(within(grid).getByText('…5678')).toBeVisible();
    await expect(grid.outerHTML).not.toMatch(/https:|synthetic|\/services\//);
  },
};

export const NoWebhook: Story = {
  parameters: handlers([]),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText('No webhooks configured yet.')).toBeVisible();
    await expect(canvas.queryByRole('table')).toBeNull();
    await expect(canvas.queryByRole('switch')).toBeNull();
  },
};

export const FiftyWebhooks: Story = {
  parameters: handlers(Array.from({ length: 50 }, (_, i) => ({ ...webhooks[i % 2], id: `ep_${i}`, url: `https://endpoint-${i}.example.com/events` }))),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByText(/Only the first 50 webhooks are read/)).toBeVisible();
    await userEvent.type(canvas.getByPlaceholderText('Search events'), 'CUSTOMER_CREATED');
    await expect(canvas.getByText('CUSTOMER_CREATED')).toBeVisible();
  },
};
