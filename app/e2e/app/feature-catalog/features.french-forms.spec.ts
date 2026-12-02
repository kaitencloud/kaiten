import type { Page } from '@playwright/test';
import { expect, expectToast, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFormDriver } from '../_support/drivers/feature-form.driver';
import { startInLanguage } from '../_support/language';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { expectReadInFrench, writtenByTheApi } from './feature-catalog.french';
import { createFeatureCatalogModel } from './feature-catalog.scenarios';
import { FEATURES } from './feature-catalog.world';

// The dialog that creates a Feature and the one that changes it, read in French beyond their first
// reading (`features.french.spec.ts`): the choices of a target, what is wrong on a field and what is
// wrong with a tag, a Feature created and the page it lands on, and the two refusals that no field
// of the form is to blame for. What the API wrote stays as it came.

test.use({ timezoneId: 'UTC' });

const SCHEDULED = FEATURES.noDescriptionNoTag;

// What the API wrote in the default scenario, which a French screen shows as it came.
const WRITTEN = writtenByTheApi(createFeatureCatalogModel());

const MONTHS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

/** The list of choices that is open, and then closed, so that the next one is read on its own. */
async function expectChoices(page: Page, choices: string[]) {
  await expect(page.getByRole('option')).toHaveText(choices);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('option')).toHaveCount(0);
}

test.describe('the dialog that creates a Feature, in French', () => {
  test('offers the six stages of a creation, and the stage, the unit and the period of a target by their French names', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await page.goto('/catalog/features/new');
    const dialog = page.getByRole('dialog', {
      name: 'Nouvelle fonctionnalité',
    });
    await expect(dialog).toBeVisible();
    const stages = [
      'Planifiée',
      'Alpha',
      'Bêta',
      'Disponible',
      'Dépréciée',
      'Archivée',
    ];

    await dialog.getByRole('combobox', { exact: true, name: 'Étape' }).click();
    await expectChoices(page, stages);
    await dialog.getByRole('combobox', { name: 'Étape visée' }).click();
    await expectChoices(page, ['Sans cible', ...stages]);
    await form.choose(
      dialog.getByRole('combobox', { name: 'Étape visée' }),
      'Disponible',
    );
    await dialog.getByRole('combobox', { name: 'Unité' }).click();
    await expectChoices(page, ['Année', 'Semestre', 'Trimestre', 'Mois']);

    // Each unit has the choices of its own, named after the unit: a year has none.
    await form.choose(
      dialog.getByRole('combobox', { name: 'Unité' }),
      'Semestre',
    );
    await dialog
      .getByRole('combobox', { exact: true, name: 'Semestre' })
      .click();
    await expectChoices(page, ['S1', 'S2']);
    await form.choose(
      dialog.getByRole('combobox', { name: 'Unité' }),
      'Trimestre',
    );
    await dialog
      .getByRole('combobox', { exact: true, name: 'Trimestre' })
      .click();
    await expectChoices(page, ['T1', 'T2', 'T3', 'T4']);
    await form.choose(dialog.getByRole('combobox', { name: 'Unité' }), 'Mois');
    await dialog.getByRole('combobox', { exact: true, name: 'Mois' }).click();
    await expectChoices(page, MONTHS);
    await form.choose(dialog.getByRole('combobox', { name: 'Unité' }), 'Année');
    await expect(
      dialog.getByRole('combobox', { exact: true, name: 'Mois' }),
    ).toHaveCount(0);
    await expectReadInFrench(dialog, WRITTEN);
  });

  test('says on the field what is wrong with a name, a slug and a year, and keeps the button from sending the form', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await page.goto('/catalog/features/new');
    const dialog = page.getByRole('dialog', {
      name: 'Nouvelle fonctionnalité',
    });
    await expect(dialog).toBeVisible();

    // The name has the focus as the dialog opens: leaving it empty is what is wrong with it.
    await dialog.getByLabel(/^Slug/).fill('a');
    await expect(dialog.getByText('Saisissez un nom.')).toBeVisible();
    await dialog.getByLabel(/^Nom/).fill('Recherche');
    await dialog.getByLabel(/^Slug/).fill('a');
    await dialog.getByLabel(/^Slug/).blur();
    await expect(
      dialog.getByText('Un slug compte de 2 à 100 caractères.'),
    ).toBeVisible();
    await dialog.getByLabel(/^Slug/).fill('Pas valide');
    await dialog.getByLabel(/^Slug/).blur();
    await expect(
      dialog.getByText(
        'Utilisez des lettres minuscules, des chiffres et des tirets, en commençant et en finissant par une lettre ou un chiffre.',
      ),
    ).toBeVisible();
    await dialog.getByLabel(/^Slug/).fill('new');
    await dialog.getByLabel(/^Slug/).blur();
    await expect(
      dialog.getByText(
        '« new » est réservé : c’est l’adresse de la page qui crée une fonctionnalité.',
      ),
    ).toBeVisible();
    await form.choose(
      dialog.getByRole('combobox', { name: 'Étape visée' }),
      'Disponible',
    );
    await dialog.getByLabel('Année', { exact: true }).fill('27');
    await dialog.getByLabel('Année', { exact: true }).blur();
    await expect(
      dialog.getByText('Saisissez une année à quatre chiffres, comme 2027.'),
    ).toBeVisible();

    await expect(dialog).toContainText('Complétez ou corrigez les champs');
    await expect(
      dialog.getByRole('button', { name: 'Créer la fonctionnalité' }),
    ).toBeDisabled();
    await expectReadInFrench(dialog, WRITTEN);
  });

  test('says why a tag is refused, announces each tag added and taken back, and does not lose a tag left typed', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await page.goto('/catalog/features/new');
    const dialog = page.getByRole('dialog', {
      name: 'Nouvelle fonctionnalité',
    });
    const tags = dialog.getByRole('combobox', { exact: true, name: 'Tags' });
    await expect(dialog).toBeVisible();

    await tags.pressSequentially('beta,');
    await expect(
      dialog.getByRole('status').filter({ hasText: 'Ajouté' }),
    ).toHaveText('Ajouté : beta. 1 tag au total.');
    await tags.pressSequentially('beta');
    await tags.press('Enter');
    await expect(dialog.getByTestId('feature-tag-refusal')).toHaveText(
      '« beta » est déjà présent.',
    );
    await tags.fill('');
    await tags.press('Escape');
    await form.addTags(
      ...Array.from({ length: 19 }, (_, index) => `tag-${index + 2}`),
    );
    await tags.fill('un-de-plus');
    await tags.press('Enter');
    await expect(dialog.getByTestId('feature-tag-refusal')).toHaveText(
      'Une fonctionnalité a 20 tags au plus.',
    );
    await tags.fill('');
    await tags.press('Escape');
    await dialog.getByRole('button', { name: 'Retirer tag-20' }).click();
    await expect(
      dialog.getByRole('status').filter({ hasText: 'Retiré' }),
    ).toHaveText('Retiré : tag-20. 19 tags restants.');

    // A tag the field refuses, left typed as the focus moves on, is neither added nor dropped: its
    // reason stays under the field, and the form is held back with a word of its own.
    await tags.pressSequentially('pas valide');
    await dialog.getByLabel(/^Nom/).focus();
    await expect(dialog.getByTestId('feature-tag-refusal')).toHaveText(
      '« pas valide » n’est pas un tag valide. Utilisez des lettres minuscules et des chiffres, avec un seul tiret entre les mots.',
    );
    await expect(tags).toHaveValue('pas valide');
    await expect(dialog).toContainText('Complétez ou corrigez les champs');
    await expect(
      dialog.getByRole('button', { name: 'Créer la fonctionnalité' }),
    ).toBeDisabled();
    await expectReadInFrench(dialog, WRITTEN);
  });

  test('creates one and says so in a toast, and its page and its timeline are in French', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const form = new FeatureFormDriver(page);
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
    await features.gotoList('Fonctionnalités');
    await page.getByRole('link', { name: 'Créer une fonctionnalité' }).click();
    const dialog = page.getByRole('dialog', {
      name: 'Nouvelle fonctionnalité',
    });

    await dialog.getByLabel(/^Nom/).fill('Recherche intelligente');
    await dialog
      .getByRole('combobox', { exact: true, name: 'Tags' })
      .pressSequentially('recherche,');
    await form.choose(
      dialog.getByRole('combobox', { name: 'Étape visée' }),
      'Disponible',
    );
    await form.choose(
      dialog.getByRole('combobox', { name: 'Unité' }),
      'Semestre',
    );
    await dialog.getByLabel('Année', { exact: true }).fill('2027');
    await form.choose(
      dialog.getByRole('combobox', { exact: true, name: 'Semestre' }),
      'S2',
    );
    await dialog
      .getByRole('button', { name: 'Créer la fonctionnalité' })
      .click();

    await expectToast(page, 'Fonctionnalité créée avec succès');
    await expect(page).toHaveURL('/catalog/features/recherche-intelligente');
    await features.expectPageLoaded('Recherche intelligente');
    await features.expectEntryCount(2);
    // The target is told above the stage the Feature was created at, as the two were recorded.
    await expect(features.entries().first()).toContainText('Cible annoncée');
    await expect(features.entries().first()).toContainText('S2 2027');
    await expect(features.entries().last()).toContainText('Créée à l’étape');
    await expect(
      features.field(features.lifecycleCard('Cycle de vie'), 'Étape'),
    ).toContainText('Planifiée');
    await expectReadInFrench(page.locator('main'), [
      ...WRITTEN,
      'Recherche intelligente',
      'recherche-intelligente',
      'recherche',
    ]);
  });
});

test.describe('the dialog that changes a Feature, in French', () => {
  test('says the two refusals no field is to blame for above its buttons, in French', async ({
    page,
  }) => {
    const form = new FeatureFormDriver(page);
    const model = createFeatureCatalogModel();
    model.setNextProblem('updateFeature', {
      code: 'UpdateFeature.ImmutableSlug',
      detail: "a Feature's slug is immutable",
      status: 422,
    });
    await installFeatureCatalogAppMocks(page, model);
    await page.goto(`/catalog/features/${SCHEDULED.slug}?mode=configure`);
    const dialog = page.getByRole('dialog', {
      name: 'Modifier la fonctionnalité',
    });
    await expect(dialog).toBeVisible();

    await dialog.getByLabel(/^Nom/).fill('Rapports planifiés');
    await dialog
      .getByRole('button', { name: 'Mettre à jour la fonctionnalité' })
      .click();
    await expect(form.refusal()).toContainText(
      'La fonctionnalité n’a pas été enregistrée',
    );
    await expect(form.refusal()).toContainText(
      'Le slug d’une fonctionnalité ne peut pas être modifié.',
    );
    await expectReadInFrench(dialog, WRITTEN);

    // The other refusal, armed for the next send: it takes the place of the first.
    model.setNextProblem('updateFeature', {
      code: 'UpdateFeature.StageNotSettable',
      detail:
        'Feature "scheduled-reports" is PLANNED: its stage changes only through changeFeatureStage',
      status: 422,
    });
    await updateMswMocks(page, 'featureCatalog', model);
    await dialog
      .getByRole('button', { name: 'Mettre à jour la fonctionnalité' })
      .click();
    await expect(form.refusal()).toContainText(
      'L’étape d’une fonctionnalité ne change que par un changement d’étape.',
    );
    await expect(form.refusal()).not.toContainText('Le slug');
    await expectReadInFrench(dialog, WRITTEN);
  });
});
