import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import { InstanceBillingDriver } from '../_support/drivers/instance-billing.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { InstanceVouchersDriver } from '../_support/drivers/instance-vouchers.driver';
import { installVouchersWorld } from '../vouchers/install-vouchers-world';

// How a person leaves the dialog that applies a voucher code to an instance. It is a route of its
// own over the Billing tab, left by going back to where it was opened from, so that the back
// button never opens a dialog that is done with and the tab is in the history once. A dialog
// opened by its address alone has nothing of the console below it: it takes the place of its own
// entry with the tab. It does not leave when it writes: it turns into a view of what the
// redemption did, which a Close button leaves, and which has no link. The dialogs over the Billing
// tab share how they are wired and left, which the spec of the life of a subscription proves
// once; this one proves the wiring of this route.

const INITECH = '/customers/instances/initech-prod';
const TAB = `${INITECH}/billing`;
const CODE = 'LAUNCH-BOOST-50K';

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

/** The Billing tab, reached from the Overview of the instance: the Overview is below it. */
async function arriveOnTheTab(page: Page) {
  const detail = new InstanceDetailDriver(page);

  await arriveFromAnotherPage(page, INITECH, async () => {
    await detail.openTab('Billing');
    await expect(page).toHaveURL(TAB);
  });
  await expect(new InstanceVouchersDriver(page).card()).toBeVisible();
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key, and waits for it to be gone. */
async function leave(page: Page, way: Way) {
  const dialog = new InstanceVouchersDriver(page).dialog();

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
  await installVouchersWorld(page);
});

test.describe('the dialog that applies a voucher code, opened from the Billing tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const vouchers = new InstanceVouchersDriver(page);
      await arriveOnTheTab(page);
      await vouchers.applyLink().click();
      await vouchers.expectOpen();
      await expect(page).toHaveURL(`${TAB}/redeem-voucher`);

      await leave(page, way);

      await expect(page).toHaveURL(TAB);
      await expect(vouchers.card()).toBeVisible();
      await expectBackLeavesFor(page, INITECH);
      await new InstanceDetailDriver(page).expectLoaded('Initech Production');
    });
  }

  for (const way of ['Close', 'Escape'] as const) {
    test(`is left with ${way} once the code was redeemed, for the tab, which lists the redemption, and the back button does not open the dialog`, async ({
      page,
    }) => {
      const vouchers = new InstanceVouchersDriver(page);
      await arriveOnTheTab(page);
      await vouchers.applyLink().click();
      await vouchers.expectOpen();
      await vouchers.check(CODE);
      await vouchers.redeemButton().click();
      await expect(vouchers.outcome()).toBeVisible();
      // Writing does not leave: the dialog stays on its address, and its view holds no link.
      await expect(page).toHaveURL(`${TAB}/redeem-voucher`);
      await expect(vouchers.outcome().getByRole('link')).toHaveCount(0);

      if (way === 'Escape') {
        await page.keyboard.press('Escape');
        await expect(vouchers.dialog()).toHaveCount(0);
      } else {
        await vouchers.closeButton().click();
        await expect(vouchers.dialog()).toHaveCount(0);
      }

      await expect(page).toHaveURL(TAB);
      await expect(vouchers.row('Launch boost')).toContainText('Active');
      await expectBackLeavesFor(page, INITECH);
      await new InstanceDetailDriver(page).expectLoaded('Initech Production');
    });
  }
});

test.describe('the dialog that applies a voucher code, opened by its address', () => {
  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const vouchers = new InstanceVouchersDriver(page);
    await page.goto(`${TAB}/redeem-voucher`);
    await vouchers.expectOpen();

    await leave(page, 'Cancel');

    await expect(page).toHaveURL(TAB);
    await expect(vouchers.card()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('is left with Close once the code was redeemed, for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const vouchers = new InstanceVouchersDriver(page);
    await page.goto(`${TAB}/redeem-voucher`);
    await vouchers.expectOpen();
    await vouchers.check(CODE);
    await vouchers.redeemButton().click();
    await expect(vouchers.outcome()).toBeVisible();

    await vouchers.closeButton().click();

    await expect(vouchers.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(vouchers.row('Launch boost')).toContainText('Active');
    await expectOnlyEntry(page);
  });
});
