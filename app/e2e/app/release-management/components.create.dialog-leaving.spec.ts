import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  delayRequests,
  holdRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { ComponentsCatalogDriver } from '../_support/drivers/components-catalog.driver';
import { DeploymentZoneDetailDriver } from '../_support/drivers/deployment-zone-detail.driver';
import { ReleaseManagementTabsDriver } from '../_support/drivers/release-management-tabs.driver';
import { installReleaseManagementAppMocks } from '../_support/mocks/install-release-management-app-mocks';
import { createComponentsCatalogModel } from './release-management.scenarios';

// How a person leaves the dialog that creates a component. It has an address of its own, over the
// catalog of components, and is left by going back to where it was opened from, so that the back
// button never opens a dialog that is done with and the catalog is in the history once after a
// save, which the dialog reports and then closes itself for. A dialog opened by its address alone
// has nothing below it: it takes the place of its own entry with the catalog. A write that is on
// its way when the back button is pressed leaves the person where they went, and a dialog that is
// left twice before the browser has gone back is left once.

const WRITES = /^\/api\/components(\/.*)?$/;

const RELEASES = '/releases';
const ZONE = '/releases/deployment-zones/production-eu';
const CATALOG = '/releases/components';

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

const NEW_COMPONENT = {
  description: 'Handles billing plans and invoices',
  name: 'Billing API',
  version: 'v3.2.0',
};

/** The catalog, reached by its tab from the releases: that page is below it. */
async function arriveOnTheCatalog(page: Page) {
  const tabs = new ReleaseManagementTabsDriver(page);

  await arriveFromAnotherPage(page, RELEASES, () => tabs.openComponents());
  await new ComponentsCatalogDriver(page).expectLoaded();
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key, and waits for it to be gone. */
async function close(page: Page, catalog: ComponentsCatalogDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await catalog.closeButton().click();
  } else {
    await catalog.cancelButton().click();
  }
  await catalog.expectDialogClosed();
}

test.describe('the dialog that creates a component, opened from the catalog', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the catalog, and the back button leaves the catalog for the page before it`, async ({
      page,
    }) => {
      const catalog = new ComponentsCatalogDriver(page);
      await installReleaseManagementAppMocks(
        page,
        createComponentsCatalogModel(),
      );
      await arriveOnTheCatalog(page);
      await catalog.openCreateDialog();
      await catalog.expectDialogOpen();
      await expect(page).toHaveURL(`${CATALOG}/new`);

      await close(page, catalog, way);

      await expect(page).toHaveURL(CATALOG);
      await catalog.expectLoaded();
      await expectBackLeavesFor(page, RELEASES);
    });
  }

  test('is left by a save for the catalog, which shows the component, once: the back button leaves the catalog for the page before it', async ({
    page,
  }) => {
    const catalog = new ComponentsCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(
      page,
      createComponentsCatalogModel(),
    );
    await arriveOnTheCatalog(page);
    await catalog.openCreateDialog();
    await catalog.fill(NEW_COMPONENT);

    await catalog.createButton().click();

    await expectToast(page, 'Component created successfully');
    await catalog.expectDialogClosed();
    await expect(page).toHaveURL(CATALOG);
    await catalog.expectComponentVisible('Billing API');
    expect(writes).toHaveLength(1);
    // The save leaves once: the catalog is in the history once, not twice.
    await expectBackLeavesFor(page, RELEASES);
  });
});

test.describe('the dialog that creates a component, opened by its address', () => {
  test('is left with Cancel for the catalog, which is then the only entry of the console', async ({
    page,
  }) => {
    const catalog = new ComponentsCatalogDriver(page);
    await installReleaseManagementAppMocks(
      page,
      createComponentsCatalogModel(),
    );
    await page.goto(`${CATALOG}/new`);
    await catalog.expectDialogOpen();

    await close(page, catalog, 'Cancel');

    await expect(page).toHaveURL(CATALOG);
    await catalog.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the catalog, which is then the only entry of the console', async ({
    page,
  }) => {
    const catalog = new ComponentsCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(
      page,
      createComponentsCatalogModel(),
    );
    await page.goto(`${CATALOG}/new`);
    await catalog.fill(NEW_COMPONENT);

    await catalog.createButton().click();

    await expectToast(page, 'Component created successfully');
    await expect(page).toHaveURL(CATALOG);
    await catalog.expectComponentVisible('Billing API');
    await catalog.expectDialogClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });

  test('is left with Cancel for the catalog, by an address typed in other capitals', async ({
    page,
  }) => {
    const catalog = new ComponentsCatalogDriver(page);
    await installReleaseManagementAppMocks(
      page,
      createComponentsCatalogModel(),
    );
    await page.goto('/Releases/Components/New');
    await catalog.expectDialogOpen();

    await close(page, catalog, 'Cancel');

    await expect(page).toHaveURL(CATALOG);
    await catalog.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('is left by a save that is sent once, by an address typed with two slashes at the end', async ({
    page,
  }) => {
    const catalog = new ComponentsCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(
      page,
      createComponentsCatalogModel(),
    );
    await page.goto(`${CATALOG}/new//`);
    await catalog.fill(NEW_COMPONENT);

    await catalog.createButton().click();

    await expectToast(page, 'Component created successfully');
    await expect(page).toHaveURL(CATALOG);
    await catalog.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });
});

test.describe('the dialog that creates a component, left twice before the browser has gone back', () => {
  test('is left once by a Cancel pressed twice in one task: the page before the catalog is still one step back', async ({
    page,
  }) => {
    const catalog = new ComponentsCatalogDriver(page);
    await installReleaseManagementAppMocks(
      page,
      createComponentsCatalogModel(),
    );
    await arriveOnTheCatalog(page);
    await catalog.openCreateDialog();
    await catalog.expectDialogOpen();

    await pressTwiceInOneFrame(catalog.cancelButton());

    await catalog.expectDialogClosed();
    await expect(page).toHaveURL(CATALOG);
    await catalog.expectLoaded();
    await expectBackLeavesFor(page, RELEASES);
  });
});

test.describe('a creation of a component that is on its way', () => {
  test('leaves the person on the catalog when the back button is pressed before the answer, which still tells them: a toast, and the component in the catalog', async ({
    page,
  }) => {
    const catalog = new ComponentsCatalogDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, { ms: 1500, pathname: /^\/api\/components$/ });
    await installReleaseManagementAppMocks(
      page,
      createComponentsCatalogModel(),
    );
    await catalog.goto();
    await catalog.openCreateDialog();
    await catalog.fill(NEW_COMPONENT);
    await catalog.createButton().click();

    await page.goBack();

    await catalog.expectDialogClosed();
    await expect(page).toHaveURL(CATALOG);
    await catalog.expectLoaded();
    // The answer comes: nothing takes the person anywhere.
    await expectToast(page, 'Component created successfully');
    await catalog.expectComponentVisible('Billing API');
    await expect(page).toHaveURL(CATALOG);
    await catalog.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the page they went back to when the answer comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const catalog = new ComponentsCatalogDriver(page);
    const detail = new DeploymentZoneDetailDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(
      page,
      createComponentsCatalogModel(),
    );
    // The page of a zone, the list of zones by its breadcrumb, then the catalog by its tab: the
    // page of the zone is three pages below the dialog.
    await arriveFromAnotherPage(page, ZONE, () => detail.backToList());
    await new ReleaseManagementTabsDriver(page).openComponents();
    await catalog.expectLoaded();
    await catalog.openCreateDialog();
    // The document is reloaded, so that it has read nothing of the zone: going back to its page
    // waits for the API.
    const creation = await holdRequests(page, {
      pathname: /^\/api\/components$/,
    });
    const zonePage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/deployment-zones\/production-eu$/,
    });
    await page.reload();
    await catalog.expectDialogOpen();
    await catalog.fill(NEW_COMPONENT);
    await catalog.createButton().click();
    await expect.poll(creation.reached).toBe(1);

    await page.evaluate(() => window.history.go(-3));
    await expect.poll(zonePage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the catalog.
    await creation.release();
    await expectToast(page, 'Component created successfully');
    await expect(page).toHaveURL(ZONE);
    await zonePage.release();
    await detail.expectLoaded('Production EU');
    await expect(page).toHaveURL(ZONE);
    await catalog.expectDialogClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
