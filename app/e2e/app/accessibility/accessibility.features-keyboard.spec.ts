import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createFeatureCatalogModel } from '../feature-catalog/feature-catalog.scenarios';
import { FEATURES } from '../feature-catalog/feature-catalog.world';

// The Features without a mouse: the whole list page is used from the keyboard alone, one key at a
// time, each of which is asserted: where the focus goes with Tab and Shift+Tab, and what Enter and
// Space do on a link, a button and a list of choices. The form that creates a Feature has its own
// spec, `accessibility.features-keyboard-form`.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const SCHEDULED = FEATURES.noDescriptionNoTag;
const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const DARK_MODE = FEATURES.backToPlanned;

test.describe('the list of Features, from the keyboard alone', () => {
  test('is walked with Tab from the search to the first rows, in the order of the page, and back with Shift+Tab', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    // The toolbar, the region that holds the table, the headers that sort it, and then each row: its
    // Feature, and what can be done to it.
    const walk = [
      page.getByRole('button', { exact: true, name: 'Filter' }),
      page.getByRole('button', { exact: true, name: 'Columns' }),
      features.createLink(),
      features.tableRegion(),
      features.sortButton('Name'),
      features.sortButton('Stage'),
      features.sortButton('Target'),
      features.sortButton('Since'),
      features.sortButton('Created'),
      features.link(SCHEDULED.name),
      lifecycle.rowChangeStageButton(SCHEDULED.name),
      features.rowEditLink(SCHEDULED.name),
      lifecycle.rowDeleteButton(SCHEDULED.name),
      features.link(SAVED_VIEWS.name),
    ];

    await features.searchField().focus();
    await expect(features.searchField()).toBeFocused();
    for (const [step, control] of walk.entries()) {
      await page.keyboard.press('Tab');
      await expect(control, `Tab ${step + 1}`).toBeFocused();
    }
    for (const [step, control] of [
      ...walk.slice(0, -1).reverse(),
      features.searchField(),
    ].entries()) {
      await page.keyboard.press('Shift+Tab');
      await expect(control, `Shift+Tab ${step + 1}`).toBeFocused();
    }
  });

  test('is searched, filtered, sorted and paged with the keys of a keyboard, and its columns are chosen', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    // Typing narrows the rows, and Backspace gives them back.
    await features.searchField().focus();
    await page.keyboard.type('single');
    await features.expectNames(['Single sign-on']);
    for (let key = 0; key < 'single'.length; key += 1) {
      await page.keyboard.press('Backspace');
    }
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');

    // Tab reaches Filter, Enter opens its menu on the first field, Enter opens its choices, the arrows
    // move through them and Enter picks one: Escape closes the editor, and the chip is the filter.
    await page.keyboard.press('Tab');
    await expect(
      page.getByRole('button', { exact: true, name: 'Filter' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('option', { exact: true, name: 'Stage' }),
    ).toHaveAttribute('data-highlighted', '');
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('option', { exact: true, name: 'Planned' }),
    ).toHaveAttribute('data-highlighted', '');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('option', { exact: true, name: 'Beta' }),
    ).toHaveAttribute('data-highlighted', '');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await features.expectChips(['Stage: Beta']);
    await features.expectNames([
      'Dashboard widgets',
      'Single sign-on',
      FEATURES.longNameAndTwentyTags.name,
    ]);
    await features.reset().focus();
    await page.keyboard.press('Enter');
    await expect(features.chips()).toHaveCount(0);
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');

    // The column chooser: Space opens it on the first column, the arrows move, Space shows or hides a
    // column, Escape closes it and gives the focus back to its button.
    const columns = page.getByRole('button', { exact: true, name: 'Columns' });
    await columns.focus();
    await page.keyboard.press('Space');
    await expect(
      page.getByRole('menuitemcheckbox', { name: 'Stage' }),
    ).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(
      page.getByRole('menuitemcheckbox', { name: 'Target' }),
    ).toBeFocused();
    await page.keyboard.press('Space');
    await expect(
      page.getByRole('menuitemcheckbox', { name: 'Target' }),
    ).toHaveAttribute('aria-checked', 'false');
    await expect(
      page.getByRole('columnheader', { name: 'Target' }),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(
      page.getByRole('button', { name: 'Columns, 1 hidden' }),
    ).toBeFocused();

    // Enter sorts a column from the start, Space reverses it: the state is on the header.
    const stage = page.getByRole('columnheader', { name: /Stage/ });
    await features.sortButton('Stage').focus();
    await page.keyboard.press('Enter');
    await expect(stage).toHaveAttribute('aria-sort', 'ascending');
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
    ]);
    await page.keyboard.press('Space');
    await expect(stage).toHaveAttribute('aria-sort', 'descending');
    await expect(features.rows().first()).toContainText('Slack digest');

    // The pager: Space on Next reads the next page, Shift+Tab walks back to the page buttons.
    await page.getByRole('button', { exact: true, name: 'Next' }).focus();
    await page.keyboard.press('Space');
    await expect(features.records()).toHaveText('Showing 11-11 of 11 records');
    await page.keyboard.press('Shift+Tab');
    await expect(
      page.getByRole('button', { exact: true, name: '2' }),
    ).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(
      page.getByRole('button', { exact: true, name: '1' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
  });

  test('opens a Feature with Enter on its link, and its dialog of a new Feature with Enter on the link that creates one', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    await features.createLink().focus();
    await page.keyboard.press('Enter');
    await form.expectDialogOpen('New Feature');
    await expect(page).toHaveURL('/catalog/features/new');
    await page.keyboard.press('Escape');
    await form.expectDialogClosed();
    await expect(features.createLink()).toBeFocused();

    await features.link(SAVED_VIEWS.name).focus();
    await page.keyboard.press('Enter');

    await features.expectPageLoaded(SAVED_VIEWS.name);
    await expect(page).toHaveURL(`/catalog/features/${SAVED_VIEWS.slug}`);
  });

  test('moves a Feature from its row with the keyboard alone: Space opens the dialog, the choices, the Release, the note and the button are reached with Tab', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    // The dialog names the Releases of the organization: their model is served beside the Features'.
    await installFeatureCatalogWorld(page);
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    await lifecycle.rowChangeStageButton(DARK_MODE.name).focus();
    await page.keyboard.press('Space');

    // Dark mode is at Planned: the focus starts on the first stage that can be chosen, and the stages
    // that follow are one Tab apart.
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.stageChoice('Alpha')).toBeFocused();
    await page.keyboard.press('Space');
    await expect(lifecycle.stageChoice('Alpha')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    for (const stage of [
      'Beta',
      'Generally available',
      'Deprecated',
      'Archived',
    ]) {
      await page.keyboard.press('Tab');
      await expect(lifecycle.stageChoice(stage), stage).toBeFocused();
    }
    await page.keyboard.press('Tab');
    await expect(
      lifecycle.stageDialog().getByRole('button', { name: /^Release/ }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(lifecycle.stageNoteField()).toBeFocused();
    await page.keyboard.type('Back in the alpha.');
    await page.keyboard.press('Tab');
    await expect(
      lifecycle.stageDialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(lifecycle.saveStageButton()).toBeFocused();
    await page.keyboard.press('Enter');

    await lifecycle.expectStageDialogClosed();
    await expectToast(page, 'Stage changed to Alpha');
    expect(writes.map(({ body }) => body)).toEqual([
      { note: 'Back in the alpha.', stage: 'ALPHA' },
    ]);
    await expect(features.stageOf(DARK_MODE.name)).toHaveAttribute(
      'data-stage',
      'ALPHA',
    );
    await expect(lifecycle.rowChangeStageButton(DARK_MODE.name)).toBeFocused();
  });

  test('deletes a Feature from its row with the keyboard alone: Space asks first, the focus starts on Cancel, Tab reaches Delete', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    await lifecycle.rowDeleteButton(SAVED_VIEWS.name).focus();
    await page.keyboard.press('Space');

    // What cannot be undone starts on the button that undoes nothing.
    await expect(lifecycle.deleteDialog()).toBeVisible();
    const cancel = lifecycle
      .deleteDialog()
      .getByRole('button', { name: 'Cancel' });
    await expect(cancel).toBeFocused();
    expect(writes).toEqual([]);
    await page.keyboard.press('Tab');
    await expect(
      lifecycle.deleteDialog().getByRole('button', { name: 'Delete' }),
    ).toBeFocused();
    await page.keyboard.press('Enter');

    await expectToast(page, 'Feature deleted successfully');
    await expect(features.row(SAVED_VIEWS.name)).toHaveCount(0);
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: `/api/features/${SAVED_VIEWS.slug}`,
      },
    ]);
  });

  test('opens the dialog that changes a Feature with Enter on the edit link of its row, and Escape leaves it on that link, in the list', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    await features.rowEditLink(SAVED_VIEWS.name).focus();
    await page.keyboard.press('Enter');

    await form.expectDialogOpen('Edit Feature');
    await expect(form.nameField()).toBeFocused();
    await expect(form.nameField()).toHaveValue(SAVED_VIEWS.name);
    await page.keyboard.press('Escape');
    await form.expectDialogClosed();
    // The dialog goes back to where it was opened from: the list, with the link in its row.
    await expect(page).toHaveURL('/catalog/features');
    await expect(features.rowEditLink(SAVED_VIEWS.name)).toBeFocused();
  });
});
