import { expect, test } from '../_support/app-test';
import {
  expectAccessibleInBothThemes,
  expectDialogAccessible,
} from '../_support/assertions/accessibility';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { signInWithScopes } from '../_support/session-scopes';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
} from '../feature-catalog/feature-catalog.scenarios';

// The Features as a person who cannot use a mouse or a screen meets them: no violation on the
// list, whatever it shows, nor on the page of a Feature and its timeline, nor in the dialogs that
// create and change one, nor in the one that moves it to another stage and the confirmation of
// a delete, in either theme, and a scrolled page that a keyboard reaches.

test.describe('accessibility of the list of Features', () => {
  test('has no WCAG A/AA violations in either theme', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none either with a filter set, or where a search keeps no row', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await features.filterByStages('Beta');
    await features.expectChips(['Stage: Beta']);
    await expectAccessibleInBothThemes(page);

    await features.search('nothing like this');
    await expect(features.filteredEmpty()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none in an organization with no Feature', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());

    await features.gotoList();
    await expect(features.empty()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('names the search and the sortable columns, and a stage is told in words', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await expect(features.searchField()).toHaveAccessibleName(/./);
    await features.sortBy('Stage');
    await expect(
      page.getByRole('columnheader', { name: 'Stage' }),
    ).toHaveAttribute('aria-sort', 'ascending');
    // A badge is its word and its icon, never its colour alone.
    await expect(features.stageOf('Dark mode')).toHaveText('Planned');
  });
});

test.describe('accessibility of the page of a Feature', () => {
  test('has no WCAG A/AA violations in either theme, with a timeline of every kind of row', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature('single-sign-on', 'Single sign-on');
    await features.expectEntryCount(7);

    await expectAccessibleInBothThemes(page);
  });

  test('has none for a Feature with nothing optional, nor for one whose Release was deleted or whose entry has no kind this build knows', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature('scheduled-reports', 'Scheduled reports');
    await expectAccessibleInBothThemes(page);

    await features.gotoFeature('slack-digest', 'Slack digest');
    await expectAccessibleInBothThemes(page);

    await features.gotoFeature('dashboard-widgets', 'Dashboard widgets');
    await expectAccessibleInBothThemes(page);
  });

  test('has none for a long history read a page further, nor for a refusal of the next page', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createLongHistoryFeatureCatalogModel();
    model.setNextProblem('listFeatureHistory', {
      after: 1,
      code: 'ListFeatureHistory.Unavailable',
      detail: 'The next entries could not be read right now.',
      status: 503,
    });
    await installFeatureCatalogAppMocks(page, model);

    await features.gotoFeature('report-builder', 'Report builder');
    await features.loadMore().click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expectAccessibleInBothThemes(page);

    await features.loadMore().click();
    await features.expectEntryCount(100);
    await expectAccessibleInBothThemes(page);
  });

  test('is a scrolled region that a keyboard reaches, named by the Feature, though no link or button is in it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await page.setViewportSize({ width: 1280, height: 480 });

    await features.gotoFeature('single-sign-on', 'Single sign-on');
    const region = page.getByRole('region', { name: 'Single sign-on' });
    await expect(region).toHaveAttribute('tabindex', '0');
    expect(
      await region.evaluate(
        (element) => element.scrollHeight > element.clientHeight,
      ),
    ).toBe(true);

    await region.focus();
    await page.keyboard.press('PageDown');

    // The page scrolls smoothly, so the position is read until it has moved.
    await expect
      .poll(() => region.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
  });
});

test.describe('accessibility of the dialogs of a Feature', () => {
  test('has no WCAG A/AA violations in the dialog that creates one, in either theme, and holds the focus until Escape closes it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();

    await form.openCreateDialog();
    await expectAccessibleInBothThemes(page);

    await expectDialogAccessible(page, form.dialog());
    await expect(page).toHaveURL('/catalog/features');
  });

  test('has none with tags, a target and the refusal of a tag, in either theme', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().fill('Smart search');
    await form.addTags('search', 'beta');
    await form.aimAt({
      index: 'Q2',
      stage: 'Generally available',
      unit: 'Quarter',
      year: '2027',
    });
    await form.tagsInput().fill('Not valid');
    await form.tagsInput().press('Enter');
    await expect(form.tagRefusal()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none with the slug that another Feature has refused on the slug, in either theme', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.nameField().fill('Dark mode');
    await form.submitButton('Create Feature').click();
    await expect(form.slugTaken()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none with the suggestions of the tags open', async ({ page }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await form.gotoNew();

    await form.tagsInput().fill('secu');
    await expect(
      page.getByRole('option', { exact: true, name: 'security' }),
    ).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none on the page of a Feature with the editor of its tags open, in either theme', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature('saved-views', 'Saved views');

    const editor = await features.inline().open('Edit tags');
    await expect(
      editor.getByRole('button', { name: 'Remove productivity' }),
    ).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('names every field of the dialog, and the remove button of each tag', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await form.gotoNew();
    await form.addTags('export');

    for (const field of [
      form.nameField(),
      form.slugField(),
      form.descriptionField(),
      form.tagsInput(),
      form.targetStageSelect(),
    ]) {
      await expect(field).toHaveAccessibleName(/./);
    }
    await expect(form.removeTagButton('export')).toHaveAccessibleName(
      'Remove export',
    );
    await expect(form.tagsInput()).toHaveAccessibleDescription(
      /Press Enter or a comma to add a tag/,
    );
  });
});

test.describe('accessibility of the change of stage and of the delete', () => {
  test('has no WCAG A/AA violations in the dialog of a change of stage, in either theme, and holds the focus until Escape closes it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature('single-sign-on', 'Single sign-on');

    await lifecycle.changeStageButton().click();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.releaseField()).toBeVisible();
    await expectAccessibleInBothThemes(page);

    await expectDialogAccessible(page, lifecycle.stageDialog());
    await expect(page).toHaveURL('/catalog/features/single-sign-on');
  });

  test('has none with a stage, a Release and a note, and with the list of the Releases open', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature('single-sign-on', 'Single sign-on');
    await lifecycle.changeStageButton().click();

    await lifecycle.stageChoice('Generally available').click();
    await lifecycle.chooseRelease('v1.4.0');
    await lifecycle.stageNoteField().fill('Shipped with 1.4.0.');
    await expectAccessibleInBothThemes(page);

    await lifecycle.releaseField('v1.4.0').click();
    await expect(page.getByRole('option').first()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none in the dialog opened by Archive, nor from a row of the list', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature('single-sign-on', 'Single sign-on');

    await lifecycle.archiveButton().click();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.releaseField()).toBeVisible();
    await expectAccessibleInBothThemes(page);

    await page.keyboard.press('Escape');
    await features.gotoList();
    await lifecycle.rowChangeStageButton('Dark mode').click();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.releaseField()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none for the result and its warning, which take the focus, in either theme', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature('dark-mode', 'Dark mode');
    await lifecycle.changeStageButton().click();

    await lifecycle.moveTo('Generally available');

    await expect(lifecycle.stageWarnings()).toBeVisible();
    await expect(
      lifecycle
        .stageDialog()
        .getByRole('heading', { name: 'Stage changed to Generally available' }),
    ).toBeFocused();
    await expectAccessibleInBothThemes(page);
  });

  test('has none where a Release that is gone is refused on its field, in either theme', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.ReleaseNotFound',
      detail: 'Release "release-1-4-0" not found',
      status: 404,
    });
    await installFeatureCatalogWorld(page, model);
    await features.gotoFeature('single-sign-on', 'Single sign-on');
    await lifecycle.changeStageButton().click();

    await lifecycle.moveTo('Generally available', { release: 'v1.4.0' });

    await expect(
      lifecycle.stageDialog().getByText('This release no longer exists'),
    ).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none where the session cannot list the Releases, which the dialog says in their place', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await signInWithScopes(page, ['read:features', 'write:features']);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature('single-sign-on', 'Single sign-on');

    await lifecycle.changeStageButton().click();

    await expect(lifecycle.releaseUnavailable()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none in the confirmation of a delete, from the page and from a row, in either theme, and holds the focus', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature('scheduled-reports', 'Scheduled reports');

    await lifecycle.deleteButton().click();
    await expect(lifecycle.deleteDialog()).toBeVisible();
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, lifecycle.deleteDialog());

    await features.gotoList();
    await lifecycle.rowDeleteButton('Saved views').click();
    await expect(lifecycle.deleteDialog()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none in the list with its row actions, and in the page of a Feature that cannot be deleted', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const reason =
      'This feature has already left Planned once: it can only be archived.';
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoList();
    await expect(lifecycle.rowDeleteForbidden('Dark mode')).toBeVisible();
    // A screen reader hears the reason with the name of the button.
    await lifecycle.expectRowDeleteForbidden('Dark mode', reason);
    await expectAccessibleInBothThemes(page);

    // The reason is read by whoever focuses the disabled button's wrapper, not only by a pointer.
    await lifecycle.rowDeleteForbidden('Dark mode').locator('xpath=..').focus();
    await expect(page.getByRole('tooltip')).toHaveText(reason);
    await expectAccessibleInBothThemes(page);
  });

  test('names each control of the page and of a row, and the group of stages', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature('single-sign-on', 'Single sign-on');

    for (const control of [
      lifecycle.changeStageButton(),
      lifecycle.archiveButton(),
      ...features.editors(),
    ]) {
      await expect(control).toHaveAccessibleName(/./);
    }
    // Each value edited in place is described by what its button does.
    await expect(features.descriptionEditor()).toHaveAccessibleDescription(
      'Edit description',
    );
    await lifecycle.changeStageButton().click();
    await expect(lifecycle.stageGroup()).toHaveAccessibleName('New stage');
    await expect(lifecycle.stageChoice('Beta')).toHaveAccessibleName(
      'Beta Current stage',
    );
    await expect(lifecycle.stageNoteField()).toHaveAccessibleName('Note');
  });
});
