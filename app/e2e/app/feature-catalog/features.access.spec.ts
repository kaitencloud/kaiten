import {
  expect,
  expectErrorToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { expectNoToast } from '../_support/assertions/toast';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
} from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// Who may see and do what to the Features, by the scopes of the token. The console reads the
// claims of the token to draw the controls a session may use: a session that only reads is
// offered nothing that writes, and a session that may write is offered it all. What the API
// refuses a session is `features.access-refusals`, and what a change of stage can name, which is a
// matter of a scope of its own, is `features.access-releases`.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const SCHEDULED = FEATURES.noDescriptionNoTag;
const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const DARK_MODE = FEATURES.backToPlanned;
const SSO = FEATURES.targetPostponedTwice;
const SLACK_DIGEST = FEATURES.archivedWithDeletedRelease;

// Two tokens that read every Feature and write none: the one a role made for the Features
// carries, and the wildcard of a role that only looks.
const READERS = [
  { scopes: SESSION_SCOPES.featuresReader, who: 'holds read:features only' },
  {
    scopes: SESSION_SCOPES.readsEverything,
    who: 'holds read:* and no scope to write',
  },
] as const;

// Three tokens that write them: the scopes of a role that curates the Features, the one scope
// that covers reading as well, and the scopes of everything.
const WRITERS = [
  {
    scopes: SESSION_SCOPES.featuresEditor,
    who: 'holds read:features and write:features',
  },
  {
    scopes: SESSION_SCOPES.featuresWriteOnly,
    who: 'holds write:features alone, which covers reading',
  },
  { scopes: SESSION_SCOPES.admin, who: 'holds read:* and write:*' },
] as const;

for (const { scopes, who } of READERS) {
  test.describe(`a session that ${who}`, () => {
    test.beforeEach(async ({ page }) => {
      await signInWithScopes(page, scopes);
    });

    test('reads the list and narrows it, and no row and no toolbar offers anything that writes', async ({
      page,
    }) => {
      const features = new FeatureCatalogDriver(page);
      await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

      await features.gotoList();

      await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
      await features.search('dark');
      await features.expectNames([DARK_MODE.name]);
      await expect(features.stageOf(DARK_MODE.name)).toHaveText('Planned');
      await features.search('');
      await features.filterByStages('Beta');
      await features.expectNames([
        'Dashboard widgets',
        SSO.name,
        FEATURES.longNameAndTwentyTags.name,
      ]);
      // The rows are what a reader has: the link to the Feature, and not one button.
      const rows = await features.rows().count();
      await expect(features.rows().getByRole('link')).toHaveCount(rows);
      await expect(features.rows().getByRole('button')).toHaveCount(0);
      await expect(features.createLink()).toHaveCount(0);
      await expect(
        page.getByRole('columnheader', { name: 'Actions' }),
      ).toHaveCount(0);
      await features.expectRowActions(SSO.name, []);
    });

    test('is sent away from the address of the dialog that creates a Feature, with a word on why, finds the page under an old edit address, and writes nothing', async ({
      page,
    }) => {
      const features = new FeatureCatalogDriver(page);
      const form = new FeatureFormDriver(page);
      const writes = recordWrites(page, WRITES);
      await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

      await page.goto('/catalog/features/new');
      await expect(page).toHaveURL('/catalog/features');
      await features.expectListLoaded();
      await expectErrorToast(page, "You don't have access to this action.");

      // An old link to the edit dialog is the page: a Feature is edited in place, and a reader
      // is offered no editor there.
      await page.goto(`/catalog/features/${SSO.slug}?mode=configure`);
      await features.expectPageLoaded(SSO.name);
      for (const editor of features.editors()) {
        await expect(editor).toHaveCount(0);
      }

      await form.expectDialogClosed();
      expect(writes).toEqual([]);
    });
  });
}

test.describe('a session that holds read:features only, on the page of a Feature', () => {
  test.beforeEach(async ({ page }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresReader);
  });

  test('reads it whatever stage it is at, its header naming it and offering nothing to do', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    // One that can be deleted, one that can only be archived, one that is archived already:
    // each offers a writer another set of controls, and a reader none.
    for (const { name, slug } of [SCHEDULED, SSO, SLACK_DIGEST]) {
      await features.gotoFeature(slug, name);

      await expect(
        features.field(features.detailsCard(), 'Slug'),
      ).toContainText(slug);
      await expect(features.timeline()).toBeVisible();
      await features.expectHeaderActions([]);
      // Its values are plain text: the title names the Feature, and no value is a button.
      await expect(features.title().getByRole('button')).toHaveCount(0);
      for (const editor of features.editors()) {
        await expect(editor).toHaveCount(0);
      }
    }
  });

  test('reads a timeline of 125 entries to its end, a page at a time', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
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
    await features.expectHeaderActions([]);
  });

  test('has no way to start the first Feature of an organization that has none, and is told what a Feature is', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());

    await features.gotoList();

    await expect(features.empty()).toContainText(
      'A feature is something your product promises, ships or retires.',
    );
    await expect(features.createLink()).toHaveCount(0);
    await expect(features.empty().getByRole('link')).toHaveCount(0);
  });
});

for (const { scopes, who } of WRITERS) {
  test.describe(`a session that ${who}`, () => {
    test.beforeEach(async ({ page }) => {
      await signInWithScopes(page, scopes);
    });

    test('is offered the creation, the actions of every row and the controls of every page', async ({
      page,
    }) => {
      const features = new FeatureCatalogDriver(page);
      await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

      await features.gotoList();

      await expect(features.createLink()).toBeVisible();
      await expect(
        page.getByRole('columnheader', { name: 'Actions' }),
      ).toBeVisible();
      // A Feature that can be deleted, one that left Planned, one that is archived.
      await features.expectRowActions(SAVED_VIEWS.name, [
        'Change stage of Saved views',
        'Delete Saved views',
      ]);
      await features.expectRowActions(DARK_MODE.name, [
        'Change stage of Dark mode',
        'Delete Dark mode',
      ]);
      await features.expectRowActions(SLACK_DIGEST.name, [
        'Change stage of Slack digest',
        'Delete Slack digest',
      ]);

      // The header offers a way out of a Feature one at a time: Delete while it can be, else Archive.
      await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
      await features.expectHeaderActions(['Change stage', 'Delete']);
      await features.gotoFeature(SSO.slug, SSO.name);
      await features.expectHeaderActions(['Change stage', 'Archive']);
      await features.gotoFeature(SLACK_DIGEST.slug, SLACK_DIGEST.name);
      await features.expectHeaderActions(['Change stage']);
      // Each value of the page is edited where it is shown.
      for (const editor of features.editors()) {
        await expect(editor).toBeVisible();
      }
    });

    test('opens the dialog that creates a Feature from its address, and finds the page, its values to edit, under an old edit address', async ({
      page,
    }) => {
      const features = new FeatureCatalogDriver(page);
      const form = new FeatureFormDriver(page);
      await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

      await form.gotoNew();
      await form.nameField().fill('Smart search');
      await expect(form.submitButton('Create Feature')).toBeEnabled();
      await page.goto(`/catalog/features/${SAVED_VIEWS.slug}?mode=configure`);

      await features.expectPageLoaded(SAVED_VIEWS.name);
      await form.expectDialogClosed();
      await expect(features.nameEditor()).toBeVisible();
      await expectNoToast(page);
    });
  });
}

test.describe('a session that may write the Features of an organization that has none', () => {
  test('is offered the first one in the empty state', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await signInWithScopes(page, SESSION_SCOPES.featuresEditor);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());

    await features.gotoList();

    await expect(
      features.empty().getByRole('link', { name: 'Create Feature' }),
    ).toBeVisible();
    await form.openCreateDialog();
  });
});
