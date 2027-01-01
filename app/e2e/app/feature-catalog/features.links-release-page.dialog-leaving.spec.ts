import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  holdRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { ReleaseDetailDriver } from '../_support/drivers/release-detail.driver';
import { ReleaseListDriver } from '../_support/drivers/release-list.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// How a person leaves the dialog that links a release to a Feature, from the page of the release.
// It is a route over the Overview of the release, left by going back to where it was opened from,
// so that the back button never opens a dialog that is done with and the page is in the history
// once. A dialog opened by its address alone takes the place of its own entry with the page.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const LIST = '/releases';
const RELEASE = { slug: 'release-1-4-0', version: 'v1.4.0' };
const RELEASE_PAGE = `/releases/${RELEASE.slug}`;
const WRITES = /^\/api\/features\/[^/]+\/releases\//;
/** The Features that name the release, in the order the API lists them. */
const NAMED = ['Dashboard widgets', 'Bulk import'];

type Way = 'Cancel' | 'Escape' | 'the cross';

async function install(page: Page) {
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

  return new ObjectFeatureLinkDriver(page, 'release');
}

/** The page of the release, reached from the list of releases: the list is below it. */
async function arriveOnTheRelease(page: Page) {
  const list = new ReleaseListDriver(page);

  await arriveFromAnotherPage(page, LIST, () =>
    list.openRelease(RELEASE.version),
  );
  await new ReleaseDetailDriver(page).expectLoaded(RELEASE.version);
}

async function leave(page: Page, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');

    return;
  }
  await new ObjectFeatureLinkDriver(page, 'release')
    .linkDialog()
    .getByRole('button', {
      name: way === 'Cancel' ? 'Cancel' : 'Close',
      exact: true,
    })
    .click();
}

test.describe('the dialog that links a release, opened from the page of the release', () => {
  for (const way of ['Cancel', 'Escape', 'the cross'] as const) {
    test(`is left with ${way} for the page, and the back button leaves the page for the list`, async ({
      page,
    }) => {
      const card = await install(page);
      await arriveOnTheRelease(page);

      await card.openLinkDialog();
      await expect(page).toHaveURL(card.linkDialogPath(RELEASE.slug));
      await leave(page, way);

      await expect(card.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(RELEASE_PAGE);
      // The focus goes back to what opened the dialog.
      await expect(card.linkButton()).toBeFocused();
      await expectBackLeavesFor(page, LIST);
    });
  }

  test('is left by a save for the page, which shows the Feature, and the back button leaves the page for the list', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheRelease(page);
    await card.openLinkDialog();
    await card.chooseFeature('team', /Team workspaces/);

    await card.submitLinkButton().click();

    await expectToast(page, 'Linked to Team workspaces');
    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL(RELEASE_PAGE);
    await expect(card.link('Team workspaces')).toBeVisible();
    // The link that opened the dialog is still there: the focus goes back to it.
    await expect(card.linkButton()).toBeFocused();
    await expectBackLeavesFor(page, LIST);
  });

  test('is closed by the back button, which keeps the person on the page, and Forward opens it again', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheRelease(page);
    await card.openLinkDialog();

    await page.goBack();

    await expect(page).toHaveURL(RELEASE_PAGE);
    await expect(card.linkDialog()).toHaveCount(0);
    await card.expectNames(NAMED);

    await page.goForward();

    await expect(card.linkDialog()).toBeVisible();
    await expect(card.featureField()).toBeVisible();
  });

  test('is left once by a Cancel pressed twice in one frame', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheRelease(page);
    await card.openLinkDialog();

    await pressTwiceInOneFrame(
      card.linkDialog().getByRole('button', { name: 'Cancel' }),
    );

    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL(RELEASE_PAGE);
    await expectBackLeavesFor(page, LIST);
  });

  test('leaves the person where the back button took them when the answer of its write comes later', async ({
    page,
  }) => {
    const card = await install(page);
    const held = await holdRequests(page, {
      methods: ['PUT'],
      pathname: WRITES,
    });
    await arriveOnTheRelease(page);
    await card.openLinkDialog();
    await card.chooseFeature('team', /Team workspaces/);
    await card.submitLinkButton().click();
    await expect.poll(() => held.reached()).toBe(1);

    await page.goBack();
    await expect(page).toHaveURL(RELEASE_PAGE);
    await held.release();

    await expectToast(page, 'Linked to Team workspaces');
    await expect(card.link('Team workspaces')).toBeVisible();
    await expect(page).toHaveURL(RELEASE_PAGE);
    await expectBackLeavesFor(page, LIST);
  });
});

test.describe('the dialog that links a release, opened by its address', () => {
  for (const way of ['Cancel', 'Escape', 'the cross'] as const) {
    test(`is left with ${way} for the page of the release, which takes the place of its entry`, async ({
      page,
    }) => {
      const writes = recordWrites(page, WRITES);
      const card = await install(page);
      await page.goto(card.linkDialogPath(RELEASE.slug));
      await expect(card.linkDialog()).toBeVisible();

      await leave(page, way);

      await expect(card.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(RELEASE_PAGE);
      await card.expectNames(NAMED);
      expect(writes).toEqual([]);
      await expectOnlyEntry(page);
    });
  }

  test('opens on its picker over the Overview of the release, with a breadcrumb of its own, and a save leaves the page as the only entry', async ({
    page,
  }) => {
    const card = await install(page);
    await page.goto(card.linkDialogPath(RELEASE.slug));

    await expect(card.featureField()).toBeFocused();
    // The page under a modal dialog is hidden from the accessibility tree.
    await expect(
      page.getByRole('navigation', { includeHidden: true, name: 'breadcrumb' }),
    ).toContainText('Link to a feature');
    await card.chooseFeature('team', /Team workspaces/);
    await card.submitLinkButton().click();

    await expect(page).toHaveURL(RELEASE_PAGE);
    await expect(card.link('Team workspaces')).toBeVisible();
    await expectOnlyEntry(page);
  });
});
