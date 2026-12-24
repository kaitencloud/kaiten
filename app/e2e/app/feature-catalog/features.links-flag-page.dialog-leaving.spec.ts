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
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { FlagFeatureLinkDriver } from '../_support/drivers/flag-feature-link.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// How a person leaves the dialog that links a flag to a Feature, from the page of the flag. It is
// a route over the Overview of the flag, left by going back to where it was opened from, so that
// the back button never opens a dialog that is done with and the page is in the history once. A
// dialog opened by its address alone takes the place of its own entry with the page.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const LIST = '/feature-flags';
const FLAG = { name: 'Dark theme toggle', slug: 'dark-theme-toggle' };
const FLAG_PAGE = `/feature-flags/${FLAG.slug}`;
const WRITES = /^\/api\/features\/[^/]+\/feature-flags\//;

type Way = 'Cancel' | 'Escape' | 'the cross';

async function install(page: Page) {
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

  return new FlagFeatureLinkDriver(page);
}

/** The page of the flag, reached from the list of flags: the list is below it. */
async function arriveOnTheFlag(page: Page) {
  const flag = new FeatureFlagDetailDriver(page);
  const list = new FeatureFlagsListDriver(page);

  await arriveFromAnotherPage(page, LIST, () => list.openFlag(FLAG.name));
  await flag.expectLoaded(FLAG.name);
}

async function leave(page: Page, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');

    return;
  }
  await new FlagFeatureLinkDriver(page)
    .linkDialog()
    .getByRole('button', {
      name: way === 'Cancel' ? 'Cancel' : 'Close',
      exact: true,
    })
    .click();
}

test.describe('the dialog that links a flag, opened from the page of the flag', () => {
  for (const way of ['Cancel', 'Escape', 'the cross'] as const) {
    test(`is left with ${way} for the page, and the back button leaves the page for the list`, async ({
      page,
    }) => {
      const card = await install(page);
      await arriveOnTheFlag(page);

      await card.openLinkDialog();
      await expect(page).toHaveURL(card.linkDialogPath(FLAG.slug));
      await leave(page, way);

      await expect(card.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(FLAG_PAGE);
      // The focus goes back to what opened the dialog.
      await expect(card.linkButton()).toBeFocused();
      await expectBackLeavesFor(page, LIST);
    });
  }

  test('is left by a save for the page, which shows the Feature, and the back button leaves the page for the list', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheFlag(page);
    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);

    await card.submitLinkButton().click();

    await expectToast(page, 'Linked to Bulk import');
    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL(FLAG_PAGE);
    await card.expectNames(['Bulk import']);
    // The link that opened the dialog is gone with the save: the focus goes to the title.
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    await expectBackLeavesFor(page, LIST);
  });

  test('is closed by the back button, which keeps the person on the page, and Forward opens it again', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheFlag(page);
    await card.openLinkDialog();

    await page.goBack();

    await expect(page).toHaveURL(FLAG_PAGE);
    await expect(card.linkDialog()).toHaveCount(0);
    await expect(card.empty()).toBeVisible();

    await page.goForward();

    await expect(card.linkDialog()).toBeVisible();
    await expect(card.featureField()).toBeVisible();
  });

  test('says, when Forward reopens it after the flag was linked, which Feature the flag serves', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheFlag(page);
    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);
    await card.submitLinkButton().click();
    await expect(card.linkDialog()).toHaveCount(0);

    await page.goForward();

    await expect(card.linkDialog()).toContainText(
      'This flag already serves the feature “Bulk import”.',
    );
    await expect(card.submitLinkButton()).toHaveCount(0);
  });

  test('is left once by a Cancel pressed twice in one frame', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheFlag(page);
    await card.openLinkDialog();

    await pressTwiceInOneFrame(
      card.linkDialog().getByRole('button', { name: 'Cancel' }),
    );

    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL(FLAG_PAGE);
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
    await arriveOnTheFlag(page);
    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);
    await card.submitLinkButton().click();
    await expect.poll(() => held.reached()).toBe(1);

    await page.goBack();
    await expect(page).toHaveURL(FLAG_PAGE);
    await held.release();

    await expectToast(page, 'Linked to Bulk import');
    await card.expectNames(['Bulk import']);
    await expect(page).toHaveURL(FLAG_PAGE);
    await expectBackLeavesFor(page, LIST);
  });
});

test.describe('the dialog that links a flag, opened by its address', () => {
  for (const way of ['Cancel', 'Escape', 'the cross'] as const) {
    test(`is left with ${way} for the page of the flag, which takes the place of its entry`, async ({
      page,
    }) => {
      const writes = recordWrites(page, WRITES);
      const card = await install(page);
      await page.goto(card.linkDialogPath(FLAG.slug));
      await expect(card.linkDialog()).toBeVisible();

      await leave(page, way);

      await expect(card.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(FLAG_PAGE);
      await expect(card.empty()).toBeVisible();
      expect(writes).toEqual([]);
      await expectOnlyEntry(page);
    });
  }

  test('opens on its picker over the Overview of the flag, with a breadcrumb of its own, and a save leaves the page as the only entry', async ({
    page,
  }) => {
    const card = await install(page);
    await page.goto(card.linkDialogPath(FLAG.slug));

    await expect(card.featureField()).toBeFocused();
    // The page under a modal dialog is hidden from the accessibility tree.
    await expect(
      page.getByRole('navigation', { includeHidden: true, name: 'breadcrumb' }),
    ).toContainText('Link to a feature');
    await card.chooseFeature('bulk', /Bulk import/);
    await card.submitLinkButton().click();

    await expect(page).toHaveURL(FLAG_PAGE);
    await card.expectNames(['Bulk import']);
    await expectOnlyEntry(page);
  });
});
