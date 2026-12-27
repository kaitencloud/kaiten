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
import { AccessDriver } from '../_support/drivers/access.driver';
import { CustomerDetailDriver } from '../_support/drivers/customer-detail.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { installAccessAppMocks } from '../_support/mocks/install-access-app-mocks';
import { installCustomerAppMocks } from '../_support/mocks/install-customer-app-mocks';
import { createCustomersListModel } from '../customers/customers.scenarios';
import { createAccessModel } from './access.scenarios';

// How a person leaves the editors of the page of access: the sheet of a user, the dialog of a role
// and the dialog that creates a role. A search parameter of the page opens each, over whichever
// tab the person is on, and it is left by going back to where it was opened from, so that the back
// button never opens an editor that is done with. An editor opened by its address alone has
// nothing below it: it takes the place of its own entry with the same tab, without the editor and
// with the other parameters of the address. What was typed is asked about before it is discarded.
// A write that is on its way when the back button is pressed leaves the person where they went,
// and an editor that is left twice before the browser has gone back is left once. A change of tab
// is not a close: it is an entry of its own, written without the parameter of the editor or of the
// notice that stands for one.

const WRITES = /^\/api\/roles(\/.*)?$/;

const SETTINGS = '/settings';
const CUSTOMERS = '/customers';
const ACME = '/customers/acme-corp';
const USERS = '/settings/access?tab=users';
const ROLES = '/settings/access?tab=roles';

/** The users, reached by the link of the page of settings: that page is below it. */
async function arriveOnTheUsers(page: Page) {
  const access = new AccessDriver(page);

  await arriveFromAnotherPage(page, SETTINGS, () => access.openFromSettings());
  await expect(page).toHaveURL(USERS);
  await access.expectLoaded();
}

/** The roles, reached by their tab from the users: the tab changes the entry it is on, so the page of settings is below. */
async function arriveOnTheRoles(page: Page) {
  const access = new AccessDriver(page);

  await arriveOnTheUsers(page);
  await access.openRolesTab();
  await expect(page).toHaveURL(ROLES);
}

type Way = 'Cancel' | 'Close' | 'Escape' | 'Outside';

/** Leaves the open editor by the way given, and waits for it to be gone. */
async function leaveBy(page: Page, access: AccessDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Outside') {
    await access.pressOutside();
  } else if (way === 'Close') {
    await access.closeButton().click();
  } else {
    await access.cancelButton().click();
  }
  await access.expectEditorClosed();
}

const USER_WAYS: readonly Way[] = ['Close', 'Escape', 'Outside'];
const ROLE_WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

test.describe('the sheet of a user, opened from the users', () => {
  for (const way of USER_WAYS) {
    test(`is left with ${way} for the users, and the back button leaves the users for the page before them`, async ({
      page,
    }) => {
      const access = new AccessDriver(page);
      await installAccessAppMocks(page, createAccessModel());
      await arriveOnTheUsers(page);
      await access.manageUser('Grace Hopper');
      await access.expectEditorOpen('Grace Hopper');
      await expect(page).toHaveURL(`${USERS}&manageUser=user-grace`);

      await leaveBy(page, access, way);

      await expect(page).toHaveURL(USERS);
      await access.expectLoaded();
      await expect(access.manageUserButton('Grace Hopper')).toBeFocused();
      await expectBackLeavesFor(page, SETTINGS);
    });
  }

  test('asks before what was typed is discarded, stays on the sheet when the person says so, and leaves for the users once they confirm', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheUsers(page);
    await access.manageUser('Grace Hopper');
    await access.expectEditorOpen('Grace Hopper');
    await access.nameField().fill('Grace B. Hopper');

    await access.closeButton().click();

    await expect(access.discardQuestion()).toBeVisible();
    await expect(page).toHaveURL(`${USERS}&manageUser=user-grace`);
    await access
      .discardQuestion()
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(access.discardQuestion()).toHaveCount(0);
    await expect(access.nameField()).toHaveValue('Grace B. Hopper');
    await expect(page).toHaveURL(`${USERS}&manageUser=user-grace`);

    await access.closeButton().click();
    await access
      .discardQuestion()
      .getByRole('button', { name: 'Discard changes' })
      .click();

    await access.expectEditorClosed();
    await expect(page).toHaveURL(USERS);
    await expect(access.manageUserButton('Grace Hopper')).toBeFocused();
    await expectBackLeavesFor(page, SETTINGS);
  });

  test('is left once by a Close pressed twice in one task: the page before the users is still one step back', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheUsers(page);
    await access.manageUser('Grace Hopper');
    await access.expectEditorOpen('Grace Hopper');

    await pressTwiceInOneFrame(access.closeButton());

    await access.expectEditorClosed();
    await expect(page).toHaveURL(USERS);
    await expectBackLeavesFor(page, SETTINGS);
  });

  test('is left with Close for the users whose id reads as a number, and the back button leaves the users', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheUsers(page);
    await access.manageUser('Numeric Nick');
    await access.expectEditorOpen('Numeric Nick');
    // The router writes a text that reads as a number between quotes.
    await expect(page).toHaveURL(`${USERS}&manageUser=%222024%22`);

    await leaveBy(page, access, 'Close');

    await expect(page).toHaveURL(USERS);
    await expectBackLeavesFor(page, SETTINGS);
  });
});

test.describe('the sheet of a user, opened by its address', () => {
  test('is left with Close for the same tab, which is then the only entry of the console, with the other parameters of the address', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await page.goto(`${USERS}&manageUser=user-grace&q=grace`);
    await access.expectEditorOpen('Grace Hopper');

    await leaveBy(page, access, 'Close');

    await expect(page).toHaveURL(`${USERS}&q=grace`);
    await access.expectLoaded();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Users & roles' }),
    ).toBeFocused();
    await expectOnlyEntry(page);
  });

  test('is left with Close for the tab whose id reads as a number, which is then the only entry of the console', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    // The address as the router writes it, with the quotes of a text that reads as a number.
    await page.goto(`${USERS}&manageUser=%222024%22`);
    await access.expectEditorOpen('Numeric Nick');

    await leaveBy(page, access, 'Close');

    await expect(page).toHaveURL(USERS);
    await access.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('is opened by an id typed without quotes, which the address then writes between them, and is left with Close for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await page.goto(`${USERS}&manageUser=2024`);
    await access.expectEditorOpen('Numeric Nick');
    await expect(page).toHaveURL(`${USERS}&manageUser=%222024%22`);

    await leaveBy(page, access, 'Close');

    await expect(page).toHaveURL(USERS);
    await access.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that names a user who does not exist shows a notice, whose Close takes the place of its entry with the tab', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await page.goto(`${USERS}&manageUser=nobody`);
    await expect(access.missingNotice()).toBeVisible();

    await access.missingNotice().getByRole('button', { name: 'Close' }).click();

    await expect(access.missingNotice()).toHaveCount(0);
    await expect(page).toHaveURL(USERS);
    await expectOnlyEntry(page);
  });

  test('that names a user who does not exist shows a notice that a change of tab drops, and the back button returns to it', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await page.goto(`${USERS}&manageUser=nobody`);
    await expect(access.missingNotice()).toBeVisible();

    await access.openRolesTab();

    // The tab is an entry of its own, written without the parameter: nothing is closed or left.
    await expect(page).toHaveURL(ROLES);
    await expect(access.missingNotice()).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(`${USERS}&manageUser=nobody`);
    await expect(access.missingNotice()).toBeVisible();
  });
});

test.describe('the dialog of a role, opened from the roles', () => {
  for (const way of ROLE_WAYS) {
    test(`is left with ${way} for the roles, and the back button leaves the roles for the page before them`, async ({
      page,
    }) => {
      const access = new AccessDriver(page);
      await installAccessAppMocks(page, createAccessModel());
      await arriveOnTheRoles(page);
      await access.manageRole('Support');
      await access.expectEditorOpen('Role details');
      await expect(page).toHaveURL(`${ROLES}&manageRole=support`);

      await leaveBy(page, access, way);

      await expect(page).toHaveURL(ROLES);
      await access.expectLoaded();
      await expectBackLeavesFor(page, SETTINGS);
    });
  }

  test('is left by a save for the roles, which show what was saved, and the back button leaves the roles for the page before them', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    const writes = recordWrites(page, WRITES);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheRoles(page);
    await access.manageRole('Support');
    await access.nameField().fill('Customer support');

    await access.saveButton().click();

    await expectToast(page, 'Role saved');
    await access.expectEditorClosed();
    await expect(page).toHaveURL(ROLES);
    await access.expectRoleVisible('Customer support');
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, SETTINGS);
  });

  test('is left by the deletion of the role for the roles, which do not list it, and the back button leaves the roles for the page before them', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    const writes = recordWrites(page, WRITES);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheRoles(page);
    // A role that no user holds: the others cannot be deleted.
    await access.manageRole('Year role');
    await expect(page).toHaveURL(`${ROLES}&manageRole=%222024%22`);

    await access.deleteButton().click();
    await access
      .deleteQuestion()
      .getByRole('button', { name: 'Delete role' })
      .click();

    await expectToast(page, 'Role deleted');
    await access.expectEditorClosed();
    await expect(page).toHaveURL(ROLES);
    await access.expectRoleGone('Year role');
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, SETTINGS);
  });

  test('asks before what was typed is discarded, stays on the dialog when the person says so, and leaves for the roles once they confirm', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheRoles(page);
    await access.manageRole('Support');
    await access.nameField().fill('Customer support');

    await access.cancelButton().click();

    await expect(access.discardQuestion()).toBeVisible();
    await expect(page).toHaveURL(`${ROLES}&manageRole=support`);
    await access
      .discardQuestion()
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(access.discardQuestion()).toHaveCount(0);
    await expect(access.nameField()).toHaveValue('Customer support');

    await access.cancelButton().click();
    await access
      .discardQuestion()
      .getByRole('button', { name: 'Discard changes' })
      .click();

    await access.expectEditorClosed();
    await expect(page).toHaveURL(ROLES);
    await expectBackLeavesFor(page, SETTINGS);
  });

  test('is left once by a Cancel pressed twice in one task: the page before the roles is still one step back', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheRoles(page);
    await access.manageRole('Support');
    await access.expectEditorOpen('Role details');

    await pressTwiceInOneFrame(access.cancelButton());

    await access.expectEditorClosed();
    await expect(page).toHaveURL(ROLES);
    await expectBackLeavesFor(page, SETTINGS);
  });

  test('is left with Cancel for the roles whose slug reads as a number, and the back button leaves the roles', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheRoles(page);
    await access.manageRole('Year role');
    await access.expectEditorOpen('Role details');

    await leaveBy(page, access, 'Cancel');

    await expect(page).toHaveURL(ROLES);
    await expectBackLeavesFor(page, SETTINGS);
  });
});

test.describe('the dialog that creates a role, opened from the roles', () => {
  for (const way of ROLE_WAYS) {
    test(`is left with ${way} for the roles, and the back button leaves the roles for the page before them`, async ({
      page,
    }) => {
      const access = new AccessDriver(page);
      await installAccessAppMocks(page, createAccessModel());
      await arriveOnTheRoles(page);
      await access.createRole();
      await access.expectEditorOpen('Create role');
      await expect(page).toHaveURL(`${ROLES}&createRole=true`);

      await leaveBy(page, access, way);

      await expect(page).toHaveURL(ROLES);
      await access.expectLoaded();
      await expectBackLeavesFor(page, SETTINGS);
    });
  }

  test('is left by a save for the roles, not for the role it created, which they list, and the back button leaves the roles for the page before them', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    const writes = recordWrites(page, WRITES);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheRoles(page);
    await access.createRole();
    await access.nameField().fill('Auditor');
    await access.slugField().fill('auditor');

    await access.saveButton().click();

    await expectToast(page, 'Role saved');
    await access.expectEditorClosed();
    await expect(page).toHaveURL(ROLES);
    await access.expectRoleVisible('Auditor');
    expect(writes).toHaveLength(1);
    // The creation is not in the history: the roles are there once.
    await expectBackLeavesFor(page, SETTINGS);
  });

  test('asks before what was typed is discarded, and leaves for the roles once the person confirms', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await arriveOnTheRoles(page);
    await access.createRole();
    await access.nameField().fill('Auditor');

    await access.cancelButton().click();

    await expect(access.discardQuestion()).toBeVisible();
    await expect(page).toHaveURL(`${ROLES}&createRole=true`);
    await access
      .discardQuestion()
      .getByRole('button', { name: 'Discard changes' })
      .click();

    await access.expectEditorClosed();
    await expect(page).toHaveURL(ROLES);
    await expectBackLeavesFor(page, SETTINGS);
  });
});

test.describe('the dialogs of the roles, opened by their address', () => {
  test('of a role is left with Cancel for the same tab, which is then the only entry of the console, with the other parameters of the address', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await page.goto(`${ROLES}&manageRole=support&q=sup`);
    await access.expectEditorOpen('Role details');

    await leaveBy(page, access, 'Cancel');

    await expect(page).toHaveURL(`${ROLES}&q=sup`);
    await access.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('of a role whose slug reads as a number is left with Cancel for the roles, which are then the only entry of the console', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    // The address as the router writes it, with the quotes of a text that reads as a number.
    await page.goto(`${ROLES}&manageRole=%222024%22`);
    await access.expectEditorOpen('Role details');

    await leaveBy(page, access, 'Cancel');

    await expect(page).toHaveURL(ROLES);
    await access.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that creates a role is left with Cancel for the roles, which are then the only entry of the console', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await page.goto(`${ROLES}&createRole=true`);
    await access.expectEditorOpen('Create role');

    await leaveBy(page, access, 'Cancel');

    await expect(page).toHaveURL(ROLES);
    await access.expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that creates a role is left by a save for the roles, which are then the only entry of the console', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    const writes = recordWrites(page, WRITES);
    await installAccessAppMocks(page, createAccessModel());
    await page.goto(`${ROLES}&createRole=true`);
    await access.nameField().fill('Auditor');
    await access.slugField().fill('auditor');

    await access.saveButton().click();

    await expectToast(page, 'Role saved');
    await expect(page).toHaveURL(ROLES);
    await access.expectRoleVisible('Auditor');
    await access.expectEditorClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });

  test('of a role that does not exist shows a notice, whose Close takes the place of its entry with the roles', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    await installAccessAppMocks(page, createAccessModel());
    await page.goto(`${ROLES}&manageRole=ghost`);
    await expect(access.missingNotice()).toBeVisible();

    await access.missingNotice().getByRole('button', { name: 'Close' }).click();

    await expect(access.missingNotice()).toHaveCount(0);
    await expect(page).toHaveURL(ROLES);
    await expectOnlyEntry(page);
  });
});

test.describe('a role written from its dialog, with the answer on its way', () => {
  test('leaves the person on the roles when the back button is pressed before the answer of a creation, which still tells them: a toast, and the role in the roles', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, { ms: 1500, pathname: /^\/api\/roles$/ });
    await installAccessAppMocks(page, createAccessModel());
    // The page of settings is below the roles: the back button could lead further than the roles.
    await arriveOnTheRoles(page);
    await access.createRole();
    await access.nameField().fill('Auditor');
    await access.slugField().fill('auditor');
    await access.saveButton().click();

    await page.goBack();

    await access.expectEditorClosed();
    await expect(page).toHaveURL(ROLES);
    await access.expectLoaded();
    // The answer comes: the roles list the role created, and the person is still on them.
    await expectToast(page, 'Role saved');
    await access.expectRoleVisible('Auditor');
    await expect(page).toHaveURL(ROLES);
    await access.expectEditorClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the page they went back to when the answer of a creation comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const access = new AccessDriver(page);
    const customer = new CustomerDetailDriver(page);
    const customers = new CustomersListDriver(page);
    const writes = recordWrites(page, WRITES);
    await installAccessAppMocks(page, createAccessModel());
    await installCustomerAppMocks(page, createCustomersListModel());
    // The list of customers, the page of a customer, the page of settings by the navigation, then
    // the roles: three pages below the editor, and the list of customers below the first of them,
    // which a close that was let through would go back to.
    await arriveFromAnotherPage(page, CUSTOMERS, () =>
      customers.openCustomer('Acme Corp'),
    );
    await customer.expectLoaded('Acme Corp');
    await access.openSettingsFromTheNavigation();
    await access.openFromSettings();
    await access.openRolesTab();
    await access.createRole();
    await access.expectEditorOpen('Create role');
    // The document is reloaded, so that it has read nothing of the customer: going back to their
    // page waits for the API.
    const creation = await holdRequests(page, { pathname: /^\/api\/roles$/ });
    const customerPage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/customers\/acme-corp$/,
    });
    await page.reload();
    await access.expectEditorOpen('Create role');
    await access.nameField().fill('Auditor');
    await access.slugField().fill('auditor');
    await access.saveButton().click();
    await expect.poll(creation.reached).toBe(1);

    await page.evaluate(() => window.history.go(-3));
    await expect.poll(customerPage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the roles.
    await creation.release();
    await expectToast(page, 'Role saved');
    await expect(page).toHaveURL(ACME);
    await customerPage.release();
    await customer.expectLoaded('Acme Corp');
    await expect(page).toHaveURL(ACME);
    await access.expectEditorClosed();
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, CUSTOMERS);
  });
});
