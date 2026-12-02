import { expect, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { startInLanguage } from '../_support/language';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import {
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
} from './feature-catalog.scenarios';

// The states of the timeline that a model has to be armed for, read in French: the next page and
// "Charger plus", and a refusal of a page, whose title is the console's and whose detail is the
// API's.

test.use({ timezoneId: 'UTC' });

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

test.describe('the timeline of a Feature, in French', () => {
  test('the timeline: "Charger plus" reads the next page, and a refused page is said in French', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createLongHistoryFeatureCatalogModel();
    // The first page goes through, and the next one is refused once, with no word of its own.
    model.setNextProblem('listFeatureHistory', {
      after: 1,
      detail: 'Les entrées suivantes sont indisponibles.',
      status: 503,
    });
    await installFeatureCatalogAppMocks(page, model);

    await features.gotoFeature('report-builder', 'Report builder');

    await features.expectEntryCount(50);
    const more = page.getByRole('button', { name: 'Charger plus' });
    await more.click();
    await expect(page.getByRole('alert')).toContainText(
      'La chronologie n’a pas pu être lue',
    );
    await expect(page.getByRole('alert')).toContainText(
      'Les entrées suivantes sont indisponibles.',
    );
    await features.expectEntryCount(50);

    await more.click();

    await features.expectEntryCount(100);
  });

  test('the timeline: a refused first page says so in French, with a way to ask again', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('listFeatureHistory', { status: 503, detail: '' });
    await installFeatureCatalogAppMocks(page, model);

    await features.gotoFeature('single-sign-on', 'Single sign-on');

    await expect(features.timelineError()).toContainText(
      'La chronologie n’a pas pu être lue',
    );
    await features
      .timelineError()
      .getByRole('button', { name: 'Réessayer' })
      .click();

    await features.expectEntryCount(7);
  });
});
