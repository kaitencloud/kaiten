import {
  expect,
  expectErrorToast,
  expectToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { createSubscriptionsModel } from '../billing/billing.scenarios';
import { createBilledInstancesModel } from './instances.scenarios';

// While an instance is billed, an invoice is for one customer and one license version,
// so the API refuses to move either. It says so on the update, and only then: the value
// edited in place says the API's words in a toast and goes back to what it was.

const INSTANCE_WRITES = /\/api\/instances\/acme-production$/;

const FROZEN =
  'Instance "acme-production" has a live subscription: its customer and license cannot change until it is canceled';

test.describe('the customer and the license of an instance that bills', () => {
  test.beforeEach(async ({ page }) => {
    await installBillingAppMocks(page, createSubscriptionsModel());
    await installInstanceAppMocks(page, createBilledInstancesModel());
  });

  test('stay as they are: a license change is refused in the words of the API, and the license stays', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const writes = recordWrites(page, INSTANCE_WRITES, ['PUT']);

    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');
    await detail.changeLicense('Growth v2026.2');

    await expectErrorToast(page, FROZEN);
    await detail.expectLicenseVisible('Enterprise');
    // One request for the one pick, and the refusal is not sent again.
    expect(writes).toHaveLength(1);
    await page.reload();
    await detail.expectLicenseVisible('Enterprise');
  });

  test('stay as they are: a customer change is refused in the words of the API, and the customer stays', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const writes = recordWrites(page, INSTANCE_WRITES, ['PUT']);

    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');
    await detail.changeCustomer('Beta Industries');

    await expectErrorToast(page, FROZEN);
    await detail.expectCustomerVisible('Acme Corp');
    expect(writes).toHaveLength(1);
  });

  test('leave the name and the description free to change', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);

    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');
    await detail.editField('Edit name', 'Acme Production EU');
    await expectToast(page, 'Change saved: Name');
    await detail.editField('Edit description', 'Primary environment');
    await expectToast(page, 'Change saved: Description');

    await detail.expectLoaded('Acme Production EU');
    await expect(detail.fieldEditor('Edit description')).toContainText(
      'Primary environment',
    );
  });

  test('can change again once the subscription has ended', async ({ page }) => {
    const detail = new InstanceDetailDriver(page);

    await detail.goto('acme-legacy');
    await detail.expectLoaded('Acme Legacy');
    await detail.changeCustomer('Beta Industries');
    await expectToast(page, 'Change saved: Customer');
    await detail.changeLicense('Growth v2026.2');
    await expectToast(page, 'Change saved: Plan');

    await detail.expectCustomerVisible('Beta Industries');
    await detail.expectLicenseVisible('Growth');
  });
});
