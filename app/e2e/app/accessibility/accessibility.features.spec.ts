import { expect, test } from '../_support/app-test';
import {
  expectNoAccessibilityViolations,
  settle,
  useLightTheme,
} from '../_support/assertions/accessibility';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import {
  createEmptyFeatureCatalogModel,
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
} from '../feature-catalog/feature-catalog.scenarios';

// The Features as a person who cannot use a mouse or a screen meets them: no violation on the
// list, whatever it shows, nor on the page of a Feature and its timeline, in either theme, and a
// scrolled page that a keyboard reaches.

async function expectAccessibleInBothThemes(
  page: import('@playwright/test').Page,
) {
  await settle(page);
  await expectNoAccessibilityViolations(page);

  await useLightTheme(page);
  await expectNoAccessibilityViolations(page);
}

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
