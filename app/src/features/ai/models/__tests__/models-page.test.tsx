import { setAiAccessInputsForTest } from '@/test-fixtures/ai-access';
import { grantedScopesQueryKey } from '@/lib/granted-scopes';
import type { ComponentProps, ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import i18n from 'i18next';
import { beforeEach, expect, it, vi } from 'vite-plus/test';
import type { Model } from '@/api-client';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import { ModelsPage } from '../models-page';
import { modelsQueryOptions } from '@/domains/ai-credits';

vi.mock('@tanstack/react-router', () => ({
  Link: ({
    children,
    params: _params,
    search: _search,
    to,
    ...props
  }: { children: ReactNode; params?: unknown; search?: unknown; to: string } & ComponentProps<'a'>) => (
    <a {...props} href={to}>
      {children}
    </a>
  ),
}));
beforeEach(async () => {
  i18n.addResourceBundle('en', 'translation', en, true, true);
  i18n.addResourceBundle('fr', 'translation', fr, true, true);
  await i18n.changeLanguage('en');
});
const models = [
  { id: 'one', name: 'Workshop model', slug: 'workshop-model', vendor: 'Fixture supplier', modality: 'TEXT', status: 'ACTIVE' },
  { id: 'two', name: 'Image model', slug: 'image-model', vendor: 'Other supplier', modality: 'IMAGE', status: 'ARCHIVED' },
] as Model[];
function renderCatalogue() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  setAiAccessInputsForTest(client, { capability: true, flag: true });
  client.setQueryData(grantedScopesQueryKey, null);
  client.setQueryData(modelsQueryOptions.queryKey, { items: models, hasMore: false });
  render(<QueryClientProvider client={client}><ModelsPage /></QueryClientProvider>);
}
const rows = () => within(screen.getByRole('table')).getAllByRole('row').slice(1);

it('is laid out as the other list pages: header, toolbar with the create call, table with icon actions', () => {
  renderCatalogue();
  expect(screen.getByRole('heading', { level: 1, name: 'Models' })).toBeInTheDocument();
  expect(screen.getByText(en.AI.Models.description)).toBeInTheDocument();
  expect(screen.getByText('Pricing')).toHaveAttribute('data-variant', 'outline');
  expect(screen.getByText('Import from OpenRouter')).toHaveAttribute('data-variant', 'outline');
  expect(screen.getByRole('link', { name: 'New model' })).toHaveAttribute('href', '/ai/models/new');
  // Every model's identity, vendor and status in the table, and no card list beside it.
  expect(screen.queryByRole('list', { name: 'Models' })).toBeNull();
  const workshop = rows().find((row) => row.textContent?.includes('workshop-model'))!;
  for (const text of ['Workshop model', 'Fixture supplier', 'Text', 'Active']) expect(within(workshop).getByText(text)).toBeInTheDocument();
  expect(within(workshop).getByRole('link', { name: 'Source & pricing' })).toHaveAttribute('href', '/ai/models/$modelSlug/source');
  expect(within(workshop).getByRole('link', { name: 'Edit model' })).toHaveAttribute('href', '/ai/models/$modelSlug/edit');
  expect(within(workshop).getByRole('button', { name: 'Delete Workshop model' })).toHaveAttribute('data-variant', 'ghost');
});

it('searches, and hides the archived models with the toggle of the rate card', async () => {
  renderCatalogue();
  expect(rows()).toHaveLength(2);
  fireEvent.change(screen.getByPlaceholderText(en.AI.Models.searchPlaceholder), { target: { value: 'Fixture supplier' } });
  await waitFor(() => expect(rows()).toHaveLength(1));
  fireEvent.change(screen.getByPlaceholderText(en.AI.Models.searchPlaceholder), { target: { value: 'absent' } });
  expect(await screen.findByText(/No models match/)).toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText(en.AI.Models.searchPlaceholder), { target: { value: '' } });
  await waitFor(() => expect(rows()).toHaveLength(2));
  fireEvent.click(screen.getByRole('button', { name: 'Hide archived' }));
  await waitFor(() => expect(within(screen.getByRole('table')).queryByText('image-model')).toBeNull());
  fireEvent.click(screen.getByRole('button', { name: 'All statuses' }));
  expect(await within(screen.getByRole('table')).findByText('image-model')).toBeInTheDocument();
});

it('searches localized status and modality labels while retaining raw model identifiers', async () => {
  await i18n.changeLanguage('fr');
  renderCatalogue();
  fireEvent.change(screen.getByPlaceholderText(fr.AI.Models.searchPlaceholder), { target: { value: 'archivé' } });
  const table = screen.getByRole('table');
  await waitFor(() => expect(within(table).queryByText('workshop-model')).toBeNull());
  expect(within(table).getByText('image-model')).toBeInTheDocument();
  expect(within(table).getByText('Archivé')).toBeInTheDocument();
});
