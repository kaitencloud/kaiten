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
import { AddonDetailDriver } from '../_support/drivers/addon-detail.driver';
import { AddonFreezeDriver } from '../_support/drivers/addon-freeze.driver';
import { AddonPricesDriver } from '../_support/drivers/addon-prices.driver';
import { installAddonsWorld } from './install-addons-world';

// How a person leaves the drawer a price of an add-on version is made in. The drawer is the
// `price=new` search parameter of the Prices tab, and is left by going back to where it was opened
// from, so that the back button never opens a drawer that is done with and the tab is in the
// history once. A drawer opened by its address alone has nothing below it: it takes the place of
// its own entry with the tab. A version that a billed instance holds refuses the price, which ends
// the person's own write: the drawer is left like a close, and the dialog of the refusal opens over
// the tab. A drawer that is left twice before the browser has gone back is left once.

const WRITES = /^\/api\/addons\/[^/]+\/prices(\/[^/]+(\/deprecate)?)?$/;

const DRAFT = '/catalog/addons/extra-seats-v2';
const DRAFT_TAB = `${DRAFT}/prices`;
const HELD = '/catalog/addons/extra-seats-v1';
const HELD_TAB = `${HELD}/prices`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

/** The Prices tab of a version, reached from its Overview: the Overview is below it. */
async function arriveOnTheTab(page: Page, overview = DRAFT) {
  const detail = new AddonDetailDriver(page);

  await arriveFromAnotherPage(page, overview, () =>
    detail.tab('Prices').click(),
  );
  await expect(new AddonPricesDriver(page).slots()).toBeVisible();
}

/** Closes the open drawer, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(page: Page, prices: AddonPricesDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await prices.cancelButton().click();
  }
  await expect(prices.drawer()).toHaveCount(0);
}

test.describe('the drawer that makes a price, opened from the tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const prices = new AddonPricesDriver(page);
      await installAddonsWorld(page);
      await arriveOnTheTab(page);
      await prices.addPrice().click();
      await expect(prices.drawer()).toBeVisible();
      await expect(page).toHaveURL(`${DRAFT_TAB}?price=new`);

      await close(page, prices, way);

      await expect(page).toHaveURL(DRAFT_TAB);
      await expect(prices.slots()).toBeVisible();
      await expect(prices.addPrice()).toBeFocused();
      await expectBackLeavesFor(page, DRAFT);
      await new AddonDetailDriver(page).expectLoaded('Extra seats');
    });
  }

  test('is left by a save for the tab, which shows the price, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const prices = new AddonPricesDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheTab(page);
    await prices.addPrice().click();
    await prices.choosePeriod('Annual');
    await prices.amountField().fill('120.00');
    await prices.labelField().fill('Extra seat, annual');

    await prices.createButton().click();

    await expectToast(page, 'Price created');
    await expect(prices.drawer()).toHaveCount(0);
    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.row('Extra seat, annual')).toBeVisible();
    await expect(prices.addPrice()).toBeFocused();
    await expectBackLeavesFor(page, DRAFT);
  });
});

test.describe('the drawer that makes a price, opened by its address', () => {
  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const prices = new AddonPricesDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${DRAFT_TAB}?price=new`);
    await expect(prices.drawer()).toBeVisible();

    await close(page, prices, 'Cancel');

    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.slots()).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Extra seats' }),
    ).toBeFocused();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const prices = new AddonPricesDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${DRAFT_TAB}?price=new`);
    await expect(prices.drawer()).toBeVisible();
    await prices.choosePeriod('Annual');
    await prices.amountField().fill('120.00');
    await prices.labelField().fill('Extra seat, annual');

    await prices.createButton().click();

    await expectToast(page, 'Price created');
    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.row('Extra seat, annual')).toBeVisible();
    await expect(prices.drawer()).toHaveCount(0);
    await expectOnlyEntry(page);
  });

  test('keeps the other parameters of the address when it is left', async ({
    page,
  }) => {
    const prices = new AddonPricesDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${DRAFT_TAB}?price=new&ref=mail`);
    await expect(prices.drawer()).toBeVisible();

    await close(page, prices, 'Cancel');

    await expect(page).toHaveURL(`${DRAFT_TAB}?ref=mail`);
    await expect(prices.slots()).toBeVisible();
  });

  test('that names anything but a new price is replaced by the tab, keeping the other parameters, which is then the only entry of the console', async ({
    page,
  }) => {
    const prices = new AddonPricesDriver(page);
    await installAddonsWorld(page);

    await page.goto(`${DRAFT_TAB}?price=nope&ref=mail`);

    await expect(prices.slots()).toBeVisible();
    await expect(page).toHaveURL(`${DRAFT_TAB}?ref=mail`);
    await expect(prices.drawer()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});

test.describe('a price that a billed instance holds the version against', () => {
  test('is refused with a dialog over the tab, which is left like a close: the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const freeze = new AddonFreezeDriver(page);
    const prices = new AddonPricesDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheTab(page, HELD);
    await prices.addPrice().click();
    await prices.choosePeriod('Quarterly');
    await prices.amountField().fill('28.00');

    await prices.createButton().click();

    await freeze.expectTitle('This version is held by a billed instance');
    await expect(prices.drawer()).toHaveCount(0);
    await expect(page).toHaveURL(HELD_TAB);
    // The dialog that says why has the focus. The mocks answer at once, so the drawer is usually
    // gone before that dialog takes it: the other order, a drawer that goes last and must not take
    // the focus back, is played in `src/components/ui/sheet.test.tsx`.
    await expect(
      freeze.dialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await freeze.dialog().getByRole('button', { name: 'Cancel' }).click();
    await expect(freeze.dialog()).toHaveCount(0);
    // The tab is in the history once: the Overview is below it.
    await expectBackLeavesFor(page, HELD);
    await detail.expectLoaded('Extra seats');
  });

  test('is refused with a dialog over the tab when the address of the drawer was opened directly, and the tab is then the only entry of the console', async ({
    page,
  }) => {
    const freeze = new AddonFreezeDriver(page);
    const prices = new AddonPricesDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${HELD_TAB}?price=new`);
    await expect(prices.drawer()).toBeVisible();
    await prices.choosePeriod('Quarterly');
    await prices.amountField().fill('28.00');

    await prices.createButton().click();

    await freeze.expectTitle('This version is held by a billed instance');
    await expect(prices.drawer()).toHaveCount(0);
    await expect(page).toHaveURL(HELD_TAB);
    await expect(
      freeze.dialog().getByRole('button', { name: 'Cancel' }),
    ).toBeFocused();
    await freeze.dialog().getByRole('button', { name: 'Cancel' }).click();
    await expect(freeze.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});

test.describe('a drawer that is left twice before the browser has gone back', () => {
  test('is left once by a Cancel pressed twice in one task: the page before the tab is still one step back', async ({
    page,
  }) => {
    const prices = new AddonPricesDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheTab(page);
    await prices.addPrice().click();
    await expect(prices.drawer()).toBeVisible();

    await pressTwiceInOneFrame(prices.cancelButton());

    await expect(prices.drawer()).toHaveCount(0);
    await expect(page).toHaveURL(DRAFT_TAB);
    await expect(prices.slots()).toBeVisible();
    await expectBackLeavesFor(page, DRAFT);
    await new AddonDetailDriver(page).expectLoaded('Extra seats');
  });
});

test.describe('a price that is on its way', () => {
  test('leaves the person on the page they went back to when the answer comes after the back button, which still tells them: a toast', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const prices = new AddonPricesDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      ms: 1500,
      pathname: /^\/api\/addons\/[^/]+\/prices$/,
    });
    await installAddonsWorld(page);
    await arriveOnTheTab(page);
    await prices.addPrice().click();
    await prices.choosePeriod('Annual');
    await prices.amountField().fill('120.00');
    await prices.createButton().click();

    // Two pages back: the Overview, before the answer.
    await page.evaluate(() => window.history.go(-2));

    await expect(prices.drawer()).toHaveCount(0);
    await expect(page).toHaveURL(DRAFT);
    await detail.expectLoaded('Extra seats');
    // The answer comes: nothing takes the person to the tab.
    await expectToast(page, 'Price created');
    await expect(page).toHaveURL(DRAFT);
    await expect(prices.drawer()).toHaveCount(0);
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
