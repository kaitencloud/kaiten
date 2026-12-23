import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { expectNoToast } from '../_support/assertions/toast';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { startInLanguage } from '../_support/language';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { expectReadInFrench, writtenByTheApi } from './feature-catalog.french';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import {
  createFeatureCatalogModel,
  createFeatureLinksCatalogModel,
} from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// The dialog that moves a Feature to another stage, read in French from the button that opens it
// to the warning it ends with, in the words of the console: "étape", "Étape actuelle", "Aucune"
// for no Release, "Terminé". What the API refuses it with is `features.french-stage-refusals`.

test.use({ timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const SSO = FEATURES.targetPostponedTwice;
const DARK_MODE = FEATURES.backToPlanned;

// What the API wrote in the default scenario, which a French screen shows as it came.
const WRITTEN = writtenByTheApi(createFeatureCatalogModel());

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

test.describe('the dialog of a change of stage, in French', () => {
  test('opens with the six stages and the one the Feature is at marked, a Release field, a note and its buttons', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.openStageDialog();

    const dialog = lifecycle.stageDialog();
    await expect(
      dialog.getByText(
        'Fait passer Single sign-on à une autre étape. N’importe quelle étape peut en suivre une autre.',
      ),
    ).toBeVisible();
    for (const stage of [
      'Planifiée',
      'Alpha',
      'Bêta',
      'Disponible',
      'Dépréciée',
      'Archivée',
    ]) {
      await expect(
        dialog
          .getByRole('group', { name: 'Nouvelle étape' })
          .getByRole('button', { name: stage }),
      ).toBeVisible();
    }
    const current = dialog.getByRole('button', { name: /^Bêta\s/ });
    await expect(current).toHaveAttribute('aria-disabled', 'true');
    await expect(current).toContainText('Étape actuelle');
    // A choice is named by all it shows, its label first.
    await expect(current).toHaveAccessibleName('Bêta Étape actuelle');
    await expect(
      dialog.getByRole('button', { name: 'Release Aucune' }),
    ).toBeVisible();
    await expect(
      dialog.getByText(
        'La release dans laquelle ce changement a été livré, si vous la connaissez.',
      ),
    ).toBeVisible();
    await expect(dialog.getByLabel('Note')).toHaveAttribute(
      'placeholder',
      'Facultative : pourquoi ce changement.',
    );
    await expect(
      dialog.getByText('Visible dans la chronologie. 500 caractères au plus.'),
    ).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Annuler' })).toBeEnabled();
    await expect(
      dialog.getByRole('button', { name: 'Changer d’étape' }),
    ).toBeDisabled();
    await expectReadInFrench(dialog, WRITTEN);
  });

  test('searches the Releases and names one by its version, which it can take back for "Aucune"', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.openStageDialog();
    const dialog = lifecycle.stageDialog();

    await dialog.getByRole('button', { name: 'Release Aucune' }).click();
    const list = page.getByRole('dialog', { name: 'Rechercher une release' });
    await expect(page.getByRole('option')).toHaveText([
      'v1.5.0-rc1',
      'v1.4.0',
      'v1.3.0',
      'v1.6.0',
    ]);
    await expectReadInFrench(list, WRITTEN);
    await page.getByPlaceholder('Rechercher une release').fill('introuvable');
    await expect(list).toContainText('Aucun résultat');
    await expectReadInFrench(list, WRITTEN);
    await page.getByPlaceholder('Rechercher une release').fill('1.3');
    await page.getByRole('option', { exact: true, name: 'v1.3.0' }).click();

    await expect(
      dialog.getByRole('button', { name: 'Release v1.3.0' }),
    ).toBeVisible();
    await dialog.getByRole('button', { name: 'Release v1.3.0' }).click();
    await page.getByRole('option', { exact: true, name: 'Aucune' }).click();
    await expect(
      dialog.getByRole('button', { name: 'Release Aucune' }),
    ).toBeVisible();
  });

  test('refuses a note of more than 500 characters in French, and keeps the button from sending it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.openStageDialog();
    const dialog = lifecycle.stageDialog();

    await lifecycle.stageChoice('Alpha').click();
    await dialog.getByLabel('Note').fill('n'.repeat(501));
    await dialog.getByLabel('Note').blur();

    await expect(
      dialog.getByText('Une note compte 500 caractères au plus.'),
    ).toBeVisible();
    await expect(
      dialog.getByRole('button', { name: 'Changer d’étape' }),
    ).toBeDisabled();
    await expect(dialog).toContainText('Complétez ou corrigez les champs');
    await expectReadInFrench(dialog, WRITTEN);
  });

  test('says a change that raised no warning in a toast, and the timeline records it in French', async ({
    page,
  }) => {
    const writes = recordWrites(page, WRITES);
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);
    await lifecycle.openStageDialog();

    await lifecycle.stageDialog().getByLabel('Note').fill('Retour à l’essai.');
    await lifecycle.moveTo('Alpha');

    await expectToast(page, 'Étape changée : Alpha');
    await expectReadInFrench(page.locator('[data-sonner-toaster]'), WRITTEN);
    await expect(lifecycle.stageDialog()).toHaveCount(0);
    expect(writes.map(({ body }) => body)).toEqual([
      { note: 'Retour à l’essai.', stage: 'ALPHA' },
    ]);
    const entry = features.entries().first();
    await expect(entry).toContainText('Passée de l’étape');
    await expect(entry.locator('[data-stage]')).toHaveText(['Bêta', 'Alpha']);
    await expect(entry).toContainText('par E2E Tester');
    await expect(entry).toContainText('« Retour à l’essai. »');
    await expect(
      features.field(features.lifecycleCard('Cycle de vie'), 'Étape'),
    ).toContainText('Depuis le 26 mars 2026');
    await expectReadInFrench(page.locator('main'), [
      ...WRITTEN,
      'Retour à l’essai.',
    ]);
  });

  test('keeps the result of a change that raised a warning on screen, in French, until Terminé closes it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);
    await lifecycle.openStageDialog();

    await lifecycle.moveTo('Disponible');

    const dialog = lifecycle.stageDialog();
    await expect(
      dialog.getByRole('heading', { name: 'Étape changée : Disponible' }),
    ).toBeFocused();
    await expect(
      dialog.getByRole('region', { name: 'Avertissements' }),
    ).toContainText(
      'Rien n’indique où cette fonctionnalité est livrée : aucune release ne lui est liée, et aucun changement de son étape ne nomme la release qui l’a livrée.',
    );
    await expectReadInFrench(dialog, WRITTEN);
    await expectNoToast(page);
    // Escape does not take away a warning that is shown nowhere else.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();

    await dialog.getByRole('button', { name: 'Terminé' }).click();

    await expect(dialog).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Changer d’étape' }),
    ).toBeFocused();
  });

  test('names in French the deployment zones that run a Release linked to the Feature it archives', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    const model = createFeatureLinksCatalogModel();
    await installFeatureCatalogWorld(page, model);
    const { endedLinks: bulkImport } = LINKED_FEATURES;
    await features.gotoFeature(bulkImport.slug, bulkImport.name);

    await features.header().getByRole('button', { name: 'Archiver' }).click();
    await lifecycle.saveStageButton().click();

    await expect(lifecycle.stageWarnings().getByRole('listitem')).toHaveText([
      '2 zones de déploiement exécutent actuellement une release liée à cette fonctionnalité : Production EU et Production US.',
    ]);
    // The names of the zones are the organization's, and stay as it wrote them.
    await expectReadInFrench(lifecycle.stageResult(), [
      ...writtenByTheApi(model),
      'Production EU',
      'Production US',
    ]);
  });

  test('is opened by Archiver with Archivée chosen, and the move says it in French', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogWorld(page);
    await features.gotoFeature(SSO.slug, SSO.name);

    await features.header().getByRole('button', { name: 'Archiver' }).click();

    await expect(lifecycle.stageChoice('Archivée')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await lifecycle
      .stageDialog()
      .getByRole('button', { name: 'Changer d’étape' })
      .click();
    await expectToast(page, 'Étape changée : Archivée');
    await expect(
      features.header().locator('[data-stage="ARCHIVED"]'),
    ).toHaveText('Archivée');
    await features.expectHeaderActions(['Changer d’étape']);
  });
});
