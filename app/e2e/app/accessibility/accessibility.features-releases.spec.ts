import { expect, test } from '../_support/app-test';
import {
  expectAccessibleInBothThemes,
  expectDialogAccessible,
} from '../_support/assertions/accessibility';
import { refuseRequests } from '../_support/assertions/requests';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { LINKED_FEATURES } from '../feature-catalog/feature-catalog.links-world';
import {
  createEmptyFeatureCatalogModel,
  createFeatureLinksCatalogModel,
} from '../feature-catalog/feature-catalog.scenarios';

// The links of a Feature to Releases as a person who cannot use a mouse or a screen meets them: no
// violation on the card of the Releases of a Feature's page or on the card of the Features of a
// Release's page, with their links, with the ended ones, with none, for a session that may only
// read and when a read fails; none in the two dialogs that link, refused ones included, nor in the
// two confirmations that unlink. Each in both themes. The Overview of a release with its Features,
// for a session that may write, is in `accessibility.features-links.spec.ts`.

// The cards stand below a window 720 px high, and axe does not read the text that is out of sight
// in a region that scrolls: the window is tall enough to hold them.
test.use({
  locale: 'en-US',
  timezoneId: 'UTC',
  viewport: { height: 2400, width: 1280 },
});

const CHECKOUT = LINKED_FEATURES.severalFlags;
const BULK_IMPORT = LINKED_FEATURES.endedLinks;
const RELEASE_READS = /^\/api\/releases$/;

type Page = Parameters<typeof installFeatureCatalogWorld>[0];

async function openFeature(
  page: Page,
  feature: { name: string; slug: string },
  model = createFeatureLinksCatalogModel(),
) {
  const features = new FeatureCatalogDriver(page);
  await installFeatureCatalogWorld(page, model);
  await features.gotoFeature(feature.slug, feature.name);

  return new FeatureReleaseLinksDriver(page);
}

async function openRelease(
  page: Page,
  slug: string,
  model = createFeatureLinksCatalogModel(),
) {
  await installFeatureCatalogWorld(page, model);
  await page.goto(`/releases/${slug}`);

  return new ObjectFeatureLinkDriver(page, 'release');
}

test.describe('accessibility of the card of the Releases of a Feature', () => {
  test('has no WCAG A/AA violations with live links and the ended ones, in either theme', async ({
    page,
  }) => {
    const releases = await openFeature(page, BULK_IMPORT);
    await releases.showEnded();
    await expect(releases.rows()).toHaveCount(4);

    await expectAccessibleInBothThemes(page);
  });

  test('has none with no release linked, in either theme', async ({ page }) => {
    const releases = await openFeature(page, CHECKOUT);
    await expect(releases.empty()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none for a session that may only read, in either theme', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresReader);
    const releases = await openFeature(page, BULK_IMPORT);
    await releases.showEnded();
    await expect(releases.rows()).toHaveCount(4);

    await expectAccessibleInBothThemes(page);
  });

  test('has none for a session that may not read the releases, which is told so, in either theme', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.featuresEditor);
    const releases = await openFeature(page, BULK_IMPORT);
    await expect(
      releases.card().getByText('Linking a release needs the right'),
    ).toBeVisible();
    await expect(releases.rows()).toHaveCount(2);

    await expectAccessibleInBothThemes(page);
  });

  test('has none when the releases could not be read, nor when the links could not, in either theme', async ({
    page,
  }) => {
    await refuseRequests(page, { pathname: RELEASE_READS });
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('listFeatureLinkedReleases', {
      code: 'UNAVAILABLE',
      detail: 'The links are down.',
      status: 503,
    });
    const releases = await openFeature(page, BULK_IMPORT, model);
    await expect(
      releases.card().getByRole('button', { name: 'Retry' }),
    ).toHaveCount(2);

    await expectAccessibleInBothThemes(page);
  });
});

test.describe('accessibility of the dialog and the confirmation of the Releases of a Feature', () => {
  test('has none in the dialog that links a release, with its list open and with its refusal, in either theme', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.ReleaseNotFound',
      detail: 'Release "release-1-3-0" not found',
      status: 404,
    });
    const releases = await openFeature(page, BULK_IMPORT, model);

    await releases.openLinkDialog();
    await expectAccessibleInBothThemes(page);
    await releases.releaseField().click();
    await expect(page.getByRole('option').first()).toBeVisible();
    await expectAccessibleInBothThemes(page);
    await page.getByRole('option', { exact: true, name: 'v1.3.0' }).click();
    await releases.submitLinkButton().click();
    await expect(releases.linkDialog()).toContainText(
      'This release no longer exists.',
    );
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, releases.linkDialog());
    await expect(releases.linkButton()).toBeFocused();
  });

  test('has none in the dialog that says the Feature is gone, in either theme', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.NotFound',
      detail: 'Feature "bulk-import" not found',
      status: 404,
    });
    const releases = await openFeature(page, BULK_IMPORT, model);

    await releases.openLinkDialog();
    await releases.chooseRelease('v1.3.0');
    await releases.submitLinkButton().click();
    await expect(releases.linkDialog()).toContainText(
      'This feature no longer exists.',
    );
    await expectAccessibleInBothThemes(page);
  });

  test('has none in the confirmation that unlinks, nor once it says why it was refused, in either theme', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('unlinkFeatureFromRelease', {
      code: 'UnlinkFeatureFromRelease.NotLinked',
      detail: 'Release "release-1-6-0" is not named for Feature "bulk-import"',
      status: 404,
    });
    const releases = await openFeature(page, BULK_IMPORT, model);

    await releases.openUnlinkDialog('v1.6.0');
    await expectAccessibleInBothThemes(page);
    await releases.confirmUnlinkButton('v1.6.0').click();
    await expect(releases.unlinkDialog('v1.6.0')).toContainText(
      'This release is no longer linked to this feature.',
    );
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, releases.unlinkDialog('v1.6.0'));
  });
});

test.describe('accessibility of the card of the Features on the page of a release', () => {
  test('has none on a release that no Feature is linked to, in either theme', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-3-0');
    await expect(card.empty()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });

  test('has none for a session that may only read, nor for one that may not read the Features, in either theme', async ({
    page,
  }) => {
    await signInWithScopes(page, [
      'read:features',
      'read:releases',
      'read:deployment_zones',
    ]);
    const card = await openRelease(page, 'release-1-4-0');
    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);
    await expectAccessibleInBothThemes(page);

    await signInWithScopes(page, ['read:releases', 'read:deployment_zones']);
    await page.goto('/releases/release-1-4-0');
    await expect(card.needsScope()).toBeVisible();
    await expectAccessibleInBothThemes(page);
  });

  test('has none when the Features could not be read, in either theme', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('listFeatures', {
      code: 'UNAVAILABLE',
      detail: 'Features are down.',
      status: 503,
    });
    const card = await openRelease(page, 'release-1-4-0', model);
    await expect(card.problem()).toBeVisible();

    await expectAccessibleInBothThemes(page);
  });
});

test.describe('accessibility of the dialog and the confirmation of the page of a release', () => {
  test('has none in the dialog that links a Feature, with its list open and with its refusal, in either theme', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.ReleaseNotFound',
      detail: 'Release "release-1-4-0" not found',
      status: 404,
    });
    const card = await openRelease(page, 'release-1-4-0', model);

    await card.openLinkDialog();
    await expectAccessibleInBothThemes(page);
    await card.featureField().click();
    await expect(page.getByRole('option').first()).toBeVisible();
    await expectAccessibleInBothThemes(page);
    await page.getByRole('option', { name: /Team workspaces/ }).click();
    await card.submitLinkButton().click();
    await expect(card.linkDialog()).toContainText(
      'This release no longer exists.',
    );
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, card.linkDialog());
    await expect(card.linkButton()).toBeFocused();
  });

  test('has none in the dialog that has no Feature to offer, in either theme', async ({
    page,
  }) => {
    await installFeatureCatalogWorld(page, createEmptyFeatureCatalogModel());
    const card = new ObjectFeatureLinkDriver(page, 'release');

    await page.goto(card.linkDialogPath('release-1-4-0'));
    await expect(card.linkDialog()).toContainText(
      'Your organization has no feature yet.',
    );
    await expectAccessibleInBothThemes(page);
  });

  test('has none in the confirmation that unlinks, nor once it says why it was refused, in either theme', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('unlinkFeatureFromRelease', {
      code: 'UnlinkFeatureFromRelease.ReleaseNotFound',
      detail: 'Release "release-1-4-0" not found',
      status: 404,
    });
    const card = await openRelease(page, 'release-1-4-0', model);
    await card.expectNames(['Dashboard widgets', BULK_IMPORT.name]);

    await expect(card.unlinkButton(BULK_IMPORT.name)).toHaveAccessibleName(
      'Unlink from Bulk import',
    );
    await card.openUnlinkDialog(BULK_IMPORT.name);
    await expectAccessibleInBothThemes(page);
    await card.confirmUnlinkButton(BULK_IMPORT.name).click();
    await expect(card.unlinkDialog(BULK_IMPORT.name)).toContainText(
      'This release no longer exists.',
    );
    await expectAccessibleInBothThemes(page);
    await expectDialogAccessible(page, card.unlinkDialog(BULK_IMPORT.name));
  });
});
