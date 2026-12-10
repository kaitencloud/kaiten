import { expect, expectErrorToast, test } from '../_support/app-test';
import { CustomerDetailDriver } from '../_support/drivers/customer-detail.driver';
import { CustomerFormDriver } from '../_support/drivers/customer-form.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { installCustomerAppMocks } from '../_support/mocks/install-customer-app-mocks';
import {
  createDeletableCustomerModel,
  createEditableCustomerModel,
  createEmptyCustomersModel,
} from './customers.scenarios';

test.describe('customers errors', () => {
  test('shows an error toast when customer creation fails with a server error', async ({
    page,
  }) => {
    const model = createEmptyCustomersModel();
    const list = new CustomersListDriver(page);
    const form = new CustomerFormDriver(page);

    // Arm the model to fail the next create call with a 500
    model.setNextCreateError(500);

    await installCustomerAppMocks(page, model);
    await list.goto();
    await list.openCreateDialog();

    await form.fill({ name: 'Orbit Labs' });
    await form.createButton().click();

    // The app must show an error toast — customer must not appear in the list
    await expectErrorToast(page);
    await expect(page).toHaveURL('/customers/new');
    await list.goto();
    await list.expectCustomerHidden('Orbit Labs');
  });

  // The 502 of a proxy in front of the API is an HTML page, and the 401 of the
  // gateway a bare text: neither is the API speaking, so neither is printed.
  for (const refusal of [
    {
      body: '<html>Bad gateway</html>',
      contentType: 'text/html',
      message: 'The server encountered an error. Please try again later.',
      status: 502,
    },
    {
      body: 'Jwt is missing',
      contentType: 'text/plain',
      message: 'You are not signed in. Please sign in and try again.',
      status: 401,
    },
  ]) {
    test(`says the generic words of a ${refusal.status} a gateway answered with ${refusal.contentType}`, async ({
      page,
    }) => {
      const model = createEmptyCustomersModel();
      const list = new CustomersListDriver(page);
      const form = new CustomerFormDriver(page);

      model.armProblem('create', {
        detail: '',
        gateway: { body: refusal.body, contentType: refusal.contentType },
        status: refusal.status,
      });
      await installCustomerAppMocks(page, model);
      await list.goto();
      await list.openCreateDialog();
      await form.fill({ name: 'Orbit Labs' });
      await form.createButton().click();

      await expectErrorToast(page, refusal.message);
      await expect(page.getByText(refusal.body)).toHaveCount(0);
    });
  }

  test('shows an error toast when customer update fails with a server error', async ({
    page,
  }) => {
    const model = createEditableCustomerModel();
    const detail = new CustomerDetailDriver(page);
    const list = new CustomersListDriver(page);

    // Arm the model to fail the next update call with a 500
    model.setNextUpdateError(500);

    await installCustomerAppMocks(page, model);
    await detail.goto('acme-corp');
    await detail.expectLoaded('Acme Corp');

    await detail.editField('Edit name', 'Acme Corp Renamed');

    // The app must show an error toast, and the name edited in place goes back to
    // what it was: the page and the list still show the original name.
    await expectErrorToast(page);
    await expect(detail.fieldEditor('Edit name')).toHaveText('Acme Corp');
    await list.goto();
    await list.expectCustomerVisible('Acme Corp');
    await list.expectCustomerHidden('Acme Corp Renamed');
  });

  test('shows an error toast when customer delete fails with a server error', async ({
    page,
  }) => {
    const model = createDeletableCustomerModel();
    const list = new CustomersListDriver(page);

    // Arm the next delete call to fail with a 500
    model.setNextError('delete', 500);

    await installCustomerAppMocks(page, model);
    await list.goto();
    await list.expectCustomerVisible('Gamma Labs');

    await list.openDeleteDialog('Gamma Labs');
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await page.getByRole('button', { name: 'Confirm' }).click();

    // Toast must be an error and the row must still be there.
    await expectErrorToast(page);
    await list.goto();
    await list.expectCustomerVisible('Gamma Labs');
  });
});
