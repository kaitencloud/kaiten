import { devices } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { settle } from '../_support/assertions/accessibility';
import {
  expectInside,
  expectNoHorizontalScroll,
  expectOnScreen,
  expectScrollsInside,
  expectReachable,
} from '../_support/assertions/layout';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
  createUnusualValuesFeatureCatalogModel,
  UNUSUAL_FEATURES,
} from '../feature-catalog/feature-catalog.scenarios';
import { FEATURES } from '../feature-catalog/feature-catalog.world';

// The Features on the narrowest phone the screens are checked at: the list and the page of a Feature
// keep the width of the screen, a table too wide for it scrolls inside its card, and what a person
// presses stays within reach, on the screen or a scroll away, and a tap does what a click does. The
// dialogs are `mobile.features-dialogs`.

const WIDTH = 375;

test.use({
  ...devices['Pixel 5'],
  locale: 'en-US',
  timezoneId: 'UTC',
  viewport: { height: 812, width: WIDTH },
});

const SCHEDULED = FEATURES.noDescriptionNoTag;
const SSO = FEATURES.targetPostponedTwice;
const DARK_MODE = FEATURES.backToPlanned;

test.describe('the list of Features, on the narrowest phone', () => {
  test('keeps the width of the screen, its table scrolling inside its card, and its toolbar and its pager within reach', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogWorld(page);

    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectScrollsInside(page.getByRole('table'));
    await expectOnScreen(page, features.searchField());
    await expectOnScreen(
      page,
      page.getByRole('button', { exact: true, name: 'Filter' }),
    );
    await expectOnScreen(
      page,
      page.getByRole('button', { exact: true, name: 'Columns' }),
    );
    await expectOnScreen(page, features.createLink());
    await expectReachable(page, features.records());
    await expectReachable(
      page,
      page.getByRole('button', { exact: true, name: 'Next' }),
    );
  });

  test('brings the actions of a row within reach by scrolling its table, and a tap on them does what a click does', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    // The actions are the last column of a table that is wider than the screen: out of sight until
    // the card scrolls, and the card scrolls to them.
    const changeStage = lifecycle.rowChangeStageButton(DARK_MODE.name);
    expect(
      await changeStage.boundingBox().then((box) => box?.x ?? 0),
    ).toBeGreaterThan(WIDTH);
    await expectReachable(page, changeStage);
    await expectOnScreen(page, features.rowEditLink(DARK_MODE.name));
    await expectOnScreen(page, lifecycle.rowDeleteForbidden(DARK_MODE.name));
    await expectNoHorizontalScroll(page, WIDTH);

    await changeStage.tap();

    await lifecycle.expectStageDialogOpen();
    await expectOnScreen(page, lifecycle.stageDialog());
  });

  test('keeps the width of the screen where the organization has no Feature, its way to create one within reach', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());

    await features.gotoList();
    await expect(features.empty()).toBeVisible();
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectOnScreen(page, features.empty());
    await expectReachable(page, features.createLink());
  });

  test('keeps the width of the screen where a name and its slug have no place to break', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(
      page,
      createUnusualValuesFeatureCatalogModel(),
    );

    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectScrollsInside(page.getByRole('table'));
  });

  test('keeps the width of the screen where a search keeps no row, and the way back is a scroll of the table away, which a tap takes', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogWorld(page);
    await features.gotoList();
    await expect(features.rows().first()).toBeVisible();

    await features.search('introuvable');
    await expect(features.filteredEmpty()).toBeVisible();
    await settle(page);

    // The message is a row of the table, which scrolls inside its card: the page does not.
    await expectNoHorizontalScroll(page, WIDTH);
    const clear = features
      .filteredEmpty()
      .getByRole('button', { name: 'Clear the filters' });
    await expectReachable(page, clear);
    await clear.tap();

    await expect(features.filteredEmpty()).toHaveCount(0);
    await expect(features.rows().first()).toBeVisible();
  });
});

test.describe('the page of a Feature, on the narrowest phone', () => {
  test('keeps the width of the screen, its actions in its header, its cards and its timeline in it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);

    await features.gotoFeature(SSO.slug, SSO.name);
    await features.expectEntryCount(7);
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    for (const control of [
      lifecycle.changeStageButton(),
      features.editLink(),
      lifecycle.archiveButton(),
    ]) {
      await expectOnScreen(page, control);
      await expectInside(features.header(), control);
    }
    await expectOnScreen(page, features.detailsCard());
    await expectOnScreen(page, features.lifecycleCard());
    await expectOnScreen(page, features.timeline());
  });

  test('keeps the actions of a Feature that can be deleted in its header, and a tap on Edit opens the dialog', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page);
    await installFeatureCatalogWorld(page);

    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
    await settle(page);

    for (const control of [
      lifecycle.changeStageButton(),
      features.editLink(),
      lifecycle.deleteButton(),
    ]) {
      await expectOnScreen(page, control);
      await expectInside(features.header(), control);
    }
    await features.editLink().tap();
    await form.expectDialogOpen('Edit Feature');
  });

  test('keeps the width of the screen for a long name and a long description, and for values with no place to break', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(
      page,
      createUnusualValuesFeatureCatalogModel(),
    );

    await features.gotoFeature(
      UNUSUAL_FEATURES.oddEntries.slug,
      UNUSUAL_FEATURES.oddEntries.name,
    );
    await settle(page);
    await expectNoHorizontalScroll(page, WIDTH);

    await features.gotoFeature(
      UNUSUAL_FEATURES.unbroken.slug,
      UNUSUAL_FEATURES.unbroken.name,
    );
    await expect(features.entries().first()).toBeVisible();
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectOnScreen(page, features.detailsCard());
    await expectOnScreen(page, features.timeline());
  });

  test('keeps the width of the screen for a Feature with twenty tags and a name of several lines', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(
      FEATURES.longNameAndTwentyTags.slug,
      FEATURES.longNameAndTwentyTags.name,
    );
    await settle(page);

    await expectNoHorizontalScroll(page, WIDTH);
    await expectOnScreen(page, features.header());
    await expectOnScreen(page, features.detailsCard());
    await expectOnScreen(page, features.lifecycleCard());
  });

  test('has Load more within reach at the foot of the entries it has read, and a tap on it reads the next page', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(
      page,
      createLongHistoryFeatureCatalogModel(),
    );

    await features.gotoFeature('report-builder', 'Report builder');
    await features.expectEntryCount(50);
    await expectReachable(page, features.loadMore());
    await features.loadMore().tap();

    await features.expectEntryCount(100);
    await expectNoHorizontalScroll(page, WIDTH);
    await expectReachable(page, features.loadMore());
  });
});
