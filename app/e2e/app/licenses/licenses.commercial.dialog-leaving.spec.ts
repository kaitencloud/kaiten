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
import { LicenseCommercialDriver } from '../_support/drivers/license-commercial.driver';
import { LicenseDetailDriver } from '../_support/drivers/license-detail.driver';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createBillingStackModel } from '../billing/billing.scenarios';
import { createPricedCatalogModel } from './licenses.scenarios';

// How a person leaves the dialog the commercial terms of a license version are edited in. The
// dialog is the `mode=configure` search parameter of the version's page, over whichever tab of it
// the person is on, and is left by going back to where it was opened from, so that the back button
// never opens a dialog that is done with and the page it leads to is in the history once. A
// dialog opened by its address alone has nothing below it: it takes the place of its own entry
// with the page drawn beneath it. A write that is on its way when the back button is pressed
// leaves the person where they went, and a dialog that is left twice before the browser has gone
// back is left once.
//
// A write whose answer comes after the person went back to a page without the dialog leaves them
// there, and the spec shows where they are. It cannot show that the close then navigates nowhere:
// a navigation to the page they are on leaves the same address and the same entries. That is
// proved in `src/routes/catalog/-configure-dialogs.test.tsx`, with an answer that comes while the
// page they went back to loads, where the history is the test's.

const WRITES = /^\/api\/licenses\/[^/]+$/;

const LIST = '/catalog/licenses';
const PRO = `${LIST}/pro-v4`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

test.beforeEach(async ({ page }) => {
  await installBillingAppMocks(page, createBillingStackModel());
  await installLicenseAppMocks(page, createPricedCatalogModel());
});

/** The page of a version, reached by its row in the list: the list is below it. */
async function arriveOnTheVersion(page: Page) {
  const list = new LicensesListDriver(page);

  await arriveFromAnotherPage(page, LIST, async () => {
    await list.expandFamily('Pro');
    await list.openVersion('Pro', 'Pro 2027');
  });
  await new LicenseDetailDriver(page).expectLoaded('Pro');
}

/** Closes the open dialog, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(
  page: Page,
  commercial: LicenseCommercialDriver,
  way: Way,
) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await commercial.cancel().click();
  }
  await expect(commercial.dialog()).toHaveCount(0);
}

test.describe('the dialog that edits the commercial terms, opened from the page of the version', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the page it was opened from, and the back button leaves that page for the list`, async ({
      page,
    }) => {
      const commercial = new LicenseCommercialDriver(page);
      const detail = new LicenseDetailDriver(page);
      await arriveOnTheVersion(page);
      await commercial.open();
      await expect(page).toHaveURL(`${PRO}?mode=configure`);

      await close(page, commercial, way);

      await expect(page).toHaveURL(PRO);
      await detail.expectLoaded('Pro');
      await expectBackLeavesFor(page, LIST);
      await new LicensesListDriver(page).expectLoaded();
    });
  }

  test('is left by a save for the page it was opened from, which shows what was saved, and the back button leaves that page for the list', async ({
    page,
  }) => {
    const commercial = new LicenseCommercialDriver(page);
    await arriveOnTheVersion(page);
    await commercial.open();
    await commercial.trial().fill('30');

    await commercial.save().click();

    await expectToast(page, 'Commercial terms updated');
    await expect(commercial.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(PRO);
    await expect(commercial.field('Free trial')).toContainText('30 days');
    await expectBackLeavesFor(page, LIST);
    await new LicensesListDriver(page).expectLoaded();
  });
});

test.describe('the dialog that edits the commercial terms, opened by its address', () => {
  test('is left with Cancel for the page of the version, which is then the only entry of the console', async ({
    page,
  }) => {
    const commercial = new LicenseCommercialDriver(page);
    await page.goto(`${PRO}?mode=configure`);
    await expect(commercial.dialog()).toBeVisible();

    await close(page, commercial, 'Cancel');

    await expect(page).toHaveURL(PRO);
    await new LicenseDetailDriver(page).expectLoaded('Pro');
    await expectOnlyEntry(page);
  });

  test('is left by a save for the page of the version, which is then the only entry of the console', async ({
    page,
  }) => {
    const commercial = new LicenseCommercialDriver(page);
    await page.goto(`${PRO}?mode=configure`);
    await expect(commercial.dialog()).toBeVisible();
    await commercial.trial().fill('30');

    await commercial.save().click();

    await expectToast(page, 'Commercial terms updated');
    await expect(page).toHaveURL(PRO);
    await expect(commercial.field('Free trial')).toContainText('30 days');
    await expect(commercial.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });

  test('over a tab of the page is left for that tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const commercial = new LicenseCommercialDriver(page);
    await page.goto(`${PRO}/prices?mode=configure`);
    await expect(commercial.dialog()).toBeVisible();

    await close(page, commercial, 'Cancel');

    await expect(page).toHaveURL(`${PRO}/prices`);
    await new LicenseDetailDriver(page).expectLoaded('Pro');
    await expectOnlyEntry(page);
  });

  test('keeps the other parameters of the address when it is left, for a page that is then the only entry of the console', async ({
    page,
  }) => {
    const commercial = new LicenseCommercialDriver(page);
    await page.goto(`${PRO}?mode=configure&ref=mail`);
    await expect(commercial.dialog()).toBeVisible();

    await close(page, commercial, 'Cancel');

    await expect(page).toHaveURL(`${PRO}?ref=mail`);
    await new LicenseDetailDriver(page).expectLoaded('Pro');
    await expectOnlyEntry(page);
  });
});

test.describe('a dialog that is left twice before the browser has gone back', () => {
  test('is left once by a Cancel pressed twice in one task: the list is still one step back', async ({
    page,
  }) => {
    const commercial = new LicenseCommercialDriver(page);
    await arriveOnTheVersion(page);
    await commercial.open();

    await pressTwiceInOneFrame(commercial.cancel());

    await expect(commercial.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(PRO);
    await new LicenseDetailDriver(page).expectLoaded('Pro');
    await expectBackLeavesFor(page, LIST);
    await new LicensesListDriver(page).expectLoaded();
  });
});

test.describe('a change that is on its way', () => {
  test('leaves the person on the list they went back to when the answer comes after the back button, which still tells them: a toast', async ({
    page,
  }) => {
    const commercial = new LicenseCommercialDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      methods: ['PUT'],
      ms: 1500,
      pathname: WRITES,
    });
    await arriveOnTheVersion(page);
    await commercial.open();
    await commercial.trial().fill('30');
    await commercial.save().click();

    // Two pages back: the list, before the answer.
    await page.evaluate(() => window.history.go(-2));

    await expect(commercial.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(LIST);
    await new LicensesListDriver(page).expectLoaded();
    await expectToast(page, 'Commercial terms updated');
    await expect(page).toHaveURL(LIST);
    await expect(commercial.dialog()).toHaveCount(0);
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
