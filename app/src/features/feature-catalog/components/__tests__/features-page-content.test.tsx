import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import type { Feature } from '@/api-client';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { FeaturesPageContent } from '../list/features-page-content';
import { renderScreen, serveFeatures } from './feature-catalog-test-support';

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

// The Features of an organization, newest created first as the API lists them.
const SCHEDULED = buildFeature({
  createdAt: '2026-03-16T09:00:00.000Z',
  name: 'Scheduled reports',
  slug: 'scheduled-reports',
});
const SAVED_VIEWS = buildFeature({
  createdAt: '2026-03-10T09:00:00.000Z',
  name: 'Saved views',
  slug: 'saved-views',
  tags: ['productivity'],
  target: { period: '2026-05', stage: 'ALPHA' },
});
const AI = buildFeature({
  createdAt: '2026-02-02T08:30:00.000Z',
  name: 'AI summaries',
  slug: 'ai-summaries',
  stage: 'ALPHA',
  stageSince: '2026-03-23T10:00:00.000Z',
  tags: ['ai', 'reporting'],
  target: { period: '2027', stage: 'GA' },
});
const CSV = buildFeature({
  createdAt: '2026-01-12T09:00:00.000Z',
  name: 'CSV export',
  slug: 'csv-export',
  stage: 'GA',
  stageSince: '2026-02-23T16:00:00.000Z',
  tags: ['export', 'reporting'],
});
const SSO = buildFeature({
  createdAt: '2025-11-03T09:00:00.000Z',
  name: 'Single sign-on',
  slug: 'single-sign-on',
  stage: 'BETA',
  stageSince: '2026-02-02T15:30:00.000Z',
  tags: ['enterprise', 'security'],
  target: { period: '2026-Q2', stage: 'GA' },
});
const SLACK = buildFeature({
  createdAt: '2025-10-20T09:00:00.000Z',
  name: 'Slack digest',
  slug: 'slack-digest',
  stage: 'ARCHIVED',
  stageSince: '2026-03-05T13:00:00.000Z',
  tags: ['slack'],
});
const RBAC = buildFeature({
  createdAt: '2025-08-18T09:00:00.000Z',
  name: 'Role-based access control',
  slug: 'role-based-access-control',
  stage: 'BETA',
  stageSince: '2026-01-19T14:00:00.000Z',
  tags: ['access', 'admin', 'audit', 'compliance', 'roles'],
  target: { period: '2026-H2', stage: 'GA' },
});

const FEATURES: Feature[] = [SCHEDULED, SAVED_VIEWS, AI, CSV, SSO, SLACK, RBAC];

/** The names of the rows, in the order they are listed. */
const listedNames = () =>
  screen
    .getAllByRole('row')
    .slice(1)
    .map(
      (row) => row.querySelector('a[data-row-link] p')?.textContent?.trim() ?? '',
    );

const row = (name: string) =>
  screen.getByRole('row', { name: new RegExp(`^${name}`) });

async function renderList(features: Feature[] = FEATURES) {
  serveFeatures(features);
  renderScreen(<FeaturesPageContent />);
  await screen.findByText(features[0]?.name ?? 'No feature yet');
}

const sortBy = (column: string) =>
  userEvent.click(
    within(screen.getByRole('columnheader', { name: column })).getByRole(
      'button',
    ),
  );

describe('the list of Features', () => {
  it('lists every Feature in the order the API gave, newest created first', async () => {
    await renderList();

    expect(listedNames()).toEqual(FEATURES.map((feature) => feature.name));
  });

  it('says of each Feature its slug, its stage, its target, its tags and two dates', async () => {
    await renderList();

    const sso = row('Single sign-on');
    expect(sso).toHaveTextContent('single-sign-on');
    expect(within(sso).getAllByRole('cell')[1]).toHaveTextContent('Beta');
    expect(within(sso).getAllByRole('cell')[2]).toHaveTextContent(
      'Generally available',
    );
    expect(within(sso).getAllByRole('cell')[2]).toHaveTextContent('Q2 2026');
    expect(within(sso).getAllByRole('cell')[3]).toHaveTextContent('enterprise');
    expect(within(sso).getAllByRole('cell')[3]).toHaveTextContent('security');
    // Since it reached Beta, and since it was created.
    expect(within(sso).getAllByRole('cell')[4]).toHaveTextContent('Feb 2, 2026');
    expect(within(sso).getAllByRole('cell')[5]).toHaveTextContent('Nov 3, 2025');
  });

  it('tells a stage by its word, on a badge of its own, and a period in the reader language', async () => {
    await renderList();

    expect(within(row('Slack digest')).getByText('Archived')).toHaveAttribute(
      'data-stage',
      'ARCHIVED',
    );
    expect(within(row('AI summaries')).getByText('Alpha')).toHaveAttribute(
      'data-stage',
      'ALPHA',
    );
    expect(row('Saved views')).toHaveTextContent('May 2026');
    expect(row('Role-based access control')).toHaveTextContent('H2 2026');
    expect(row('AI summaries')).toHaveTextContent('2027');
  });

  it('says there is no target for a Feature that has none, and draws a dash for no tag', async () => {
    await renderList();

    expect(within(row('Scheduled reports')).getAllByRole('cell')[2]).toHaveTextContent(
      'No target',
    );
    expect(within(row('Scheduled reports')).getAllByRole('cell')[3]).toHaveTextContent('—');
  });

  it('draws the first two tags and names the others in a "+n"', async () => {
    await renderList();

    const tags = within(row('Role-based access control')).getAllByRole('cell')[3];
    const chips = Array.from(tags.querySelectorAll('.truncate')).map(
      (chip) => chip.textContent,
    );
    expect(chips).toEqual(['access', 'admin']);
    expect(tags).toHaveTextContent('+3');
    // A screen reader hears which tags the "+3" stands for.
    expect(tags).toHaveTextContent('3 more tags: audit, compliance, roles');
    expect(within(row('CSV export')).getAllByRole('cell')[3]).not.toHaveTextContent('+');
  });

  it('leads each row to its Feature by its slug', async () => {
    await renderList();

    expect(await screen.findByRole('link', { name: /^Single sign-on/ })).toHaveAttribute(
      'href',
      '/catalog/features/single-sign-on',
    );
    expect(screen.getByRole('link', { name: /^Role-based access control/ })).toHaveAttribute(
      'href',
      '/catalog/features/role-based-access-control',
    );
  });

  it('says where a Feature comes from when the organization has none, with no table to search', async () => {
    serveFeatures([]);
    renderScreen(<FeaturesPageContent />);

    const empty = await screen.findByTestId('features-empty');
    expect(empty).toHaveTextContent('No feature yet');
    expect(empty).toHaveTextContent('A feature is something your product promises');
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Name or slug')).not.toBeInTheDocument();
  });

  it('is titled and says what a Feature is for', async () => {
    await renderList();

    expect(screen.getByRole('heading', { level: 1, name: 'Features' })).toBeInTheDocument();
    expect(
      screen.getByText('What your product promises, ships and retires, feature by feature.'),
    ).toBeInTheDocument();
  });
});

describe('the sort of the list', () => {
  it('sorts the stages along the lifecycle, and back, the Features of a stage staying in the API order', async () => {
    await renderList();

    await sortBy('Stage');

    expect(listedNames()).toEqual([
      'Scheduled reports',
      'Saved views',
      'AI summaries',
      'Single sign-on',
      'Role-based access control',
      'CSV export',
      'Slack digest',
    ]);

    await sortBy('Stage');

    expect(listedNames()).toEqual([
      'Slack digest',
      'CSV export',
      'Single sign-on',
      'Role-based access control',
      'AI summaries',
      'Scheduled reports',
      'Saved views',
    ]);
  });

  it('sorts the targets by where their period ends, the Features with none last either way', async () => {
    await renderList();
    const withoutTarget = ['Scheduled reports', 'CSV export', 'Slack digest'];

    await sortBy('Target');

    // May 2026, Q2 2026, H2 2026 and 2027.
    expect(listedNames()).toEqual([
      'Saved views',
      'Single sign-on',
      'Role-based access control',
      'AI summaries',
      ...withoutTarget,
    ]);

    await sortBy('Target');

    expect(listedNames()).toEqual([
      'AI summaries',
      'Role-based access control',
      'Single sign-on',
      'Saved views',
      ...withoutTarget,
    ]);
  });

  it('sorts the names alphabetically, and the dates from the latest', async () => {
    await renderList();

    await sortBy('Name');
    expect(listedNames().slice(0, 3)).toEqual([
      'AI summaries',
      'CSV export',
      'Role-based access control',
    ]);

    await sortBy('Since');
    expect(listedNames().slice(0, 4)).toEqual([
      'AI summaries',
      'Scheduled reports',
      'Saved views',
      'Slack digest',
    ]);
  });

  it('does not sort the tags, which have no order', async () => {
    await renderList();

    expect(
      within(screen.getByRole('columnheader', { name: 'Tags' })).queryByRole('button'),
    ).not.toBeInTheDocument();
  });
});

describe('the search of the list', () => {
  it('matches the name or the slug, in part and in any case', async () => {
    await renderList();
    const search = screen.getByPlaceholderText('Name or slug');

    await userEvent.type(search, 'SIGN');
    await waitFor(() => expect(listedNames()).toEqual(['Single sign-on']));

    await userEvent.clear(search);
    // Only the slug of Slack digest has this: its name has a space where the slug has a hyphen.
    await userEvent.type(search, 'slack-dig');
    await waitFor(() => expect(listedNames()).toEqual(['Slack digest']));

    await userEvent.clear(search);
    await waitFor(() => expect(listedNames()).toHaveLength(FEATURES.length));
  });

  it('says no Feature matches, and takes the filters off', async () => {
    await renderList();

    await userEvent.type(screen.getByPlaceholderText('Name or slug'), 'zzz');

    expect(await screen.findByTestId('features-filtered-empty')).toHaveTextContent(
      'No feature matches',
    );
    expect(screen.queryByTestId('features-empty')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Clear the filters' }));
    await waitFor(() => expect(listedNames()).toHaveLength(FEATURES.length));
  });
});

describe('the filters of the list', () => {
  async function pickFilter(field: string, ...options: string[]) {
    await userEvent.click(screen.getByRole('button', { name: /^Filter/ }));
    await userEvent.click(await screen.findByRole('option', { name: field }));
    for (const option of options) {
      await userEvent.click(
        await within(await screen.findByRole('dialog')).findByRole('option', {
          name: option,
        }),
      );
    }
    await userEvent.keyboard('{Escape}');
  }

  it('narrows to the Features at any of the stages picked', async () => {
    await renderList();

    await pickFilter('Stage', 'Beta', 'Archived');

    await waitFor(() =>
      expect(listedNames()).toEqual([
        'Single sign-on',
        'Slack digest',
        'Role-based access control',
      ]),
    );
  });

  it('narrows to the Features that carry any of the tags picked, among those of the Features read', async () => {
    await renderList();

    await pickFilter('Tags', 'reporting', 'slack');

    // Any of the tags: a Feature that carries one of the two is enough.
    await waitFor(() =>
      expect(listedNames()).toEqual(['AI summaries', 'CSV export', 'Slack digest']),
    );
  });

  it('offers no tags to pick when no Feature carries one', async () => {
    await renderList([SCHEDULED]);

    await userEvent.click(screen.getByRole('button', { name: /^Filter/ }));

    expect(await screen.findByRole('option', { name: 'Stage' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Tags' })).not.toBeInTheDocument();
  });
});
