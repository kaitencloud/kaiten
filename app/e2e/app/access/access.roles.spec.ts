import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { AccessDriver } from '../_support/drivers/access.driver';
import { updateMswMocks } from '../_support/mocks/install-app-mocks';
import { installAccessAppMocks } from '../_support/mocks/install-access-app-mocks';
import { accessUserId } from './access.ids';
import { createAccessAdministratorModel } from './access.scenarios';

// Deleting a role: a role no one holds is deleted once confirmed and leaves the
// list; one that is assigned cannot be, and the API refuses one assigned
// meanwhile with `Users.RoleInUse`.

test('deletes a role no one holds once confirmed, and the list drops it', async ({
  page,
}) => {
  await installAccessAppMocks(page, createAccessAdministratorModel());
  const access = new AccessDriver(page);
  await access.goto('roles');
  const writes = recordWrites(page, /^\/api\/roles\//);

  await access.manageRole('Auditor');
  await access.deleteButton().click();
  await expect(access.confirmation()).toContainText('Delete this role?');
  expect(writes).toEqual([]);

  const sent = page.waitForResponse(
    (response) => response.request().method() === 'DELETE',
  );
  await access.confirmButton('Delete role').click();
  expect((await sent).status()).toBe(204);

  await expectToast(page, 'Role deleted');
  expect(writes).toMatchObject([
    { method: 'DELETE', pathname: '/api/roles/auditor' },
  ]);
  await expect(access.editor()).toHaveCount(0);
  await expect(access.row('Auditor')).toHaveCount(0);
  await expect(access.row('Support')).toBeVisible();
});

test('cannot delete a role that is assigned to a user', async ({ page }) => {
  await installAccessAppMocks(page, createAccessAdministratorModel());
  const access = new AccessDriver(page);
  await access.goto('roles');

  await access.manageRole('Support');

  await expect(access.deleteButton()).toBeDisabled();
});

test('shows the refusal of a role assigned meanwhile, and keeps the editor open', async ({
  page,
}) => {
  const model = createAccessAdministratorModel();
  await installAccessAppMocks(page, model);
  const access = new AccessDriver(page);
  await access.goto('roles');
  await access.manageRole('Auditor');
  await access.deleteButton().click();

  // Another administrator gives the role to Taylor after the page read it.
  model.assignExternally(accessUserId('taylor'), 'auditor');
  await updateMswMocks(page, 'access', model);
  const refused = page.waitForResponse(
    (response) => response.request().method() === 'DELETE',
  );
  await access.confirmButton('Delete role').click();

  const response = await refused;
  expect(response.status()).toBe(409);
  expect(await response.json()).toMatchObject({
    code: 'Users.RoleInUse',
    detail: 'Role is assigned to users',
    status: 409,
  });
  await expect(access.confirmation().getByRole('alert')).toHaveText(
    'This role is still assigned to users. Remove those assignments before deleting it.',
  );
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  await expect(access.editor().getByLabel('Name')).toHaveValue('Auditor');
});
