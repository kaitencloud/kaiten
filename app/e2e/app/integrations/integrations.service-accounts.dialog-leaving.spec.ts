import type { Page } from '@playwright/test';
import { expect, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  delayRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { IntegrationsNavDriver } from '../_support/drivers/integrations-nav.driver';
import { ServiceAccountsDriver } from '../_support/drivers/service-accounts.driver';
import { TokenCreateDriver } from '../_support/drivers/token-create.driver';
import { installServiceAccountAppMocks } from '../_support/mocks/install-service-account-app-mocks';
import { createServiceAccountsModel } from './integrations.scenarios';

// How a person leaves the dialog that creates a service account. It has an address of its own,
// over the list of accounts, and is left by going back to where it was opened from, so that the
// back button never opens a dialog that is done with. It closes when its form is submitted, before
// the write answers: the list is then shown, and shows the account once the answer comes. A dialog
// opened by its address alone has nothing below it: it takes the place of its own entry with the
// list. A dialog that is left twice before the browser has gone back is left once.

const WRITES = /^\/api\/service-accounts(\/.*)?$/;

const LIST = '/integrations/service-accounts';
const TOKEN_PAGE = `${LIST}/sdk-runtime/tokens/new`;

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

/** The list, reached by the navigation from the page that makes a token: that page is below it. */
async function arriveOnTheList(page: Page) {
  const nav = new IntegrationsNavDriver(page);

  await arriveFromAnotherPage(page, TOKEN_PAGE, async () => {
    await nav.entry('Service Accounts').click();
    await new ServiceAccountsDriver(page).expectLoaded();
  });
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key, and waits for it to be gone. */
async function close(page: Page, accounts: ServiceAccountsDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await accounts.closeButton().click();
  } else {
    await accounts.cancelButton().click();
  }
  await accounts.expectDialogClosed();
}

test.describe('the dialog that creates a service account, opened from the list', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const accounts = new ServiceAccountsDriver(page);
      await installServiceAccountAppMocks(page, createServiceAccountsModel());
      await arriveOnTheList(page);
      await accounts.openCreateDialog();
      await accounts.expectDialogOpen();
      await expect(page).toHaveURL(`${LIST}/new`);

      await close(page, accounts, way);

      await expect(page).toHaveURL(LIST);
      await accounts.expectLoaded();
      await expectBackLeavesFor(page, TOKEN_PAGE);
    });
  }

  test('is left when its form is submitted, for the list, which shows the account once the write answers, and the back button leaves the list for the page before it', async ({
    page,
  }) => {
    const accounts = new ServiceAccountsDriver(page);
    const writes = recordWrites(page, WRITES);
    await installServiceAccountAppMocks(page, createServiceAccountsModel());
    await arriveOnTheList(page);
    await accounts.openCreateDialog();
    await accounts.nameField().fill('CI robot');

    await accounts.createButton().click();

    await accounts.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await accounts.expectAccountVisible('CI robot');
    expect(writes).toEqual([
      {
        body: { name: 'CI robot' },
        method: 'POST',
        pathname: '/api/service-accounts',
      },
    ]);
    await expectBackLeavesFor(page, TOKEN_PAGE);
  });
});

test.describe('the dialog that creates a service account, opened by its address', () => {
  test('is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const accounts = new ServiceAccountsDriver(page);
    await installServiceAccountAppMocks(page, createServiceAccountsModel());
    await page.goto(`${LIST}/new`);
    await accounts.expectDialogOpen();

    await close(page, accounts, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await accounts.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('is left when its form is submitted, for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const accounts = new ServiceAccountsDriver(page);
    const writes = recordWrites(page, WRITES);
    await installServiceAccountAppMocks(page, createServiceAccountsModel());
    await page.goto(`${LIST}/new`);
    await accounts.nameField().fill('CI robot');

    await accounts.createButton().click();

    await accounts.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await accounts.expectAccountVisible('CI robot');
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});

// Addresses that the router matches as the route's own, and that the route does not write.
const ODD_ADDRESSES = [
  { how: 'in other capitals', path: '/Integrations/Service-Accounts/New' },
  { how: 'with two slashes at the end', path: `${LIST}/new//` },
] as const;

for (const { how, path } of ODD_ADDRESSES) {
  test.describe(`the dialog that creates a service account, opened by an address typed ${how}, which the router matches as well`, () => {
    test('is left with Cancel for the list, then by its form, which is sent once', async ({
      page,
    }) => {
      const accounts = new ServiceAccountsDriver(page);
      const writes = recordWrites(page, WRITES);
      await installServiceAccountAppMocks(page, createServiceAccountsModel());
      await page.goto(path);
      await accounts.expectDialogOpen();
      await close(page, accounts, 'Cancel');
      await expect(page).toHaveURL(LIST);

      await page.goto(path);
      await accounts.nameField().fill('CI robot');
      await accounts.createButton().click();

      await accounts.expectDialogClosed();
      await expect(page).toHaveURL(LIST);
      await accounts.expectAccountVisible('CI robot');
      expect(writes).toHaveLength(1);
    });
  });
}

test.describe('the dialog that creates a service account, left twice before the browser has gone back', () => {
  test('is left once by a Cancel pressed twice in one task: the page before the list is still one step back', async ({
    page,
  }) => {
    const accounts = new ServiceAccountsDriver(page);
    await installServiceAccountAppMocks(page, createServiceAccountsModel());
    await arriveOnTheList(page);
    await accounts.openCreateDialog();
    await accounts.expectDialogOpen();

    await pressTwiceInOneFrame(accounts.cancelButton());

    await accounts.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await accounts.expectLoaded();
    await expectBackLeavesFor(page, TOKEN_PAGE);
  });
});

test.describe('a creation of a service account that is on its way', () => {
  test('has left the dialog before the answer, and the back button pressed meanwhile leaves the list: the answer comes and the person stays where the back button led', async ({
    page,
  }) => {
    const accounts = new ServiceAccountsDriver(page);
    const tokens = new TokenCreateDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the dialog to close and the back button to be pressed before the answer.
    await delayRequests(page, {
      ms: 1500,
      pathname: /^\/api\/service-accounts$/,
    });
    await installServiceAccountAppMocks(page, createServiceAccountsModel());
    await arriveOnTheList(page);
    await accounts.openCreateDialog();
    await accounts.nameField().fill('CI robot');
    const answered = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/service-accounts') &&
        response.request().method() === 'POST',
    );

    await accounts.createButton().click();

    // The dialog closes with the form, not with the answer.
    await accounts.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await expect(accounts.account('CI robot')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(TOKEN_PAGE);
    await tokens.expectLoaded();

    // The answer comes while the person is elsewhere: it takes them nowhere.
    await answered;
    await expect(page).toHaveURL(TOKEN_PAGE);
    await tokens.expectLoaded();
    await accounts.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the list shown while the write is on its way, and shows the account when the answer comes', async ({
    page,
  }) => {
    const accounts = new ServiceAccountsDriver(page);
    await delayRequests(page, {
      ms: 1000,
      pathname: /^\/api\/service-accounts$/,
    });
    await installServiceAccountAppMocks(page, createServiceAccountsModel());
    await arriveOnTheList(page);
    await accounts.openCreateDialog();
    await accounts.nameField().fill('CI robot');

    await accounts.createButton().click();

    await accounts.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await expect(accounts.account('CI robot')).toHaveCount(0);
    await accounts.expectAccountVisible('CI robot');
    await expect(page).toHaveURL(LIST);
    await expectBackLeavesFor(page, TOKEN_PAGE);
  });
});
