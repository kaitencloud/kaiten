import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import type { Feature, FeatureWritable } from '@/api-client';
import {
  handleGetFeature,
  handleListFeatures,
  handleUpdateFeature,
} from '@/api-client/msw.gen';
import { refusal, useBillingTexts } from '@/test-fixtures/billing-test-support';
import { handleFeatureHistory } from '@/test-fixtures/feature-history-handler';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { FeatureDetailPage } from '../detail/feature-detail-page';
import { renderScreen } from './feature-catalog-test-support';
import { choose } from './feature-form-test-support';

const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));

vi.mock('sonner', () => ({ toast }));
vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

// A Feature at Beta with a description, tags and a target: what the page opens on.
const OPENED = buildFeature({
  description: 'Dim the console.',
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
  tags: ['ui', 'appearance'],
  target: { period: '2027-Q1', stage: 'GA' },
});

const WRITER = ['read:features', 'write:features'];
const READER = ['read:features'];

let stored: Feature;
let updates: FeatureWritable[];

beforeEach(() => {
  toast.error.mockReset();
  toast.success.mockReset();
  stored = OPENED;
  updates = [];
  server.use(
    handleGetFeature(() => HttpResponse.json(stored)),
    handleFeatureHistory([]),
    handleListFeatures(() =>
      HttpResponse.json({ hasMore: false, items: [OPENED] }),
    ),
    handleUpdateFeature(async ({ request }) => {
      const body = (await request.json()) as FeatureWritable;
      updates.push(body);
      stored = { ...stored, ...body };

      return HttpResponse.json(stored);
    }),
  );
});

async function renderPage(scopes: string[] = WRITER) {
  renderScreen(<FeatureDetailPage featureSlug="dark-mode" onSearchChange={vi.fn()} search={{}} />, scopes);
  await screen.findByRole('heading', { level: 1, name: 'Dark mode' });
}

/** The bodies as they went over the wire: a member left `undefined` is not in them. */
const sent = () => JSON.parse(JSON.stringify(updates));

const editor = (description: string) =>
  screen.findByRole('button', { description });

async function expectSaved(field: string) {
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith(
      `Change saved: ${field}`,
      expect.anything(),
    ),
  );
}

describe('the page of a Feature, edited in place', () => {
  it('renames it from its title, on top of the Feature as the API holds it now', async () => {
    const user = userEvent.setup();
    await renderPage();
    // Another tab adds a tag after the page read the Feature.
    stored = { ...stored, tags: ['appearance', 'theme', 'ui'] };

    await user.click(await editor('Edit name'));
    const input = await screen.findByRole('textbox', { name: 'Edit name' });
    await user.clear(input);
    await user.type(input, '  Night mode {Enter}');

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(sent()).toEqual([
      {
        description: 'Dim the console.',
        name: 'Night mode',
        slug: 'dark-mode',
        tags: ['appearance', 'theme', 'ui'],
        target: { period: '2027-Q1', stage: 'GA' },
      },
    ]);
  });

  it('changes the description, and sends none once it is emptied', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(await editor('Edit description'));
    const field = await screen.findByRole('textbox', { name: 'Description' });
    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(sent()[0]).not.toHaveProperty('description');
    expect(sent()[0]).not.toHaveProperty('stage');
    await expectSaved('Description');
  });

  it('adds a tag, and sends the tags in the order the server stores them', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(await editor('Edit tags'));
    await user.type(
      await screen.findByRole('combobox', { name: 'Tags' }),
      'beta{Enter}',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(sent()[0].tags).toEqual(['appearance', 'beta', 'ui']);
    await expectSaved('Tags');
  });

  it('adds a tag left typed when the tags are saved', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(await editor('Edit tags'));
    await user.type(
      await screen.findByRole('combobox', { name: 'Tags' }),
      'beta',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(sent()[0].tags).toEqual(['appearance', 'beta', 'ui']);
  });

  it('moves the target to another stage and period', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(await editor('Edit target'));
    await choose(user, 'Target stage', 'Deprecated');
    await choose(user, 'Unit', 'Half-year');
    await choose(user, 'Half-year', 'H2');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(sent()[0].target).toEqual({ period: '2027-H2', stage: 'DEPRECATED' });
    await expectSaved('Target');
  });

  it('takes the target away when no target is chosen', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(await editor('Edit target'));
    await choose(user, 'Target stage', 'No target');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(updates).toHaveLength(1));
    expect(sent()[0]).not.toHaveProperty('target');
  });

  it('refuses a year that is not four digits, and sends nothing', async () => {
    const user = userEvent.setup();
    await renderPage();

    await user.click(await editor('Edit target'));
    const year = await screen.findByRole('textbox', { name: 'Year' });
    await user.clear(year);
    await user.type(year, '27');

    expect(
      screen.getByText('Enter a year with four digits, such as 2027.'),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(updates).toEqual([]);
  });

  it('says the Feature is gone when it was deleted meanwhile, and does not write it again', async () => {
    const user = userEvent.setup();
    await renderPage();
    server.use(
      handleGetFeature(() =>
        refusal(404, {
          code: 'GetFeature.NotFound',
          detail: 'Feature "dark-mode" not found',
        }),
      ),
    );

    await user.click(await editor('Edit description'));
    await user.type(
      await screen.findByRole('textbox', { name: 'Description' }),
      ' Again.',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(updates).toEqual([]);
  });

  it('draws every field as plain text for a session that may only read the Feature', async () => {
    await renderPage(READER);

    await screen.findByText('Dim the console.', { selector: 'span' });
    for (const description of [
      'Edit name',
      'Edit description',
      'Edit tags',
      'Edit target',
    ]) {
      expect(screen.queryByRole('button', { description })).toBeNull();
    }
  });

  it('is not offered to add a description it may not write: it reads a dash', async () => {
    stored = { ...OPENED, description: undefined };
    await renderPage(READER);

    expect(await screen.findByText('—')).toBeInTheDocument();
    expect(screen.queryByText('Add a description')).toBeNull();
  });
});
