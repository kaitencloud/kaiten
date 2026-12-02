import { expect, expectErrorToast, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { startInLanguage } from '../_support/language';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { signInWithScopes } from '../_support/session-scopes';
import {
  expectReadInFrench,
  leaksOf,
  writtenByTheApi,
} from './feature-catalog.french';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// What the dialog of a change of stage says, in French, when the move is refused or cannot name a
// Release: someone else moved the Feature first, a Release is gone, the session may not list the
// Releases. The words of a refusal the console has no text for are the API's and stay as they came.

test.use({ timezoneId: 'UTC' });

const SSO = FEATURES.targetPostponedTwice;

// What the API wrote in the default scenario, which a French screen shows as it came.
const WRITTEN = writtenByTheApi(createFeatureCatalogModel());

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

test.describe('the refusals of a change of stage, in French', () => {
  test('says in French, in a toast that names the stage, that someone else moved the Feature there first', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    const model = await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.openStageDialog();

    // Another person moves the Feature to GA after this page read it.
    model.changeFeatureStage('single-sign-on', { stage: 'GA' });
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.AlreadyInStage',
      detail: 'Feature "single-sign-on" is already GA',
      status: 409,
    });
    await updateMswMocks(page, 'featureCatalog', model);
    await lifecycle.moveTo('Disponible');

    await expectErrorToast(
      page,
      'Cette fonctionnalité est déjà à l’étape Disponible.',
    );
    await expect(lifecycle.stageDialog()).toHaveCount(0);
    await expect(features.header().locator('[data-stage="GA"]')).toHaveText(
      'Disponible',
    );
  });

  test('says in French, on the Release field, that the Release is gone, and keeps the form', async ({
    page,
  }) => {
    const model = createFeatureCatalogModel();
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.ReleaseNotFound',
      detail: 'Release "release-1-4-0" not found',
      status: 404,
    });
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogWorld(page, model);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.openStageDialog();
    const dialog = lifecycle.stageDialog();

    await lifecycle.stageChoice('Disponible').click();
    await dialog.getByRole('button', { name: 'Release Aucune' }).click();
    await page.getByRole('option', { exact: true, name: 'v1.4.0' }).click();
    await dialog.getByRole('button', { name: 'Changer d’étape' }).click();

    await expect(
      dialog.getByText(
        'Cette release n’existe plus. Choisissez-en une autre, ou aucune.',
      ),
    ).toBeVisible();
    await expect(lifecycle.stageChoice('Disponible')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectReadInFrench(dialog, WRITTEN);
  });

  test('says in French that naming a Release needs a scope, for a session that may not list them', async ({
    page,
  }) => {
    await signInWithScopes(page, ['read:features', 'write:features']);
    // No model of the Releases is served: a request for them would fail the spec.
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');

    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.openStageDialog();

    const dialog = lifecycle.stageDialog();
    await expect(
      dialog.getByText(
        'Nommer une release demande le scope read:releases, que votre session n’a pas.',
      ),
    ).toBeVisible();
    await expectReadInFrench(dialog, WRITTEN);
  });

  test('leaves the words of a refusal the console has no text for as the API wrote them', async ({
    page,
  }) => {
    const detail = 'a note is 1 to 500 characters, and not blank';
    const model = createFeatureCatalogModel();
    model.setNextProblem('changeFeatureStage', {
      code: 'ChangeFeatureStage.InvalidNote',
      detail,
      status: 422,
    });
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogWorld(page, model);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.openStageDialog();
    const dialog = lifecycle.stageDialog();

    await dialog.getByLabel('Note').fill('Pourquoi.');
    await lifecycle.moveTo('Alpha');

    await expect(dialog.getByText(detail)).toBeVisible();
    // Everything around the refusal is French, and the refusal is the API's: cut out, the dialog
    // is clean, and left in it would be found as English.
    await expectReadInFrench(dialog, [...WRITTEN, detail]);
    expect(leaksOf(await dialog.innerText(), WRITTEN)).not.toEqual([]);
  });
});
