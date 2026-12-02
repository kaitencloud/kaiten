import { expect, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import {
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
} from './feature-catalog.scenarios';

// What the screens of the Features say when the API refuses a read: the list and the Feature
// that the page cannot be drawn without are the error of the route, with a way to ask again,
// and the timeline, which reads its own feed, says it where it stands and leaves the rest of
// the page as it is.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

test.describe('a refused read of the Features', () => {
  test('is the error of the page, which asks again when it is told to', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('listFeatures', {
      code: 'ListFeatures.Unavailable',
      detail: 'The Features could not be listed right now.',
      status: 503,
    });
    await installFeatureCatalogAppMocks(page, model);

    await page.goto('/catalog/features');

    await expect(page.getByRole('alert')).toContainText(
      'The Features could not be listed right now.',
    );
    await expect(features.rows()).toHaveCount(0);

    await page.getByRole('button', { name: 'Try Again' }).click();

    await features.expectListLoaded();
    await expect(features.records()).toHaveText('Showing 1-10 of 11 records');
  });

  test('is the error of the page for a Feature too, and the list stays one click away', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('getFeature', {
      detail: 'The Feature could not be read right now.',
      status: 503,
    });
    await installFeatureCatalogAppMocks(page, model);

    await page.goto('/catalog/features/dark-mode');

    await expect(page.getByRole('alert')).toContainText(
      'The Feature could not be read right now.',
    );

    await page.getByRole('button', { name: 'Try Again' }).click();

    await features.expectPageLoaded('Dark mode');
  });
});

test.describe('a refused read of the timeline', () => {
  test('says so in its card, with the API words and a way to ask again, and leaves the page as it is', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('listFeatureHistory', {
      code: 'ListFeatureHistory.Unavailable',
      detail: 'The history could not be read right now.',
      status: 503,
    });
    await installFeatureCatalogAppMocks(page, model);

    await features.gotoFeature('single-sign-on', 'Single sign-on');

    // The details and the lifecycle are there; the card of the timeline carries the refusal.
    await expect(features.field(features.detailsCard(), 'Slug')).toContainText(
      'single-sign-on',
    );
    await expect(features.timelineError()).toContainText(
      'The history could not be read right now.',
    );
    await expect(features.entries()).toHaveCount(0);

    await features
      .timelineError()
      .getByRole('button', { name: 'Retry' })
      .click();

    await features.expectEntryCount(7);
    await expect(features.timelineError()).toHaveCount(0);
  });

  test('shows a refusal of the next page under the entries read, which stay, and reads it when asked again', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createLongHistoryFeatureCatalogModel();
    // The first page goes through, and the next one is refused once.
    model.setNextProblem('listFeatureHistory', {
      after: 1,
      code: 'ListFeatureHistory.Unavailable',
      detail: 'The next entries could not be read right now.',
      status: 503,
    });
    await installFeatureCatalogAppMocks(page, model);

    await features.gotoFeature('report-builder', 'Report builder');
    await features.expectEntryCount(50);
    await features.loadMore().click();

    await expect(
      page.getByRole('alert').filter({
        hasText: 'The next entries could not be read right now.',
      }),
    ).toBeVisible();
    await features.expectEntryCount(50);
    await expect(features.loadMore()).toBeEnabled();

    await features.loadMore().click();

    await features.expectEntryCount(100);
  });
});
