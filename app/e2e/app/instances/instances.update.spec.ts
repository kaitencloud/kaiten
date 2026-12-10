import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { InstancesListDriver } from '../_support/drivers/instances-list.driver';
import {
  installInstanceAppMocks,
  updateInstanceAppMocks,
} from '../_support/mocks/install-instance-app-mocks';
import {
  createEditableInstanceModel,
  createTypedMetadataInstanceModel,
} from './instances.scenarios';

// The values of an instance are edited in place on the Overview of its page, each saved
// on its own. The update replaces the instance as a whole, so each one sends the instance
// as it stands with the one change; the lifecycle stage and the metadata are a PATCH of
// their own.

const INSTANCE_WRITES = /^\/api\/instances\/acme-production$/;

// The instance of `createEditableInstanceModel` as the update restates it.
const ACME_PRODUCTION = {
  customerId: 'customer-acme',
  description: 'Primary production environment',
  endLicenseDate: '2027-03-01T00:00:00.000Z',
  licenseId: 'license-enterprise',
  metadata: {},
  name: 'Acme Production',
  startLicenseDate: '2026-03-01T00:00:00.000Z',
};

test.describe('instances update', () => {
  test('edits the details in place, each sent with the rest of the instance as it stands', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const writes = recordWrites(page, INSTANCE_WRITES);

    await installInstanceAppMocks(page, createEditableInstanceModel());
    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');

    await detail.editField('Edit name', 'Acme Production EU');
    await expectToast(page, 'Change saved: Name');
    await detail.editField(
      'Edit description',
      'Primary production environment for the EU region',
    );
    await expectToast(page, 'Change saved: Description');
    await detail.changeCustomer('Beta Industries');
    await expectToast(page, 'Change saved: Customer');

    await detail.expectLoaded('Acme Production EU');
    await detail.expectCustomerVisible('Beta Industries');
    await expect(detail.fieldEditor('Edit description')).toContainText(
      'Primary production environment for the EU region',
    );
    await expect.poll(() => writes.length).toBe(3);
    expect(writes.map(({ body, method }) => ({ body, method }))).toEqual([
      {
        body: { ...ACME_PRODUCTION, name: 'Acme Production EU' },
        method: 'PUT',
      },
      {
        body: {
          ...ACME_PRODUCTION,
          description: 'Primary production environment for the EU region',
          name: 'Acme Production EU',
        },
        method: 'PUT',
      },
      {
        body: {
          ...ACME_PRODUCTION,
          customerId: 'customer-beta',
          description: 'Primary production environment for the EU region',
          name: 'Acme Production EU',
        },
        method: 'PUT',
      },
    ]);

    // Cache invalidation: the list reflects the new name without a hard reload, and the
    // page opened again shows the latest values.
    const list = new InstancesListDriver(page);
    await list.goto();
    await list.expectInstanceVisible('Acme Production EU');
    await list.expectInstanceHidden('Acme Production');
    await list.openInstance('Acme Production EU');
    await detail.expectLoaded('Acme Production EU');
    await detail.expectCustomerVisible('Beta Industries');
  });

  test('changes the license from the pencil beside the plan', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const writes = recordWrites(page, INSTANCE_WRITES);

    await installInstanceAppMocks(page, createEditableInstanceModel());
    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');

    await detail.changeLicense('Growth v2026.2');

    await expectToast(page, 'Change saved: Plan');
    await detail.expectLicenseVisible('Growth');
    expect(writes.map(({ body }) => body)).toEqual([
      { ...ACME_PRODUCTION, licenseId: 'license-growth' },
    ]);
  });

  test('pushes the end of the license period a year further', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const writes = recordWrites(page, INSTANCE_WRITES);

    await installInstanceAppMocks(page, createEditableInstanceModel());
    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');

    await detail.extendLicensePeriodByOneYear();

    await expectToast(page, 'Change saved: License period');
    await expect(detail.fieldEditor('Change license period')).toContainText(
      '2028',
    );
    expect(writes.map(({ body }) => body)).toEqual([
      { ...ACME_PRODUCTION, endLicenseDate: '2028-03-01T00:00:00.000Z' },
    ]);
  });

  test('sets the lifecycle stage alone, with a PATCH of its own', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const writes = recordWrites(page, INSTANCE_WRITES);

    await installInstanceAppMocks(page, createEditableInstanceModel());
    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');

    await detail.changeLifecycleStage('Trial');

    await expectToast(page, 'Change saved: Lifecycle stage');
    await expect(detail.fieldEditor('Change lifecycle stage')).toContainText(
      'Trial',
    );
    expect(writes.map(({ body, method }) => ({ body, method }))).toEqual([
      { body: { lifecycleStage: 'TRIAL' }, method: 'PATCH' },
    ]);
  });

  test('sets a declared metadata value alone, which the PATCH merges', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);
    const writes = recordWrites(page, INSTANCE_WRITES);

    await installInstanceAppMocks(page, createTypedMetadataInstanceModel());
    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');

    await detail.editMetadataText('Region', 'eu-central-1');

    await expectToast(page, 'Change saved: Region');
    await detail.expectMetadataRow('Region', 'eu-central-1');
    // The other values, declared or reported by the instance itself, are left as they are.
    await detail.expectMetadataRow('Environment', 'production');
    expect(writes.map(({ body, method }) => ({ body, method }))).toEqual([
      { body: { metadata: { region: 'eu-central-1' } }, method: 'PATCH' },
    ]);
  });

  test('keeps a description changed elsewhere while only the name was edited here', async ({
    page,
  }) => {
    const model = createEditableInstanceModel();
    const detail = new InstanceDetailDriver(page);
    const writes = recordWrites(page, INSTANCE_WRITES);

    await installInstanceAppMocks(page, model);
    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');

    // Another tab saves a description once the page has read the instance.
    model.updateInstance('acme-production', {
      ...ACME_PRODUCTION,
      description: 'Moved to the EU region',
    });
    await updateInstanceAppMocks(page, model);
    await detail.editField('Edit name', 'Acme Production EU');

    await expectToast(page, 'Change saved: Name');
    expect(writes.map(({ body }) => body)).toEqual([
      {
        ...ACME_PRODUCTION,
        description: 'Moved to the EU region',
        name: 'Acme Production EU',
      },
    ]);
    await expect(detail.fieldEditor('Edit description')).toContainText(
      'Moved to the EU region',
    );
  });
});
