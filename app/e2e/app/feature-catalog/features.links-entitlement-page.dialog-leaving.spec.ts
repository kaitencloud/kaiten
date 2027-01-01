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
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { ObjectFeatureLinkDriver } from '../_support/drivers/object-feature-link.driver';
import { installFeatureCatalogWorld } from '../_support/mocks/install-feature-catalog-world';
import { createFeatureLinksCatalogModel } from './feature-catalog.scenarios';

// How a person leaves the dialog that links an entitlement to a Feature, from the page of the
// entitlement. It is a route over the Overview of the entitlement, left by going back to where it
// was opened from, so that the back button never opens a dialog that is done with and the page is
// in the history once. A dialog opened by its address alone takes the place of its own entry with
// the page.

test.use({ locale: 'en-US', timezoneId: 'UTC' });

const LIST = '/catalog/entitlements';
const SEATS = { name: 'Seats', slug: 'seats' };
const SEATS_PAGE = `/catalog/entitlements/${SEATS.slug}`;
const WRITES = /^\/api\/features\/[^/]+\/entitlements\//;

type Way = 'Cancel' | 'Escape' | 'the cross';

async function install(page: Page) {
  await installFeatureCatalogWorld(page, createFeatureLinksCatalogModel());

  return new ObjectFeatureLinkDriver(page, 'entitlement');
}

/** The page of the entitlement, reached from the list of entitlements: the list is below it. */
async function arriveOnTheEntitlement(page: Page) {
  const entitlement = new EntitlementDetailDriver(page);
  const list = new EntitlementsListDriver(page);

  await arriveFromAnotherPage(page, LIST, () =>
    list.openEntitlement(SEATS.name),
  );
  await entitlement.expectLoaded(SEATS.name);
}

async function leave(page: Page, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');

    return;
  }
  await new ObjectFeatureLinkDriver(page, 'entitlement')
    .linkDialog()
    .getByRole('button', {
      name: way === 'Cancel' ? 'Cancel' : 'Close',
      exact: true,
    })
    .click();
}

test.describe('the dialog that links an entitlement, opened from the page of the entitlement', () => {
  for (const way of ['Cancel', 'Escape', 'the cross'] as const) {
    test(`is left with ${way} for the page, and the back button leaves the page for the list`, async ({
      page,
    }) => {
      const card = await install(page);
      await arriveOnTheEntitlement(page);

      await card.openLinkDialog();
      await expect(page).toHaveURL(card.linkDialogPath(SEATS.slug));
      await leave(page, way);

      await expect(card.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(SEATS_PAGE);
      // The focus goes back to what opened the dialog.
      await expect(card.linkButton()).toBeFocused();
      await expectBackLeavesFor(page, LIST);
    });
  }

  test('is left by a save for the page, which shows the Feature, and the back button leaves the page for the list', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheEntitlement(page);
    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);

    await card.submitLinkButton().click();

    await expectToast(page, 'Linked to Bulk import');
    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL(SEATS_PAGE);
    await expect(card.link('Bulk import')).toBeVisible();
    // The link that opened the dialog is still there: the focus goes back to it.
    await expect(card.linkButton()).toBeFocused();
    await expectBackLeavesFor(page, LIST);
  });

  test('is closed by the back button, which keeps the person on the page, and Forward opens it again', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheEntitlement(page);
    await card.openLinkDialog();

    await page.goBack();

    await expect(page).toHaveURL(SEATS_PAGE);
    await expect(card.linkDialog()).toHaveCount(0);
    await card.expectNames(['Team workspaces']);

    await page.goForward();

    await expect(card.linkDialog()).toBeVisible();
    await expect(card.featureField()).toBeVisible();
  });

  test('is left once by a Cancel pressed twice in one frame', async ({
    page,
  }) => {
    const card = await install(page);
    await arriveOnTheEntitlement(page);
    await card.openLinkDialog();

    await pressTwiceInOneFrame(
      card.linkDialog().getByRole('button', { name: 'Cancel' }),
    );

    await expect(card.linkDialog()).toHaveCount(0);
    await expect(page).toHaveURL(SEATS_PAGE);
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
    await arriveOnTheEntitlement(page);
    await card.openLinkDialog();
    await card.chooseFeature('bulk', /Bulk import/);
    await card.submitLinkButton().click();
    await expect.poll(() => held.reached()).toBe(1);

    await page.goBack();
    await expect(page).toHaveURL(SEATS_PAGE);
    await held.release();

    await expectToast(page, 'Linked to Bulk import');
    await expect(card.link('Bulk import')).toBeVisible();
    await expect(page).toHaveURL(SEATS_PAGE);
    await expectBackLeavesFor(page, LIST);
  });
});

test.describe('the dialog that links an entitlement, opened by its address', () => {
  for (const way of ['Cancel', 'Escape', 'the cross'] as const) {
    test(`is left with ${way} for the page of the entitlement, which takes the place of its entry`, async ({
      page,
    }) => {
      const writes = recordWrites(page, WRITES);
      const card = await install(page);
      await page.goto(card.linkDialogPath(SEATS.slug));
      await expect(card.linkDialog()).toBeVisible();

      await leave(page, way);

      await expect(card.linkDialog()).toHaveCount(0);
      await expect(page).toHaveURL(SEATS_PAGE);
      await card.expectNames(['Team workspaces']);
      expect(writes).toEqual([]);
      await expectOnlyEntry(page);
    });
  }

  test('opens on its picker over the Overview of the entitlement, with a breadcrumb of its own, and a save leaves the page as the only entry', async ({
    page,
  }) => {
    const card = await install(page);
    await page.goto(card.linkDialogPath(SEATS.slug));

    await expect(card.featureField()).toBeFocused();
    // The page under a modal dialog is hidden from the accessibility tree.
    await expect(
      page.getByRole('navigation', { includeHidden: true, name: 'breadcrumb' }),
    ).toContainText('Link to a feature');
    await card.chooseFeature('bulk', /Bulk import/);
    await card.submitLinkButton().click();

    await expect(page).toHaveURL(SEATS_PAGE);
    await expect(card.link('Bulk import')).toBeVisible();
    await expectOnlyEntry(page);
  });
});
