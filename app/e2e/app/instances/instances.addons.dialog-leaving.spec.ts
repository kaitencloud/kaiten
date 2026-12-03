import type { Page } from '@playwright/test';
import { expect, expectToast, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import { InstanceAddonsDriver } from '../_support/drivers/instance-addons.driver';
import { InstanceBillingDriver } from '../_support/drivers/instance-billing.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { installAddonsWorld } from '../addons/install-addons-world';

// How a person leaves the dialog that adds an add-on to an instance. It is a route of its own over
// the Billing tab, left by going back to where it was opened from, so that the back button never
// opens a dialog that is done with and the tab is in the history once. A dialog opened by its
// address alone has nothing of the console below it: it takes the place of its own entry with the
// tab. The dialogs over the Billing tab share how they are wired and left, which the spec of the
// life of a subscription proves once; this one proves the wiring of this route.

const INITECH = '/customers/instances/initech-prod';
const TAB = `${INITECH}/billing`;
const TOKENS = 'Extra tokens · 2026';
const HELD_TOKENS = 'Extra tokens';

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

/** The Billing tab, reached from the Overview of the instance: the Overview is below it. */
async function arriveOnTheTab(page: Page) {
  const detail = new InstanceDetailDriver(page);

  await arriveFromAnotherPage(page, INITECH, async () => {
    await detail.openTab('Billing');
    await expect(page).toHaveURL(TAB);
  });
  await expect(new InstanceAddonsDriver(page).card()).toBeVisible();
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key, and waits for it to be gone. */
async function leave(page: Page, way: Way) {
  const dialog = new InstanceAddonsDriver(page).dialog();

  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await dialog.getByRole('button', { exact: true, name: 'Close' }).click();
  } else {
    await dialog.getByRole('button', { exact: true, name: 'Cancel' }).click();
  }
  await expect(dialog).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await new InstanceBillingDriver(page).freezeTime();
  await installAddonsWorld(page);
});

test.describe('the dialog that adds an add-on, opened from the Billing tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const addons = new InstanceAddonsDriver(page);
      await arriveOnTheTab(page);
      await addons.openAttach();
      await expect(page).toHaveURL(`${TAB}/attach-addon`);

      await leave(page, way);

      await expect(page).toHaveURL(TAB);
      await expect(addons.card()).toBeVisible();
      await expectBackLeavesFor(page, INITECH);
      await new InstanceDetailDriver(page).expectLoaded('Initech Production');
    });
  }

  test('is left by a save for the tab, which lists the add-on, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const addons = new InstanceAddonsDriver(page);
    await arriveOnTheTab(page);
    await addons.openAttach();
    await addons.chooseAddon(TOKENS);
    await addons.attachQuantityField().fill('3');

    await addons.attachButton().click();

    await expectToast(page, 'Extra tokens · 2026 added (× 3)');
    await expect(addons.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(addons.row(HELD_TOKENS)).toBeVisible();
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });
});

test.describe('the dialog that adds an add-on, opened by its address', () => {
  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const addons = new InstanceAddonsDriver(page);
    await page.goto(`${TAB}/attach-addon`);
    await expect(addons.addonField()).toBeVisible();

    await leave(page, 'Cancel');

    await expect(page).toHaveURL(TAB);
    await expect(addons.card()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const addons = new InstanceAddonsDriver(page);
    await page.goto(`${TAB}/attach-addon`);
    await expect(addons.addonField()).toBeVisible();
    await addons.chooseAddon(TOKENS);

    await addons.attachButton().click();

    await expectToast(page, 'Extra tokens · 2026 added (× 1)');
    await expect(page).toHaveURL(TAB);
    await expect(addons.row(HELD_TOKENS)).toBeVisible();
    await expect(addons.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});
