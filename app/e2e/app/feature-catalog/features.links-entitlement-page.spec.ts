import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { LinkedFeaturesCardDriver } from '../_support/drivers/linked-features-card.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { signInWithScopes } from '../_support/session-scopes';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// The card of the Features linked to an entitlement, on the Overview of the entitlement's page. It
// lives in this folder, with the world of the links, because it spans two objects: the entitlement
// and the Features linked to it, which the model of the Features and the model of the entitlements
// serve together. `seats` is linked to Team workspaces (GA); `api-calls` to no Feature; `total-usage`
// is combined, which no Feature is linked to.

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

  return new LinkedFeaturesCardDriver(page, 'entitlement');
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
    // Read only: nothing in the card links or unlinks.
    await expect(card.card().getByRole('button')).toHaveCount(0);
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
  });

  test('says a combined entitlement is never linked, and does not ask', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    await openEntitlement(page, 'total-usage', 'Total usage');

    await expect(
      page.getByText(/A combined entitlement is never granted/),
    ).toBeVisible();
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
