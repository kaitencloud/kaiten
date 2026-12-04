import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import { delayRequests } from '../_support/assertions/requests';
import { AddonDetailDriver } from '../_support/drivers/addon-detail.driver';
import { AddonFreezeDriver } from '../_support/drivers/addon-freeze.driver';
import { AddonGrantsDriver } from '../_support/drivers/addon-grants.driver';
import { installAddonsWorld } from './install-addons-world';

// How a person leaves the dialog a grant of an add-on version is given or changed in. The dialog
// is the `grant` search parameter of the Entitlements tab (`new`, or the entitlement of the grant),
// and is left by going back to where it was opened from, so that the back button never opens a
// dialog that is done with and the tab is in the history once. A dialog opened by its address
// alone has nothing below it: it takes the place of its own entry with the tab. A version that a
// billed instance holds refuses the grant, which ends the person's own write: the dialog is left
// like a close, and the dialog of the refusal opens over the tab.

const WRITES = /^\/api\/addons\/[^/]+\/entitlements(\/[^/]+)?$/;

const TOKENS = '/catalog/addons/extra-tokens-v1';
const TOKENS_TAB = `${TOKENS}/entitlements`;
const SEATS = '/catalog/addons/extra-seats-v1';
const SEATS_TAB = `${SEATS}/entitlements`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

/** The Entitlements tab of Extra tokens, reached from the Overview of the version: the Overview is below it. */
async function arriveOnTheTab(page: Page, overview = TOKENS) {
  const detail = new AddonDetailDriver(page);

  await arriveFromAnotherPage(page, overview, () =>
    detail.tab('Entitlements').click(),
  );
  await expect(new AddonGrantsDriver(page).card()).toBeVisible();
}

/** Closes the open dialog, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(page: Page, grants: AddonGrantsDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await grants.cancelButton().click();
  }
  await expect(grants.dialog()).toHaveCount(0);
}

/** Gives Extra tokens the seats, and sends the dialog. */
async function addSeats(grants: AddonGrantsDriver) {
  await grants.chooseEntitlement('Seats');
  await grants.valueField().fill('5');
  await grants.submitButton().click();
}

test.describe('the dialog that gives a version a grant, opened from the tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const grants = new AddonGrantsDriver(page);
      await installAddonsWorld(page);
      await arriveOnTheTab(page);
      await grants.addLink().click();
      await expect(
        grants.dialog().getByRole('heading', { name: 'Add entitlement' }),
      ).toBeVisible();
      await expect(page).toHaveURL(`${TOKENS_TAB}?grant=new`);

      await close(page, grants, way);

      await expect(page).toHaveURL(TOKENS_TAB);
      await expect(grants.card()).toBeVisible();
      await expectBackLeavesFor(page, TOKENS);
      await new AddonDetailDriver(page).expectLoaded('Extra tokens');
    });
  }

  test('is left by a save for the tab, which shows the grant, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheTab(page);
    await grants.addLink().click();

    await addSeats(grants);

    await expectToast(page, 'Entitlement added');
    await expect(grants.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TOKENS_TAB);
    await expect(grants.row('Seats')).toContainText('5 per unit');
    await expectBackLeavesFor(page, TOKENS);
  });

  test('that changes a grant is left with Cancel for the tab, and by a save for the tab, which shows what was saved', async ({
    page,
  }) => {
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheTab(page);
    await grants.editLink('Tokens').click();
    await expect(
      grants.dialog().getByRole('heading', { name: 'Edit entitlement' }),
    ).toBeVisible();
    await expect(page).toHaveURL(`${TOKENS_TAB}?grant=tokens`);

    await close(page, grants, 'Cancel');

    await expect(page).toHaveURL(TOKENS_TAB);
    await grants.editLink('Tokens').click();
    await grants.valueField().fill('12000');
    await grants.submitButton().click();

    await expectToast(page, 'Entitlement updated');
    await expect(grants.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TOKENS_TAB);
    await expect(grants.row('Tokens')).toContainText('12,000 per unit');
    // The tab is in the history once: the next step back is the Overview it was reached from.
    await expectBackLeavesFor(page, TOKENS);
  });
});

test.describe('the dialog that gives a version a grant, opened by its address', () => {
  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${TOKENS_TAB}?grant=new`);
    await expect(grants.dialog()).toBeVisible();

    await close(page, grants, 'Cancel');

    await expect(page).toHaveURL(TOKENS_TAB);
    await expect(grants.card()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${TOKENS_TAB}?grant=new`);
    await expect(grants.dialog()).toBeVisible();

    await addSeats(grants);

    await expectToast(page, 'Entitlement added');
    await expect(page).toHaveURL(TOKENS_TAB);
    await expect(grants.row('Seats')).toContainText('5 per unit');
    await expect(grants.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });

  test('that changes a grant is left with Cancel for the tab, keeping the other parameters, which is then the only entry of the console', async ({
    page,
  }) => {
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${TOKENS_TAB}?grant=tokens&ref=mail`);
    await expect(grants.dialog()).toBeVisible();

    await close(page, grants, 'Cancel');

    await expect(page).toHaveURL(`${TOKENS_TAB}?ref=mail`);
    await expect(grants.card()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('that names a grant the version does not have is replaced by the tab, keeping the other parameters, which is then the only entry of the console', async ({
    page,
  }) => {
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);

    await page.goto(`${TOKENS_TAB}?grant=storage-gb&ref=mail`);

    await expect(grants.card()).toBeVisible();
    await expect(page).toHaveURL(`${TOKENS_TAB}?ref=mail`);
    await expect(grants.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});

test.describe('a grant that a billed instance holds the version against', () => {
  test('is refused with a dialog over the tab, which is left like a close: the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const freeze = new AddonFreezeDriver(page);
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);
    await arriveOnTheTab(page, SEATS);
    await grants.addLink().click();
    await grants.chooseEntitlement('Storage');
    await grants.valueField().fill('50');

    await grants.submitButton().click();

    await freeze.expectTitle('This version is held by a billed instance');
    await expect(grants.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(SEATS_TAB);
    await freeze.dialog().getByRole('button', { name: 'Cancel' }).click();
    await expect(freeze.dialog()).toHaveCount(0);
    // The tab is in the history once: the Overview is below it.
    await expectBackLeavesFor(page, SEATS);
    await detail.expectLoaded('Extra seats');
  });

  test('is refused with a dialog over the tab when the address of the dialog of the grant was opened directly, and the tab is then the only entry of the console', async ({
    page,
  }) => {
    const freeze = new AddonFreezeDriver(page);
    const grants = new AddonGrantsDriver(page);
    await installAddonsWorld(page);
    await page.goto(`${SEATS_TAB}?grant=new`);
    await expect(grants.dialog()).toBeVisible();
    await grants.chooseEntitlement('Storage');
    await grants.valueField().fill('50');

    await grants.submitButton().click();

    await freeze.expectTitle('This version is held by a billed instance');
    await expect(grants.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(SEATS_TAB);
    await freeze.dialog().getByRole('button', { name: 'Cancel' }).click();
    await expectOnlyEntry(page);
  });
});

test.describe('a grant that is on its way', () => {
  test('leaves the person on the page they went back to when the answer comes after the back button, which still tells them: a toast', async ({
    page,
  }) => {
    const detail = new AddonDetailDriver(page);
    const grants = new AddonGrantsDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      ms: 1500,
      pathname: /^\/api\/addons\/[^/]+\/entitlements$/,
    });
    await installAddonsWorld(page);
    await arriveOnTheTab(page);
    await grants.addLink().click();
    await addSeats(grants);

    // Two pages back: the Overview, before the answer.
    await page.evaluate(() => window.history.go(-2));

    await expect(grants.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TOKENS);
    await detail.expectLoaded('Extra tokens');
    // The answer comes: nothing takes the person to the tab.
    await expectToast(page, 'Entitlement added');
    await expect(page).toHaveURL(TOKENS);
    await expect(grants.dialog()).toHaveCount(0);
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
