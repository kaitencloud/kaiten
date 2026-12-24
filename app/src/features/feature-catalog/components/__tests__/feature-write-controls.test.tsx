import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import type { Feature } from '@/api-client';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import { buildFeature } from '../../../../../e2e/app/_support/fixtures';
import { FeatureDetailPage } from '../detail/feature-detail-page';
import { FeaturesPageContent } from '../list/features-page-content';
import {
  renderScreen,
  serveFeature,
  serveFeatures,
} from './feature-catalog-test-support';

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

useBillingTexts();
useTimeZone('UTC');

const DARK_MODE = buildFeature({
  name: 'Dark mode',
  slug: 'dark-mode',
  stage: 'BETA',
  tags: ['appearance'],
});
const SSO = buildFeature({
  name: 'Single sign-on',
  slug: 'single-sign-on',
  tags: ['security'],
});
const FEATURES: Feature[] = [DARK_MODE, SSO];

const WRITER = ['read:features', 'write:features'];
const READER = ['read:features'];

async function renderList(scopes?: string[], features: Feature[] = FEATURES) {
  serveFeatures(features);
  renderScreen(<FeaturesPageContent />, scopes);
  await screen.findByRole('heading', { level: 1 });
  if (features.length > 0) {
    await screen.findByRole('table');
  }
}

async function renderPage(scopes?: string[], feature: Feature = DARK_MODE) {
  serveFeature(feature, []);
  renderScreen(<FeatureDetailPage featureSlug={feature.slug} onSearchChange={vi.fn()} search={{}} />, scopes);
  await screen.findByRole('heading', { level: 1, name: feature.name });
  // The body of the page is the scrolled region the Feature names, in any language.
  await screen.findByRole('region', { name: feature.name });
}

const rowOf = (name: string) =>
  screen.getByRole('row', { name: new RegExp(`^${name}`) });

describe('the list of Features, for a session that may write one', () => {
  it('offers to create a Feature, at the end of the toolbar, with a link to the dialog that does', async () => {
    await renderList(WRITER);

    const create = screen.getByRole('link', { name: 'Create Feature' });
    expect(create).toHaveAttribute('href', '/catalog/features/new');
  });

  it('offers no edit on a row: the row leads to the page, where the Feature is edited in place', async () => {
    await renderList(WRITER);

    const links = within(rowOf('Dark mode')).getAllByRole('link');

    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/catalog/features/dark-mode',
    ]);
    expect(screen.queryByRole('link', { name: /^Edit / })).toBeNull();
  });

  it('puts the actions in a column of their own after the dates, which the column chooser does not offer', async () => {
    await renderList(WRITER);

    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);

    expect(headers.at(-1)).toBe('Actions');
    expect(headers.slice(0, -1)).toEqual([
      'Name',
      'Stage',
      'Target',
      'Tags',
      'Since',
      'Created',
    ]);

    await userEvent.click(screen.getByRole('button', { name: 'Columns' }));

    const offered = (await screen.findAllByRole('menuitemcheckbox')).map(
      (item) => item.textContent,
    );
    expect(offered).toEqual(['Stage', 'Target', 'Tags', 'Since', 'Created']);
  });

  it('offers to create a Feature in the empty state of an organization that has none', async () => {
    await renderList(WRITER, []);

    const empty = await screen.findByTestId('features-empty');

    expect(within(empty).getByRole('link', { name: 'Create Feature' })).toHaveAttribute(
      'href',
      '/catalog/features/new',
    );
  });

  it('offers them to a session whose token says nothing of its scopes: the API then has the last word', async () => {
    await renderList();

    expect(screen.getByRole('link', { name: 'Create Feature' })).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Change stage of Dark mode' }),
    ).toBeVisible();
  });

  it('writes them in French in the language of the console', async () => {
    await testI18n.changeLanguage('fr');
    try {
      await renderList(WRITER);

      expect(
        screen.getByRole('link', { name: 'Créer une fonctionnalité' }),
      ).toBeVisible();
      expect(
        screen.getByRole('button', { name: 'Changer l’étape de Dark mode' }),
      ).toBeVisible();
    } finally {
      await testI18n.changeLanguage('en');
    }
  });
});

describe('the list of Features, for a session that may only read them', () => {
  it('draws no way to create a Feature', async () => {
    await renderList(READER);

    expect(screen.queryByRole('link', { name: 'Create Feature' })).toBeNull();
  });

  it('draws no action on a row, and no column for them', async () => {
    await renderList(READER);

    expect(screen.queryByRole('button', { name: /^Change stage of / })).toBeNull();
    expect(screen.queryByRole('columnheader', { name: 'Actions' })).toBeNull();
    expect(screen.getAllByRole('columnheader')).toHaveLength(6);
  });

  it('leaves the empty state of an organization with no Feature with nothing to do', async () => {
    await renderList(READER, []);

    const empty = await screen.findByTestId('features-empty');

    expect(within(empty).queryByRole('link')).toBeNull();
  });

  it('is not offered them by a token that holds the write scope of another area', async () => {
    await renderList(['read:features', 'write:customers']);

    expect(screen.queryByRole('link', { name: 'Create Feature' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Change stage of / })).toBeNull();
  });

  it('still lists, searches and opens the Features', async () => {
    await renderList(READER);

    expect(screen.getByRole('link', { name: /^Dark mode/ })).toHaveAttribute(
      'href',
      '/catalog/features/dark-mode',
    );
    expect(screen.getByPlaceholderText('Name or slug')).toBeVisible();
  });
});

/** Which fields of the page offer an editor, by what each says it does. */
const EDITORS = ['Edit name', 'Edit description', 'Edit tags', 'Edit target'];

const editorsOffered = (descriptions: string[] = EDITORS) =>
  descriptions.filter(
    (description) =>
      screen.queryByRole('button', { description }) !== null,
  );

describe('the page of a Feature, for a session that may write one', () => {
  it('edits the Feature in place: its name from the title, its description, its tags and its target where each is shown', async () => {
    await renderPage(WRITER);

    expect(editorsOffered()).toEqual(EDITORS);
    // There is no edit dialog to open, nor a link to one.
    expect(screen.queryByRole('link', { name: 'Edit' })).toBeNull();
  });

  it('offers them to a session whose token says nothing of its scopes', async () => {
    await renderPage();

    expect(editorsOffered()).toEqual(EDITORS);
  });

  it('words them in French', async () => {
    await testI18n.changeLanguage('fr');
    try {
      await renderPage(WRITER);

      expect(
        editorsOffered([
          'Modifier le nom',
          'Modifier la description',
          'Modifier les tags',
          'Modifier la cible',
        ]),
      ).toHaveLength(4);
    } finally {
      await testI18n.changeLanguage('en');
    }
  });
});

describe('the page of a Feature, for a session that may only read it', () => {
  it('draws its fields as plain text, with no editor', async () => {
    await renderPage(READER);

    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1, name: 'Dark mode' })).toBeVisible(),
    );
    expect(editorsOffered()).toEqual([]);
  });

  it('still shows the Feature, its lifecycle and its timeline', async () => {
    await renderPage(READER);

    expect(screen.getByText('Details')).toBeVisible();
    expect(screen.getByText('Lifecycle')).toBeVisible();
    expect(await screen.findByText('Timeline')).toBeVisible();
  });
});
