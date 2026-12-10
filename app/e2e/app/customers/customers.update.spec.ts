import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { CustomerDetailDriver } from '../_support/drivers/customer-detail.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import {
  installCustomerAppMocks,
  updateCustomerAppMocks,
} from '../_support/mocks/install-customer-app-mocks';
import { createEditableCustomerModel } from './customers.scenarios';

// The values of a customer are edited in place in the card of its details, each saved on
// its own. The update replaces the customer as a whole, so each one sends the customer as
// it stands with the one change.

const CUSTOMER_WRITES = /^\/api\/customers\/acme-corp$/;

// The customer of `createEditableCustomerModel` as the update restates it: it has no
// billing e-mail, which an empty one keeps so.
const ACME = {
  billingEmail: '',
  domain: 'acme.com',
  externalCustomerId: 'crm-acme-001',
  name: 'Acme Corp',
};

test('updates a customer in place on its page', async ({ page }) => {
  const detail = new CustomerDetailDriver(page);
  const list = new CustomersListDriver(page);
  const writes = recordWrites(page, CUSTOMER_WRITES);

  await installCustomerAppMocks(page, createEditableCustomerModel());
  await detail.goto('acme-corp');
  await detail.expectLoaded('Acme Corp');

  await detail.editField('Edit name', 'Acme Europe');
  await expectToast(page, 'Change saved: Name');
  await detail.editField('Edit external ID', 'crm-acme-emea-001');
  await expectToast(page, 'Change saved: External ID');
  await detail.editField('Edit domain', 'acme.eu');
  await expectToast(page, 'Change saved: Domain');

  await detail.expectLoaded('Acme Europe');
  await expect(detail.fieldEditor('Edit domain')).toHaveText('acme.eu');
  await expect(detail.fieldEditor('Edit external ID')).toHaveText(
    'crm-acme-emea-001',
  );
  await expect.poll(() => writes.length).toBe(3);
  expect(writes.map(({ body, method }) => ({ body, method }))).toEqual([
    { body: { ...ACME, name: 'Acme Europe' }, method: 'PUT' },
    {
      body: {
        ...ACME,
        externalCustomerId: 'crm-acme-emea-001',
        name: 'Acme Europe',
      },
      method: 'PUT',
    },
    {
      body: {
        ...ACME,
        domain: 'acme.eu',
        externalCustomerId: 'crm-acme-emea-001',
        name: 'Acme Europe',
      },
      method: 'PUT',
    },
  ]);

  await page.getByRole('link', { name: 'Customers' }).first().click();
  await list.expectLoaded();
  await list.expectCustomerVisible('Acme Europe');
  await list.expectCustomerHidden('Acme Corp');

  await list.openCustomer('Acme Europe');
  await expect(page).toHaveURL('/customers/acme-corp');
  await detail.expectLoaded('Acme Europe');
});

test('sends nothing for a draft dropped with Escape, which gives the focus back to the value', async ({
  page,
}) => {
  const detail = new CustomerDetailDriver(page);
  const writes = recordWrites(page, CUSTOMER_WRITES);

  await installCustomerAppMocks(page, createEditableCustomerModel());
  await detail.goto('acme-corp');
  await detail.expectLoaded('Acme Corp');
  await detail.fieldEditor('Edit domain').focus();
  await page.keyboard.press('Enter');
  await expect(detail.fieldEditorPopover('Edit domain')).toBeVisible();
  await page.keyboard.type('acme.eu');

  await detail.discardFieldDraft('Edit domain');

  await expect(detail.fieldEditor('Edit domain')).toBeFocused();
  await expect(detail.fieldEditor('Edit domain')).toHaveText('acme.com');
  expect(writes).toEqual([]);
});

test('keeps a domain changed elsewhere while only the name was edited here', async ({
  page,
}) => {
  const model = createEditableCustomerModel();
  const detail = new CustomerDetailDriver(page);
  const writes = recordWrites(page, CUSTOMER_WRITES);

  await installCustomerAppMocks(page, model);
  await detail.goto('acme-corp');
  await detail.expectLoaded('Acme Corp');

  // Another tab saves a domain once the page has read the customer.
  model.updateCustomer('acme-corp', { ...ACME, domain: 'acme.eu' });
  await updateCustomerAppMocks(page, model);
  await detail.editField('Edit name', 'Acme Europe');

  await expectToast(page, 'Change saved: Name');
  expect(writes.map(({ body }) => body)).toEqual([
    { ...ACME, domain: 'acme.eu', name: 'Acme Europe' },
  ]);
  await expect(detail.fieldEditor('Edit domain')).toHaveText('acme.eu');
});
