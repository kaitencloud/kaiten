import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { LinkedFeaturesCardDriver } from '../_support/drivers/linked-features-card.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import {
  installAiCapability,
  installFlagEvaluations,
  updateMswMocks,
} from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import {
  createFeatureLinksCatalogModel,
  createSevenLinkedFeaturesCatalogModel,
} from './feature-catalog.scenarios';

// The card of the Features linked to an entitlement, on the Overview of the entitlement's page:
// what it shows, and the links managed from there (made through a dialog with an address of its
// own, ended after a confirmation), each read back on the page of the Feature and in its timeline.
// It lives in this folder, with the world of the links, because it spans two objects: the
// entitlement and the Features linked to it, which the model of the Features and the model of the
// entitlements serve together. `seats` is linked to Team workspaces (GA); `api-calls` to no
// Feature; `total-usage` is combined, which no Feature is linked to.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const FEATURES = /^\/api\/features(\?.*)?$/;
const LINK_WRITES = /^\/api\/features\/[^/]+\/entitlements(\/.*)?$/;

async function openEntitlement(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  slug: string,
  name: string,
) {
  const entitlement = new EntitlementDetailDriver(page);
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
  await entitlement.goto(slug);
  await entitlement.expectLoaded(name);

  return new ObjectFeatureLinkDriver(page, 'entitlement');
}

/** The page of the Feature `name`, reached inside the session by its link on the card. */
async function followToFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  card: ObjectFeatureLinkDriver,
  name: string,
) {
  const features = new FeatureCatalogDriver(page);
  await card.link(name).click();
  await features.expectPageLoaded(name);

  return { features, links: new FeatureEntitlementLinksDriver(page) };
}

test.describe('the Features on the page of an entitlement', () => {
  test('names each Feature linked to the entitlement with its stage, and describes the card', async ({
    page,
  }) => {
    const card = await openEntitlement(page, 'seats', 'Seats');

    await card.expectNames(['Team workspaces']);
    await expect(card.stage('Team workspaces')).toHaveAttribute(
      'data-stage',
      'GA',
    );
    await expect(card.stage('Team workspaces')).toHaveText(
      'Generally available',
    );
    await expect(card.card()).toContainText(
      'The features this entitlement grants.',
    );
    await expect(card.link('Team workspaces')).toHaveAttribute(
      'href',
      '/catalog/features/team-workspaces',
    );
  });

  test('asks only for the Features of this entitlement, and writes nothing', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    const writes = recordWrites(page, LINK_WRITES);
    const card = await openEntitlement(page, 'seats', 'Seats');
    await card.expectNames(['Team workspaces']);

    expect(reads).toEqual([
      expect.objectContaining({ search: '?entitlement=seats&limit=200' }),
    ]);
    expect(writes).toEqual([]);
    // The unlink of the one Feature is all the card acts with, beside the link that offers another.
    await expect(card.card().getByRole('button')).toHaveCount(1);
    await expect(card.linkButton()).toHaveAttribute(
      'href',
      card.linkDialogPath('seats'),
    );
  });

  test('sits in the third column, under the licenses, on a wide screen', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const card = await openEntitlement(page, 'seats', 'Seats');
    await card.expectNames(['Team workspaces']);

    const licenses = await page
      .locator('main [data-slot="card"]')
      .filter({ hasText: 'Linked licenses' })
      .first()
      .boundingBox();
    const features = await card.card().boundingBox();

    expect(features?.x).toBeCloseTo(licenses?.x ?? -1, 0);
    expect(features?.y).toBeGreaterThan(
      (licenses?.y ?? 0) + (licenses?.height ?? 0),
    );
  });

  test('opens the page of a Feature from its name', async ({ page }) => {
    const card = await openEntitlement(page, 'seats', 'Seats');
    const features = new FeatureCatalogDriver(page);

    await card.link('Team workspaces').click();

    await expect(page).toHaveURL('/catalog/features/team-workspaces');
    await features.expectPageLoaded('Team workspaces');
  });

  test('says an entitlement with no Feature is linked to none', async ({
    page,
  }) => {
    const card = await openEntitlement(page, 'api-calls', 'API calls');

    await expect(card.empty()).toHaveText(
      'No feature is linked to this entitlement yet.',
    );
    await expect(card.rows()).toHaveCount(0);
    await expect(card.linkButton()).toBeVisible();
  });

  test('says a combined entitlement is never linked, and does not ask', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    const card = await openEntitlement(page, 'total-usage', 'Total usage');

    await expect(
      page.getByText(/A combined entitlement is never granted/),
    ).toBeVisible();
    await expect(card.linkButton()).toHaveCount(0);
    await expect(card.card().getByRole('button')).toHaveCount(0);
    expect(
      reads.filter((read) => read.search?.includes('entitlement=')),
    ).toEqual([]);
  });

  test('lists a second Feature once it is linked from its own page', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const links = new FeatureEntitlementLinksDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await features.gotoFeature(
      LINKED_FEATURES.endedLinks.slug,
      LINKED_FEATURES.endedLinks.name,
    );

    await links.openLinkDialog();
    await links.chooseEntitlement('seats', /Seats/);
    await links.submitLinkButton().click();
    await expect(links.row('Seats')).toBeVisible();
    await links.entitlementLink('Seats').click();
    await expect(page).toHaveURL('/catalog/entitlements/seats');
    const card = new LinkedFeaturesCardDriver(page, 'entitlement');

    await expect
      .poll(async () => [...(await card.names())].sort())
      .toEqual(['Bulk import', 'Team workspaces']);
  });

  test('stops showing the Feature once the link is ended from the page of the Feature', async ({
    page,
  }) => {
    const card = await openEntitlement(page, 'seats', 'Seats');
    const features = new FeatureCatalogDriver(page);
    const links = new FeatureEntitlementLinksDriver(page);
    await card.expectNames(['Team workspaces']);

    await card.link('Team workspaces').click();
    await features.expectPageLoaded('Team workspaces');
    await links.openUnlinkDialog('Seats');
    await links.confirmUnlinkButton('Seats').click();
    await expectToast(page, 'Unlinked from Seats');
    await expect(links.row('Seats')).toHaveCount(0);

    await page.goBack();

    await expect(page).toHaveURL('/catalog/entitlements/seats');
    await expect(card.empty()).toHaveText(
      'No feature is linked to this entitlement yet.',
    );
  });

  test('ends the link of a Feature when the entitlement is deleted from the console', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const links = new FeatureEntitlementLinksDriver(page);
    const list = new EntitlementsListDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await features.gotoFeature(
      LINKED_FEATURES.entitlementsOnly.slug,
      LINKED_FEATURES.entitlementsOnly.name,
    );
    await links.expectNames(['Audit retention', 'Single sign-on', 'Seats']);
    const entries = (await features.entryTexts()).length;

    // The deletion is made from the list, inside the same session: what the page of the Feature
    // read before must not be shown again as it was.
    await page
      .getByRole('link', { name: 'Entitlements', exact: true })
      .first()
      .click();
    await list.expectLoaded();
    await list.openDeleteDialog('Audit retention');
    await page.getByRole('button', { name: 'Confirm', exact: true }).click();
    await list.expectEntitlementHidden('Audit retention');
    await page.goBack();
    await features.expectPageLoaded('Team workspaces');

    await links.expectNames(['Single sign-on', 'Seats']);
    await links.showEnded();
    await links.expectNames(['Single sign-on', 'Seats', 'Audit retention']);
    expect((await links.cells('Audit retention'))[2]).toMatch(
      /Entitlement deleted/,
    );
    await expect(links.entitlementLink('Audit retention')).toHaveCount(0);
    await expect(links.unlinkButton('Audit retention')).toHaveCount(0);
    await features.expectEntryCount(entries + 1);
    expect((await features.entryTexts())[0]).toContain(
      'Entitlement Audit retention deleted while linked',
    );
  });

  test('says a session that may not list Features may not, and asks for nothing', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    await signInWithScopes(page, ['read:entitlements']);
    const card = await openEntitlement(page, 'seats', 'Seats');

    await expect(card.needsScope()).toHaveText(
      'Showing the features of this entitlement needs the read:features scope, which your session does not hold.',
    );
    await expect(card.rows()).toHaveCount(0);
    await expect(
      new ObjectFeatureLinkDriver(page, 'entitlement').linkButton(),
    ).toHaveCount(0);
    expect(reads).toEqual([]);
  });

  test('keeps the page whole when the read of the Features fails, and reads again on a retry', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('listFeatures', {
      code: 'UNAVAILABLE',
      detail: 'Features are down.',
      status: 503,
    });
    const entitlement = new EntitlementDetailDriver(page);
    await installFeatureCatalogWorld(page, model);
    await entitlement.goto('seats');
    await entitlement.expectLoaded('Seats');
    const card = new LinkedFeaturesCardDriver(page, 'entitlement');

    await expect(card.problem()).toContainText('Features are down.');
    await expect(page.getByText('General Information')).toBeVisible();

    await card.problem().getByRole('button', { name: 'Retry' }).click();

    await card.expectNames(['Team workspaces']);
  });
});

test.describe('the links of an entitlement, managed from its page', () => {
  test('links a Feature, which the card, the page of the Feature and its timeline then show', async ({
    page,
  }) => {
    const writes = recordWrites(page, LINK_WRITES);
    const card = await openEntitlement(page, 'api-calls', 'API calls');

    await card.openLinkDialog();
    await expect(page).toHaveURL(card.linkDialogPath('api-calls'));
    await card.chooseFeature('bulk', 'Bulk import · Generally available');
    await card.submitLinkButton().click();

    await expectToast(page, 'Linked to Bulk import');
    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL('/catalog/entitlements/api-calls');
    await card.expectNames(['Bulk import']);
    // An entitlement may be linked to several Features.
    await expect(card.linkButton()).toBeVisible();
    expect(writes).toEqual([
      expect.objectContaining({
        method: 'PUT',
        pathname: '/api/features/bulk-import/entitlements/api-calls',
      }),
    ]);

    const { features, links } = await followToFeature(
      page,
      card,
      'Bulk import',
    );
    await expect(links.row('API calls')).toBeVisible();
    await expect(features.entries().first()).toContainText(
      'Linked to entitlement API calls',
    );
  });

  test('offers the Features that are not archived and not linked yet, by name with their stage, without reading them before the dialog opens', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    const card = await openEntitlement(page, 'seats', 'Seats');
    await card.expectNames(['Team workspaces']);
    expect(reads.map((read) => read.search)).toEqual([
      '?entitlement=seats&limit=200',
    ]);

    await card.openLinkDialog();
    await card.featureField().click();

    // In the order of their names, whatever their stage.
    await expect(page.getByRole('option')).toHaveText([
      'AI summaries · Alpha',
      'Audit log · Generally available',
      'Bulk import · Generally available',
      'CSV export · Generally available',
      'Dark mode · Planned',
      'Dashboard widgets · Beta',
      'Legacy XML export · Deprecated',
      'New checkout · Beta',
      'Role-based access control with custom roles, per-project permissions and delegated administration · Beta',
      'Saved views · Planned',
      'Scheduled reports · Planned',
      'Single sign-on · Beta',
    ]);
    // Linked already.
    await expect(
      page.getByRole('option', { name: /Team workspaces/ }),
    ).toHaveCount(0);
    // Slack digest is archived.
    await expect(
      page.getByRole('option', { name: /Slack digest/ }),
    ).toHaveCount(0);
  });

  test('unlinks after a confirmation, and the page of the Feature keeps the link in its history', async ({
    page,
  }) => {
    const card = await openEntitlement(page, 'seats', 'Seats');
    const features = new FeatureCatalogDriver(page);
    const links = new FeatureEntitlementLinksDriver(page);
    // The page of the Feature was read before the write: it must not be shown again as it was.
    await card.link('Team workspaces').click();
    await features.expectPageLoaded('Team workspaces');
    await page.goBack();
    await card.expectNames(['Team workspaces']);

    await card.openUnlinkDialog('Team workspaces');
    await card.confirmUnlinkButton('Team workspaces').click();

    await expectToast(page, 'Unlinked from Team workspaces');
    await expect(card.empty()).toHaveText(
      'No feature is linked to this entitlement yet.',
    );
    await expect(card.linkButton()).toBeFocused();

    await page.goForward();
    await features.expectPageLoaded('Team workspaces');
    await expect(links.row('Single sign-on')).toBeVisible();
    await expect(links.row('Seats')).toHaveCount(0);
    await expect(features.entries().first()).toContainText(
      'Unlinked from entitlement Seats',
    );
  });

  test('keeps a folded list folded, and an unfolded one unfolded, when a Feature is unlinked', async ({
    page,
  }) => {
    const entitlement = new EntitlementDetailDriver(page);
    await installFeatureCatalogWorld(
      page,
      createSevenLinkedFeaturesCatalogModel(),
    );
    await entitlement.goto('seats');
    await entitlement.expectLoaded('Seats');
    const card = new ObjectFeatureLinkDriver(page, 'entitlement');
    await expect(card.rows()).toHaveCount(5);
    const [first, second] = await card.names();

    await card.openUnlinkDialog(first as string);
    await card.confirmUnlinkButton(first as string).click();
    await expectToast(page, `Unlinked from ${first}`);
    await expect(card.moreButton()).toHaveText('Show 1 more feature');
    await expect(card.rows()).toHaveCount(5);

    await card.moreButton().click();
    await expect(card.rows()).toHaveCount(6);
    await card.openUnlinkDialog(second as string);
    await card.confirmUnlinkButton(second as string).click();
    await expectToast(page, `Unlinked from ${second}`);

    await expect(card.rows()).toHaveCount(5);
    await expect(card.moreButton()).toHaveCount(0);
    await expect(card.linkButton()).toBeFocused();
  });

  test('says in the confirmation, naming the Feature, that a link ended meanwhile is no longer there', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const entitlement = new EntitlementDetailDriver(page);
    await installFeatureCatalogWorld(page, model);
    await entitlement.goto('seats');
    await entitlement.expectLoaded('Seats');
    const card = new ObjectFeatureLinkDriver(page, 'entitlement');
    await card.expectNames(['Team workspaces']);

    // Another person unlinks it after this page read it.
    model.unlinkFeatureFromEntitlement('team-workspaces', 'seats');
    await updateMswMocks(page, 'featureCatalog', model);
    await card.openUnlinkDialog('Team workspaces');
    await card.confirmUnlinkButton('Team workspaces').click();

    await expect(card.unlinkDialog('Team workspaces')).toContainText(
      'This entitlement is no longer linked to the feature “Team workspaces”.',
    );
    await card.cancelUnlinkButton('Team workspaces').click();
    await expect(card.empty()).toBeVisible();
    // The button that asked went with its row.
    await expect(card.linkButton()).toBeFocused();
  });

  test('shows a session that may only read the list, and offers it nothing', async ({
    page,
  }) => {
    const writes = recordWrites(page, LINK_WRITES);
    await signInWithScopes(page, SESSION_SCOPES.featuresReaderOfLinks);
    const card = await openEntitlement(page, 'seats', 'Seats');

    await card.expectNames(['Team workspaces']);
    await expect(card.card().getByRole('button')).toHaveCount(0);
    await expect(card.linkButton()).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test('replaces the address of the dialog of a combined entitlement with its page', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const card = new ObjectFeatureLinkDriver(page, 'entitlement');

    await page.goto(card.linkDialogPath('total-usage'));

    await expect(page).toHaveURL('/catalog/entitlements/total-usage');
    await expect(
      page.getByText(/A combined entitlement is never granted/),
    ).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('links an AI credit entitlement from its page once AI is available to the organization', async ({
    page,
  }) => {
    await installAiCapability(page, true);
    await installFlagEvaluations(page, { 'ai-credits': true });
    const card = await openEntitlement(page, 'ai-credits', 'AI credits');

    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);
    await card.submitLinkButton().click();

    await expectToast(page, 'Linked to Bulk import');
    await card.expectNames(['Bulk import']);
  });

  test('keeps the dialog of an AI credit entitlement out of reach while AI is off', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    const card = new ObjectFeatureLinkDriver(page, 'entitlement');

    await page.goto(card.linkDialogPath('ai-credits'));

    await expect(page.getByText('Page not found').first()).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});
