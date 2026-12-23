import { expect, recordWrites, test } from '../_support/app-test';
import { BillingNavDriver } from '../_support/drivers/billing-nav.driver';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { signInWithScopes } from '../_support/session-scopes';
import { createBillingDisabledModel } from '../billing/billing.scenarios';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
  createManyFeaturesCatalogModel,
} from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// The Features of the product, read: the list that searches, filters and sorts what the console
// read whole, the page of one Feature with its details and its lifecycle, and its timeline, which
// the API pages. The dates are the world's, in UTC.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

// The Features of the default scenario as the API lists them, newest created first.
const NEWEST_FIRST = [
  'Scheduled reports',
  'Saved views',
  'Dashboard widgets',
  'AI summaries',
  'CSV export',
  'Dark mode',
  'Single sign-on',
  'Slack digest',
  'Audit log',
  FEATURES.longNameAndTwentyTags.name,
  'Legacy XML export',
];

/** The periods a row of the timeline prints, from the target before to the target after. */
const periodsOf = (entry: ReturnType<FeatureCatalogDriver['entries']>) =>
  entry
    .locator('[data-target-period]')
    .evaluateAll((labels) =>
      labels.map((label) => label.getAttribute('data-target-period')),
    );

/** The stages a row of the timeline prints its targets at. */
const targetStagesOf = (entry: ReturnType<FeatureCatalogDriver['entries']>) =>
  entry
    .locator('[data-target-stage]')
    .evaluateAll((labels) =>
      labels.map((label) => label.getAttribute('data-target-stage')),
    );

test.describe('the list of Features', () => {
  test('is reached from the Features entry of the Catalog and lists every Feature, newest first', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);
    const features = new FeatureCatalogDriver(page);
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await nav.gotoShell();
    await nav.open();
    await nav.entry('Features').click();

    await expect(page).toHaveURL('/catalog/features');
    await features.expectListLoaded();
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
    await features.expectNames(NEWEST_FIRST.slice(0, 10));
    await features.showRowsPerPage(20);
    await features.expectNames(NEWEST_FIRST);
  });

  test('puts the Features in the breadcrumbs and in the title of the tab', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const breadcrumbs = page.getByRole('navigation', { name: 'breadcrumb' });
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoList();

    await expect(
      breadcrumbs.getByRole('link', { name: 'Catalog' }),
    ).toHaveAttribute('href', '/catalog');
    await expect(
      breadcrumbs.getByText('Features', { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveTitle('Features · Catalog · Kaiten');
  });

  test('says of each Feature its slug, its stage, its target, its tags and two dates', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoList();
    await features.showRowsPerPage(20);

    const sso = features.row('Single sign-on');
    await expect(sso).toContainText('single-sign-on');
    await expect(features.stageOf('Single sign-on')).toHaveAttribute(
      'data-stage',
      'BETA',
    );
    await expect(features.stageOf('Single sign-on')).toHaveText('Beta');
    await expect(
      features
        .targetOf('Single sign-on')
        .locator('[data-target-stage="GA"][data-target-period="2026-Q2"]'),
    ).toContainText('Generally available');
    await expect(features.targetOf('Single sign-on')).toContainText('Q2 2026');
    await expect(features.tagsOf('Single sign-on')).toContainText('enterprise');
    await expect(features.tagsOf('Single sign-on')).toContainText('security');
    // Since it reached Beta, and since it was created.
    await expect(sso).toContainText('Feb 2, 2026');
    await expect(sso).toContainText('Nov 3, 2025');

    // A Feature with no target says so, and one with no tag leaves a dash.
    await expect(features.targetOf('Scheduled reports')).toHaveText(
      'No target',
    );
    await expect(features.tagsOf('Scheduled reports')).toHaveText('—');
    // The first tags and a "+n" for the rest: twenty tags are two chips and +18.
    await expect(
      features.tagsOf(FEATURES.longNameAndTwentyTags.name),
    ).toContainText('+18');
    await expect(
      features.tagsOf(FEATURES.longNameAndTwentyTags.name).locator('.truncate'),
    ).toHaveText(['access', 'admin']);
  });

  test('searches by name and by slug', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await features.search('SIGN');
    await features.expectNames(['Single sign-on']);

    // Only the slug of Slack digest has this: its name has a space where the slug has a hyphen.
    await features.search('slack-dig');
    await features.expectNames(['Slack digest']);

    await features.search('');
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
  });

  test('narrows to the stages picked, any of them', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await features.filterByStages('Beta');

    await features.expectChips(['Stage: Beta']);
    await features.expectNames([
      'Dashboard widgets',
      'Single sign-on',
      FEATURES.longNameAndTwentyTags.name,
    ]);

    await features.filterByStages('Archived');

    await features.expectNames([
      'Dashboard widgets',
      'Single sign-on',
      'Slack digest',
      FEATURES.longNameAndTwentyTags.name,
    ]);

    await features.reset().click();

    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
  });

  test('narrows to the tags picked, among the tags of the Features read', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await features.filterByTags('security');

    await features.expectNames([
      'Single sign-on',
      'Audit log',
      FEATURES.longNameAndTwentyTags.name,
    ]);

    await features.filterByTags('export', 'slack');

    // Any of the tags, not all of them: a Feature that carries one is enough.
    await features.expectNames([
      'CSV export',
      'Single sign-on',
      'Slack digest',
      'Audit log',
      FEATURES.longNameAndTwentyTags.name,
      'Legacy XML export',
    ]);
  });

  test('says so, with the way back, when a search hides every Feature', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await features.search('nothing like this');

    await expect(features.filteredEmpty()).toContainText('No feature matches');
    await features.filteredEmpty().getByRole('button').click();

    await expect(features.filteredEmpty()).toHaveCount(0);
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
  });

  test('sorts by stage along the lifecycle, either way', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await features.showRowsPerPage(20);

    await features.sortBy('Stage');

    // Planned first, then Alpha, Beta, Generally available, Deprecated and Archived; the
    // Features of one stage stay in the API's order.
    await features.expectNames([
      'Scheduled reports',
      'Saved views',
      'Dark mode',
      'AI summaries',
      'Dashboard widgets',
      'Single sign-on',
      FEATURES.longNameAndTwentyTags.name,
      'CSV export',
      'Audit log',
      'Legacy XML export',
      'Slack digest',
    ]);

    await features.sortBy('Stage');

    await features.expectNames([
      'Slack digest',
      'Legacy XML export',
      'CSV export',
      'Audit log',
      'Dashboard widgets',
      'Single sign-on',
      FEATURES.longNameAndTwentyTags.name,
      'AI summaries',
      'Scheduled reports',
      'Saved views',
      'Dark mode',
    ]);
  });

  test('sorts by the end of the target period, the Features with none last either way', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await features.showRowsPerPage(20);
    const withoutTarget = [
      'Scheduled reports',
      'Dashboard widgets',
      'CSV export',
      'Dark mode',
      'Slack digest',
      'Audit log',
      'Legacy XML export',
    ];

    await features.sortBy('Target');

    // May 2026, Q2 2026, H2 2026 and 2027.
    await features.expectNames([
      'Saved views',
      'Single sign-on',
      FEATURES.longNameAndTwentyTags.name,
      'AI summaries',
      ...withoutTarget,
    ]);

    await features.sortBy('Target');

    await features.expectNames([
      'AI summaries',
      FEATURES.longNameAndTwentyTags.name,
      'Single sign-on',
      'Saved views',
      ...withoutTarget,
    ]);
  });

  test('sorts by name and by date', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await features.showRowsPerPage(20);

    await features.sortBy('Name');

    await expect
      .poll(async () => (await features.names()).slice(0, 3))
      .toEqual(['AI summaries', 'Audit log', 'CSV export']);

    // Since the stage was reached, latest first: AI summaries reached Alpha on March 23, and
    // Dashboard widgets reached Beta on March 16, after Scheduled reports was created.
    await features.sortBy('Since');

    await expect
      .poll(async () => (await features.names()).slice(0, 3))
      .toEqual(['AI summaries', 'Dashboard widgets', 'Scheduled reports']);
  });

  test('opens a Feature from its row', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await features.open('Dark mode');

    await expect(page).toHaveURL('/catalog/features/dark-mode');
    await features.expectPageLoaded('Dark mode');
  });

  test('says where a Feature comes from when the organization has none', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());

    await features.gotoList();

    await expect(features.empty()).toContainText('No feature yet');
    await expect(features.empty()).toContainText(
      'A feature is something your product promises, ships or retires.',
    );
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(features.searchField()).toHaveCount(0);
  });

  test('lists all 230 Features of an organization, which no single request reads', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const reads = recordWrites(page, /^\/api\/features$/, ['GET']);
    await installFeatureCatalogAppMocks(page, createManyFeaturesCatalogModel());

    await features.gotoList();

    await expect(features.records()).toHaveText('Showing 1-10 of 230 records');
    // Two reads of 200 rows at most: the first, and the next page of the cursor it gave.
    const [first, next] = reads.map((read) => new URLSearchParams(read.search));
    expect(reads).toHaveLength(2);
    expect(first?.get('limit')).toBe('200');
    expect(first?.get('cursor')).toBeNull();
    expect(next?.get('limit')).toBe('200');
    expect(next?.get('cursor')).not.toBeNull();

    // The oldest of them are in the second read, and are found as the others are.
    await features.search('Shared dashboards');
    await features.expectNames(['Shared dashboards']);
    await features.search('');
    await features.showRowsPerPage(50);
    await page.getByRole('button', { exact: true, name: '5' }).click();
    await expect(features.records()).toHaveText(
      'Showing 201-230 of 230 records',
    );
  });

  test('is shown to a session that holds only read:features, and refused with the scope it lacks to one that holds none', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await signInWithScopes(page, ['read:features']);
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    await signInWithScopes(page, ['read:customers']);
    await page.goto('/catalog/features');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Restricted access' }),
    ).toBeVisible();
    await expect(
      page.getByText('missing required scope: read:features'),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /try again/i })).toHaveCount(
      0,
    );
  });
});

test.describe('the page of a Feature', () => {
  test('names who created it and who last changed it, a different person each', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const { name, slug } = FEATURES.gaWithRelease;
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(slug, name);

    const details = features.detailsCard();
    await expect(features.field(details, 'Created by')).toContainText(
      'Ada Lovelace',
    );
    await expect(features.field(details, 'Updated by')).toContainText(
      'Grace Hopper',
    );
  });

  test('shows its details and its lifecycle', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    const { name, slug } = FEATURES.targetPostponedTwice;
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(slug, name);

    await expect(features.header().locator('[data-stage]')).toHaveText('Beta');
    await expect(features.header()).toContainText(
      "Let a customer's people sign in with their own identity provider.",
    );
    const details = features.detailsCard();
    await expect(features.field(details, 'Slug')).toContainText(slug);
    await expect(features.field(details, 'Description')).toContainText(
      "Let a customer's people sign in with their own identity provider.",
    );
    await expect(features.field(details, 'Tags')).toContainText('enterprise');
    await expect(features.field(details, 'Tags')).toContainText('security');
    await expect(features.field(details, 'Created')).toContainText(
      'Nov 3, 2025, 09:00 AM',
    );
    await expect(features.field(details, 'Updated')).toContainText(
      'Mar 9, 2026, 01:00 PM',
    );
    await expect(features.field(details, 'Created by')).toContainText(
      'Ada Lovelace',
    );
    await expect(features.field(details, 'Updated by')).toContainText(
      'Ada Lovelace',
    );
    const lifecycle = features.lifecycleCard();
    await expect(features.field(lifecycle, 'Stage')).toContainText('Beta');
    await expect(features.field(lifecycle, 'Stage')).toContainText(
      'Since Feb 2, 2026',
    );
    await expect(
      features
        .field(lifecycle, 'Target')
        .locator('[data-target-stage="GA"][data-target-period="2026-Q2"]'),
    ).toContainText('Generally available');
    await expect(features.field(lifecycle, 'Target')).toContainText('Q2 2026');
  });

  test('puts the Feature in the breadcrumbs, under the Features, and in the title of the tab', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const breadcrumbs = page.getByRole('navigation', { name: 'breadcrumb' });
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature('single-sign-on', 'Single sign-on');

    await expect(
      breadcrumbs.getByRole('link', { name: 'Features' }),
    ).toHaveAttribute('href', '/catalog/features');
    await expect(
      breadcrumbs.getByText('Single sign-on', { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveTitle(
      'Single sign-on · Features · Catalog · Kaiten',
    );
  });

  test('shows a Feature with nothing optional: a description to add, no tags and no target', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const { name, slug } = FEATURES.noDescriptionNoTag;
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(slug, name);

    await expect(features.header().locator('[data-stage]')).toHaveText(
      'Planned',
    );
    const details = features.detailsCard();
    // A session that may write is offered to add the description the Feature has none of.
    await expect(features.field(details, 'Description')).toContainText(
      'Add a description',
    );
    await expect(features.field(details, 'Tags')).toContainText('No tags');
    await expect(
      features.field(features.lifecycleCard(), 'Target'),
    ).toContainText('No target');
    await features.expectEntryCount(1);
  });

  test('holds the description of a Feature to two lines in its header and gives it whole in its details', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const { name, slug } = FEATURES.longNameAndTwentyTags;
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(slug, name);

    const description = features.field(features.detailsCard(), 'Description');
    await expect(description).toContainText(
      'and a role can be previewed before it is applied.',
    );
    const subtitle = features.header().locator('p.line-clamp-2');
    await expect(subtitle).toBeVisible();
    const clamped = await subtitle.evaluate(
      (element) => element.scrollHeight > element.clientHeight,
    );
    expect(clamped).toBe(true);
    await expect(features.field(features.detailsCard(), 'Tags')).toContainText(
      'workspaces',
    );
  });

  test('shows the page that is not found for a Feature that does not exist, with the way back to the Features', async ({
    page,
  }) => {
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await page.goto('/catalog/features/does-not-exist');

    await expect(page.getByText('Page not found')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Back to Features' }),
    ).toHaveAttribute('href', '/catalog/features');
  });
});

test.describe('the timeline of a Feature', () => {
  test('tells how a Feature was created and moved, newest first, with the target set at its creation above it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const { name, slug } = FEATURES.targetPostponedTwice;
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(slug, name);

    await features.expectEntryCount(7);
    // The entries are an ordered list the page names after them.
    await expect(page.getByRole('list', { name: 'Timeline' })).toBeVisible();
    // The creation is the last: it left no stage before it, and it is at Planned.
    const created = features.entriesOfKind('created');
    await expect(created).toHaveCount(1);
    await expect(created).toContainText('Created at stage');
    await expect(created.locator('[data-stage]')).toHaveText('Planned');
    await expect(created).toContainText('by Ada Lovelace');
    await expect(features.entries().last()).toHaveAttribute(
      'data-kind',
      'created',
    );
    // The target set with it shares its instant and stands above it, as the API orders them.
    await expect(features.entries().nth(5)).toHaveAttribute(
      'data-change',
      'set',
    );
    await expect(
      features.entryAt('2025-11-03T09:00:00.000Z', 0),
    ).toHaveAttribute('data-change', 'set');
    await expect(
      features.entryAt('2025-11-03T09:00:00.000Z', 1),
    ).toHaveAttribute('data-kind', 'created');
    // A move between two stages, with who made it and the note it was given.
    const moved = features.entriesOfKind('moved');
    await expect(moved).toHaveCount(2);
    await expect(moved.first()).toContainText('Moved from');
    await expect(moved.first().locator('[data-stage]')).toHaveText([
      'Alpha',
      'Beta',
    ]);
    await expect(moved.first()).toContainText('by Grace Hopper');
    await expect(moved.first()).toContainText('“SAML first, OIDC next.”');
    await expect(moved.last().locator('[data-stage]')).toHaveText([
      'Planned',
      'Alpha',
    ]);
  });

  test('reads each move of a target by where its period ends: set, postponed, brought forward, changed and removed', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    // The target of Single sign-on: Q1 2026, postponed to Q2 then to Q3, then brought back to Q2.
    await features.gotoFeature('single-sign-on', 'Single sign-on');
    const set = features.entriesOfChange('set');
    await expect(set).toContainText('Target set');
    expect(await periodsOf(set)).toEqual(['2026-Q1']);
    expect(await targetStagesOf(set)).toEqual(['GA']);
    const postponed = features.entriesOfChange('postponed');
    await expect(postponed).toHaveCount(2);
    await expect(postponed.first()).toContainText('Target postponed');
    expect(await periodsOf(postponed.first())).toEqual(['2026-Q2', '2026-Q3']);
    expect(await periodsOf(postponed.last())).toEqual(['2026-Q1', '2026-Q2']);
    const broughtForward = features.entriesOfChange('broughtForward');
    await expect(broughtForward).toContainText('Target brought forward');
    expect(await periodsOf(broughtForward)).toEqual(['2026-Q3', '2026-Q2']);
    await expect(features.entries().first()).toHaveAttribute(
      'data-change',
      'broughtForward',
    );

    // AI summaries aimed at Beta in Q2 2026 and now aims at General availability in 2027: a change.
    await features.gotoFeature('ai-summaries', 'AI summaries');
    const changed = features.entriesOfChange('changed');
    await expect(changed).toContainText('Target changed');
    expect(await targetStagesOf(changed)).toEqual(['BETA', 'GA']);
    expect(await periodsOf(changed)).toEqual(['2026-Q2', '2027']);

    // CSV export had its target taken off, and says what it was.
    await features.gotoFeature('csv-export', 'CSV export');
    const removed = features.entriesOfChange('removed');
    await expect(removed).toContainText('Target removed');
    await expect(removed).toContainText('(was');
    expect(await periodsOf(removed)).toEqual(['2026-Q1']);
    expect(await targetStagesOf(removed)).toEqual(['BETA']);
  });

  test('links the Release a change of stage came with, and writes a Release that was deleted as plain text', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature('csv-export', 'CSV export');

    const withRelease = features.entriesOfKind('moved').first();
    await expect(withRelease).toContainText('with release v1.3.0');
    await expect(
      withRelease.getByRole('link', { name: 'v1.3.0' }),
    ).toHaveAttribute('href', '/releases/release-1-3-0');
    await expect(withRelease).toContainText('“Shipped with 1.3.0.”');

    await features.gotoFeature(
      FEATURES.archivedWithDeletedRelease.slug,
      FEATURES.archivedWithDeletedRelease.name,
    );

    const deleted = features
      .entriesOfKind('moved')
      .filter({ hasText: 'with release' });
    await expect(deleted).toHaveCount(1);
    await expect(deleted).toContainText('with release v1.2.0');
    await expect(deleted.getByRole('link')).toHaveCount(0);
  });

  test('says of a Release linked to a Feature that it was, with a link to its page', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const { name, slug } = FEATURES.carriedEntry;
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(slug, name);

    const linked = features.entriesOfKind('releaseLink');
    await expect(linked).toHaveCount(1);
    await expect(linked).toHaveText(
      /^Mar 25, 2026, 09:00 AM\s*Linked to release v1\.4\.0\s*by Ada Lovelace$/,
    );
    await expect(linked.getByRole('link', { name: 'v1.4.0' })).toHaveAttribute(
      'href',
      '/releases/release-1-4-0',
    );
    // It is the newest, and the stages before it read as they do.
    await expect(features.entries().first()).toHaveAttribute(
      'data-kind',
      'releaseLink',
    );
    await expect(features.entriesOfKind('moved')).toHaveCount(2);
  });

  test('reads a history of 125 entries a page at a time, to its end and in the order the API gave', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const reads = recordWrites(
      page,
      /^\/api\/features\/report-builder\/history$/,
      ['GET'],
    );
    await installFeatureCatalogAppMocks(
      page,
      createLongHistoryFeatureCatalogModel(),
    );

    await features.gotoFeature('report-builder', 'Report builder');

    await features.expectEntryCount(50);
    await features.loadMore().click();
    await features.expectEntryCount(100);
    await features.loadMore().click();
    await features.expectEntryCount(125);
    await expect(features.loadMore()).toHaveCount(0);

    // The creation closes it, and no entry moved: the dates never rise down the list.
    await expect(features.entries().last()).toHaveAttribute(
      'data-kind',
      'created',
    );
    const instants = await features
      .timeline()
      .locator('time')
      .evaluateAll((times) =>
        times.map((time) => time.getAttribute('datetime') ?? ''),
      );
    expect(instants).toEqual(
      [...instants].sort((a, b) => a.localeCompare(b)).reverse(),
    );
    expect(new Set(instants).size).toBeLessThan(instants.length);
    // Each read asked for fifty entries, the next ones with the cursor the last page gave.
    const queries = reads.map((read) => new URLSearchParams(read.search));
    expect(queries.map((query) => query.get('limit'))).toEqual([
      '50',
      '50',
      '50',
    ]);
    expect(queries[0]?.get('cursor')).toBeNull();
    expect(queries[1]?.get('cursor')).not.toBeNull();
    expect(queries[2]?.get('cursor')).not.toBeNull();
    expect(queries[2]?.get('cursor')).not.toBe(queries[1]?.get('cursor'));
  });
});
