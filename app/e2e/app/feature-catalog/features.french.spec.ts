import { expect, expectToast, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { startInLanguage } from '../_support/language';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// The console reads its language when it starts. The Features have their text in French, with
// "fonctionnalité" for a Feature and "étape" for its stage, their dates and their periods as the
// language writes them, and no English word where a key would be missing. What the API wrote (the
// name of a Feature, its description, the note of a change) is the API's and stays as it came; so
// does the word "release", which the French of the console keeps.

test.use({ timezoneId: 'UTC' });

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
  await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
});

test.describe('the Features, read in French', () => {
  test('the list: its columns, its filters, the stage and the target of each row', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);

    await features.gotoList('Fonctionnalités');

    await expect(
      page.getByText(
        'Ce que votre produit promet, livre et retire, fonctionnalité par fonctionnalité.',
      ),
    ).toBeVisible();
    await expect(features.searchField('Nom ou slug')).toBeVisible();
    const columns = page.getByRole('columnheader');
    for (const header of ['Nom', 'Étape', 'Cible', 'Tags', 'Depuis', 'Créée']) {
      await expect(columns.filter({ hasText: header }).first()).toBeVisible();
    }
    await expect(features.stageOf('Single sign-on')).toHaveText('Bêta');
    await expect(features.targetOf('Single sign-on')).toContainText(
      'Disponible',
    );
    await expect(features.targetOf('Single sign-on')).toContainText('T2 2026');
    await expect(features.targetOf('Saved views')).toContainText('mai 2026');
    await expect(features.targetOf('Scheduled reports')).toHaveText(
      'Sans cible',
    );
    await expect(features.row('Single sign-on')).toContainText('2 févr. 2026');
    // The tags that do not fit are counted, and named for a screen reader in French.
    await expect(
      features.tagsOf(FEATURES.longNameAndTwentyTags.name),
    ).toContainText('+18');
    await expect(
      features.tagsOf(FEATURES.longNameAndTwentyTags.name),
    ).toContainText('18 autres tags');
    await expect(
      page.getByText('Affichage des enregistrements 1-10 sur 11'),
    ).toBeVisible();
  });

  test('the list: what it says when a search keeps no row, and the Features entry of the Catalog', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await features.gotoList('Fonctionnalités');

    await features.searchField('Nom ou slug').fill('introuvable');

    await expect(features.filteredEmpty()).toContainText(
      'Aucune fonctionnalité ne correspond',
    );
    await features
      .filteredEmpty()
      .getByRole('button', { name: 'Effacer les filtres' })
      .click();
    await expect(features.filteredEmpty()).toHaveCount(0);
    await expect(
      page
        .getByRole('navigation', { name: 'breadcrumb' })
        .getByText('Catalogue'),
    ).toBeVisible();
    await expect(
      page
        .locator('[data-sidebar="content"]')
        .getByRole('link', { exact: true, name: 'Fonctionnalités' }),
    ).toBeVisible();
  });

  test('the list: the filters on the stage and on the tags are named in French', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await features.gotoList('Fonctionnalités');

    await page.getByRole('button', { exact: true, name: 'Filtrer' }).click();

    await expect(
      page.getByRole('option', { exact: true, name: 'Étape' }),
    ).toBeVisible();
    await expect(
      page.getByRole('option', { exact: true, name: 'Tags' }),
    ).toBeVisible();
    await page.getByRole('option', { exact: true, name: 'Étape' }).click();
    await expect(
      page.getByRole('dialog').getByRole('option', { name: 'Bêta' }),
    ).toBeVisible();
    await expect(
      page.getByRole('dialog').getByRole('option', { name: 'Disponible' }),
    ).toBeVisible();
  });

  test('the page of a Feature: its cards, and each sentence of its timeline', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);

    await features.gotoFeature('single-sign-on', 'Single sign-on');

    const details = features.detailsCard('Détails');
    await expect(details).toContainText('Détails');
    await expect(features.field(details, 'Créée le')).toContainText(
      '3 nov. 2025, 09:00',
    );
    await expect(features.field(details, 'Mise à jour le')).toContainText(
      '9 mars 2026, 13:00',
    );
    await expect(features.field(details, 'Créée par')).toContainText(
      'Ada Lovelace',
    );
    await expect(features.field(details, 'Mise à jour par')).toContainText(
      'Ada Lovelace',
    );
    const lifecycle = features.lifecycleCard('Cycle de vie');
    await expect(lifecycle).toContainText('Cycle de vie');
    await expect(features.field(lifecycle, 'Étape')).toContainText(
      'Depuis le 2 févr. 2026',
    );
    await expect(features.field(lifecycle, 'Cible')).toContainText('T2 2026');

    const timeline = page.getByRole('list', { name: 'Chronologie' });
    await expect(timeline.getByText('Cible avancée')).toHaveCount(1);
    await expect(timeline.getByText('Cible reportée')).toHaveCount(2);
    await expect(timeline.getByText('Cible annoncée')).toHaveCount(1);
    await expect(timeline.getByText('Créée à l’étape')).toHaveCount(1);
    const moved = features.entriesOfKind('moved').first();
    await expect(moved).toContainText('Passée de l’étape');
    await expect(moved).toContainText('à l’étape');
    await expect(moved).toContainText('par Grace Hopper');
    await expect(moved).toContainText('« SAML first, OIDC next. »');
    await expect(moved.locator('[data-stage]')).toHaveText(['Alpha', 'Bêta']);
    // Between the two targets of a move, a screen reader hears it in French.
    await expect(
      features.entriesOfChange('postponed').first().getByText('devenant'),
    ).toHaveClass(/sr-only/);
  });

  test('the timeline: the Release a change came with and a target removed', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);

    await features.gotoFeature('csv-export', 'CSV export');

    const moved = features.entriesOfKind('moved').first();
    await expect(moved).toContainText('avec la release v1.3.0');
    const removed = features.entriesOfChange('removed');
    await expect(removed).toContainText('Cible retirée');
    await expect(removed).toContainText('(était');
  });

  test('the list: the filter offers the six stages by their French names, and a period is written as the language writes it', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await features.gotoList('Fonctionnalités');

    await expect(features.targetOf('AI summaries')).toContainText('Disponible');
    await expect(features.targetOf('AI summaries')).toContainText('2027');
    await expect(
      features.targetOf(FEATURES.longNameAndTwentyTags.name),
    ).toContainText('S2 2026');
    await page.getByRole('button', { exact: true, name: 'Filtrer' }).click();
    await page.getByRole('option', { exact: true, name: 'Étape' }).click();
    await expect(page.getByRole('dialog').getByRole('option')).toHaveText([
      'Planifiée',
      'Alpha',
      'Bêta',
      'Disponible',
      'Dépréciée',
      'Archivée',
    ]);
    await features.pick('Bêta');
    await features.closeEditor();

    await features.expectNames([
      'Dashboard widgets',
      'Single sign-on',
      FEATURES.longNameAndTwentyTags.name,
    ]);
  });

  test('the page: the controls of its header, and what a Feature with nothing optional says', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await features.gotoFeature('scheduled-reports', 'Scheduled reports');

    await features.expectHeaderActions([
      'Changer d’étape',
      'Modifier',
      'Supprimer',
    ]);
    await expect(
      features.field(features.detailsCard('Détails'), 'Tags'),
    ).toContainText('Aucun tag');
    await expect(
      features.field(features.lifecycleCard('Cycle de vie'), 'Cible'),
    ).toContainText('Sans cible');
    // A Feature that left Planned is archived, not deleted, and an archived one is neither.
    await features.gotoFeature('single-sign-on', 'Single sign-on');
    await features.expectHeaderActions([
      'Changer d’étape',
      'Modifier',
      'Archiver',
    ]);
    await features.gotoFeature('slack-digest', 'Slack digest');
    await features.expectHeaderActions(['Changer d’étape', 'Modifier']);
  });
});

test.describe('the dialogs of a Feature, in French', () => {
  test('the dialog that creates one: its fields, its help, its tags, its target and the refusal of a slug', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await features.gotoList('Fonctionnalités');

    await page.getByRole('link', { name: 'Créer une fonctionnalité' }).click();

    const dialog = page.getByRole('dialog', {
      name: 'Nouvelle fonctionnalité',
    });
    await expect(dialog).toBeVisible();
    for (const label of [/^Nom/, /^Slug/, /^Description/]) {
      await expect(dialog.getByLabel(label)).toBeVisible();
    }
    // What the fields suggest and what the slug says of itself: no text of the screen holds them.
    await expect(dialog.getByLabel(/^Nom/)).toHaveAttribute(
      'placeholder',
      'Rapports planifiés',
    );
    await expect(dialog.getByLabel(/^Slug/)).toHaveAttribute(
      'placeholder',
      'rapports-planifies',
    );
    await expect(dialog.getByLabel(/^Description/)).toHaveAttribute(
      'placeholder',
      'Ce que cette fonctionnalité apporte à vos clients',
    );
    await expect(dialog.getByLabel(/^Slug/)).toHaveAccessibleDescription(
      /Il suit le nom tant que vous ne saisissez pas de slug vous-même, et ne pourra plus changer après la création\./,
    );
    await expect(
      dialog.getByRole('combobox', { exact: true, name: 'Étape' }),
    ).toContainText('Planifiée');
    await expect(
      dialog.getByText(
        'Une fonctionnalité créée à une autre étape que Planifiée ne pourra jamais être supprimée, seulement archivée.',
      ),
    ).toBeVisible();
    // The tags: the rule in the help, the name of the remove button, the reason of a refusal.
    const tags = dialog.getByRole('combobox', { exact: true, name: 'Tags' });
    await expect(tags).toHaveAttribute('placeholder', 'Ajouter un tag');
    await expect(tags).toHaveAccessibleDescription(
      /Entrée ou virgule pour ajouter un tag/,
    );
    await tags.pressSequentially('Beta,');
    await expect(
      dialog.getByRole('button', { name: 'Retirer beta' }),
    ).toBeVisible();
    await tags.pressSequentially('pas valide');
    await tags.press('Enter');
    await expect(dialog.getByTestId('feature-tag-refusal')).toContainText(
      '« pas valide » n’est pas un tag valide.',
    );
    await tags.fill('');
    await tags.press('Escape');
    // The target: no target first, then its period, in the language of the console.
    await dialog.getByRole('combobox', { name: 'Étape visée' }).click();
    await expect(
      page.getByRole('option', { exact: true, name: 'Sans cible' }),
    ).toBeVisible();
    await page.getByRole('option', { exact: true, name: 'Disponible' }).click();
    await expect(
      dialog.getByRole('group', { name: 'Période cible' }),
    ).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: 'Unité' })).toContainText(
      'Trimestre',
    );
    await expect(dialog.getByLabel('Année', { exact: true })).toBeVisible();
    await dialog.getByRole('combobox', { name: 'Unité' }).click();
    await page.getByRole('option', { exact: true, name: 'Mois' }).click();
    await dialog.getByRole('combobox', { exact: true, name: 'Mois' }).click();
    await expect(
      page.getByRole('option', { exact: true, name: 'Mars' }),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    // A slug another Feature has, said in French on the slug.
    await dialog.getByLabel(/^Nom/).fill('Dark mode');
    await dialog
      .getByRole('button', { name: 'Créer la fonctionnalité' })
      .click();
    await expect(
      dialog.getByText('Une autre fonctionnalité a déjà ce slug.'),
    ).toBeVisible();
  });

  test('the dialog that changes one: its title, its button, the slug locked, and the action of a row', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    await features.gotoList('Fonctionnalités');

    await page.getByRole('link', { name: 'Modifier Saved views' }).click();

    const dialog = page.getByRole('dialog', {
      name: 'Modifier la fonctionnalité',
    });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel(/^Slug/)).toBeDisabled();
    await expect(
      dialog.getByText(
        'Le slug identifie la fonctionnalité et ne peut pas être modifié.',
      ),
    ).toBeVisible();
    await expect(
      dialog.getByRole('combobox', { name: 'Étape visée' }),
    ).toContainText('Alpha');
    await dialog.getByLabel(/^Nom/).fill('Vues enregistrées');
    await dialog
      .getByRole('button', { name: 'Mettre à jour la fonctionnalité' })
      .click();

    await expectToast(page, 'Fonctionnalité mise à jour avec succès');
    // The dialog goes back to the list it was opened from, whose row bears the name that was saved.
    await features.expectListLoaded('Fonctionnalités');
    await expect(features.row('Vues enregistrées')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'Modifier Vues enregistrées' }),
    ).toBeVisible();
  });
});
