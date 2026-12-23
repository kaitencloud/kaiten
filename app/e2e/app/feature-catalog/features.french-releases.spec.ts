import { expect, expectToast, test } from '../_support/app-test';
import { expectInside } from '../_support/assertions/layout';
import { holdRequests, refuseRequests } from '../_support/assertions/requests';
import { expectErrorToast } from '../_support/assertions/toast';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { ReleaseListDriver } from '../_support/drivers/release-list.driver';
import { startInLanguage } from '../_support/language';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { ReleaseManagementAppModel } from '../_support/model/release-management-app-model';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { createStagedReleaseModel } from '../release-management/release-management.scenarios';
import { expectReadInFrench, writtenByTheApi } from './feature-catalog.french';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';
import { FEATURE_CATALOG_RELEASES } from './feature-catalog.world';

// The links of a Feature to Releases, read in French on both pages they are managed from: the two
// cards with their rows, their ended links and their states, the two dialogs that link, the two
// confirmations, the toasts, the refusals the console words, those of the deletion of a release
// among them, and the three sentences of the timeline. Each is read with no key and no English left
// but what the API wrote: the names of the Features and the versions and slugs of the releases. The
// two warnings of a change of stage that speak of releases are read in
// `features.french-stage.spec.ts`, bar the one a session that may not read deployment zones gets.

test.use({ timezoneId: 'UTC' });

const CHECKOUT = LINKED_FEATURES.severalFlags;
// Linked to v1.6.0 and v1.4.0, with a link to v1.3.0 withdrawn and one to v1.2.0, deleted since.
const BULK_IMPORT = LINKED_FEATURES.endedLinks;
const WRITTEN = writtenByTheApi(createFeatureLinksCatalogModel());
const RELEASE_READS = /^\/api\/releases$/;
const FEATURE_READS = /^\/api\/features$/;
const DOWN = {
  code: 'UNAVAILABLE',
  detail: 'The Features are down.',
  status: 503,
};

type Page = Parameters<typeof installFeatureCatalogWorld>[0];

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

async function openFeature(
  page: Page,
  feature: { name: string; slug: string },
  model = createFeatureLinksCatalogModel(),
  options: Parameters<typeof installFeatureCatalogWorld>[2] = {},
) {
  const features = new FeatureCatalogDriver(page, 'fr');
  const releases = new FeatureReleaseLinksDriver(page, 'fr');
  await installFeatureCatalogWorld(page, model, options);
  await features.gotoFeature(feature.slug, feature.name);

  return { features, releases };
}

/** The Overview of a release, once its card of Features is drawn. */
async function openRelease(
  page: Page,
  slug: string,
  model = createFeatureLinksCatalogModel(),
  options: Parameters<typeof installFeatureCatalogWorld>[2] = {},
) {
  await installFeatureCatalogWorld(page, model, options);
  await page.goto(`/releases/${slug}`);
  const card = new ObjectFeatureLinkDriver(page, 'release', 'fr');
  await expect(card.card()).toBeVisible();

  return card;
}

/** Every Release of the world linked to the Feature `slug`: there is none left to offer it. */
function modelWithEveryReleaseLinked(slug: string) {
  const model = createFeatureLinksCatalogModel();
  for (const release of FEATURE_CATALOG_RELEASES) {
    model.linkFeatureToRelease(slug, release.slug);
  }

  return model;
}

test.describe('the card of the Releases of a Feature, in French', () => {
  test('the columns, the date of each link, and the links that ended with why they ended', async ({
    page,
  }) => {
    const { releases } = await openFeature(page, BULK_IMPORT);

    await expect(releases.card()).toContainText(
      'Les releases qui livrent cette fonctionnalité.',
    );
    await expect(releases.card().getByRole('columnheader')).toHaveText([
      'Release',
      'Liée le',
      'Actions',
    ]);
    await expect(releases.linkButton()).toHaveText('Lier une release');
    await releases.showEnded();

    expect(await releases.cells('v1.6.0')).toEqual([
      'v1.6.0 release-1-6-0',
      '25 mars 2026',
      'Délier',
    ]);
    expect((await releases.cells('v1.3.0'))[1]).toBe(
      '21 févr. 2026 Lien retiré le 13 mars 2026',
    );
    expect((await releases.cells('v1.2.0'))[1]).toBe(
      '23 janv. 2026 Release supprimée le 27 févr. 2026',
    );
    await expect(releases.unlinkButton('v1.6.0')).toBeVisible();
    await expectReadInFrench(releases.card(), WRITTEN);
  });

  test('no release linked yet, for a session that may link and for one that only reads', async ({
    page,
  }) => {
    const { features, releases } = await openFeature(page, CHECKOUT);

    await expect(releases.empty()).toContainText('Aucune release liée');
    await expect(releases.empty()).toContainText(
      'Liez-en une pour dire quelle release la livre.',
    );
    await expect(
      releases.empty().getByRole('link', { name: 'Lier une release' }),
    ).toBeVisible();
    await expectReadInFrench(releases.card(), WRITTEN);

    await signInWithScopes(page, SESSION_SCOPES.featuresReader);
    await features.gotoFeature(CHECKOUT.slug, CHECKOUT.name);

    await expect(releases.empty()).toContainText(
      'Aucune release n’est liée à cette fonctionnalité.',
    );
    await expect(releases.empty()).not.toContainText('Liez-en une');
    await expectReadInFrench(releases.card(), WRITTEN);
  });

  test('a session that may not read the releases is told why it cannot link one', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresEditor);
    const { releases } = await openFeature(page, BULK_IMPORT);

    await expect(
      releases
        .card()
        .getByText(
          'Lier une release demande le droit de lire les releases, que votre session n’a pas.',
        ),
    ).toBeVisible();
    await expect(releases.row('v1.6.0')).toBeVisible();
    await expectReadInFrench(releases.card(), WRITTEN);
  });

  test('the releases that could not be read, with the way to ask again', async ({
    page,
  }) => {
    await refuseRequests(page, { pathname: RELEASE_READS });
    const { releases } = await openFeature(page, BULK_IMPORT);

    await expect(
      releases
        .card()
        .getByText(
          'Les releases n’ont pas pu être lues : aucune ne peut être liée pour l’instant.',
        ),
    ).toBeVisible();
    await expect(
      releases.card().getByRole('button', { name: 'Réessayer' }),
    ).toBeVisible();
    await expectReadInFrench(releases.card(), WRITTEN);
  });

  test('what a reader of the screen hears while the linked releases are read', async ({
    page,
  }) => {
    const held = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/features\/[^/]+\/releases$/,
    });
    const { releases } = await openFeature(page, BULK_IMPORT);

    await expect(
      releases.card().getByRole('status', { name: 'Chargement des releases' }),
    ).toBeVisible();
    await expectReadInFrench(releases.card(), WRITTEN);
    await held.release();
    await expect(releases.row('v1.6.0')).toBeVisible();
  });

  test('the linked releases that could not be read, under a title, in the words of the API', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('listFeatureLinkedReleases', {
      code: 'UNAVAILABLE',
      detail: 'The links are down.',
      status: 503,
    });
    const { releases } = await openFeature(page, BULK_IMPORT, model);

    await expect(releases.card()).toContainText(
      'Les releases liées n’ont pas pu être lues',
    );
    await expectReadInFrench(releases.card(), [
      ...WRITTEN,
      'The links are down.',
    ]);
  });
});

test.describe('the dialog and the confirmation of the Releases of a Feature, in French', () => {
  test('the dialog that links a release, its list, a refusal on the field and the toast of the link', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.ReleaseNotFound',
      detail: 'Release "release-1-3-0" not found',
      status: 404,
    });
    const { releases } = await openFeature(page, BULK_IMPORT, model);

    const dialog = await releases.openLinkDialog();
    await expect(dialog).toContainText(
      'Choisissez une release de votre organisation à lier à cette fonctionnalité.',
    );
    await expect(dialog).toContainText(
      'La release la plus récente vient en premier. Une release déjà liée à cette fonctionnalité n’est pas proposée.',
    );
    await expect(releases.releaseField()).toContainText('Choisir une release');
    await expectReadInFrench(dialog, WRITTEN);
    await releases.releaseField().click();
    const list = page.getByRole('dialog', { name: 'Rechercher par version' });
    await expect(list.getByRole('option')).toHaveText(['v1.5.0-rc1', 'v1.3.0']);
    await expectReadInFrench(list, WRITTEN);
    await page.getByPlaceholder('Rechercher par version').fill('introuvable');
    await expect(list).toContainText('Aucun résultat');
    await expectReadInFrench(list, WRITTEN);
    await page.getByPlaceholder('Rechercher par version').fill('1.3');
    await page.getByRole('option', { exact: true, name: 'v1.3.0' }).click();
    await releases.submitLinkButton().click();

    await expect(releases.releaseField()).toHaveAccessibleDescription(
      /Cette release n’existe plus\./,
    );
    await expectReadInFrench(dialog, WRITTEN);

    await releases.chooseRelease('v1.5.0-rc1');
    await releases.submitLinkButton().click();
    await expectToast(page, 'Lié à la release v1.5.0-rc1');
    await expectReadInFrench(page.locator('[data-sonner-toaster]'), WRITTEN);
  });

  test('the dialog that says the Feature is gone', async ({ page }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.NotFound',
      detail: 'Feature "bulk-import" not found',
      status: 404,
    });
    const { releases } = await openFeature(page, BULK_IMPORT, model);

    const dialog = await releases.openLinkDialog();
    await releases.chooseRelease('v1.3.0');
    await releases.submitLinkButton().click();

    await expect(dialog).toContainText('Cette fonctionnalité n’existe plus.');
    await expectReadInFrench(dialog, WRITTEN);
  });

  test('the dialog that says no release is left to link', async ({ page }) => {
    const { releases } = await openFeature(
      page,
      CHECKOUT,
      modelWithEveryReleaseLinked(CHECKOUT.slug),
    );

    await page.goto(releases.linkDialogPath(CHECKOUT.slug));
    await expect(releases.linkDialog()).toContainText(
      'Il ne reste aucune release à lier à cette fonctionnalité.',
    );
    await expectReadInFrench(releases.linkDialog(), WRITTEN);
  });

  test('the dialog of an organization that has no release', async ({
    page,
  }) => {
    const { releases } = await openFeature(
      page,
      CHECKOUT,
      createFeatureLinksCatalogModel(),
      { releases: new ReleaseManagementAppModel() },
    );

    await page.goto(releases.linkDialogPath(CHECKOUT.slug));
    await expect(releases.linkDialog()).toContainText(
      'Votre organisation n’a pas encore de release.',
    );
    await expectReadInFrench(releases.linkDialog(), WRITTEN);
  });

  test('the confirmation that unlinks, its toast, and the refusal of a link someone else ended', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const { releases } = await openFeature(page, BULK_IMPORT, model);

    const confirmation = await releases.openUnlinkDialog('v1.6.0');
    await expect(confirmation).toContainText(
      'Le lien prend fin. Il reste dans l’historique de cette fonctionnalité, et la release pourra être liée de nouveau.',
    );
    await expectReadInFrench(confirmation, WRITTEN);
    await releases.confirmUnlinkButton('v1.6.0').click();
    await expectToast(page, 'Release v1.6.0 déliée');
    await expectReadInFrench(page.locator('[data-sonner-toaster]'), WRITTEN);

    await expect(releases.row('v1.6.0')).toHaveCount(0);
    model.unlinkFeatureFromRelease(BULK_IMPORT.slug, 'release-1-4-0');
    await updateMswMocks(page, 'featureCatalog', model);
    await releases.openUnlinkDialog('v1.4.0');
    await releases.confirmUnlinkButton('v1.4.0').click();

    await expect(releases.unlinkDialog('v1.4.0')).toContainText(
      'Cette release n’est plus liée à cette fonctionnalité.',
    );
    await expectReadInFrench(releases.unlinkDialog('v1.4.0'), WRITTEN);
  });
});

test.describe('the timeline of a Feature linked to releases, in French', () => {
  test('a link, a withdrawal and a deletion, each one sentence with the version as it was', async ({
    page,
  }) => {
    const { features } = await openFeature(page, BULK_IMPORT);

    const texts = await features.entryTexts();
    for (const sentence of [
      'Lié à la release v1.6.0',
      'Lien avec la release v1.3.0 retiré',
      'Release v1.2.0 supprimée alors qu’elle était liée',
    ]) {
      expect(
        texts.some((text) => text.includes(sentence)),
        sentence,
      ).toBe(true);
    }
    await expectReadInFrench(features.timeline(), WRITTEN);
  });
});

test.describe('the card of the Features on the page of a release, in French', () => {
  test('each Feature with its stage, the unlink of its row, and the button that links', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-4-0');

    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);
    await expect(card.card()).toContainText(
      'Les fonctionnalités que l’on a notées comme livrées par cette release.',
    );
    await expect(card.stage(BULK_IMPORT.name)).toHaveText('Disponible');
    await expect(card.unlinkButton(BULK_IMPORT.name)).toHaveText('Délier');
    await expect(card.linkButton()).toHaveText('Lier à une fonctionnalité');
    await expectReadInFrench(card.card(), WRITTEN);
  });

  test('a release no Feature is linked to, and a session that may not read the Features', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-3-0');

    await expect(card.empty()).toHaveText(
      'Aucune fonctionnalité n’est encore liée à cette release.',
    );
    await expectReadInFrench(card.card(), WRITTEN);

    await signInWithScopes(page, ['read:releases', 'read:deployment_zones']);
    await page.goto('/releases/release-1-4-0');

    await expect(card.needsScope()).toHaveText(
      'Afficher les fonctionnalités de cette release demande le scope read:features, que votre session n’a pas.',
    );
    // The name of the scope is the token's, and is written as it is in both languages.
    await expectReadInFrench(card.card(), [...WRITTEN, 'read:features']);
  });

  test('the dialog that links a Feature, the toast of the link, the confirmation that unlinks and its toast', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-5-0-rc1');

    const dialog = await card.openLinkDialog();
    await expect(dialog).toContainText(
      'Choisissez une fonctionnalité que cette release livre.',
    );
    await expect(dialog).toContainText(
      'Les fonctionnalités archivées et celles déjà liées ne sont pas proposées.',
    );
    await expectReadInFrench(dialog, WRITTEN);
    await card.chooseFeature('bulk', 'Bulk import · Disponible');
    await card.submitLinkButton().click();
    await expectToast(page, 'Liée à la fonctionnalité Bulk import');
    await expectReadInFrench(page.locator('[data-sonner-toaster]'), WRITTEN);

    const confirmation = await card.openUnlinkDialog('Bulk import');
    await expect(confirmation).toContainText(
      'Le lien prend fin. Il reste dans l’historique de la fonctionnalité, et la release pourra être liée de nouveau.',
    );
    await expectReadInFrench(confirmation, WRITTEN);
    await card.confirmUnlinkButton('Bulk import').click();
    await expectToast(page, 'Déliée de la fonctionnalité Bulk import');
    await expectReadInFrench(page.locator('[data-sonner-toaster]'), WRITTEN);
  });

  test('the refusals the console words, in the dialog and in the confirmation', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.ReleaseNotFound',
      detail: 'Release "release-1-4-0" not found',
      status: 404,
    });
    const card = await openRelease(page, 'release-1-4-0', model);

    const dialog = await card.openLinkDialog();
    await card.chooseFeature('workspaces', /Team workspaces/);
    await card.submitLinkButton().click();
    await expect(dialog).toContainText('Cette release n’existe plus.');
    await expectReadInFrench(dialog, WRITTEN);
    await page.keyboard.press('Escape');

    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);
    model.unlinkFeatureFromRelease(BULK_IMPORT.slug, 'release-1-4-0');
    await updateMswMocks(page, 'featureCatalog', model);
    await card.openUnlinkDialog(BULK_IMPORT.name);
    await card.confirmUnlinkButton(BULK_IMPORT.name).click();

    await expect(card.unlinkDialog(BULK_IMPORT.name)).toContainText(
      'Cette release n’est plus liée à la fonctionnalité « Bulk import ».',
    );
    await expectReadInFrench(card.unlinkDialog(BULK_IMPORT.name), WRITTEN);
  });

  test('the dialog that says the Feature chosen is gone, and the one that has no Feature left to offer', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.NotFound',
      detail: 'Feature "team-workspaces" not found',
      status: 404,
    });
    const card = await openRelease(page, 'release-1-4-0', model);

    const dialog = await card.openLinkDialog();
    await card.chooseFeature('workspaces', /Team workspaces/);
    await card.submitLinkButton().click();
    await expect(dialog).toContainText(
      'La fonctionnalité « Team workspaces » n’existe plus.',
    );
    await expectReadInFrench(dialog, WRITTEN);
    await page.keyboard.press('Escape');

    // Every Feature that is not archived is linked to the release by now.
    const full = createFeatureLinksCatalogModel();
    for (const { slug, stage } of full.snapshot().features) {
      if (stage !== 'ARCHIVED') {
        full.linkFeatureToRelease(slug, 'release-1-4-0');
      }
    }
    await updateMswMocks(page, 'featureCatalog', full);
    await page.goto(card.linkDialogPath('release-1-4-0'));

    await expect(card.linkDialog()).toContainText(
      'Cette release est déjà liée à toutes les fonctionnalités non archivées.',
    );
    await expectReadInFrench(card.linkDialog(), WRITTEN);
  });

  test('what a reader of the screen hears while the linked Features are read', async ({
    page,
  }) => {
    const held = await holdRequests(page, {
      methods: ['GET'],
      pathname: FEATURE_READS,
    });
    const card = await openRelease(page, 'release-1-4-0');

    await expect(
      card.card().getByRole('status', {
        name: 'Chargement des fonctionnalités liées',
      }),
    ).toBeVisible();
    await expectReadInFrench(card.card(), WRITTEN);
    await held.release();
    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);
  });

  test('the linked Features that could not be read, under a title, with the way to ask again', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('listFeatures', DOWN);
    const card = await openRelease(page, 'release-1-4-0', model);

    await expect(card.problem()).toContainText(
      'Les fonctionnalités liées n’ont pas pu être lues',
    );
    await expect(
      card.problem().getByRole('button', { name: 'Réessayer' }),
    ).toBeVisible();
    await expectReadInFrench(card.card(), [...WRITTEN, DOWN.detail]);
  });

  test('the button that shows the Features folded away, for a release with more than five', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const others = model
      .snapshot()
      .features.filter(
        ({ name, stage }) =>
          stage !== 'ARCHIVED' &&
          name !== 'Dashboard widgets' &&
          name !== BULK_IMPORT.name,
      )
      .slice(0, 5);
    for (const { slug } of others) {
      model.linkFeatureToRelease(slug, 'release-1-4-0');
    }
    const card = await openRelease(page, 'release-1-4-0', model);

    const more = card
      .card()
      .getByRole('button', { name: 'Afficher 2 autres fonctionnalités' });
    await expect(more).toBeVisible();
    await expect(card.rows()).toHaveCount(5);
    await expectReadInFrench(card.card(), WRITTEN);
    await more.click();
    await expect(card.rows()).toHaveCount(7);
    await expectReadInFrench(card.card(), WRITTEN);
  });

  test('the Features the dialog that links could not read, under a title, with the way to ask again', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    // The first read of Features is the card's; the next one is the dialog's.
    model.setNextProblem('listFeatures', { ...DOWN, after: 1 });
    const card = await openRelease(page, 'release-1-4-0', model);
    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);

    const dialog = await card.openLinkDialog();

    await expect(dialog).toContainText(
      'Les fonctionnalités n’ont pas pu être lues',
    );
    await expect(
      dialog.getByRole('button', { name: 'Réessayer' }),
    ).toBeVisible();
    await expectReadInFrench(dialog, [...WRITTEN, DOWN.detail]);
  });

  // The French words of the opener are too long to sit beside the title in a narrow card.
  test('the link to the dialog stays inside the card, on a phone and in three columns', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-4-0');
    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);

    for (const width of [320, 375, 1024, 1280]) {
      await page.setViewportSize({ height: 812, width });
      await expectInside(card.card(), card.linkButton());
    }
  });
});

test.describe('the deletion of a release, in French', () => {
  /** Delete in the header of the page of a release, then its confirmation. */
  async function deleteFromThePage(page: Page) {
    await page.getByRole('button', { exact: true, name: 'Supprimer' }).click();
    const confirmation = page.getByRole('alertdialog');
    await expect(confirmation).toContainText('Êtes-vous sûr ?');
    await confirmation.getByRole('button', { name: 'Confirmer' }).click();
  }

  const toasts = (page: Page) => page.locator('[data-sonner-toaster]');

  test('refuses a release that was deployed, from its page and from its row', async ({
    page,
  }) => {
    const sentence =
      'La release v1.4.0 a été déployée sur une zone : elle ne peut pas être supprimée.';
    await openRelease(page, 'release-1-4-0');

    await deleteFromThePage(page);
    await expectErrorToast(page, sentence);
    await expectReadInFrench(toasts(page), WRITTEN);

    const list = new ReleaseListDriver(page);
    await list.gotoDeployments();
    await list.releaseRow('v1.4.0').getByRole('button').last().click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Confirmer' })
      .click();
    await expectErrorToast(page, sentence);
    await expectReadInFrench(toasts(page), WRITTEN);
  });

  test('says that a release deleted meanwhile already was', async ({
    page,
  }) => {
    const releases = createStagedReleaseModel();
    const card = await openRelease(
      page,
      'release-1-6-0',
      createFeatureLinksCatalogModel(),
      { releases },
    );
    await card.expectNames([BULK_IMPORT.name]);

    // Somebody else deletes it while the page shows it.
    releases.deleteRelease('release-1-6-0');
    await updateMswMocks(page, 'releaseManagement', releases);
    await deleteFromThePage(page);
    await expectErrorToast(page, 'La release v1.6.0 a déjà été supprimée.');
    await expectReadInFrench(toasts(page), WRITTEN);
    await expect(page).toHaveURL('/releases/deployments');
  });

  test('says a release was deleted', async ({ page }) => {
    await openRelease(page, 'release-1-6-0');

    await deleteFromThePage(page);

    await expectToast(page, 'Release supprimée avec succès');
    await expectReadInFrench(toasts(page), WRITTEN);
  });
});

test.describe('the warning of an archive for a session that may not read deployment zones, in French', () => {
  test('counts the zones that run a linked release, and names none', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresEditorWithReleases);
    const { features } = await openFeature(page, BULK_IMPORT);
    const lifecycle = new FeatureLifecycleDriver(page, 'fr');

    await features.header().getByRole('button', { name: 'Archiver' }).click();
    await lifecycle.saveStageButton().click();

    await expect(lifecycle.stageWarnings().getByRole('listitem')).toHaveText([
      '2 zones de déploiement exécutent actuellement une release liée à cette fonctionnalité.',
    ]);
    await expectReadInFrench(lifecycle.stageResult(), WRITTEN);
  });
});
