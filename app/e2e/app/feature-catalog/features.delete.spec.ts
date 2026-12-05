import {
  expect,
  expectErrorToast,
  expectToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { delayRequests } from '../_support/assertions/requests';
import { expectNoToast } from '../_support/assertions/toast';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { signInWithScopes } from '../_support/session-scopes';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// A Feature that never left Planned is deleted, from its page or from its row, after a
// confirmation that says what goes with it. One that left Planned is history: it cannot be
// deleted, and says so, and is archived. The model answers as the API does, and a race with
// another person is played by changing the model after the page has read it.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const SCHEDULED = FEATURES.noDescriptionNoTag;
const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const DARK_MODE = FEATURES.backToPlanned;

const LEFT_PLANNED_REASON =
  'This feature has already left Planned once: it can only be archived.';
const ARCHIVED_REASON =
  'An archived feature stays as history and cannot be deleted.';
const LEFT_PLANNED_DETAIL =
  'Feature "saved-views" has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED';

test.describe('deleting a Feature from its page', () => {
  test('asks first, says what goes with the Feature, deletes it and leaves the list without it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
    await expect(lifecycle.deleteButton()).toBeVisible();
    // The Feature can be deleted, so it is not offered to be archived.
    await expect(lifecycle.archiveButton()).toHaveCount(0);

    await lifecycle.deleteButton().click();

    const dialog = lifecycle.deleteDialog();
    await expect(dialog).toBeVisible();
    await expect(
      dialog.getByRole('heading', { name: 'Delete Scheduled reports?' }),
    ).toBeVisible();
    await expect(dialog).toContainText(
      'Its history is deleted with it, and its slug becomes free for another feature. This cannot be undone.',
    );
    // Nothing was sent by asking.
    expect(writes).toEqual([]);
    await lifecycle.confirmDelete();

    await expectToast(page, 'Feature deleted successfully');
    await expect(page).toHaveURL('/catalog/features');
    await features.expectListLoaded();
    await expect(features.row(SCHEDULED.name)).toHaveCount(0);
    // Eleven Features before, with a pager; ten after, which a page holds: the list was read again.
    await expect(features.rows()).toHaveCount(10);
    await expect(features.records()).toHaveCount(0);
    expect(await features.names()).not.toContain(SCHEDULED.name);
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: '/api/features/scheduled-reports',
      },
    ]);
  });

  test('leaves a list that has lost the Feature at once, though reading the list again is slow', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    // Every read of the list is held back: a list that was only marked stale would still hold
    // the deleted Feature until the read behind it landed.
    await delayRequests(page, {
      methods: ['GET'],
      ms: 800,
      pathname: /^\/api\/features$/,
    });
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await features.showRowsPerPage(20);
    await features.open(SCHEDULED.name);
    await features.expectPageLoaded(SCHEDULED.name);

    await lifecycle.deleteButton().click();
    await lifecycle.confirmDelete();

    await expect(page).toHaveURL('/catalog/features');
    await features.expectListLoaded();
    // The rows are there before the names are read: an undrawn table holds no name either.
    await expect(features.rows().first()).toBeVisible();
    expect(await features.names()).not.toContain(SCHEDULED.name);
  });

  test('sends nothing when it is cancelled, and stays on the page', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);

    await lifecycle.deleteButton().click();
    await lifecycle
      .deleteDialog()
      .getByRole('button', { name: 'Cancel' })
      .click();

    await expect(lifecycle.deleteDialog()).toHaveCount(0);
    await expect(page).toHaveURL('/catalog/features/scheduled-reports');
    await expectNoToast(page);
    expect(writes).toEqual([]);
    // The focus is back on the button that asked.
    await expect(lifecycle.deleteButton()).toBeFocused();
  });

  test('frees the slug: another Feature can take it, and the page of the first is no more', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
    await lifecycle.deleteButton().click();
    await lifecycle.confirmDelete();
    await features.expectListLoaded();

    // The page of a Feature that is gone is not found.
    await page.goto('/catalog/features/scheduled-reports');
    await expect(page.getByText('Page not found')).toBeVisible();

    // And its slug is free: a new Feature takes it, and is not refused for it.
    await page.goto('/catalog/features/new');
    await form.expectDialogOpen('New Feature');
    await form.nameField().fill('Scheduled reports');
    await expect(form.slugField()).toHaveValue('scheduled-reports');
    await form.submitButton('Create Feature').click();

    await features.expectPageLoaded('Scheduled reports');
    await expect(page).toHaveURL('/catalog/features/scheduled-reports');
    await features.expectEntryCount(1);
  });
});

test.describe('deleting a Feature from its row', () => {
  test('offers it for a Feature that never left Planned, asks first, and removes the row', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await expect(lifecycle.rowDeleteButton(SAVED_VIEWS.name)).toBeVisible();
    await expect(lifecycle.rowDeleteButton(SCHEDULED.name)).toBeVisible();

    await lifecycle.rowDeleteButton(SAVED_VIEWS.name).click();

    await expect(
      lifecycle
        .deleteDialog()
        .getByRole('heading', { name: 'Delete Saved views?' }),
    ).toBeVisible();
    // The click of the dialog is not a click on the row: the list is still the page.
    await expect(page).toHaveURL('/catalog/features');
    await lifecycle.confirmDelete();

    await expectToast(page, 'Feature deleted successfully');
    await expect(features.row(SAVED_VIEWS.name)).toHaveCount(0);
    await expect(features.row(SCHEDULED.name)).toBeVisible();
    await expect(page).toHaveURL('/catalog/features');
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: '/api/features/saved-views',
      },
    ]);
  });

  test('sends nothing when it is cancelled, and keeps the row', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await lifecycle.rowDeleteButton(SAVED_VIEWS.name).click();
    await lifecycle
      .deleteDialog()
      .getByRole('button', { name: 'Cancel' })
      .click();

    await expect(lifecycle.deleteDialog()).toHaveCount(0);
    await expect(features.row(SAVED_VIEWS.name)).toBeVisible();
    expect(writes).toEqual([]);
  });
});

test.describe('a Feature that left Planned', () => {
  test('offers no Delete on its page, and Archive in its place', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    // It came back to Planned, which the API still counts as having left it.
    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);

    await expect(
      features.header().locator('[data-stage="PLANNED"]'),
    ).toBeVisible();
    await expect(lifecycle.deleteButton()).toHaveCount(0);
    await expect(lifecycle.archiveButton()).toBeVisible();
  });

  test('has the delete of its row disabled for each Feature that cannot be deleted, and says why on hover, in the words of the console', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    // Planned again and at GA: they left Planned, and can only be archived. An archived Feature
    // has nothing left to be done to it: its reason is its own.
    const archived = FEATURES.archivedWithDeletedRelease.name;
    for (const [name, reason] of [
      [DARK_MODE.name, LEFT_PLANNED_REASON],
      [FEATURES.createdAtGa.name, LEFT_PLANNED_REASON],
      [archived, ARCHIVED_REASON],
    ]) {
      await lifecycle.expectRowDeleteForbidden(name, reason);
      await expect(lifecycle.rowDeleteButton(name)).toHaveCount(0);
    }
    await expect(lifecycle.rowDeleteForbidden(SAVED_VIEWS.name)).toHaveCount(0);
    // A disabled button takes no pointer: the tooltip is on what wraps it.
    for (const [name, reason] of [
      [DARK_MODE.name, LEFT_PLANNED_REASON],
      [archived, ARCHIVED_REASON],
    ]) {
      await lifecycle.rowDeleteForbidden(name).locator('xpath=..').hover();
      await expect(
        page.getByRole('tooltip', { exact: true, name: reason }),
      ).toHaveText(reason);
    }
  });
});

test.describe('a Feature that leaves Planned while its delete is being asked for', () => {
  test('is refused in a toast, in the API’s words, and the page offers Archive where it offered Delete', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);
    await expect(lifecycle.deleteButton()).toBeVisible();

    // Another person moves the Feature to Alpha after this page read it: it can only be archived.
    model.changeFeatureStage('saved-views', { stage: 'ALPHA' });
    await updateMswMocks(page, 'featureCatalog', model);
    await lifecycle.deleteButton().click();
    await lifecycle.confirmDelete();

    await expectErrorToast(page, LEFT_PLANNED_DETAIL);
    // The page was read again: it is at Alpha, and offers what the Feature allows.
    await expect(
      features.header().locator('[data-stage="ALPHA"]'),
    ).toBeVisible();
    await expect(lifecycle.archiveButton()).toBeVisible();
    await expect(lifecycle.deleteButton()).toHaveCount(0);
    await expect(page).toHaveURL('/catalog/features/saved-views');
  });

  test('is refused the same way from its row, which then says it can only be archived', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoList();
    await expect(lifecycle.rowDeleteButton(SAVED_VIEWS.name)).toBeVisible();

    model.changeFeatureStage('saved-views', { stage: 'ALPHA' });
    await updateMswMocks(page, 'featureCatalog', model);
    await lifecycle.rowDeleteButton(SAVED_VIEWS.name).click();
    await lifecycle.confirmDelete();

    await expectErrorToast(page, LEFT_PLANNED_DETAIL);
    await lifecycle.expectRowDeleteForbidden(
      SAVED_VIEWS.name,
      LEFT_PLANNED_REASON,
    );
    await expect(lifecycle.rowDeleteButton(SAVED_VIEWS.name)).toHaveCount(0);
    await expect(features.stageOf(SAVED_VIEWS.name)).toHaveAttribute(
      'data-stage',
      'ALPHA',
    );
    await expect(features.row(SAVED_VIEWS.name)).toBeVisible();
  });

  test('says a Feature deleted meanwhile is gone, in the API’s words', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoList();

    model.deleteFeature('saved-views');
    await updateMswMocks(page, 'featureCatalog', model);
    await lifecycle.rowDeleteButton(SAVED_VIEWS.name).click();
    await lifecycle.confirmDelete();

    await expectErrorToast(page, 'Feature "saved-views" not found');
    // The list was read again: the row is no more.
    await expect(features.row(SAVED_VIEWS.name)).toHaveCount(0);
  });
});

test.describe('the controls of a session that may only read', () => {
  test('are not drawn: no Delete, no Archive, no reason', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await signInWithScopes(page, ['read:features']);

    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();
    await expect(
      page.getByRole('button', { name: /^(Delete|Change stage of) / }),
    ).toHaveCount(0);

    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
    await expect(lifecycle.deleteButton()).toHaveCount(0);
    await expect(lifecycle.archiveButton()).toHaveCount(0);
    await expect(lifecycle.changeStageButton()).toHaveCount(0);
  });
});
