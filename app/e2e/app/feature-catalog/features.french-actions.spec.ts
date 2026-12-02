import {
  expect,
  expectErrorToast,
  expectToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { startInLanguage } from '../_support/language';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { expectReadInFrench, writtenByTheApi } from './feature-catalog.french';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// What a session that may write a Feature does to it, read in French: the actions of a row and the
// reason a delete is refused, the controls of the page, the confirmation of a delete and its toast.
// The words of a refusal the console has no text for are the API's and stay as they came.

test.use({ timezoneId: 'UTC' });

const WRITES = /^\/api\/features(\/.*)?$/;

const SCHEDULED = FEATURES.noDescriptionNoTag;
const SAVED_VIEWS = FEATURES.neverLeftPlannedWithTarget;
const DARK_MODE = FEATURES.backToPlanned;
const SLACK_DIGEST = FEATURES.archivedWithDeletedRelease;

// What the API wrote in the default scenario, which a French screen shows as it came.
const WRITTEN = writtenByTheApi(createFeatureCatalogModel());

const LEFT_PLANNED_REASON =
  'Cette fonctionnalité a déjà quitté une fois l’étape Planifiée : elle ne peut plus qu’être archivée.';
const ARCHIVED_REASON =
  'Une fonctionnalité archivée reste dans l’historique et ne peut pas être supprimée.';
const DELETE_FACTS =
  'Cette fonctionnalité n’a jamais quitté l’étape Planifiée : elle peut donc être supprimée. Son historique est supprimé avec elle, et son slug redevient libre pour une autre fonctionnalité. Cette action est irréversible.';

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

test.describe('the actions of a row, in French', () => {
  test('are named by their Feature, and a delete that is refused says why, for a Feature that left Planned and for one that is archived', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoList('Fonctionnalités');

    await expect(
      page.getByRole('columnheader', { name: 'Actions' }),
    ).toBeVisible();
    await features.expectRowActions(SAVED_VIEWS.name, [
      'Changer l’étape de Saved views',
      'Modifier Saved views',
      'Supprimer Saved views',
    ]);
    await features.expectRowActions(DARK_MODE.name, [
      'Changer l’étape de Dark mode',
      'Modifier Dark mode',
      'Supprimer Dark mode',
    ]);
    await features.expectRowActions(SLACK_DIGEST.name, [
      'Changer l’étape de Slack digest',
      'Modifier Slack digest',
      'Supprimer Slack digest',
    ]);
    // The disabled button is named as the delete is and described by the reason, which is also the
    // text of its tooltip, for a keyboard too.
    for (const [name, reason] of [
      [DARK_MODE.name, LEFT_PLANNED_REASON],
      [SLACK_DIGEST.name, ARCHIVED_REASON],
    ]) {
      await lifecycle.expectRowDeleteForbidden(name, reason);
      await lifecycle.rowDeleteForbidden(name).locator('xpath=..').focus();
      // The tooltip of the one before may still be leaving: this one is found by its words.
      await expect(
        page.getByRole('tooltip', { exact: true, name: reason }),
      ).toHaveText(reason);
    }
    await expectReadInFrench(page.locator('main'), WRITTEN);
  });
});

test.describe('the controls of the page of a Feature, in French', () => {
  test('are Changer d’étape, Modifier and Supprimer while the Feature can be deleted, then Archiver in the place of Supprimer', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());

    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);
    await features.expectHeaderActions([
      'Changer d’étape',
      'Modifier',
      'Supprimer',
    ]);

    await features.gotoFeature(DARK_MODE.slug, DARK_MODE.name);
    await features.expectHeaderActions([
      'Changer d’étape',
      'Modifier',
      'Archiver',
    ]);
    await expect(features.entries().first()).toBeVisible();
    await expectReadInFrench(page.locator('main'), WRITTEN);
  });
});

test.describe('deleting a Feature, in French', () => {
  test('is confirmed from the page with the facts, in French, and says in a toast that it is done', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoFeature(SCHEDULED.slug, SCHEDULED.name);

    await features.header().getByRole('button', { name: 'Supprimer' }).click();

    const confirmation = lifecycle.deleteDialog();
    await expect(
      confirmation.getByRole('heading', {
        name: 'Supprimer Scheduled reports ?',
      }),
    ).toBeVisible();
    await expect(confirmation).toContainText(DELETE_FACTS);
    await expect(
      confirmation.getByRole('button', { name: 'Annuler' }),
    ).toBeVisible();
    await expectReadInFrench(confirmation, WRITTEN);
    await confirmation.getByRole('button', { name: 'Supprimer' }).click();

    await expectToast(page, 'Fonctionnalité supprimée avec succès');
    await expect(page).toHaveURL('/catalog/features');
    await features.expectListLoaded('Fonctionnalités');
    await expect(features.row(SCHEDULED.name)).toHaveCount(0);
  });

  test('is confirmed from a row the same way, and sends nothing when it is cancelled', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    const writes = recordWrites(page, WRITES);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList('Fonctionnalités');

    await features
      .row(SAVED_VIEWS.name)
      .getByRole('button', { name: 'Supprimer Saved views' })
      .click();
    await expect(
      lifecycle
        .deleteDialog()
        .getByRole('heading', { name: 'Supprimer Saved views ?' }),
    ).toBeVisible();
    await lifecycle
      .deleteDialog()
      .getByRole('button', { name: 'Annuler' })
      .click();
    await expect(lifecycle.deleteDialog()).toHaveCount(0);
    await expect(features.row(SAVED_VIEWS.name)).toBeVisible();
    expect(writes).toEqual([]);

    await features
      .row(SAVED_VIEWS.name)
      .getByRole('button', { name: 'Supprimer Saved views' })
      .click();
    await lifecycle
      .deleteDialog()
      .getByRole('button', { name: 'Supprimer' })
      .click();

    await expectToast(page, 'Fonctionnalité supprimée avec succès');
    await expect(features.row(SAVED_VIEWS.name)).toHaveCount(0);
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: `/api/features/${SAVED_VIEWS.slug}`,
      },
    ]);
  });

  test('leaves the words of a refusal the console has no text for as the API wrote them, around a page that is French', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');
    const detail =
      'Feature "saved-views" has left PLANNED: it is history and cannot be deleted; archive it instead by changing its stage to ARCHIVED';
    const model = createFeatureCatalogModel();
    await installFeatureCatalogAppMocks(page, model);
    await features.gotoFeature(SAVED_VIEWS.slug, SAVED_VIEWS.name);

    // Another person moves the Feature to Alpha after this page read it: it can only be archived.
    model.changeFeatureStage('saved-views', { stage: 'ALPHA' });
    await updateMswMocks(page, 'featureCatalog', model);
    await features.header().getByRole('button', { name: 'Supprimer' }).click();
    await lifecycle
      .deleteDialog()
      .getByRole('button', { name: 'Supprimer' })
      .click();

    await expectErrorToast(page, detail);
    await expectReadInFrench(page.locator('[data-sonner-toaster]'), [detail]);
    // The page was read again: it is at Alpha, and offers Archiver where it offered Supprimer.
    await expect(
      features.header().locator('[data-stage="ALPHA"]'),
    ).toBeVisible();
    await features.expectHeaderActions([
      'Changer d’étape',
      'Modifier',
      'Archiver',
    ]);
    await expect(features.entries().first()).toBeVisible();
    await expectReadInFrench(page.locator('main'), WRITTEN);
  });
});
