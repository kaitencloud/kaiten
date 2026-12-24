import { expect, expectToast, test } from '../_support/app-test';
import { expectInside } from '../_support/assertions/layout';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FeatureLifecycleDriver } from '../_support/drivers/feature-lifecycle.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { LinkedFeaturesCardDriver } from '../_support/drivers/linked-features-card.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { startInLanguage } from '../_support/language';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { createEmptyEntitlementsModel } from '../entitlements/entitlements.scenarios';
import { createEmptyFeatureFlagsModel } from '../feature-flags/feature-flags.scenarios';
import { expectReadInFrench, writtenByTheApi } from './feature-catalog.french';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import {
  createEmptyFeatureCatalogModel,
  createFeatureLinksCatalogModel,
} from './feature-catalog.scenarios';

// The links of a Feature, flags and entitlements, read in French: the two cards with their rows,
// their ended links and their states, the two dialogs that link, the confirmation that unlinks, the
// toasts, the warning on archiving with its plural, the timeline rows that name a role, the cards of
// the page of a flag and of an entitlement, the links managed from those two pages, what a session
// that may not read the Features is told there, and what each dialog says when there is nothing to
// send. Each is read with no key and no English
// left but what the API wrote: the names of the Features, the flags and the entitlements. A
// refusal of a link is in the console's words. The French of the roles is quoted in the sentences
// of the timeline.

test.use({ timezoneId: 'UTC' });

const CHECKOUT = LINKED_FEATURES.severalFlags;
const BULK_IMPORT = LINKED_FEATURES.endedLinks;
const WORKSPACES = LINKED_FEATURES.entitlementsOnly;

test.beforeEach(async ({ page }) => {
  await startInLanguage(page, 'fr');
});

async function openFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  feature: { name: string; slug: string },
) {
  const model = createFeatureLinksCatalogModel();
  const features = new FeatureCatalogDriver(page, 'fr');
  await installFeatureCatalogWorld(page, model);
  await features.gotoFeature(feature.slug, feature.name);

  return {
    entitlements: new FeatureEntitlementLinksDriver(page, 'fr'),
    features,
    flags: new FeatureFlagLinksDriver(page, 'fr'),
    lifecycle: new FeatureLifecycleDriver(page, 'fr'),
    written: writtenByTheApi(model),
  };
}

test.describe('the cards of the links of a Feature, in French', () => {
  test('the flags: the columns, the role and the stage of each flag, the type, and the date of the link', async ({
    page,
  }) => {
    const { flags, written } = await openFeature(page, CHECKOUT);

    await expect(flags.card()).toContainText('Les flags qui déploient');
    await expect(flags.card().getByRole('columnheader')).toHaveText([
      'Flag',
      'Type',
      'Rôle',
      'Étape de la bêta',
      'Lié le',
      'Actions',
    ]);
    expect(await flags.cells('Checkout rollout')).toEqual([
      'Checkout rollout checkout-rollout',
      'String',
      'Déploiement progressif',
      'Bêta publique',
      '4 mars 2026',
      'Délier',
    ]);
    expect((await flags.cells('Checkout banner'))[2]).toBe('Aucun');
    await expect(flags.linkButton()).toHaveText('Lier un flag');
    await expectReadInFrench(flags.card(), written);
  });

  test('the entitlements and the links that ended: the dates, and why each ended', async ({
    page,
  }) => {
    const { entitlements, flags, written } = await openFeature(
      page,
      BULK_IMPORT,
    );

    await flags.showEnded();
    await entitlements.showEnded();

    await expect(flags.row('Legacy importer')).toContainText(
      'Flag supprimé le 25 févr. 2026',
    );
    await expect(flags.row('Import wizard')).toContainText(
      'Lien retiré le 20 févr. 2026',
    );
    await expect(entitlements.row('Import quota')).toContainText(
      'Droit supprimé le 26 févr. 2026',
    );
    await expect(entitlements.row('Import rows')).toContainText(
      'Lien retiré le 5 mars 2026',
    );
    // An ended link names the role it had, in the words of the console.
    await expect(flags.row('Legacy importer')).toContainText(
      'Contrôle d’accès',
    );
    await expectReadInFrench(flags.card(), written);
    await expectReadInFrench(entitlements.card(), written);
  });

  test('the states: no link yet, for a session that may write, and for one that may not link', async ({
    page,
  }) => {
    const { entitlements, flags, written } = await openFeature(page, CHECKOUT);

    // New checkout is linked to no entitlement.
    await expect(entitlements.empty()).toContainText('Aucun droit lié');
    await expect(entitlements.empty()).toContainText(
      'Liez-en un pour dire quel droit l’accorde.',
    );
    await expect(
      entitlements.empty().getByRole('link', { name: 'Lier un droit' }),
    ).toBeVisible();
    await expectReadInFrench(entitlements.card(), written);
    await expect(flags.card()).not.toContainText('Aucun flag lié');
  });
});

test.describe('the dialogs of the links of a Feature, in French', () => {
  test('the dialog that links a flag, a refusal naming the Feature that has the flag, the role, and the toast of the link', async ({
    page,
  }) => {
    const { features, flags, written } = await openFeature(page, BULK_IMPORT);

    const dialog = await flags.openLinkDialog();
    await expect(dialog).toContainText(
      'Choisissez un flag de votre organisation à lier à cette fonctionnalité',
    );
    await expect(flags.roleSelect()).toBeVisible();
    await expectReadInFrench(dialog, written);

    // The flag serves another Feature: the console says which, by its name, in French.
    await flags.chooseFlag('new checkout flow', /New checkout flow/);
    await flags.submitLinkButton().click();
    await expect(dialog).toContainText(
      `Ce flag sert déjà la fonctionnalité « ${CHECKOUT.name} ».`,
    );
    await expectReadInFrench(dialog, written);

    await flags.chooseFlag('csv', /CSV columns/);
    await flags.chooseRoleInDialog('Coupe-circuit');
    await flags.submitLinkButton().click();

    await expectToast(page, 'Lié au flag CSV columns');
    await expect(flags.row('CSV columns')).toContainText('Coupe-circuit');
    expect((await features.entryTexts())[0]).toContain(
      'Lié au flag CSV columns avec le rôle « Coupe-circuit »',
    );
    // The name alone is the link, wherever French puts it in the sentence.
    const link = features.entryLinks(features.entries().first());
    await expect(link).toHaveText('CSV columns');
    await expect(link).toHaveAttribute('href', '/feature-flags/csv-columns');
  });

  test('the dialog that links an entitlement, and the toast of the link', async ({
    page,
  }) => {
    const { entitlements, written } = await openFeature(page, WORKSPACES);

    const dialog = await entitlements.openLinkDialog();
    await expect(dialog).toContainText(
      'Choisissez un droit de votre organisation',
    );
    await expectReadInFrench(dialog, written);

    await entitlements.chooseEntitlement('api', /API calls/);
    await entitlements.submitLinkButton().click();

    await expectToast(page, 'Lié au droit API calls');
    await expect(entitlements.row('API calls')).toBeVisible();
  });

  test('the confirmation that unlinks, and the toast of each unlink', async ({
    page,
  }) => {
    const { entitlements, flags, written } = await openFeature(
      page,
      BULK_IMPORT,
    );

    const flagDialog = await flags.openUnlinkDialog('Import beta');
    await expect(flagDialog).toContainText('Le lien prend fin.');
    await expect(flagDialog).toContainText('reste dans l’historique');
    await expectReadInFrench(flagDialog, written);
    await flags.confirmUnlinkButton('Import beta').click();
    await expectToast(page, 'Flag Import beta délié');
    await expect(flags.row('Import beta')).toHaveCount(0);

    // The entitlements of Bulk import have none live: link one, then unlink it.
    await entitlements.openLinkDialog();
    await entitlements.chooseEntitlement('seats', /Seats/);
    await entitlements.submitLinkButton().click();
    const entitlementDialog = await entitlements.openUnlinkDialog('Seats');
    await expectReadInFrench(entitlementDialog, written);
    await entitlements.confirmUnlinkButton('Seats').click();
    await expectToast(page, 'Droit Seats délié');
  });

  test('the role changed where it is shown: the editor, the options and the toast', async ({
    page,
  }) => {
    const { features, flags, written } = await openFeature(page, CHECKOUT);

    const editor = await flags
      .inline()
      .open('Modifier le rôle de Checkout banner');
    await expectReadInFrench(editor, written);
    await editor
      .getByRole('group')
      .getByRole('button', { name: 'Test A/B', exact: true })
      .click();

    await expectToast(page, 'Modification enregistrée');
    await expect(flags.row('Checkout banner')).toContainText('Test A/B');
    expect((await features.entryTexts())[0]).toContain(
      'Rôle « Test A/B » attribué au flag Checkout banner',
    );
  });
});

test.describe('the archiving warning, in French', () => {
  test('counts the Instances still granted an entitlement the Feature is linked to, in the plural', async ({
    page,
  }) => {
    const { lifecycle, written } = await openFeature(page, WORKSPACES);

    await lifecycle.archiveButton().click();
    await lifecycle.saveStageButton().click();

    await expect(lifecycle.stageWarnings().getByRole('listitem')).toHaveText([
      'Un droit auquel cette fonctionnalité est liée est encore accordé à 3 instances.',
    ]);
    await expectReadInFrench(lifecycle.stageResult(), written);
  });

  test('and in the singular, once only one Instance is left', async ({
    page,
  }) => {
    const { entitlements, lifecycle } = await openFeature(page, WORKSPACES);

    // Seats is what three Instances are granted; Single sign-on, one.
    await entitlements.openUnlinkDialog('Seats');
    await entitlements.confirmUnlinkButton('Seats').click();
    await expect(entitlements.row('Seats')).toHaveCount(0);
    await lifecycle.archiveButton().click();
    await lifecycle.saveStageButton().click();

    await expect(lifecycle.stageWarnings().getByRole('listitem')).toHaveText([
      'Un droit auquel cette fonctionnalité est liée est encore accordé à 1 instance.',
    ]);
  });
});

test.describe('the timeline of a Feature with links, in French', () => {
  test('names the role in each row that has one, between quotation marks, and keeps one sentence for the rest', async ({
    page,
  }) => {
    const { features, written } = await openFeature(page, CHECKOUT);

    const texts = await features.entryTexts();
    for (const sentence of [
      'Lié au flag New checkout flow avec le rôle « Contrôle d’accès »',
      'Rôle modifié sur le flag Checkout rollout : de « Contrôle d’accès » à « Déploiement progressif »',
      'Lié au flag Checkout experiment avec le rôle « Test A/B »',
      'Lié au flag Checkout kill switch avec le rôle « Coupe-circuit »',
    ]) {
      expect(
        texts.some((text) => text.includes(sentence)),
        sentence,
      ).toBe(true);
    }
    // A link with no role has no role to say.
    expect(
      texts.some((text) => text.includes('Lié au flag Checkout banner')),
    ).toBe(true);
    await expectReadInFrench(features.timeline(), written);
  });

  test('says what was unlinked or deleted with the role it had', async ({
    page,
  }) => {
    const { features, written } = await openFeature(page, BULK_IMPORT);

    const texts = await features.entryTexts();
    for (const sentence of [
      'Lien avec le flag Import wizard retiré (rôle : « Déploiement progressif »)',
      'Flag Legacy importer supprimé alors qu’il était lié (rôle : « Contrôle d’accès »)',
      'Droit Import quota supprimé alors qu’il était lié',
    ]) {
      expect(
        texts.some((text) => text.includes(sentence)),
        sentence,
      ).toBe(true);
    }
    await expectReadInFrench(features.timeline(), written);
  });
});

test.describe('the cards of a flag and of an entitlement, in French', () => {
  test('the Feature of a flag, and the sentence of a flag that releases none', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const written = writtenByTheApi(createFeatureLinksCatalogModel());
    const card = new LinkedFeaturesCardDriver(page, 'flag', 'fr');

    await page.goto('/feature-flags/new-checkout-flow');
    await card.expectNames(['New checkout']);
    await expect(card.stage('New checkout')).toHaveText('Bêta');
    await expect(card.card()).toContainText(
      'La fonctionnalité que ce flag déploie auprès des clients.',
    );
    await expectReadInFrench(card.card(), written);

    await page.goto('/feature-flags/dark-theme-toggle');
    await expect(card.empty()).toHaveText(
      'Ce flag ne déploie aucune fonctionnalité.',
    );
    await expectReadInFrench(card.card(), written);
  });

  test('the link managed from the page of a flag: the dialog, the role, the confirmation and the toasts', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const written = writtenByTheApi(createFeatureLinksCatalogModel());
    const card = new FlagFeatureLinkDriver(page, 'fr');
    await page.goto('/feature-flags/dark-theme-toggle');

    await expect(card.linkButton()).toHaveText('Lier à une fonctionnalité');
    const dialog = await card.openLinkDialog();
    await expect(dialog).toContainText(
      'Choisissez la fonctionnalité que ce flag déploie',
    );
    await expectReadInFrench(dialog, written);
    await card.featureField().click();
    await expect(
      page.getByRole('option', { name: 'New checkout · Bêta' }),
    ).toBeVisible();
    await card.searchField().fill('bulk');
    await page
      .getByRole('option', { name: 'Bulk import · Disponible' })
      .click();
    await card.chooseRoleInDialog('Coupe-circuit');
    await card.submitLinkButton().click();
    await expectToast(page, 'Lié à la fonctionnalité Bulk import');

    await card.expectNames(['Bulk import']);
    await expect(card.roleTrigger('Dark theme toggle')).toHaveText(
      'Coupe-circuit',
    );
    await expectReadInFrench(card.card(), written);

    const confirmation = await card.openUnlinkDialog('Bulk import');
    await expect(confirmation).toContainText('Le lien prend fin.');
    await expectReadInFrench(confirmation, written);
    await card.confirmUnlinkButton('Bulk import').click();
    await expectToast(page, 'Délié de la fonctionnalité Bulk import');
    await expect(card.empty()).toBeVisible();
  });

  test('the links managed from the page of an entitlement: the dialog, the confirmation, a refusal and the toasts', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    await installFeatureCatalogWorld(page, model);
    const written = writtenByTheApi(createFeatureLinksCatalogModel());
    const card = new ObjectFeatureLinkDriver(page, 'entitlement', 'fr');
    await page.goto('/catalog/entitlements/seats');

    await expect(card.linkButton()).toHaveText('Lier à une fonctionnalité');
    const dialog = await card.openLinkDialog();
    await expect(dialog).toContainText(
      'Choisissez une fonctionnalité que ce droit accorde.',
    );
    await expectReadInFrench(dialog, written);
    await card.featureField().click();
    await expect(
      page.getByRole('option', { name: 'New checkout · Bêta' }),
    ).toBeVisible();
    await card.searchField().fill('bulk');
    await page
      .getByRole('option', { name: 'Bulk import · Disponible' })
      .click();
    await card.submitLinkButton().click();
    await expectToast(page, 'Lié à la fonctionnalité Bulk import');

    await expect(card.link('Bulk import')).toBeVisible();
    await expectReadInFrench(card.card(), written);

    const confirmation = await card.openUnlinkDialog('Bulk import');
    await expect(confirmation).toContainText('Le lien prend fin.');
    await expectReadInFrench(confirmation, written);
    await card.confirmUnlinkButton('Bulk import').click();
    await expectToast(page, 'Délié de la fonctionnalité Bulk import');
    await expect(card.link('Bulk import')).toHaveCount(0);

    model.unlinkFeatureFromEntitlement('team-workspaces', 'seats');
    await updateMswMocks(page, 'featureCatalog', model);
    await card.openUnlinkDialog('Team workspaces');
    await card.confirmUnlinkButton('Team workspaces').click();
    await expect(card.unlinkDialog('Team workspaces')).toContainText(
      'Ce droit n’est plus lié à la fonctionnalité « Team workspaces ».',
    );
  });

  // The French words of the opener are too long to sit beside the title in a narrow card.
  test('the link to the dialog stays inside the card of an entitlement, on a phone and in three columns', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const card = new ObjectFeatureLinkDriver(page, 'entitlement', 'fr');
    await page.goto('/catalog/entitlements/seats');
    await card.expectNames(['Team workspaces']);

    for (const width of [320, 375, 1280]) {
      await page.setViewportSize({ height: 812, width });
      await expectInside(card.card(), card.linkButton());
    }
  });

  test('the link to the dialog stays inside the card of a flag, on a phone and in three columns', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const card = new FlagFeatureLinkDriver(page, 'fr');
    await page.goto('/feature-flags/dark-theme-toggle');
    await expect(card.linkButton()).toBeVisible();

    for (const width of [320, 375, 1280]) {
      await page.setViewportSize({ height: 812, width });
      await expectInside(card.card(), card.linkButton());
    }
  });

  test('the Features of an entitlement, and the sentence of one that grants none', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const written = writtenByTheApi(createFeatureLinksCatalogModel());
    const card = new LinkedFeaturesCardDriver(page, 'entitlement', 'fr');

    await page.goto('/catalog/entitlements/seats');
    await card.expectNames(['Team workspaces']);
    await expect(card.stage('Team workspaces')).toHaveText('Disponible');
    await expectReadInFrench(card.card(), written);

    await page.goto('/catalog/entitlements/api-calls');
    await expect(card.empty()).toBeVisible();
    await expectReadInFrench(card.card(), written);
  });
});

test.describe('the pages of a flag and of an entitlement, in French, when there is nothing to do', () => {
  test('a session that may not read the Features is told so on both pages', async ({
    page,
  }) => {
    // The name of the scope is the token's, and is written as it is in both languages.
    const written = [
      ...writtenByTheApi(createFeatureLinksCatalogModel()),
      'read:features',
    ];
    await signInWithScopes(page, SESSION_SCOPES.flagsReader);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await page.goto('/feature-flags/new-checkout-flow');
    const flag = new LinkedFeaturesCardDriver(page, 'flag', 'fr');

    await expect(flag.needsScope()).toHaveText(
      'Afficher la fonctionnalité de ce flag demande le scope read:features, que votre session n’a pas.',
    );
    await expectReadInFrench(flag.card(), written);

    await signInWithScopes(page, SESSION_SCOPES.entitlementsReader);
    await page.goto('/catalog/entitlements/seats');
    const entitlement = new LinkedFeaturesCardDriver(page, 'entitlement', 'fr');

    await expect(entitlement.needsScope()).toHaveText(
      'Afficher les fonctionnalités de ce droit demande le scope read:features, que votre session n’a pas.',
    );
    await expectReadInFrench(entitlement.card(), written);
  });

  test('the dialog of a flag says which Feature it serves, and the role refused is said with its name', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToFlag', {
      code: 'LinkFeatureToFlag.NotFound',
      detail: 'Feature "new-checkout" not found',
      status: 404,
    });
    const written = writtenByTheApi(createFeatureLinksCatalogModel());
    await installFeatureCatalogWorld(page, model);
    const card = new FlagFeatureLinkDriver(page, 'fr');
    await page.goto(card.linkDialogPath('new-checkout-flow'));

    await expect(card.linkDialog()).toContainText(
      `Ce flag sert déjà la fonctionnalité « ${CHECKOUT.name} ».`,
    );
    await expect(card.linkDialog()).not.toContainText('Choisissez');
    await expectReadInFrench(card.linkDialog(), written);
    await page.keyboard.press('Escape');

    await card.changeRole('New checkout flow', 'Déploiement progressif');
    await expectToast(
      page,
      `La fonctionnalité « ${CHECKOUT.name} » n’existe plus.`,
    );
  });

  test('each dialog says there is no Feature yet in an organization that has none', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createEmptyFeatureCatalogModel());

    for (const [kind, path] of [
      ['flag', '/feature-flags/dark-theme-toggle/link-feature'],
      ['entitlement', '/catalog/entitlements/seats/link-feature'],
    ] as const) {
      const card = new ObjectFeatureLinkDriver(page, kind, 'fr');
      await page.goto(path);

      await expect(card.linkDialog()).toContainText(
        'Votre organisation n’a pas encore de fonctionnalité.',
      );
      await expectReadInFrench(card.linkDialog(), []);
    }
  });

  test('the dialogs of a Feature say there is no flag and no entitlement yet in an organization that has none', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const written = writtenByTheApi(model);
    await installFeatureCatalogWorld(page, model, {
      entitlements: createEmptyEntitlementsModel(),
      flags: createEmptyFeatureFlagsModel(),
    });
    await new FeatureCatalogDriver(page, 'fr').gotoFeature(
      CHECKOUT.slug,
      CHECKOUT.name,
    );

    for (const [links, sentence] of [
      [
        new FeatureFlagLinksDriver(page, 'fr'),
        'Votre organisation n’a pas encore de flag.',
      ],
      [
        new FeatureEntitlementLinksDriver(page, 'fr'),
        'Votre organisation n’a pas encore de droit.',
      ],
    ] as const) {
      await page.goto(links.linkDialogPath(CHECKOUT.slug));

      await expect(links.linkDialog()).toContainText(sentence);
      await expect(links.linkDialog()).not.toContainText('Choisissez');
      await expectReadInFrench(links.linkDialog(), written);
    }
  });

  test('the card of a combined entitlement says why it has no Feature', async ({
    page,
  }) => {
    const written = writtenByTheApi(createFeatureLinksCatalogModel());
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await page.goto('/catalog/entitlements/total-usage');
    await new EntitlementDetailDriver(page).expectLoaded('Total usage');
    const card = new LinkedFeaturesCardDriver(page, 'entitlement', 'fr');

    await expect(card.card()).toContainText(
      'Un droit combiné n’est jamais accordé, donc aucune fonctionnalité ne lui est liée.',
    );
    await expectReadInFrench(card.card(), written);
  });
});
