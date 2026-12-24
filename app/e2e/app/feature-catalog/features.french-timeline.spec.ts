import { expect, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { startInLanguage } from '../_support/language';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { expectReadInFrench, writtenByTheApi } from './feature-catalog.french';
import {
  createFeatureCatalogModel,
  createLongHistoryFeatureCatalogModel,
} from './feature-catalog.scenarios';

// The timeline in French: the entries a default scenario holds that no other test reads, and the
// states of the timeline that a model has to be armed for, read in French: the next page and
// "Charger plus", with what it announces, and a refusal of a page, whose title is the console's and
// whose detail is the API's.

test.use({ timezoneId: 'UTC' });

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

test.describe('the timeline of a Feature, in French', () => {
  test('the timeline: a target that changed stage, a Release that was deleted, a Release linked, and the dates', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature('ai-summaries', 'AI summaries');
    const changed = features.entriesOfChange('changed');
    await expect(changed).toContainText('Cible modifiée');
    await expect(changed.locator('[data-stage]')).toHaveText([
      'Bêta',
      'Disponible',
    ]);
    await expect(changed.locator('time')).toHaveText('24 mars 2026, 11:30');

    // The Release was deleted: the entry keeps its version, as text, with nothing to follow.
    await features.gotoFeature('slack-digest', 'Slack digest');
    const moved = features.entryAt('2026-01-12T11:00:00.000Z');
    await expect(moved).toContainText('avec la release v1.2.0');
    await expect(moved.getByRole('link')).toHaveCount(0);

    // A link to a Release is a sentence, the version a link to the page of the Release.
    await features.gotoFeature('dashboard-widgets', 'Dashboard widgets');
    const linked = features.entriesOfKind('releaseLink');
    await expect(linked).toHaveText(
      /^25 mars 2026, 09:00\s*Lié à la release v1\.4\.0\s*par Ada Lovelace$/,
    );
    await expect(linked.getByRole('link', { name: 'v1.4.0' })).toHaveAttribute(
      'href',
      '/releases/release-1-4-0',
    );
  });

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
    // What came is said in a live region, in French, and the page read after "Charger plus" holds
    // no key and no English.
    await expect(
      page
        .getByRole('status')
        .filter({ hasText: '50 entrées de plus chargées. 100 au total.' }),
    ).toHaveCount(1);
    await expectReadInFrench(page.locator('main'), writtenByTheApi(model));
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
