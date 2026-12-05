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
import { CustomerFormDriver } from '../_support/drivers/customer-form.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { installCustomerAppMocks } from '../_support/mocks/install-customer-app-mocks';
import { createCustomersListModel } from './customers.scenarios';

// How a person leaves the dialogs that create and change a customer. A dialog that has its own
// address is left by going back to where it was opened from, so that the back button never opens
// a dialog that is done with and the page it leads to is in the history once. A dialog opened by
// its address alone has nothing below it: it takes the place of its own entry with the page drawn
// beneath it. A creation takes the place of its entry with the page of the customer created. A
// write that is on its way when the back button is pressed leaves the person where they went, and
// a dialog that is left twice before the browser has gone back is left once.
//
// The dialog that creates a customer stands over the list, at an address of its own. The dialog
// that changes one is the `mode=configure` search parameter of the page of the customer, over
// whichever path of it the person is on.

const WRITES = /^\/api\/customers(\/.*)?$/;

const LIST = '/customers';
// The page of a customer, which the list is reached from, so that the list has something below it.
const ACME = '/customers/acme-corp';

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

/** The list, reached by the breadcrumb from the page of a customer: that page is below it. */
async function arriveOnTheList(page: Page) {
  const detail = new CustomerDetailDriver(page);

  await arriveFromAnotherPage(page, ACME, () => detail.backToList());
  await new CustomersListDriver(page).expectLoaded();
}

/** The page of a customer, reached by its row in the list: the list is below it. */
async function arriveOnTheCustomer(page: Page) {
  const list = new CustomersListDriver(page);

  await arriveFromAnotherPage(page, LIST, () => list.openCustomer('Acme Corp'));
  await new CustomerDetailDriver(page).expectLoaded('Acme Corp');
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key, and waits for it to be gone. */
async function close(page: Page, form: CustomerFormDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await form.closeButton().click();
  } else {
    await form.cancelButton().click();
  }
  await form.expectDialogClosed();
}

test.describe('the dialog that creates a customer, opened from the list', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const detail = new CustomerDetailDriver(page);
      const form = new CustomerFormDriver(page);
      const list = new CustomersListDriver(page);
      await installCustomerAppMocks(page, createCustomersListModel());
      await arriveOnTheList(page);
      await list.openCreateDialog();
      await form.expectDialogOpen('New Customer');
      await expect(page).toHaveURL('/customers/new');

      await close(page, form, way);

      await expect(page).toHaveURL(LIST);
      await list.expectLoaded();
      await expectBackLeavesFor(page, ACME);
      await detail.expectLoaded('Acme Corp');
    });
  }

  test('is drawn over the list, which stays in view behind it', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    const list = new CustomersListDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await arriveOnTheList(page);

    await list.openCreateDialog();

    await form.expectDialogOpen('New Customer');
    await list.expectCustomerVisible('Acme Corp');
  });

  test('is left by a save for the page of the customer created, and the back button shows the list, with no dialog', async ({
    page,
  }) => {
    const detail = new CustomerDetailDriver(page);
    const form = new CustomerFormDriver(page);
    const list = new CustomersListDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();
    await form.fill({ name: 'Orbit Labs' });

    await form.createButton().click();

    await expectToast(page, 'Customer created successfully');
    await expect(page).toHaveURL('/customers/orbit-labs');
    await detail.expectLoaded('Orbit Labs');
    await expectBackLeavesFor(page, LIST);
    await list.expectLoaded();
    await list.expectCustomerVisible('Orbit Labs');
    // The list is in the history once: the next step back is the page it was reached from.
    await expectBackLeavesFor(page, ACME);
    await detail.expectLoaded('Acme Corp');
  });
});

test.describe('the dialog that changes a customer, opened from its page', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the page, and the back button leaves the page for the list`, async ({
      page,
    }) => {
      const detail = new CustomerDetailDriver(page);
      const form = new CustomerFormDriver(page);
      const list = new CustomersListDriver(page);
      await installCustomerAppMocks(page, createCustomersListModel());
      await arriveOnTheCustomer(page);
      await detail.startEdit();
      await form.expectDialogOpen('Edit Customer');
      await expect(page).toHaveURL(`${ACME}?mode=configure`);

      await close(page, form, way);

      await expect(page).toHaveURL(ACME);
      await detail.expectLoaded('Acme Corp');
      await expectBackLeavesFor(page, LIST);
      await list.expectLoaded();
    });
  }

  test('is left by a save for the page, which shows what was saved, and the back button leaves the page for the list', async ({
    page,
  }) => {
    const detail = new CustomerDetailDriver(page);
    const form = new CustomerFormDriver(page);
    const list = new CustomersListDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await arriveOnTheCustomer(page);
    await detail.startEdit();
    await form.expectDialogOpen('Edit Customer');
    await form.fill({ domain: 'acme.eu', name: 'Acme Europe' });

    await form.updateButton().click();

    await expectToast(page, 'Customer updated successfully');
    await form.expectDialogClosed();
    await expect(page).toHaveURL(ACME);
    await detail.expectLoaded('Acme Europe');
    await expect(page.getByText('acme.eu', { exact: true })).toBeVisible();
    await expectBackLeavesFor(page, LIST);
    await list.expectLoaded();
    await list.expectCustomerVisible('Acme Europe');
  });
});

test.describe('a dialog opened by its address', () => {
  test('that creates a customer is drawn over the list, which stays in view behind it', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());

    await page.goto('/customers/new');

    await form.expectDialogOpen('New Customer');
    await new CustomersListDriver(page).expectCustomerVisible('Acme Corp');
  });

  test('that creates a customer is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await page.goto('/customers/new');
    await form.expectDialogOpen('New Customer');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new CustomersListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that creates a customer is left by a save for the page of the customer created, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await page.goto('/customers/new');
    await form.fill({ name: 'Orbit Labs' });

    await form.createButton().click();

    await expectToast(page, 'Customer created successfully');
    await expect(page).toHaveURL('/customers/orbit-labs');
    await new CustomerDetailDriver(page).expectLoaded('Orbit Labs');
    await form.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that changes a customer is left with Cancel for its page, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await page.goto(`${ACME}?mode=configure`);
    await form.expectDialogOpen('Edit Customer');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(ACME);
    await new CustomerDetailDriver(page).expectLoaded('Acme Corp');
    await expectOnlyEntry(page);
  });

  test('that changes a customer is left by a save for its page, which is then the only entry of the console', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await page.goto(`${ACME}?mode=configure`);
    await form.fill({ name: 'Acme Europe' });

    await form.updateButton().click();

    await expectToast(page, 'Customer updated successfully');
    await expect(page).toHaveURL(ACME);
    await new CustomerDetailDriver(page).expectLoaded('Acme Europe');
    await form.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that changes a customer over the path /overview of its page is left for that path, not for the root of the page', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await page.goto(`${ACME}/overview?mode=configure`);
    await form.expectDialogOpen('Edit Customer');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${ACME}/overview`);
    await new CustomerDetailDriver(page).expectLoaded('Acme Corp');
    await expectOnlyEntry(page);
  });

  test('that changes a customer keeps the other parameters of the address when it is left', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await page.goto(`${ACME}?mode=configure&ref=mail`);
    await form.expectDialogOpen('Edit Customer');

    await close(page, form, 'Cancel');

    await expect(page).toHaveURL(`${ACME}?ref=mail`);
    await new CustomerDetailDriver(page).expectLoaded('Acme Corp');
  });
});

// Addresses that the router matches as the route's own, and that the route does not write.
const ODD_ADDRESSES = [
  { how: 'in other capitals', path: '/Customers/New' },
  { how: 'with two slashes at the end', path: '/customers/new//' },
] as const;

for (const { how, path } of ODD_ADDRESSES) {
  test.describe(`a dialog opened by an address typed ${how}, which the router matches as well`, () => {
    test('that creates a customer is left with Cancel for the list, which is then the only entry of the console', async ({
      page,
    }) => {
      const form = new CustomerFormDriver(page);
      await installCustomerAppMocks(page, createCustomersListModel());
      await page.goto(path);
      await form.expectDialogOpen('New Customer');

      await close(page, form, 'Cancel');

      await expect(page).toHaveURL(LIST);
      await new CustomersListDriver(page).expectLoaded();
      await expectOnlyEntry(page);
    });

    test('that creates a customer is left by a save for the page of the customer created, which is sent once and is then the only entry of the console', async ({
      page,
    }) => {
      const form = new CustomerFormDriver(page);
      const writes = recordWrites(page, WRITES);
      await installCustomerAppMocks(page, createCustomersListModel());
      await page.goto(path);
      await form.fill({ name: 'Orbit Labs' });

      await form.createButton().click();

      await expectToast(page, 'Customer created successfully');
      await expect(page).toHaveURL('/customers/orbit-labs');
      await new CustomerDetailDriver(page).expectLoaded('Orbit Labs');
      await form.expectDialogClosed();
      expect(writes).toHaveLength(1);
      await expectOnlyEntry(page);
    });
  });
}

test.describe('a dialog that is left twice before the browser has gone back', () => {
  test('that creates a customer is left once by a Cancel pressed twice in one task: the page before the list is still one step back', async ({
    page,
  }) => {
    const detail = new CustomerDetailDriver(page);
    const form = new CustomerFormDriver(page);
    const list = new CustomersListDriver(page);
    await installCustomerAppMocks(page, createCustomersListModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();
    await form.expectDialogOpen('New Customer');

    await pressTwiceInOneFrame(form.cancelButton());

    await form.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    await expectBackLeavesFor(page, ACME);
    await detail.expectLoaded('Acme Corp');
  });
});

test.describe('a creation that is on its way', () => {
  test('leaves the person on the list when the back button is pressed before the answer, which still tells them: a toast, and the customer in the list', async ({
    page,
  }) => {
    const form = new CustomerFormDriver(page);
    const list = new CustomersListDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, { ms: 1500, pathname: /^\/api\/customers$/ });
    await installCustomerAppMocks(page, createCustomersListModel());
    await list.goto();
    await list.openCreateDialog();
    await form.fill({ name: 'Orbit Labs' });
    await form.createButton().click();

    await page.goBack();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    // The answer comes: nothing takes the person to the page of the customer.
    await expectToast(page, 'Customer created successfully');
    await list.expectCustomerVisible('Orbit Labs');
    await expect(page).toHaveURL(LIST);
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the page they went back to when the answer comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const detail = new CustomerDetailDriver(page);
    const form = new CustomerFormDriver(page);
    const list = new CustomersListDriver(page);
    const writes = recordWrites(page, WRITES);
    await installCustomerAppMocks(page, createCustomersListModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();
    // The document is reloaded, so that it has read nothing of the page of the customer: going back
    // to it waits for the API.
    const creation = await holdRequests(page, {
      pathname: /^\/api\/customers$/,
    });
    const customerPage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/customers\/acme-corp$/,
    });
    await page.reload();
    await form.expectDialogOpen('New Customer');
    await form.fill({ name: 'Orbit Labs' });
    await form.createButton().click();
    await expect.poll(creation.reached).toBe(1);

    // Two pages back: the page that the list was reached from, which waits for the API.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(customerPage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the customer created.
    await creation.release();
    await expectToast(page, 'Customer created successfully');
    await expect(page).toHaveURL(ACME);
    await customerPage.release();
    await detail.expectLoaded('Acme Corp');
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});

test.describe('a change that is on its way', () => {
  test('leaves the person on the page when the back button is pressed before the answer, which still tells them: a toast, and the values saved', async ({
    page,
  }) => {
    const detail = new CustomerDetailDriver(page);
    const form = new CustomerFormDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      methods: ['PUT'],
      ms: 1500,
      pathname: /^\/api\/customers\/[^/]+$/,
    });
    await installCustomerAppMocks(page, createCustomersListModel());
    // The page has the list below it: the back button could lead further than the page.
    await arriveOnTheCustomer(page);
    await detail.startEdit();
    await form.expectDialogOpen('Edit Customer');
    await form.fill({ name: 'Acme Europe' });
    await form.updateButton().click();

    await page.goBack();

    await form.expectDialogClosed();
    await expect(page).toHaveURL(ACME);
    await detail.expectLoaded('Acme Corp');
    // The answer comes: the page shows what was saved, and the person is still on it.
    await expectToast(page, 'Customer updated successfully');
    await detail.expectLoaded('Acme Europe');
    await expect(page).toHaveURL(ACME);
    await form.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });
});
