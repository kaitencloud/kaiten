import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// The card of the Releases on the page of a Feature: what each link shows, a Release linked and
// its row and its entry in the timeline, the Releases already linked that the picker leaves out, a
// refusal kept in the dialog, an unlink after its confirmation, and the links that ended behind the
// switch, which the address keeps. The model answers as the API does.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const LINKS = /^\/api\/features\/[^/]+\/releases(\/.*)?$/;

// Linked to v1.6.0 and v1.4.0, with a link to v1.3.0 withdrawn and one to v1.2.0, deleted since.
const IMPORT = LINKED_FEATURES.endedLinks;

// The model is the answer the page gets once it is installed: a refusal is armed on it before.
async function openFeature(
  page: Parameters<typeof installFeatureCatalogWorld>[0],
  model = createFeatureLinksCatalogModel(),
) {
  const features = new FeatureCatalogDriver(page);
  const releases = new FeatureReleaseLinksDriver(page);
  await installFeatureCatalogWorld(page, model);
  await features.gotoFeature(IMPORT.slug, IMPORT.name);

  return { features, releases };
}

test.describe('the Releases of a Feature', () => {
  test('lists each Release by its version, with its slug and when it was linked, the newest link first', async ({
    page,
  }) => {
    const { releases } = await openFeature(page);

    await releases.expectVersions(['v1.6.0', 'v1.4.0']);
    await expect(releases.card()).toContainText(
      'The releases that carry this feature.',
    );
    expect(await releases.cells('v1.6.0')).toEqual([
      'v1.6.0 release-1-6-0',
      'Mar 25, 2026',
      'Unlink',
    ]);
    await expect(releases.releaseLink('v1.4.0')).toHaveAttribute(
      'href',
      '/releases/release-1-4-0',
    );
  });

  test('links a Release, shows its row and records the link in the timeline', async ({
    page,
  }) => {
    const { features, releases } = await openFeature(page);
    const writes = recordWrites(page, LINKS);
    await features.expectEntryCount(17);

    await releases.openLinkDialog();
    await expect(page).toHaveURL(releases.linkDialogPath(IMPORT.slug));
    // The dialog opens on its picker, the one field it asks.
    await expect(releases.releaseField()).toBeFocused();
    await releases.chooseRelease('v1.5.0-rc1');
    await releases.submitLinkButton().click();

    await expectToast(page, 'Linked to v1.5.0-rc1');
    await expect(releases.linkDialog()).toBeHidden();
    await expect(page).toHaveURL(`/catalog/features/${IMPORT.slug}`);
    expect(writes).toEqual([
      {
        body: null,
        method: 'PUT',
        pathname: `/api/features/${IMPORT.slug}/releases/release-1-5-0-rc1`,
      },
    ]);
    await releases.expectVersions(['v1.5.0-rc1', 'v1.6.0', 'v1.4.0']);
    await features.expectEntryCount(18);
    const entry = features.entries().first();
    await expect(entry).toContainText('Linked to release v1.5.0-rc1');
    await expect(
      entry.getByRole('link', { exact: true, name: 'v1.5.0-rc1' }),
    ).toHaveAttribute('href', '/releases/release-1-5-0-rc1');
  });

  test('does not offer a Release the Feature is linked to already', async ({
    page,
  }) => {
    const { releases } = await openFeature(page);

    await releases.openLinkDialog();
    await releases.releaseField().click();

    // v1.3.0 was linked once and no longer is, so it is offered again.
    await expect(page.getByRole('option')).toHaveText(['v1.5.0-rc1', 'v1.3.0']);
  });

  test('keeps a refusal of the API in the dialog, on the field and in the console words', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    model.setNextProblem('linkFeatureToRelease', {
      code: 'LinkFeatureToRelease.ReleaseNotFound',
      detail: 'Release "release-1-3-0" not found',
      status: 404,
    });
    const { releases } = await openFeature(page, model);

    await releases.openLinkDialog();
    await releases.chooseRelease('v1.3.0');
    await releases.submitLinkButton().click();

    await expect(releases.releaseField()).toHaveAttribute(
      'aria-invalid',
      'true',
    );
    await expect(releases.releaseField()).toHaveAccessibleDescription(
      /This release no longer exists\./,
    );
    await expect(releases.linkDialog()).not.toContainText('release-1-3-0');
    await expect(releases.row('v1.3.0')).toHaveCount(0);

    await releases.chooseRelease('v1.5.0-rc1');
    await releases.submitLinkButton().click();
    await expect(releases.row('v1.5.0-rc1')).toBeVisible();
    await expect(releases.linkDialog()).toBeHidden();
  });

  test('unlinks a Release after a confirmation that says the link stays in the history, and keeps the ended row behind the switch', async ({
    page,
  }) => {
    const { features, releases } = await openFeature(page);
    const writes = recordWrites(page, LINKS);

    const dialog = await releases.openUnlinkDialog('v1.6.0');
    await expect(dialog).toContainText(
      'The link ends. It stays in the history of this feature',
    );
    await releases.confirmUnlinkButton('v1.6.0').click();

    await expectToast(page, 'Unlinked from v1.6.0');
    await releases.expectVersions(['v1.4.0']);
    expect(writes).toEqual([
      {
        body: null,
        method: 'DELETE',
        pathname: `/api/features/${IMPORT.slug}/releases/release-1-6-0`,
      },
    ]);
    // The row that held the focus is gone: it is on the button of the card that links.
    await expect(releases.linkButton()).toBeFocused();
    await expect(features.entries().first()).toContainText(
      'Unlinked from release v1.6.0',
    );

    await releases.showEnded();

    await releases.expectVersions(['v1.4.0', 'v1.6.0', 'v1.3.0', 'v1.2.0']);
    expect(await releases.cells('v1.6.0')).toEqual([
      'v1.6.0 release-1-6-0',
      'Mar 25, 2026 Unlinked Mar 26, 2026',
      '',
    ]);
    await expect(releases.unlinkButton('v1.6.0')).toHaveCount(0);
  });

  test('shows the links that ended only when asked, a deleted Release as plain text, and keeps the switch through a reload', async ({
    page,
  }) => {
    const { features, releases } = await openFeature(page);
    await releases.expectVersions(['v1.6.0', 'v1.4.0']);

    await releases.showEnded();

    await expect(page).toHaveURL(
      `/catalog/features/${IMPORT.slug}?endedReleases=true`,
    );
    await releases.expectVersions(['v1.6.0', 'v1.4.0', 'v1.3.0', 'v1.2.0']);
    await expect(releases.releaseLink('v1.2.0')).toHaveCount(0);
    expect(await releases.cells('v1.2.0')).toEqual([
      'v1.2.0 release-1-2-0',
      'Jan 23, 2026 Release deleted Feb 27, 2026',
      '',
    ]);
    // The Release of the withdrawn link exists still: its page is one click away.
    await expect(releases.releaseLink('v1.3.0')).toHaveAttribute(
      'href',
      '/releases/release-1-3-0',
    );

    await page.reload();
    await features.expectPageLoaded(IMPORT.name);

    await expect(releases.showEndedSwitch()).toBeChecked();
    await releases.expectVersions(['v1.6.0', 'v1.4.0', 'v1.3.0', 'v1.2.0']);

    await releases.showEnded(false);
    await expect(page).toHaveURL(`/catalog/features/${IMPORT.slug}`);
    await releases.expectVersions(['v1.6.0', 'v1.4.0']);
  });
});
