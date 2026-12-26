import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import { delayRequests } from '../_support/assertions/requests';
import { LicenseDetailDriver } from '../_support/drivers/license-detail.driver';
import { LicenseFamilySettingsDriver } from '../_support/drivers/license-family-settings.driver';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createBillingStackModel } from '../billing/billing.scenarios';
import { createFamilySettingsCatalogModel } from './licenses.scenarios';

// How a person leaves the dialog the settings of a family of licenses are edited in. The dialog is
// the `familySettings` search parameter of the list, and is left by going back to where it was
// opened from, so that the back button never opens a dialog that is done with and the list is in
// the history once. A dialog opened by its address alone has nothing below it: it takes the place
// of its own entry with the list. A family that does not exist is not left by a person: the list
// takes the place of the address that names it.
//
// Once the dialog is closed, the focus goes back to the link of the row that opened it, and to the
// title of the page where that link is not there, as after the other dialogs built on
// DialogContent.
//
// A typed address has no entry below the list, where leaving and taking its place end in the same
// history, so the spec of a family that does not exist cannot tell the two apart; and a save whose
// answer comes after the person went back leaves the same address and the same entries whether the
// close does nothing or navigates to the page they are on. Both are proved in
// `src/routes/catalog/-configure-dialogs.test.tsx`, where the history is the test's: a family that
// does not exist is dropped by a replace with a page below the dialog, and a close called while the
// page the person went back to loads navigates nowhere.

const WRITES = /^\/api\/license-families\/[^/]+$/;

const LIST = '/catalog/licenses';
const ENTERPRISE = `${LIST}/enterprise`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

test.beforeEach(async ({ page }) => {
  await installBillingAppMocks(page, createBillingStackModel());
  await installLicenseAppMocks(page, createFamilySettingsCatalogModel());
});

/** The list, reached by the breadcrumb from the page of a version: that page is below it. */
async function arriveOnTheList(page: Page) {
  const detail = new LicenseDetailDriver(page);

  await arriveFromAnotherPage(page, ENTERPRISE, () => detail.backToList());
  await new LicensesListDriver(page).expectLoaded();
}

/** Closes the open dialog, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(
  page: Page,
  settings: LicenseFamilySettingsDriver,
  way: Way,
) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await settings.cancel().click();
  }
  await expect(settings.dialog()).toHaveCount(0);
}

test.describe('the dialog that edits the settings of a family, opened from its row', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const settings = new LicenseFamilySettingsDriver(page);
      await arriveOnTheList(page);
      await settings.open('Enterprise');
      await expect(page).toHaveURL(`${LIST}?familySettings=enterprise`);

      await close(page, settings, way);

      await expect(page).toHaveURL(LIST);
      await new LicensesListDriver(page).expectLoaded();
      await expectBackLeavesFor(page, ENTERPRISE);
      await new LicenseDetailDriver(page).expectLoaded('Enterprise');
    });
  }

  test('is left by a save for the list, and the back button leaves the list for the page before it', async ({
    page,
  }) => {
    const settings = new LicenseFamilySettingsDriver(page);
    await arriveOnTheList(page);
    await settings.open('Pro');
    await settings.reminder().fill('10');

    await settings.save().click();

    await expectToast(page, 'The license settings were saved');
    await expect(settings.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(LIST);
    await expectBackLeavesFor(page, ENTERPRISE);
    await new LicenseDetailDriver(page).expectLoaded('Enterprise');
  });
});

test.describe('the dialog that edits the settings of a family, opened by its address', () => {
  test('is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const settings = new LicenseFamilySettingsDriver(page);
    await page.goto(`${LIST}?familySettings=pro`);
    await expect(settings.dialog()).toBeVisible();

    await close(page, settings, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new LicensesListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const settings = new LicenseFamilySettingsDriver(page);
    await page.goto(`${LIST}?familySettings=pro`);
    await expect(settings.dialog()).toBeVisible();
    await settings.reminder().fill('10');

    await settings.save().click();

    await expectToast(page, 'The license settings were saved');
    await expect(page).toHaveURL(LIST);
    await expect(settings.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });

  test('keeps the other parameters of the address when it is left, for a page that is then the only entry of the console', async ({
    page,
  }) => {
    const settings = new LicenseFamilySettingsDriver(page);
    await page.goto(`${LIST}?familySettings=pro&ref=mail`);
    await expect(settings.dialog()).toBeVisible();

    await close(page, settings, 'Cancel');

    await expect(page).toHaveURL(`${LIST}?ref=mail`);
    await new LicensesListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that names a family that does not exist is replaced by the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const settings = new LicenseFamilySettingsDriver(page);

    await page.goto(`${LIST}?familySettings=nothing-here`);

    await new LicensesListDriver(page).expectLoaded();
    await expect(page).toHaveURL(LIST);
    await expect(settings.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});

test.describe('the focus once the dialog opened from a row is closed', () => {
  const leavings: ReadonlyArray<{
    by: string;
    leave: (
      page: Page,
      settings: LicenseFamilySettingsDriver,
    ) => Promise<unknown>;
  }> = [
    { by: 'Cancel', leave: (_, settings) => settings.cancel().click() },
    { by: 'Escape', leave: (page) => page.keyboard.press('Escape') },
    {
      by: 'a save',
      leave: async (_, settings) => {
        await settings.reminder().fill('10');
        await settings.save().click();
      },
    },
    { by: 'the back button', leave: (page) => page.goBack() },
  ];

  for (const { by, leave } of leavings) {
    test(`is on the link of the row after ${by}`, async ({ page }) => {
      const settings = new LicenseFamilySettingsDriver(page);
      await new LicensesListDriver(page).goto();
      await settings.open('Pro');

      await leave(page, settings);

      await expect(settings.dialog()).toHaveCount(0);
      await expect(page).toHaveURL(LIST);
      await expect(settings.link('Pro')).toBeFocused();
    });
  }
});

test.describe('the focus once the dialog opened by its address is closed', () => {
  test('is on the title of the page, since no control opened it', async ({
    page,
  }) => {
    const settings = new LicenseFamilySettingsDriver(page);
    await page.goto(`${LIST}?familySettings=pro`);
    await expect(settings.dialog()).toBeVisible();

    await close(page, settings, 'Cancel');

    await expect(
      page.getByRole('heading', { level: 1, name: 'Licenses' }),
    ).toBeFocused();
  });
});

test.describe('a change that is on its way', () => {
  test('leaves the person on the page they went back to when the answer comes after the back button, which still tells them: a toast', async ({
    page,
  }) => {
    const settings = new LicenseFamilySettingsDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      methods: ['PATCH'],
      ms: 1500,
      pathname: WRITES,
    });
    await arriveOnTheList(page);
    await settings.open('Pro');
    await settings.reminder().fill('10');
    await settings.save().click();

    // Two pages back: the page of the version, before the answer.
    await page.evaluate(() => window.history.go(-2));

    await expect(settings.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(ENTERPRISE);
    await new LicenseDetailDriver(page).expectLoaded('Enterprise');
    // The link that opened the dialog is not on this page: the focus does not fall to the page.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Enterprise' }),
    ).toBeFocused();
    await expectToast(page, 'The license settings were saved');
    await expect(page).toHaveURL(ENTERPRISE);
    await expect(settings.dialog()).toHaveCount(0);
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
