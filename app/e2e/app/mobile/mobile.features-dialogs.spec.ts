import { devices } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { settle } from '../_support/assertions/accessibility';
import {
  expectNoHorizontalScroll,
  expectOnScreen,
  expectReachable,
} from '../_support/assertions/layout';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { FEATURES } from '../feature-catalog/feature-catalog.world';

// Each dialog of a Feature on the narrowest phone the screens are checked at: it fits the screen, the
// page behind it keeps its width, its buttons are within reach, a scroll of its panel away, and a tap
// does what a click does.

const WIDTH = 375;

test.use({
  ...devices['Pixel 5'],
  locale: 'en-US',
  timezoneId: 'UTC',
  viewport: { height: 812, width: WIDTH },
});

const WRITES = /^\/api\/features(\/.*)?$/;

const SCHEDULED = FEATURES.noDescriptionNoTag;
const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const DARK_MODE = FEATURES.backToPlanned;

test.describe('the dialogs of a Feature, on the narrowest phone', () => {
  test('the dialog that creates a Feature fits the screen with a target, tags and the refusal of a tag, and its button is within reach', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoList();
    await features.createLink().tap();
    await form.expectDialogOpen('New Feature');
    await settle(page);

    await expectOnScreen(page, form.dialog());
    await expectNoHorizontalScroll(page, WIDTH);
    await form.nameField().fill('Smart search');
    await form.addTags('search', 'beta', 'early-access', 'reporting', 'docs');
    await form.aimAt({
      index: 'Q2',
      stage: 'Generally available',
      unit: 'Quarter',
      year: '2027',
    });
    await form.tagsInput().fill('Not valid');
    await form.tagsInput().press('Enter');
    await expect(form.tagRefusal()).toBeVisible();
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    for (const control of [
      form.nameField(),
      form.tagsInput(),
      form.targetStageSelect(),
      form.unitSelect(),
      form.yearField(),
      form.indexSelect('Quarter'),
    ]) {
      await expectReachable(page, control);
    }
    await expectReachable(page, form.tagRefusal());
    await form.tagsInput().fill('');
    await form.tagsInput().press('Escape');
    const create = form.submitButton('Create Feature');
    await expectReachable(page, create);
    await create.tap();

    await features.expectPageLoaded('Smart search');
    expect(writes).toHaveLength(1);
  });

  test('the editor of the target of a Feature fits the screen, with its button within reach', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogWorld(page);

    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);
    await settle(page);
    const editor = await features.openTargetEditor();

    await expectOnScreen(page, editor);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(page, features.targetSelect(editor, 'Target stage'));
    await expectReachable(
      page,
      editor.getByRole('button', { exact: true, name: 'Save' }),
    );
  });

  test('the dialog of a change of stage fits the screen at each step, and a tap picks a stage and sends it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);
    await lifecycle.changeStageButton().tap();
    await lifecycle.expectStageDialogOpen();
    await expect(lifecycle.releaseField()).toBeVisible();
    await settle(page);

    await expectOnScreen(page, lifecycle.stageDialog());
    await expectOnScreen(page, lifecycle.stageGroup());
    await expectNoHorizontalScroll(page, WIDTH);
    for (const stage of ['Alpha', 'Generally available', 'Archived']) {
      await expectReachable(page, lifecycle.stageChoice(stage));
    }
    await lifecycle.stageChoice('Generally available').tap();
    await lifecycle.releaseField().tap();
    await expect(page.getByRole('option').first()).toBeVisible();
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectOnScreen(page, page.getByRole('option').first());
    await page.keyboard.press('Escape');
    await expectReachable(page, lifecycle.stageNoteField());
    await expectReachable(page, lifecycle.saveStageButton());
    await lifecycle.saveStageButton().tap();

    // Moved to GA with no Release, it raises a warning: the result and the button that closes it.
    await expect(lifecycle.stageWarnings()).toBeVisible();
    await settle(page);
    await expectOnScreen(page, lifecycle.stageDialog());
    await expectOnScreen(page, lifecycle.stageWarnings());
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(page, lifecycle.doneButton());
    await lifecycle.doneButton().tap();
    await lifecycle.expectStageDialogClosed();
    expect(writes.map(({ body }) => body)).toEqual([{ stage: 'GA' }]);
    await expect(features.header().locator('[data-stage="GA"]')).toBeVisible();
  });

  test('the confirmation of a delete fits the screen, and a tap on Delete deletes', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
    await lifecycle.deleteButton().tap();
    await expect(lifecycle.deleteDialog()).toBeVisible();
    await settle(page);

    await expectOnScreen(page, lifecycle.deleteDialog());
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(
      page,
      lifecycle.deleteDialog().getByRole('button', { name: 'Cancel' }),
    );
    const confirm = lifecycle
      .deleteDialog()
      .getByRole('button', { name: 'Delete' });
    await expectReachable(page, confirm);
    await confirm.tap();

    await expectToast(page, 'Feature deleted successfully');
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: `/api/features/${SCHEDULED.slug}`,
      },
    ]);
  });
});
