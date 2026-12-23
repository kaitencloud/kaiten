import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureEntitlementLinksDriver } from '../_support/drivers/feature-entitlement-links.driver';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagLinksDriver } from '../_support/drivers/feature-flag-links.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { ReleaseDetailDriver } from '../_support/drivers/release-detail.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// One link followed from page to page, inside one session and with no reload: made on the page of a
// flag, of an entitlement or of a release, read on the page of the Feature and in its timeline,
// changed and ended there, and read back on the page it was made from, which offers to link again.
// Each page is reached by the links of the console, so that what a page read before a write is what
// a person would be shown again if the write had not refreshed it.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const WRITES =
  /^\/api\/features\/[^/]+\/(feature-flags|entitlements|releases)(\/.*)?$/;

test('a flag linked from its page is read, given another role and unlinked on the page of the Feature, and each page says so', async ({
  page,
}) => {
  const writes = recordWrites(page, WRITES);
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
  const flag = new FeatureFlagDetailDriver(page);
  const card = new FlagFeatureLinkDriver(page);
  const features = new FeatureCatalogDriver(page);
  const flags = new FeatureFlagLinksDriver(page);
  await flag.goto('dark-theme-toggle');
  await flag.expectLoaded('Dark theme toggle');

  // Linked from the page of the flag.
  await card.openLinkDialog();
  await card.chooseFeature('bulk', /Bulk import/);
  await card.chooseRoleInDialog('Gating');
  await card.submitLinkButton().click();
  await expectToast(page, 'Linked to Bulk import');

  // Read on the page of the Feature, with its role and in its timeline.
  await card.link('Bulk import').click();
  await features.expectPageLoaded('Bulk import');
  await expect(flags.roleTrigger('Dark theme toggle')).toHaveText('Gating');
  await expect(features.entries().first()).toContainText(
    'Linked to feature flag Dark theme toggle as Gating',
  );

  // Its role changed there, and read back on the page of the flag.
  await flags.changeRole('Dark theme toggle', 'Rollout');
  await expectToast(page, 'Change saved: Role');
  await expect(features.entries().first()).toContainText(
    'Role on feature flag Dark theme toggle changed from Gating to Rollout',
  );
  await flags.flagLink('Dark theme toggle').click();
  await flag.expectLoaded('Dark theme toggle');
  await expect(card.roleTrigger('Dark theme toggle')).toHaveText('Rollout');

  // Unlinked from the page of the Feature, and the page of the flag offers to link again.
  await card.link('Bulk import').click();
  await features.expectPageLoaded('Bulk import');
  await flags.openUnlinkDialog('Dark theme toggle');
  await flags.confirmUnlinkButton('Dark theme toggle').click();
  await expectToast(page, 'Unlinked from Dark theme toggle');
  await expect(flags.row('Dark theme toggle')).toHaveCount(0);
  await expect(features.entries().first()).toContainText(
    'Unlinked from feature flag Dark theme toggle (role: Rollout)',
  );
  await page.goBack();
  await flag.expectLoaded('Dark theme toggle');
  await expect(card.empty()).toHaveText('This flag releases no feature.');
  await expect(card.linkButton()).toBeVisible();

  expect(writes.map(({ body, method }) => [method, body])).toEqual([
    ['PUT', { role: 'GATING' }],
    ['PUT', { role: 'ROLLOUT' }],
    ['DELETE', null],
  ]);
});

test('an entitlement linked from its page is read and unlinked on the page of the Feature, and each page says so', async ({
  page,
}) => {
  const writes = recordWrites(page, WRITES);
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
  const entitlement = new EntitlementDetailDriver(page);
  const card = new ObjectFeatureLinkDriver(page, 'entitlement');
  const features = new FeatureCatalogDriver(page);
  const links = new FeatureEntitlementLinksDriver(page);
  await entitlement.goto('api-calls');
  await entitlement.expectLoaded('API calls');

  // Linked from the page of the entitlement.
  await card.openLinkDialog();
  await card.chooseFeature('bulk', /Bulk import/);
  await card.submitLinkButton().click();
  await expectToast(page, 'Linked to Bulk import');

  // Read on the page of the Feature and in its timeline.
  await card.link('Bulk import').click();
  await features.expectPageLoaded('Bulk import');
  await expect(links.row('API calls')).toBeVisible();
  await expect(features.entries().first()).toContainText(
    'Linked to entitlement API calls',
  );

  // Unlinked there, and the page of the entitlement says it is linked to none.
  await links.openUnlinkDialog('API calls');
  await links.confirmUnlinkButton('API calls').click();
  await expectToast(page, 'Unlinked from API calls');
  await expect(links.row('API calls')).toHaveCount(0);
  await expect(features.entries().first()).toContainText(
    'Unlinked from entitlement API calls',
  );
  await page.goBack();
  await entitlement.expectLoaded('API calls');
  await expect(card.empty()).toHaveText(
    'No feature is linked to this entitlement yet.',
  );
  await expect(card.linkButton()).toBeVisible();

  expect(writes.map(({ method }) => method)).toEqual(['PUT', 'DELETE']);
});

test('a release linked from its page is read and unlinked on the page of the Feature, and each page says so', async ({
  page,
}) => {
  const writes = recordWrites(page, WRITES);
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
  const release = new ReleaseDetailDriver(page);
  const card = new ObjectFeatureLinkDriver(page, 'release');
  const features = new FeatureCatalogDriver(page);
  const links = new FeatureReleaseLinksDriver(page);
  await page.goto('/releases/release-1-5-0-rc1');
  await release.expectLoaded('v1.5.0-rc1');

  // Linked from the page of the release.
  await card.openLinkDialog();
  await card.chooseFeature('bulk', /Bulk import/);
  await card.submitLinkButton().click();
  await expectToast(page, 'Linked to Bulk import');

  // Read on the page of the Feature and in its timeline.
  await card.link('Bulk import').click();
  await features.expectPageLoaded('Bulk import');
  await expect(links.row('v1.5.0-rc1')).toBeVisible();
  await expect(features.entries().first()).toContainText(
    'Linked to release v1.5.0-rc1',
  );

  // Unlinked there, and the page of the release says it is linked to none and offers it again.
  await links.openUnlinkDialog('v1.5.0-rc1');
  await links.confirmUnlinkButton('v1.5.0-rc1').click();
  await expectToast(page, 'Unlinked from v1.5.0-rc1');
  await expect(links.row('v1.5.0-rc1')).toHaveCount(0);
  await expect(features.entries().first()).toContainText(
    'Unlinked from release v1.5.0-rc1',
  );
  await page.goBack();
  await release.expectLoaded('v1.5.0-rc1');
  await expect(card.empty()).toHaveText(
    'No feature is linked to this release yet.',
  );
  await card.openLinkDialog();
  await card.featureField().click();
  await expect(
    page.getByRole('option', { name: /^Bulk import · / }),
  ).toBeVisible();

  expect(writes.map(({ method }) => method)).toEqual(['PUT', 'DELETE']);
});
