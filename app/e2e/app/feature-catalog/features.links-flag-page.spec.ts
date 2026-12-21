import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { LinkedFeaturesCardDriver } from '../_support/drivers/linked-features-card.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { signInWithScopes } from '../_support/session-scopes';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// The card of the Feature a flag serves, on the Overview of the flag's page. It lives in this
// folder, with the world of the links, because it spans two objects: the flag and the Feature
// linked to it, which the model of the Features and the model of the flags serve together. The
// flag `new-checkout-flow` serves New checkout (BETA); `dark-theme-toggle` serves no Feature.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const FEATURES = /^\/api\/features(\?.*)?$/;
const LINK_WRITES = /^\/api\/features\/[^/]+\/feature-flags(\/.*)?$/;

async function openFlag(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  slug: string,
  name: string,
) {
  const flag = new FeatureFlagDetailDriver(page);
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
  await flag.goto(slug);
  await flag.expectLoaded(name);

  return new LinkedFeaturesCardDriver(page, 'flag');
}

test.describe('the Feature on the page of a flag', () => {
  test('names the Feature the flag serves with its stage, and describes the card', async ({
    page,
  }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');

    await card.expectNames(['New checkout']);
    await expect(card.stage('New checkout')).toHaveAttribute(
      'data-stage',
      'BETA',
    );
    await expect(card.stage('New checkout')).toHaveText('Beta');
    await expect(card.card()).toContainText(
      'The feature this flag releases to customers.',
    );
    await expect(card.link('New checkout')).toHaveAttribute(
      'href',
      '/catalog/features/new-checkout',
    );
  });

  test('asks only for the Features of this flag, once, and writes nothing', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    const writes = recordWrites(page, LINK_WRITES);
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');
    await card.expectNames(['New checkout']);

    expect(reads).toEqual([
      expect.objectContaining({ search: '?flag=new-checkout-flow&limit=200' }),
    ]);
    expect(writes).toEqual([]);
    // Read only: nothing in the card links or unlinks.
    await expect(card.card().getByRole('button')).toHaveCount(0);
  });

  test('opens the page of the Feature from its name', async ({ page }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');
    const features = new FeatureCatalogDriver(page);

    await card.link('New checkout').click();

    await expect(page).toHaveURL('/catalog/features/new-checkout');
    await features.expectPageLoaded('New checkout');
  });

  test('says a flag that serves no Feature serves none', async ({ page }) => {
    const card = await openFlag(page, 'dark-theme-toggle', 'Dark theme toggle');

    await expect(card.empty()).toHaveText('This flag releases no feature.');
    await expect(card.rows()).toHaveCount(0);
  });

  test('stops showing the Feature once the link is ended from the page of the Feature', async ({
    page,
  }) => {
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');
    const features = new FeatureCatalogDriver(page);
    const flags = new FeatureFlagLinksDriver(page);
    await card.expectNames(['New checkout']);

    // The page of the Feature is reached inside the same session, so what the flag's page read stays in
    // the cache: it must not be shown again as it was.
    await card.link('New checkout').click();
    await features.expectPageLoaded('New checkout');
    await flags.openUnlinkDialog('New checkout flow');
    await flags.confirmUnlinkButton('New checkout flow').click();
    await expectToast(page, 'Unlinked from New checkout flow');
    await expect(flags.row('New checkout flow')).toHaveCount(0);

    await page.goBack();

    await expect(page).toHaveURL('/feature-flags/new-checkout-flow');
    await expect(card.empty()).toHaveText('This flag releases no feature.');
    await expect(card.rows()).toHaveCount(0);
  });

  test('shows the Feature a flag was just linked to, from the page of the Feature', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const flags = new FeatureFlagLinksDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await features.gotoFeature(
      LINKED_FEATURES.endedLinks.slug,
      LINKED_FEATURES.endedLinks.name,
    );

    await flags.openLinkDialog();
    await flags.chooseFlag('dark', /Dark theme toggle/);
    await flags.submitLinkButton().click();
    await expect(flags.row('Dark theme toggle')).toBeVisible();

    await flags.flagLink('Dark theme toggle').click();
    await expect(page).toHaveURL('/feature-flags/dark-theme-toggle');
    const card = new LinkedFeaturesCardDriver(page, 'flag');

    await card.expectNames(['Bulk import']);
    await expect(card.stage('Bulk import')).toHaveAttribute('data-stage', 'GA');
  });

  test('says a session that may not list Features may not, and asks for nothing', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    await signInWithScopes(page, ['read:feature_flags']);
    const card = await openFlag(page, 'new-checkout-flow', 'New checkout flow');

    await expect(card.needsScope()).toHaveText(
      'Showing the feature of this flag needs the read:features scope, which your session does not hold.',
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
    const flag = new FeatureFlagDetailDriver(page);
    await installFeatureCatalogWorld(page, model);
    await flag.goto('new-checkout-flow');
    await flag.expectLoaded('New checkout flow');
    const card = new LinkedFeaturesCardDriver(page, 'flag');

    await expect(card.problem()).toContainText('Features are down.');
    // The rest of the page is there.
    await expect(page.getByText('General Information')).toBeVisible();

    await card.problem().getByRole('button', { name: 'Retry' }).click();

    await card.expectNames(['New checkout']);
  });
});
