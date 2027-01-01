import { expect, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// The columns of the list of Features: which can be hidden, how the date of creation sorts, and
// what the "+n" of the tags says when it is read and not only counted.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

test.describe('the columns of the list of Features', () => {
  test('are chosen from the Columns button: any but the name can be hidden, and Reset shows them all again', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    const headers = page.getByRole('columnheader');
    await expect(headers.filter({ hasText: 'Created' })).toHaveCount(1);

    await page.getByRole('button', { name: 'Columns' }).click();

    // The name is the one a person cannot hide, so it is not offered.
    await expect(
      page.getByRole('menuitemcheckbox', { name: 'Name' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('menuitemcheckbox', { name: 'Created' }),
    ).toBeChecked();
    await page.getByRole('menuitemcheckbox', { name: 'Created' }).click();
    await page.keyboard.press('Escape');

    await expect(headers.filter({ hasText: 'Created' })).toHaveCount(0);
    await expect(headers.filter({ hasText: 'Name' })).toHaveCount(1);

    await page.getByRole('button', { name: /Columns/ }).click();
    await page.getByRole('menuitem', { name: 'Reset' }).click();

    await expect(headers.filter({ hasText: 'Created' })).toHaveCount(1);
  });

  test('sort by the date of creation, the latest first and then the earliest', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await features.showRowsPerPage(20);

    await features.sortBy('Created');

    await expect
      .poll(async () => (await features.names()).slice(0, 2))
      .toEqual(['Scheduled reports', 'Saved views']);

    await features.sortBy('Created');

    // The first of the Features is the oldest: Role-based access control was created in August
    // 2025, and Legacy XML export before it.
    await expect
      .poll(async () => (await features.names())[0])
      .toBe('Legacy XML export');
  });

  test('name the tags a "+n" stands for, in a tooltip', async ({ page }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList();
    await features.showRowsPerPage(20);

    await features
      .tagsOf(FEATURES.longNameAndTwentyTags.name)
      .getByText('+18')
      .hover();

    // The first two tags are chips; the tooltip lists the eighteen others, beginning with the third.
    const tooltip = page.getByRole('tooltip');
    await expect(tooltip).toContainText('audit');
    await expect(tooltip).not.toContainText('access');
  });
});
