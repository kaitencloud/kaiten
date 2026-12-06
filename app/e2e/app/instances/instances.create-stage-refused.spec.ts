import {
  expect,
  expectErrorToast,
  recordWrites,
  test,
} from '../_support/app-test';
import { FormRecoveryDriver } from '../_support/drivers/form-recovery.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { InstanceFormDriver } from '../_support/drivers/instance-form.driver';
import { InstancesListDriver } from '../_support/drivers/instances-list.driver';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { createEmptyInstancesModel } from './instances.scenarios';

// The creation of an instance is two requests: the POST that makes it, then the PATCH that
// sets its lifecycle stage, which the API does not take at creation. When the PATCH is
// refused the instance exists, and what the person sends next must only finish it.

/** Fills the three steps of the creation, with a lifecycle stage, and stops before Create. */
async function fillCreationWithStage(form: InstanceFormDriver) {
  await form.fillDetails({ name: 'Acme Europe' });
  await form.chooseCustomer('Acme Corp');
  await form.chooseLifecycleStage('Trial');
  await form.clickNext();
  await form.chooseLicense('Enterprise v2026.1');
  await form.clickNext();
  await form.expectStepVisible('Deployment');
}

test('sends the stage again, and creates the instance once, when its lifecycle stage was refused', async ({
  page,
}) => {
  const model = createEmptyInstancesModel();
  const form = new InstanceFormDriver(page);
  const list = new InstancesListDriver(page);
  const recovery = new FormRecoveryDriver(page);
  const writes = recordWrites(page, /^\/api\/instances/);

  // The first PATCH is refused; the one that follows goes through.
  model.setNextError('update', 500);
  await installInstanceAppMocks(page, model);
  await page.goto('/customers/instances/new');
  await fillCreationWithStage(form);
  await form.clickCreate();

  // The instance was made: the form stays open and says that only its next step failed.
  await expectErrorToast(page);
  await expect(recovery.followUpPending()).toBeVisible();
  await expect(page).toHaveURL('/customers/instances/new');

  await form.clickCreate();
  await expect(page).toHaveURL('/customers/instances/acme-europe');
  await new InstanceDetailDriver(page).expectLoaded('Acme Europe');

  // One creation and two attempts at the stage, and none of them was a second creation.
  expect(
    writes.map(({ body, method, pathname }) => ({ body, method, pathname })),
  ).toEqual([
    {
      body: expect.objectContaining({
        name: 'Acme Europe',
        slug: 'acme-europe',
      }),
      method: 'POST',
      pathname: '/api/instances',
    },
    {
      body: { lifecycleStage: 'TRIAL' },
      method: 'PATCH',
      pathname: '/api/instances/acme-europe',
    },
    {
      body: { lifecycleStage: 'TRIAL' },
      method: 'PATCH',
      pathname: '/api/instances/acme-europe',
    },
  ]);

  await list.goto();
  await expect(list.rows()).toHaveCount(1);
  await expect(list.instanceRow('Acme Europe')).toContainText('Trial');

  // Finished: the next visit to the form has nothing left to say about this creation.
  await page.goto('/customers/instances/new');
  await expect(form.nameField()).toBeVisible();
  await expect(recovery.followUpLater('acme-europe')).toHaveCount(0);
});

test('tells the next visit that the instance exists without its stage, and leads to it, after a reload', async ({
  page,
}) => {
  const model = createEmptyInstancesModel();
  const form = new InstanceFormDriver(page);
  const list = new InstancesListDriver(page);
  const detail = new InstanceDetailDriver(page);
  const recovery = new FormRecoveryDriver(page);
  const writes = recordWrites(page, /^\/api\/instances/);

  model.setNextError('update', 500);
  await installInstanceAppMocks(page, model);
  await page.goto('/customers/instances/new');
  await fillCreationWithStage(form);
  await form.clickCreate();
  await expectErrorToast(page);
  await expect(recovery.followUpPending()).toBeVisible();

  // The page is lost before the person sends again: what the form kept in memory goes
  // with it. The form opens blank, and what it says is what the device remembers.
  await page.reload();
  await expect(form.nameField()).toBeVisible();
  await expect(form.nameField()).toHaveValue('');
  await expect(recovery.offer()).toHaveCount(0);
  await expect(recovery.followUpLater('acme-europe')).toBeVisible();

  // The only way on that the console offers is the instance it created, which exists
  // without its stage. Setting the stage there is what finishes the creation.
  await recovery.openCreatedLink().click();
  await expect(page).toHaveURL('/customers/instances/acme-europe');
  await detail.expectLoaded('Acme Europe');
  await detail.startEdit();
  await form.chooseLifecycleStage('Trial');
  await form.clickNext();
  await form.clickNext();
  await form.updateButton().click();
  await expect(page).toHaveURL('/customers/instances/acme-europe');

  await list.goto();
  await expect(list.rows()).toHaveCount(1);
  await expect(list.instanceRow('Acme Europe')).toContainText('Trial');

  // Nothing created the instance a second time: one POST, the refused PATCH, and the
  // PUT then the PATCH of the edit that sets the stage.
  expect(writes.map(({ method, pathname }) => `${method} ${pathname}`)).toEqual(
    [
      'POST /api/instances',
      'PATCH /api/instances/acme-europe',
      'PUT /api/instances/acme-europe',
      'PATCH /api/instances/acme-europe',
    ],
  );
});
