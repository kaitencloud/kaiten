import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { holdRequests } from '../_support/assertions/requests';
import { expectErrorToast } from '../_support/assertions/toast';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { FeatureReleaseLinksDriver } from '../_support/drivers/feature-release-links.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { ReleaseDetailDriver } from '../_support/drivers/release-detail.driver';
import { ReleaseListDriver } from '../_support/drivers/release-list.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { signInWithScopes } from '../_support/session-scopes';
import { LINKED_FEATURES } from './feature-catalog.links-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// The card of the Features a release is named as carrying, on the Overview of the release's page:
// what it shows, the links managed from there (made through a dialog with an address of its own,
// ended after a confirmation), each read back on the page of the Feature and in its timeline, and
// what deleting a release does: to the links, to its address, and to a person who opened another
// release before the answer. It lives in this folder, with the world of the links,
// because it spans two objects, which the models of the Features and of the releases serve
// together. v1.4.0 is named for Dashboard widgets and Bulk import, v1.6.0 for Bulk import; v1.3.0
// was withdrawn from it and v1.5.0-rc1 was never named; v1.6.0 was never deployed, so it can be
// deleted.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const FEATURES = /^\/api\/features(\?.*)?$/;
const LINK_WRITES = /^\/api\/features\/[^/]+\/releases(\/.*)?$/;
const BULK_IMPORT = LINKED_FEATURES.endedLinks;
/** The Features that name v1.4.0, in the order the API lists them. */
const NAMED_FOR_1_4_0 = ['Dashboard widgets', BULK_IMPORT.name];
const READER = ['read:features', 'read:releases', 'read:deployment_zones'];
const DEPLOYED_SENTENCE =
  'Release v1.4.0 has been deployed to a zone, so it cannot be deleted.';

type Page = Parameters<typeof installFeatureCatalogWorld>[0];

async function openRelease(
  page: Page,
  slug: string,
  version: string,
  model = createFeatureLinksCatalogModel(),
) {
  const release = new ReleaseDetailDriver(page);
  await installFeatureCatalogWorld(page, model);
  await page.goto(`/releases/${slug}`);
  await release.expectLoaded(version);

  return new ObjectFeatureLinkDriver(page, 'release');
}

/** The Delete button of the header of a release's page, then its confirmation. */
async function deleteFromThePage(page: Page) {
  await page.getByRole('button', { exact: true, name: 'Delete' }).click();
  await page
    .getByRole('alertdialog')
    .getByRole('button', { name: 'Confirm' })
    .click();
}

test.describe('the Features on the page of a release', () => {
  test('names each Feature linked to the release with its stage, asks only for those, and writes nothing', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    const writes = recordWrites(page, LINK_WRITES);
    const card = await openRelease(page, 'release-1-4-0', 'v1.4.0');

    await card.expectNames(NAMED_FOR_1_4_0);
    await expect(card.stage(BULK_IMPORT.name)).toHaveAttribute(
      'data-stage',
      'GA',
    );
    await expect(card.card()).toContainText(
      'The features this release is named as carrying.',
    );
    await expect(card.link(BULK_IMPORT.name)).toHaveAttribute(
      'href',
      `/catalog/features/${BULK_IMPORT.slug}`,
    );
    await expect(card.linkButton()).toHaveAttribute(
      'href',
      card.linkDialogPath('release-1-4-0'),
    );
    expect(reads).toEqual([
      expect.objectContaining({ search: '?release=release-1-4-0&limit=200' }),
    ]);
    expect(writes).toEqual([]);
  });

  test('says a release with no Feature linked to it is linked to none, and offers one', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-3-0', 'v1.3.0');

    await expect(card.empty()).toHaveText(
      'No feature is linked to this release yet.',
    );
    await expect(card.rows()).toHaveCount(0);
    await expect(card.linkButton()).toBeVisible();
  });

  test('links a Feature, which the card, the page of the Feature and its timeline then show', async ({
    page,
  }) => {
    const writes = recordWrites(page, LINK_WRITES);
    const features = new FeatureCatalogDriver(page);
    const releases = new FeatureReleaseLinksDriver(page);
    const card = await openRelease(page, 'release-1-5-0-rc1', 'v1.5.0-rc1');

    await card.openLinkDialog();
    await expect(page).toHaveURL(card.linkDialogPath('release-1-5-0-rc1'));
    await card.chooseFeature('bulk', 'Bulk import · Generally available');
    await card.submitLinkButton().click();

    await expectToast(page, 'Linked to Bulk import');
    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL('/releases/release-1-5-0-rc1');
    await card.expectNames([BULK_IMPORT.name]);
    // A release can be named for several Features.
    await expect(card.linkButton()).toBeVisible();
    expect(writes).toEqual([
      expect.objectContaining({
        method: 'PUT',
        pathname: '/api/features/bulk-import/releases/release-1-5-0-rc1',
      }),
    ]);

    await card.link(BULK_IMPORT.name).click();
    await features.expectPageLoaded(BULK_IMPORT.name);
    await expect(releases.row('v1.5.0-rc1')).toBeVisible();
    await expect(features.entries().first()).toContainText(
      'Linked to release v1.5.0-rc1',
    );
  });

  test('offers the Features that are not archived and not linked to the release yet', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-4-0', 'v1.4.0');
    await card.expectNames(NAMED_FOR_1_4_0);

    await card.openLinkDialog();
    await card.featureField().click();

    await expect(
      page.getByRole('option', { name: /^Team workspaces · / }),
    ).toBeVisible();
    // Linked already.
    for (const name of NAMED_FOR_1_4_0) {
      await expect(
        page.getByRole('option', { name: new RegExp(`^${name} · `) }),
      ).toHaveCount(0);
    }
    // Slack digest is archived.
    await expect(
      page.getByRole('option', { name: /Slack digest/ }),
    ).toHaveCount(0);
  });

  test('unlinks after a confirmation, and the page of the Feature keeps the link in its history', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-4-0', 'v1.4.0');
    const features = new FeatureCatalogDriver(page);
    const releases = new FeatureReleaseLinksDriver(page);
    // The page of the Feature was read before the write: it must not be shown again as it was.
    await card.link(BULK_IMPORT.name).click();
    await features.expectPageLoaded(BULK_IMPORT.name);
    await page.goBack();
    await card.expectNames(NAMED_FOR_1_4_0);

    await card.openUnlinkDialog(BULK_IMPORT.name);
    await expect(card.unlinkDialog(BULK_IMPORT.name)).toContainText(
      'It stays in the history of the feature',
    );
    await card.confirmUnlinkButton(BULK_IMPORT.name).click();

    await expectToast(page, 'Unlinked from Bulk import');
    await card.expectNames(['Dashboard widgets']);
    await expect(card.linkButton()).toBeFocused();

    await page.goForward();
    await features.expectPageLoaded(BULK_IMPORT.name);
    await releases.expectVersions(['v1.6.0']);
    await expect(features.entries().first()).toContainText(
      'Unlinked from release v1.4.0',
    );
  });

  test('says in the confirmation, naming the Feature, that a link ended meanwhile is no longer there', async ({
    page,
  }) => {
    const model = createFeatureLinksCatalogModel();
    const card = await openRelease(page, 'release-1-4-0', 'v1.4.0', model);
    await card.expectNames(NAMED_FOR_1_4_0);

    // Another person unlinks it after this page read it.
    model.unlinkFeatureFromRelease(BULK_IMPORT.slug, 'release-1-4-0');
    await updateMswMocks(page, 'featureCatalog', model);
    await card.openUnlinkDialog(BULK_IMPORT.name);
    await card.confirmUnlinkButton(BULK_IMPORT.name).click();

    await expect(card.unlinkDialog(BULK_IMPORT.name)).toContainText(
      'This release is no longer linked to the feature “Bulk import”.',
    );
    await card.cancelUnlinkButton(BULK_IMPORT.name).click();
    await card.expectNames(['Dashboard widgets']);
    // The button that asked went with its row.
    await expect(card.linkButton()).toBeFocused();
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
    const card = await openRelease(page, 'release-1-4-0', 'v1.4.0', model);

    await expect(card.problem()).toContainText('Features are down.');
    await expect(page.getByText('General Information')).toBeVisible();

    await card.problem().getByRole('button', { name: 'Retry' }).click();

    await card.expectNames(NAMED_FOR_1_4_0);
  });
});

test.describe('the page of a release, by what the session may do', () => {
  test('shows a session that may only read the list, and offers it nothing', async ({
    page,
  }) => {
    const writes = recordWrites(page, LINK_WRITES);
    await signInWithScopes(page, READER);
    const card = await openRelease(page, 'release-1-4-0', 'v1.4.0');

    await card.expectNames(NAMED_FOR_1_4_0);
    await expect(card.card().getByRole('button')).toHaveCount(0);
    await expect(card.linkButton()).toHaveCount(0);
    expect(writes).toEqual([]);
  });

  test('tells a session that may not list Features that it may not, and asks for nothing', async ({
    page,
  }) => {
    const reads = recordWrites(page, FEATURES, ['GET']);
    await signInWithScopes(page, ['read:releases', 'read:deployment_zones']);
    const card = await openRelease(page, 'release-1-4-0', 'v1.4.0');

    await expect(card.needsScope()).toHaveText(
      'Showing the features of this release needs the read:features scope, which your session does not hold.',
    );
    await expect(card.rows()).toHaveCount(0);
    await expect(card.linkButton()).toHaveCount(0);
    expect(reads).toEqual([]);
  });

  test('sends a session that may not link back from the address of the dialog, and tells it so', async ({
    page,
  }) => {
    const writes = recordWrites(page, LINK_WRITES);
    await signInWithScopes(page, READER);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

    await page.goto('/releases/release-1-4-0/link-feature');

    await expectToast(page, "You don't have access to this action.");
    await expect(page).toHaveURL('/releases/release-1-4-0');
    await new ReleaseDetailDriver(page).expectLoaded('v1.4.0');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(writes).toEqual([]);
  });
});

test.describe('deleting a release that a Feature names', () => {
  test('ends the link of a release deleted from its page, which the page of the Feature then shows', async ({
    page,
  }) => {
    const features = new FeatureCatalogDriver(page);
    const releases = new FeatureReleaseLinksDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await features.gotoFeature(BULK_IMPORT.slug, BULK_IMPORT.name);
    await releases.expectVersions(['v1.6.0', 'v1.4.0']);
    const entries = (await features.entryTexts()).length;

    // Reached and left inside the same session: what the page of the Feature read before must
    // not be shown again as it was.
    await releases.releaseLink('v1.6.0').click();
    await new ReleaseDetailDriver(page).expectLoaded('v1.6.0');
    const readsOfTheRelease = recordWrites(
      page,
      /^\/api\/releases\/release-1-6-0$/,
      ['GET'],
    );
    await deleteFromThePage(page);
    await expectToast(page, 'Release deleted successfully');
    await expect(page).toHaveURL('/releases/deployments');
    // A release that is gone is not asked for again.
    expect(readsOfTheRelease).toEqual([]);
    await page.evaluate(() => window.history.go(-2));
    await features.expectPageLoaded(BULK_IMPORT.name);

    await releases.expectVersions(['v1.4.0']);
    await releases.showEnded();
    await expect(releases.row('v1.6.0')).toContainText('Release deleted');
    await expect(releases.releaseLink('v1.6.0')).toHaveCount(0);
    await features.expectEntryCount(entries + 1);
    expect((await features.entryTexts())[0]).toContain(
      'Release v1.6.0 deleted while linked',
    );
  });

  test('draws nothing of a release deleted from its page when the back button returns to its address', async ({
    page,
  }) => {
    await openRelease(page, 'release-1-6-0', 'v1.6.0');
    await deleteFromThePage(page);
    await expectToast(page, 'Release deleted successfully');
    await expect(page).toHaveURL('/releases/deployments');

    await page.goBack();

    await expect(page).toHaveURL('/releases/release-1-6-0');
    await expect(page.getByText('Page not found')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'v1.6.0' }),
    ).toHaveCount(0);
  });

  // The page of one release is open, and the deletion of another is still on its way.
  for (const { answer, deleted, other, said } of [
    {
      answer: 'accepted',
      deleted: { slug: 'release-1-6-0', version: 'v1.6.0' },
      other: { slug: 'release-1-4-0', version: 'v1.4.0' },
      said: 'Release deleted successfully',
    },
    {
      answer: 'refused',
      deleted: { slug: 'release-1-4-0', version: 'v1.4.0' },
      other: { slug: 'release-1-6-0', version: 'v1.6.0' },
      said: DEPLOYED_SENTENCE,
    },
  ]) {
    test(`leaves a person who opened another release on its page when a deletion is ${answer}`, async ({
      page,
    }) => {
      const held = await holdRequests(page, {
        methods: ['DELETE'],
        pathname: /^\/api\/releases\//,
      });
      const releases = new FeatureReleaseLinksDriver(page);
      const releasePage = new ReleaseDetailDriver(page);
      const card = await openRelease(page, other.slug, other.version);
      await card.link(BULK_IMPORT.name).click();
      await releases.releaseLink(deleted.version).click();
      await releasePage.expectLoaded(deleted.version);
      await deleteFromThePage(page);
      await expect.poll(() => held.reached()).toBe(1);

      // Back to the release the person came from, past the page of the Feature.
      await page.evaluate(() => window.history.go(-2));
      await releasePage.expectLoaded(other.version);
      // Nothing of the deletion is carried over to this page.
      await expect(
        page.getByRole('button', { exact: true, name: 'Delete' }),
      ).not.toHaveAttribute('aria-disabled', 'true');
      const listsReadAgain = page.waitForResponse(/\/api\/deployment-zones/);
      await held.release();

      if (answer === 'accepted') {
        await expectToast(page, said);
      } else {
        await expectErrorToast(page, said);
      }
      await listsReadAgain;
      await expect(page).toHaveURL(`/releases/${other.slug}`);
      await releasePage.expectLoaded(other.version);
    });
  }

  test('says on the page of a deployed release that it cannot be deleted, and leaves it as it was', async ({
    page,
  }) => {
    const card = await openRelease(page, 'release-1-4-0', 'v1.4.0');
    await card.expectNames(NAMED_FOR_1_4_0);

    await deleteFromThePage(page);

    // The fixture of the suite fails the spec on an error the page leaves uncaught.
    await expectErrorToast(page, DEPLOYED_SENTENCE);
    await expect(page).toHaveURL('/releases/release-1-4-0');
    await new ReleaseDetailDriver(page).expectLoaded('v1.4.0');
    await card.expectNames(NAMED_FOR_1_4_0);
  });

  test('says the same from the row of the list of deployments, and keeps the row', async ({
    page,
  }) => {
    const list = new ReleaseListDriver(page);
    await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());
    await list.gotoDeployments();

    await list.deleteRelease('v1.4.0');

    await expectErrorToast(page, DEPLOYED_SENTENCE);
    await expect(list.releaseRow('v1.4.0')).toBeVisible();
  });
});
