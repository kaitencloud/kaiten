import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import { delayRequests } from '../_support/assertions/requests';
import { LicenseDetailDriver } from '../_support/drivers/license-detail.driver';
import { LicenseFreezeDriver } from '../_support/drivers/license-freeze.driver';
import { LicensePriceDrawerDriver } from '../_support/drivers/license-price-drawer.driver';
import { LicensePricesDriver } from '../_support/drivers/license-prices.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createBillingStackModel } from '../billing/billing.scenarios';
import {
  createBilledCatalogModel,
  createDraftPricesModel,
} from './licenses.scenarios';

// How a person leaves the drawer a price of a license version is made or edited in. The drawer is
// the `price` search parameter of the Prices tab (`new`, or the id of the price), and is left by
// going back to where it was opened from, so that the back button never opens a drawer that is
// done with and the tab is in the history once. A drawer opened by its address alone has nothing
// below it: it takes the place of its own entry with the tab, which keeps the rest of its search.
// A version that a live subscription bills refuses the price, which ends the person's own write:
// the drawer is left like a close, and the dialog of the refusal opens over the tab.

const WRITES = /^\/api\/licenses\/[^/]+\/prices(\/[^/]+)?$/;

const DRAFT = '/catalog/licenses/pro-v4';
const DRAFT_TAB = `${DRAFT}/prices`;
const BILLED = '/catalog/licenses/pro-v2';
const BILLED_TAB = `${BILLED}/prices`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

test.beforeEach(async ({ page }) => {
  await installBillingAppMocks(page, createBillingStackModel());
});

/** The Prices tab of a version, reached from its Overview: the Overview is below it. */
async function arriveOnTheTab(page: Page, overview = DRAFT) {
  const prices = new LicensePricesDriver(page);

  await arriveFromAnotherPage(page, overview, () =>
    prices.tab('Prices').click(),
  );
  await expect(prices.card()).toBeVisible();
}

/** Closes the open drawer, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(page: Page, drawer: LicensePriceDrawerDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await drawer.cancel().click();
  }
  await drawer.expectClosed();
}

/** Adds an annual flat fee, which the draft has none of, and sends it. */
async function addAnnualFee(drawer: LicensePriceDrawerDriver) {
  await drawer.choosePeriod('Annual');
  await drawer.amount().fill('390');
  await drawer.label().fill('Pro, annual');
  await drawer.submit('Create price').click();
}

test.describe('the drawer that makes a price, opened from the tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const prices = new LicensePricesDriver(page);
      const drawer = new LicensePriceDrawerDriver(page);
      await installLicenseAppMocks(page, createDraftPricesModel());
      await arriveOnTheTab(page);
      await prices.addPrice().click();
      await drawer.expectOpen('New price');
      await expect(page).toHaveURL(`${DRAFT_TAB}?price=new`);

      await close(page, drawer, way);

      await expect(page).toHaveURL(DRAFT_TAB);
      await expect(prices.card()).toBeVisible();
      await expect(prices.addPrice()).toBeFocused();
      await expectBackLeavesFor(page, DRAFT);
      await new LicenseDetailDriver(page).expectLoaded('Pro');
    });
  }

  test('is left by a save for the tab, which shows the price, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(page, createDraftPricesModel());
    await arriveOnTheTab(page);
    await prices.addPrice().click();

    await addAnnualFee(drawer);

    await expectToast(page, 'Price created');
    await drawer.expectClosed();
    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.row('Pro, annual')).toBeVisible();
    await expectBackLeavesFor(page, DRAFT);
  });

  test('that changes a price is left with Cancel for the tab, and by a save for the tab, which shows what was saved', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(page, createDraftPricesModel());
    await arriveOnTheTab(page);
    await prices.edit('Pro, monthly').click();
    await drawer.expectOpen('Edit price');
    await expect(page).toHaveURL(`${DRAFT_TAB}?price=price-1-base`);

    await close(page, drawer, 'Cancel');

    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.edit('Pro, monthly')).toBeFocused();
    await prices.edit('Pro, monthly').click();
    await drawer.amount().fill('42.50');
    await drawer.submit('Save price').click();

    await expectToast(page, 'Price updated');
    await drawer.expectClosed();
    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.row('Pro, monthly').getByText('$42.50')).toBeVisible();
    await expect(prices.edit('Pro, monthly')).toBeFocused();
    // The tab is in the history once: the next step back is the Overview it was reached from.
    await expectBackLeavesFor(page, DRAFT);
  });

  test('that changes a price whose id reads as a number is left with Cancel for the tab, which the back button leaves for the page before it', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(
      page,
      createDraftPricesModel({ basePriceId: '2024' }),
    );
    await arriveOnTheTab(page);
    await prices.edit('Pro, monthly').click();
    await drawer.expectOpen('Edit price');

    await close(page, drawer, 'Cancel');

    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.card()).toBeVisible();
    await expectBackLeavesFor(page, DRAFT);
  });
});

test.describe('the drawer that makes a price, opened by its address', () => {
  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(page, createDraftPricesModel());
    await page.goto(`${DRAFT_TAB}?price=new`);
    await drawer.expectOpen('New price');

    await close(page, drawer, 'Cancel');

    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.card()).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Pro' }),
    ).toBeFocused();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(page, createDraftPricesModel());
    await page.goto(`${DRAFT_TAB}?price=new`);
    await drawer.expectOpen('New price');

    await addAnnualFee(drawer);

    await expectToast(page, 'Price created');
    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.row('Pro, annual')).toBeVisible();
    await drawer.expectClosed();
    await expectOnlyEntry(page);
  });

  test('that changes a price whose id reads as a number is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(
      page,
      createDraftPricesModel({ basePriceId: '2024' }),
    );
    await page.goto(`${DRAFT_TAB}?price=%222024%22`);
    await drawer.expectOpen('Edit price');

    await close(page, drawer, 'Cancel');

    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.card()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('keeps the other parameters of the address when it is left', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    await installLicenseAppMocks(page, createDraftPricesModel());
    await page.goto(`${DRAFT_TAB}?price=new&ref=mail`);
    await drawer.expectOpen('New price');

    await close(page, drawer, 'Cancel');

    await expect(page).toHaveURL(`${DRAFT_TAB}?ref=mail`);
    await expect(prices.card()).toBeVisible();
  });
});

test.describe('a price that a live subscription bills the version against', () => {
  test('is refused with a dialog over the tab, which is left like a close: the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    const freeze = new LicenseFreezeDriver(page);
    await installLicenseAppMocks(page, createBilledCatalogModel());
    await arriveOnTheTab(page, BILLED);
    await prices.addPrice().click();
    await drawer.chooseModel('Flat fee');
    await drawer.choosePeriod('Annual');
    await drawer.amount().fill('290');

    await drawer.submit('Create price').click();

    await freeze.expectTitle('This version is billed');
    await drawer.expectClosed();
    await expect(page).toHaveURL(BILLED_TAB);
    // The dialog that says why has the focus. The mocks answer at once, so the drawer is usually
    // gone before that dialog takes it: the other order, a drawer that goes last and must not take
    // the focus back, is played in `src/components/ui/sheet.test.tsx`.
    await expect(
      freeze.dialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await freeze.dialog().getByRole('button', { name: 'Cancel' }).click();
    await expect(freeze.dialog()).toHaveCount(0);
    // The tab is in the history once: the Overview is below it.
    await expectBackLeavesFor(page, BILLED);
    await new LicenseDetailDriver(page).expectLoaded('Pro');
  });

  test('is refused with a dialog over the tab when the address of the drawer was opened directly, and the tab is then the only entry of the console', async ({
    page,
  }) => {
    const drawer = new LicensePriceDrawerDriver(page);
    const freeze = new LicenseFreezeDriver(page);
    await installLicenseAppMocks(page, createBilledCatalogModel());
    await page.goto(`${BILLED_TAB}?price=new`);
    await drawer.expectOpen('New price');
    await drawer.chooseModel('Flat fee');
    await drawer.choosePeriod('Annual');
    await drawer.amount().fill('290');

    await drawer.submit('Create price').click();

    await freeze.expectTitle('This version is billed');
    await drawer.expectClosed();
    await expect(page).toHaveURL(BILLED_TAB);
    await expect(
      freeze.dialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await freeze.dialog().getByRole('button', { name: 'Cancel' }).click();
    await expect(freeze.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});

test.describe('a price that is on its way', () => {
  test('leaves the person on the page they went back to when the answer comes after the back button, which still tells them: a toast', async ({
    page,
  }) => {
    const prices = new LicensePricesDriver(page);
    const drawer = new LicensePriceDrawerDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, { ms: 1500, pathname: WRITES });
    await installLicenseAppMocks(page, createDraftPricesModel());
    await arriveOnTheTab(page);
    await prices.addPrice().click();
    await addAnnualFee(drawer);

    // Two pages back: the Overview, before the answer.
    await page.evaluate(() => window.history.go(-2));

    await drawer.expectClosed();
    await expect(page).toHaveURL(DRAFT);
    await new LicenseDetailDriver(page).expectLoaded('Pro');
    await expectToast(page, 'Price created');
    await expect(page).toHaveURL(DRAFT);
    await drawer.expectClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
