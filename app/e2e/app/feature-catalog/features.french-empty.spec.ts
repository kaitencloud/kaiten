import { expect, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { startInLanguage } from '../_support/language';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { expectReadInFrench } from './feature-catalog.french';
import { createEmptyFeatureCatalogModel } from './feature-catalog.scenarios';

// An organization with no Feature, read in French: the empty state of the page says what a Feature
// is, and offers the first one to a session that may write it. The model is its own, so the spec
// installs it itself: a page keeps the first model it is given for a slot.

test.use({ timezoneId: 'UTC' });

const DESCRIPTION =
  'Une fonctionnalité est ce que votre produit promet, livre ou retire. Elle a une étape, une cible si vous en fixez une, et l’historique de chacun de ses changements.';

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

test.describe('an organization with no Feature, in French', () => {
  test('says what a Feature is, and offers the first one in its empty state', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());

    await features.gotoList('Fonctionnalités');

    await expect(
      page.getByText(
        'Ce que votre produit promet, livre et retire, fonctionnalité par fonctionnalité.',
      ),
    ).toBeVisible();
    await expect(features.empty()).toContainText(
      'Aucune fonctionnalité pour l’instant',
    );
    await expect(features.empty()).toContainText(DESCRIPTION);
    await expect(
      features.empty().getByRole('link', { name: 'Créer une fonctionnalité' }),
    ).toHaveAttribute('href', '/catalog/features/new');
    await expectReadInFrench(page.locator('main'), []);

    await features
      .empty()
      .getByRole('link', { name: 'Créer une fonctionnalité' })
      .click();

    await expect(
      page.getByRole('dialog', { name: 'Nouvelle fonctionnalité' }),
    ).toBeVisible();
  });

  test('says the same to a session that may only read, which has no way to create one', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await signInWithScopes(page, SESSION_SCOPES.featuresReader);
    await installFeatureCatalogAppMocks(page, createEmptyFeatureCatalogModel());

    await features.gotoList('Fonctionnalités');

    await expect(features.empty()).toContainText(
      'Aucune fonctionnalité pour l’instant',
    );
    await expect(features.empty()).toContainText(DESCRIPTION);
    await expect(features.empty().getByRole('link')).toHaveCount(0);
    await expectReadInFrench(page.locator('main'), []);
  });
});
