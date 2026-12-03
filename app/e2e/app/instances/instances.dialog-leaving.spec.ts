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
import { CustomerDetailDriver } from '../_support/drivers/customer-detail.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { InstanceFormDriver } from '../_support/drivers/instance-form.driver';
import { InstancesListDriver } from '../_support/drivers/instances-list.driver';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import {
  createCustomerScopedInstanceModel,
  createInstancesListModel,
} from './instances.scenarios';

// How a person leaves the dialogs that create and change an instance. A dialog that has its own
// address is left by going back to where it was opened from, so that the back button never opens
// a dialog that is done with and the page it leads to is in the history once. A dialog opened by
// its address alone has nothing below it: it takes the place of its own entry with the page drawn
// beneath it. A creation takes the place of its entry with the page of the instance created. A
// write that is on its way when the back button is pressed leaves the person where they went, and
// a dialog that is left twice before the browser has gone back is left once.
//
// There are three dialogs, over one form that asks before it discards what was typed: the one
// that creates an instance over the list of instances, the one that creates an instance over the
// page of a customer, whose customer is fixed, and the one that changes an instance, the
// `mode=configure` search parameter of its page, over whichever tab of it the person is on.

const WRITES = /^\/api\/instances(\/.*)?$/;

const LIST = '/customers/instances';
const CUSTOMERS = '/customers';
const ACME = '/customers/acme-corp';
const PRODUCTION = '/customers/instances/acme-production';
const ENTITLEMENTS = `${PRODUCTION}/entitlements`;

type Way = 'Cancel' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Escape'];

/** The list of instances, reached by the breadcrumb from the page of an instance: that page is below it. */
async function arriveOnTheList(page: Page) {
  const detail = new InstanceDetailDriver(page);

  await arriveFromAnotherPage(page, PRODUCTION, () => detail.backToList());
  await new InstancesListDriver(page).expectLoaded();
}

/** The page of a customer, reached by its row in the list of customers: that list is below it. */
async function arriveOnTheCustomer(page: Page) {
  const list = new CustomersListDriver(page);

  await arriveFromAnotherPage(page, CUSTOMERS, () =>
    list.openCustomer('Acme Corp'),
  );
  await new CustomerDetailDriver(page).expectLoaded('Acme Corp');
}

/** The page of an instance, reached by its row in the list: the list is below it. */
async function arriveOnTheInstance(page: Page) {
  const list = new InstancesListDriver(page);

  await arriveFromAnotherPage(page, LIST, () =>
    list.openInstance('Acme Production'),
  );
  await new InstanceDetailDriver(page).expectLoaded('Acme Production');
}

/** The Entitlements & Usage tab of the instance, reached from its Overview: the Overview is below it. */
async function arriveOnTheTab(page: Page) {
  const detail = new InstanceDetailDriver(page);

  await arriveOnTheInstance(page);
  await detail.openTab('Entitlements & Usage');
  await expect(page).toHaveURL(ENTITLEMENTS);
}

/** Closes the open dialog, by its Cancel button or the Escape key, and waits for it to be gone. */
async function close(page: Page, form: InstanceFormDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else {
    await form.cancelButton().click();
  }
  await form.expectDialogClosed();
}

/** Fills the creation form of an instance whose customer is chosen, and sends it. */
async function createAcmeEurope(form: InstanceFormDriver) {
  await form.fillDetails({
    description: 'Regional production environment for Europe',
    name: 'Acme Europe',
  });
  await form.chooseCustomer('Acme Corp');
  await form.clickNext();
  await form.chooseLicense('Enterprise v2026.1');
  await form.clickNext();
  await form.clickCreate();
}

/** Fills the creation form of an instance of a customer that is fixed, and sends it. */
async function createAcmeSandbox(form: InstanceFormDriver) {
  await form.fillDetails({
    description: 'Sandbox environment for regional onboarding',
    name: 'Acme Sandbox',
  });
  await form.clickNext();
  await form.chooseLicense('Growth v2026.2');
  await form.clickNext();
  await form.clickCreate();
}

/** Renames the instance of the edit dialog and sends it: its three steps, of which only the first is changed. */
async function renameProduction(form: InstanceFormDriver) {
  await form.fillDetails({ name: 'Acme Production EU' });
  await form.clickNext();
  await form.clickNext();
  await form.updateButton().click();
}

test.describe('the dialog that creates an instance, opened from the list', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const detail = new InstanceDetailDriver(page);
      const form = new InstanceFormDriver(page);
      const list = new InstancesListDriver(page);
      await installInstanceAppMocks(page, createInstancesListModel());
      await arriveOnTheList(page);
      await list.openCreateDialog();
      await form.expectDialogOpen('New Instance');
      await expect(page).toHaveURL(`${LIST}/new`);

      await close(page, form, way);

      await expect(page).toHaveURL(LIST);
      await list.expectLoaded();
      await expectBackLeavesFor(page, PRODUCTION);
      await detail.expectLoaded('Acme Production');
    });
  }

  test('is drawn over the list, which stays in view behind it', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    const list = new InstancesListDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await arriveOnTheList(page);

    await list.openCreateDialog();

    await form.expectDialogOpen('New Instance');
    await list.expectInstanceVisible('Acme Production');
  });

  test('is left by a save for the page of the instance created, and the back button shows the list, with no dialog', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    const list = new InstancesListDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();

    await createAcmeEurope(form);

    await expectToast(page, 'Instance created successfully');
    await expect(page).toHaveURL(`${LIST}/acme-europe`);
    await detail.expectLoaded('Acme Europe');
    await expectBackLeavesFor(page, LIST);
    await list.expectLoaded();
    await list.expectInstanceVisible('Acme Europe');
    // The list is in the history once: the next step back is the page it was reached from.
    await expectBackLeavesFor(page, PRODUCTION);
    await detail.expectLoaded('Acme Production');
  });

  test('asks before it is left with changes that were typed, and is left for the list once they are discarded', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    const list = new InstancesListDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();
    await form.fillDetails({ name: 'Acme Europe' });

    await form.cancelButton().click();

    await expect(form.discardQuestion()).toBeVisible();
    await expect(page).toHaveURL(`${LIST}/new`);
    // Keeping the changes keeps the dialog, and the next attempt to leave it asks the question too.
    await form.declineDiscard().click();
    await expect(form.discardQuestion()).toHaveCount(0);
    await expect(form.nameField()).toHaveValue('Acme Europe');
    await expect(page).toHaveURL(`${LIST}/new`);
    await form.cancelButton().click();
    await form.confirmDiscard().click();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    await expectBackLeavesFor(page, PRODUCTION);
    await detail.expectLoaded('Acme Production');
  });
});

test.describe('the dialog that creates an instance for a customer, opened from its page', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the page of the customer, and the back button leaves it for the list of customers`, async ({
      page,
    }) => {
      const customer = new CustomerDetailDriver(page);
      const form = new InstanceFormDriver(page);
      await installInstanceAppMocks(page, createInstancesListModel());
      await arriveOnTheCustomer(page);
      await customer.openCreateInstanceDialog();
      await form.expectDialogOpen('New Instance');
      await expect(page).toHaveURL(`${ACME}/instances/new`);

      await close(page, form, way);

      await expect(page).toHaveURL(ACME);
      await customer.expectLoaded('Acme Corp');
      await expectBackLeavesFor(page, CUSTOMERS);
      await new CustomersListDriver(page).expectLoaded();
    });
  }

  test('is left by a save for the page of the instance created, and the back button shows the page of the customer, with no dialog', async ({
    page,
  }) => {
    const customer = new CustomerDetailDriver(page);
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createCustomerScopedInstanceModel());
    await arriveOnTheCustomer(page);
    await customer.openCreateInstanceDialog();
    await expect(form.customerField()).toBeDisabled();

    await createAcmeSandbox(form);

    await expectToast(page, 'Instance created successfully');
    await expect(page).toHaveURL(`${LIST}/acme-sandbox`);
    await detail.expectLoaded('Acme Sandbox');
    await expectBackLeavesFor(page, ACME);
    await customer.expectLoaded('Acme Corp');
    // The page of the customer is in the history once: the next step back is the list it was reached from.
    await expectBackLeavesFor(page, CUSTOMERS);
    await new CustomersListDriver(page).expectLoaded();
  });
});

test.describe('the dialog that changes an instance, opened from a tab of its page', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab it was opened from, not for the root of the page, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const detail = new InstanceDetailDriver(page);
      const form = new InstanceFormDriver(page);
      const list = new InstancesListDriver(page);
      await installInstanceAppMocks(page, createInstancesListModel());
      await arriveOnTheTab(page);
      await detail.startEdit();
      await form.expectDialogOpen('Edit Instance');
      await expect(page).toHaveURL(`${PRODUCTION}?mode=configure`);

      await close(page, form, way);

      await expect(page).toHaveURL(ENTITLEMENTS);
      await detail.expectLoaded('Acme Production');
      await expectBackLeavesFor(page, PRODUCTION);
      await detail.expectLoaded('Acme Production');
      await expectBackLeavesFor(page, LIST);
      await list.expectLoaded();
    });
  }

  test('is left by a save for the tab, which shows what was saved, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await arriveOnTheTab(page);
    await detail.startEdit();
    await form.expectDialogOpen('Edit Instance');

    await renameProduction(form);

    await expectToast(page, 'Instance updated successfully');
    await form.expectDialogClosed();
    await expect(page).toHaveURL(ENTITLEMENTS);
    await detail.expectLoaded('Acme Production EU');
    await expectBackLeavesFor(page, PRODUCTION);
    await detail.expectLoaded('Acme Production EU');
  });

  test('asks before it is left with changes that were typed, and is left for the tab once they are discarded', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await arriveOnTheTab(page);
    await detail.startEdit();
    await form.fillDetails({ name: 'Acme Production EU' });

    await form.cancelButton().click();

    await expect(form.discardQuestion()).toBeVisible();
    await expect(page).toHaveURL(`${PRODUCTION}?mode=configure`);
    await form.confirmDiscard().click();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(ENTITLEMENTS);
    await expectBackLeavesFor(page, PRODUCTION);
  });
});

test.describe('a dialog opened by its address', () => {
  test('that creates an instance is drawn over the list, which stays in view behind it', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());

    await page.goto(`${LIST}/new`);

    await form.expectDialogOpen('New Instance');
    await new InstancesListDriver(page).expectInstanceVisible(
      'Acme Production',
    );
  });

  test('that creates an instance is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await page.goto(`${LIST}/new`);
    await form.expectDialogOpen('New Instance');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new InstancesListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that creates an instance is left by a save for the page of the instance created, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await page.goto(`${LIST}/new`);

    await createAcmeEurope(form);

    await expectToast(page, 'Instance created successfully');
    await expect(page).toHaveURL(`${LIST}/acme-europe`);
    await new InstanceDetailDriver(page).expectLoaded('Acme Europe');
    await form.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that creates an instance for a customer is left with Cancel for the page of the customer, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await page.goto(`${ACME}/instances/new`);
    await form.expectDialogOpen('New Instance');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(ACME);
    await new CustomerDetailDriver(page).expectLoaded('Acme Corp');
    await expectOnlyEntry(page);
  });

  test('that creates an instance for a customer is left by a save for the page of the instance created, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createCustomerScopedInstanceModel());
    await page.goto(`${ACME}/instances/new`);

    await createAcmeSandbox(form);

    await expectToast(page, 'Instance created successfully');
    await expect(page).toHaveURL(`${LIST}/acme-sandbox`);
    await new InstanceDetailDriver(page).expectLoaded('Acme Sandbox');
    await form.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that creates an instance for a customer whose slug a static route takes is left for the page of that customer, not for that route, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(
      page,
      createCustomerScopedInstanceModel('checkout-sessions'),
    );
    await page.goto('/customers/checkout-sessions/instances/new');
    await form.expectDialogOpen('New Instance');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL('/customers/checkout-sessions/overview');
    await new CustomerDetailDriver(page).expectLoaded('Acme Corp');
    await expectOnlyEntry(page);
  });

  test('that changes an instance is left with Cancel for its page, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await page.goto(`${PRODUCTION}?mode=configure`);
    await form.expectDialogOpen('Edit Instance');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(PRODUCTION);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
    await expectOnlyEntry(page);
  });

  test('that changes an instance is left by a save for its page, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await page.goto(`${PRODUCTION}?mode=configure`);

    await renameProduction(form);

    await expectToast(page, 'Instance updated successfully');
    await expect(page).toHaveURL(PRODUCTION);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production EU');
    await form.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that changes an instance over a tab of its page is left for that tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await page.goto(`${ENTITLEMENTS}?mode=configure`);
    await form.expectDialogOpen('Edit Instance');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(ENTITLEMENTS);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
    await expectOnlyEntry(page);
  });

  test('that changes an instance keeps the other parameters of the address when it is left', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await page.goto(`${PRODUCTION}?mode=configure&ref=mail`);
    await form.expectDialogOpen('Edit Instance');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${PRODUCTION}?ref=mail`);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
  });

  test('that changes an instance asks before it is left with changes that were typed, and is left for its page, which is then the only entry of the console, once they are discarded', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await page.goto(`${PRODUCTION}?mode=configure`);
    await form.fillDetails({ name: 'Acme Production EU' });

    await form.cancelButton().click();

    await expect(form.discardQuestion()).toBeVisible();
    await expect(page).toHaveURL(`${PRODUCTION}?mode=configure`);
    await form.confirmDiscard().click();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(PRODUCTION);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
    await expectOnlyEntry(page);
  });
});

// Addresses that the router matches as the routes' own, and that the routes do not write: the dialog
// over the list of instances, and the one over the page of a customer.
const ODD_ADDRESSES = [
  {
    how: 'in other capitals',
    list: '/Customers/Instances/New',
    customer: '/Customers/acme-corp/Instances/New',
  },
  {
    how: 'with two slashes at the end',
    list: '/customers/instances/new//',
    customer: '/customers/acme-corp/instances/new//',
  },
] as const;

for (const { customer, how, list: listAddress } of ODD_ADDRESSES) {
  test.describe(`a dialog opened by an address typed ${how}, which the router matches as well`, () => {
    test('that creates an instance is left with Cancel for the list, which is then the only entry of the console', async ({
      page,
    }) => {
      const form = new InstanceFormDriver(page);
      await installInstanceAppMocks(page, createInstancesListModel());
      await page.goto(listAddress);
      await form.expectDialogOpen('New Instance');

      await close(page, form, 'Cancel');

      await expect(page).toHaveURL(LIST);
      await new InstancesListDriver(page).expectLoaded();
      await expectOnlyEntry(page);
    });

    test('that creates an instance is left by a save for the page of the instance created, which is sent once and is then the only entry of the console', async ({
      page,
    }) => {
      const form = new InstanceFormDriver(page);
      const writes = recordWrites(page, WRITES);
      await installInstanceAppMocks(page, createInstancesListModel());
      await page.goto(listAddress);

      await createAcmeEurope(form);

      await expectToast(page, 'Instance created successfully');
      await expect(page).toHaveURL(`${LIST}/acme-europe`);
      await new InstanceDetailDriver(page).expectLoaded('Acme Europe');
      await form.expectDialogClosed();
      expect(writes).toHaveLength(1);
      await expectOnlyEntry(page);
    });

    test('that creates an instance for a customer is left with Cancel for the page of the customer, which is then the only entry of the console', async ({
      page,
    }) => {
      const form = new InstanceFormDriver(page);
      await installInstanceAppMocks(page, createInstancesListModel());
      await page.goto(customer);
      await form.expectDialogOpen('New Instance');

      await close(page, form, 'Cancel');

      await expect(page).toHaveURL(ACME);
      await new CustomerDetailDriver(page).expectLoaded('Acme Corp');
      await expectOnlyEntry(page);
    });

    test('that creates an instance for a customer is left by a save for the page of the instance created, which is sent once and is then the only entry of the console', async ({
      page,
    }) => {
      const form = new InstanceFormDriver(page);
      const writes = recordWrites(page, WRITES);
      await installInstanceAppMocks(page, createCustomerScopedInstanceModel());
      await page.goto(customer);

      await createAcmeSandbox(form);

      await expectToast(page, 'Instance created successfully');
      await expect(page).toHaveURL(`${LIST}/acme-sandbox`);
      await new InstanceDetailDriver(page).expectLoaded('Acme Sandbox');
      await form.expectDialogClosed();
      expect(writes).toHaveLength(1);
      await expectOnlyEntry(page);
    });
  });
}

test.describe('a dialog that is left twice before the browser has gone back', () => {
  test('that creates an instance is left once by a Cancel pressed twice in one task: the page before the list is still one step back', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    const list = new InstancesListDriver(page);
    await installInstanceAppMocks(page, createInstancesListModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();
    await form.expectDialogOpen('New Instance');

    await pressTwiceInOneFrame(form.cancelButton());

    await form.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    await expectBackLeavesFor(page, PRODUCTION);
    await detail.expectLoaded('Acme Production');
  });
});

test.describe('a creation that is on its way', () => {
  test('leaves the person on the list when the back button is pressed before the answer, which still tells them: a toast, and the instance in the list', async ({
    page,
  }) => {
    const form = new InstanceFormDriver(page);
    const list = new InstancesListDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, { ms: 1500, pathname: /^\/api\/instances$/ });
    await installInstanceAppMocks(page, createInstancesListModel());
    await list.goto();
    await list.openCreateDialog();
    await createAcmeEurope(form);

    await page.goBack();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    // The answer comes: nothing takes the person to the page of the instance.
    await expectToast(page, 'Instance created successfully');
    await list.expectInstanceVisible('Acme Europe');
    await expect(page).toHaveURL(LIST);
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the page they went back to when the answer comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    const list = new InstancesListDriver(page);
    const writes = recordWrites(page, WRITES);
    await installInstanceAppMocks(page, createInstancesListModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();
    // The document is reloaded, so that it has read nothing of the page of the instance: going back
    // to it waits for the API.
    const creation = await holdRequests(page, {
      pathname: /^\/api\/instances$/,
    });
    const instancePage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/instances\/acme-production$/,
    });
    await page.reload();
    await form.expectDialogOpen('New Instance');
    await createAcmeEurope(form);
    await expect.poll(creation.reached).toBe(1);

    // Two pages back: the page that the list was reached from, which waits for the API.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(instancePage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the instance created.
    await creation.release();
    await expectToast(page, 'Instance created successfully');
    await expect(page).toHaveURL(PRODUCTION);
    await instancePage.release();
    await detail.expectLoaded('Acme Production');
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});

test.describe('a change that is on its way', () => {
  test('leaves the person on the tab when the back button is pressed before the answer, which still tells them: a toast, and the values saved', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      methods: ['PUT'],
      ms: 1500,
      pathname: /^\/api\/instances\/[^/]+$/,
    });
    await installInstanceAppMocks(page, createInstancesListModel());
    // The tab has the Overview below it: the back button could lead further than the tab.
    await arriveOnTheTab(page);
    await detail.startEdit();
    await form.expectDialogOpen('Edit Instance');
    await renameProduction(form);

    await page.goBack();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(ENTITLEMENTS);
    await detail.expectLoaded('Acme Production');
    // The answer comes: the page shows what was saved, and the person is still on the tab.
    await expectToast(page, 'Instance updated successfully');
    await detail.expectLoaded('Acme Production EU');
    await expect(page).toHaveURL(ENTITLEMENTS);
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the tab they went back to when the answer comes while that tab is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const form = new InstanceFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await installInstanceAppMocks(page, createInstancesListModel());
    await arriveOnTheTab(page);
    await detail.startEdit();
    // The document is reloaded, so that it has read nothing of the tab: going back to it waits for
    // the API.
    const update = await holdRequests(page, {
      methods: ['PUT'],
      pathname: /^\/api\/instances\/[^/]+$/,
    });
    const tab = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/instances\/acme-production\/entitlement-exceptions$/,
    });
    await page.reload();
    await form.expectDialogOpen('Edit Instance');
    await renameProduction(form);
    await expect.poll(update.reached).toBe(1);

    await page.goBack();
    await expect.poll(tab.reached).toBeGreaterThan(0);

    // The answer comes while the tab loads: nothing takes the person further back.
    await update.release();
    await expectToast(page, 'Instance updated successfully');
    await expect(page).toHaveURL(ENTITLEMENTS);
    await tab.release();
    await detail.expectLoaded('Acme Production EU');
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, PRODUCTION);
  });
});
