import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  delayRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { VoucherDetailDriver } from '../_support/drivers/voucher-detail.driver';
import { VoucherListDriver } from '../_support/drivers/voucher-list.driver';
import { BILLED_NOW } from '../billing/billed-instances';
import { installVouchersWorld } from './install-vouchers-world';

// How a person leaves the dialog a published voucher is changed in. The dialog is the
// `mode=configure` search parameter of the voucher's page, and is left by going back to where it
// was opened from, so that the back button never opens a dialog that is done with and the page it
// leads to is in the history once. A dialog opened by its address alone has nothing below it: it
// takes the place of its own entry with the page drawn beneath it. A write that is on its way when
// the back button is pressed leaves the person where they went, and a dialog that is left twice
// before the browser has gone back is left once. The page is frozen at BILLED_NOW.
//
// A write whose answer comes after the person went back to a page without the dialog leaves them
// there, and the spec shows where they are. It cannot show that the close then navigates nowhere:
// a navigation to the page they are on leaves the same address and the same entries. That is
// proved in `src/routes/catalog/-configure-dialogs.test.tsx`, with an answer that comes while the
// page they went back to loads, where the history is the test's.

const WRITES = /^\/api\/vouchers\/[^/]+$/;

const LIST = '/catalog/vouchers';
const WELCOME = `${LIST}/voucher-welcome`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(BILLED_NOW));
});

/** The page of a voucher, reached by its row in the list, which pages its rows: the list is below it. */
async function arriveOnTheVoucher(page: Page) {
  const list = new VoucherListDriver(page);

  await arriveFromAnotherPage(page, LIST, async () => {
    await list.searchField().fill('Welcome spring');
    await list.open('Welcome spring');
  });
  await new VoucherDetailDriver(page).expectLoaded('Welcome spring');
}

/** Closes the open dialog, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(page: Page, detail: VoucherDetailDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await detail.cancelButton().click();
  }
  await expect(detail.dialog()).toHaveCount(0);
}

test.describe('the dialog that changes a voucher, opened from its page', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the page it was opened from, and the back button leaves that page for the list`, async ({
      page,
    }) => {
      const detail = new VoucherDetailDriver(page);
      await installVouchersWorld(page);
      await arriveOnTheVoucher(page);
      await detail.editLink().click();
      await expect(detail.nameField()).toBeVisible();
      await expect(page).toHaveURL(`${WELCOME}?mode=configure`);

      await close(page, detail, way);

      await expect(page).toHaveURL(WELCOME);
      await detail.expectLoaded('Welcome spring');
      await expectBackLeavesFor(page, LIST);
      await new VoucherListDriver(page).expectLoaded();
    });
  }

  test('is left by a save for the page it was opened from, which shows what was saved, and the back button leaves that page for the list', async ({
    page,
  }) => {
    const detail = new VoucherDetailDriver(page);
    await installVouchersWorld(page);
    await arriveOnTheVoucher(page);
    await detail.editLink().click();
    await detail.nameField().fill('Welcome spring 2027');

    await detail.saveButton().click();

    await expectToast(page, 'Voucher saved');
    await expect(detail.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(WELCOME);
    await detail.expectLoaded('Welcome spring 2027');
    await expectBackLeavesFor(page, LIST);
    await new VoucherListDriver(page).expectLoaded();
  });
});

test.describe('the dialog that changes a voucher, opened by its address', () => {
  test('is left with Cancel for the page of the voucher, which is then the only entry of the console', async ({
    page,
  }) => {
    const detail = new VoucherDetailDriver(page);
    await installVouchersWorld(page);
    await page.goto(`${WELCOME}?mode=configure`);
    await expect(detail.nameField()).toBeVisible();

    await close(page, detail, 'Cancel');

    await expect(page).toHaveURL(WELCOME);
    await detail.expectLoaded('Welcome spring');
    await expectOnlyEntry(page);
  });

  test('is left by a save for the page of the voucher, which is then the only entry of the console', async ({
    page,
  }) => {
    const detail = new VoucherDetailDriver(page);
    await installVouchersWorld(page);
    await page.goto(`${WELCOME}?mode=configure`);
    await detail.nameField().fill('Welcome spring 2027');

    await detail.saveButton().click();

    await expectToast(page, 'Voucher saved');
    await expect(page).toHaveURL(WELCOME);
    await detail.expectLoaded('Welcome spring 2027');
    await expect(detail.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });

  test('keeps the other parameters of the address when it is left, for a page that is then the only entry of the console', async ({
    page,
  }) => {
    const detail = new VoucherDetailDriver(page);
    await installVouchersWorld(page);
    await page.goto(`${WELCOME}?mode=configure&ref=mail`);
    await expect(detail.nameField()).toBeVisible();

    await close(page, detail, 'Cancel');

    await expect(page).toHaveURL(`${WELCOME}?ref=mail`);
    await detail.expectLoaded('Welcome spring');
    await expectOnlyEntry(page);
  });
});

test.describe('a dialog that is left twice before the browser has gone back', () => {
  test('is left once by a Cancel pressed twice in one task: the list is still one step back', async ({
    page,
  }) => {
    const detail = new VoucherDetailDriver(page);
    await installVouchersWorld(page);
    await arriveOnTheVoucher(page);
    await detail.editLink().click();
    await expect(detail.nameField()).toBeVisible();

    await pressTwiceInOneFrame(detail.cancelButton());

    await expect(detail.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(WELCOME);
    await detail.expectLoaded('Welcome spring');
    await expectBackLeavesFor(page, LIST);
    await new VoucherListDriver(page).expectLoaded();
  });
});

test.describe('a change that is on its way', () => {
  test('leaves the person on the list they went back to when the answer comes after the back button, which still tells them: a toast', async ({
    page,
  }) => {
    const detail = new VoucherDetailDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      methods: ['PUT'],
      ms: 1500,
      pathname: WRITES,
    });
    await installVouchersWorld(page);
    await arriveOnTheVoucher(page);
    await detail.editLink().click();
    await detail.nameField().fill('Welcome spring 2027');
    await detail.saveButton().click();

    // Two pages back: the list, before the answer.
    await page.evaluate(() => window.history.go(-2));

    await expect(detail.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(LIST);
    await new VoucherListDriver(page).expectLoaded();
    await expectToast(page, 'Voucher saved');
    await expect(page).toHaveURL(LIST);
    await expect(detail.dialog()).toHaveCount(0);
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
