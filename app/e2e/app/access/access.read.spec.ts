import { expect, test } from '../_support/app-test';
import { AccessDriver } from '../_support/drivers/access.driver';
import { installAccessAppMocks } from '../_support/mocks/install-access-app-mocks';
import { createAccessAdministratorModel } from './access.scenarios';

// What the access page reads: the users of the organization with their roles and
// state, the person signed in marked as such, and the roles with what is assigned.

test('lists the users with their roles and state, and marks the person signed in', async ({
  page,
}) => {
  await installAccessAppMocks(page, createAccessAdministratorModel());
  const access = new AccessDriver(page);
  await access.goto();

  await expect(access.rows()).toHaveCount(4);
  const ada = access.row('Ada Admin');
  await expect(ada).toContainText('You');
  await expect(ada).toContainText('Administrator');
  await expect(ada).toContainText('Enabled');
  await expect(access.row('Taylor Target')).toContainText('Support');
  await expect(access.row('Taylor Target')).not.toContainText('You');
  await expect(access.row('Dana Departed')).toContainText('Disabled');
});

test('lists the built-in roles and the roles of the organization, with how many users hold each', async ({
  page,
}) => {
  await installAccessAppMocks(page, createAccessAdministratorModel());
  const access = new AccessDriver(page);
  await access.goto('roles');

  await expect(access.rows()).toHaveCount(5);
  for (const name of ['Administrator', 'Viewer', 'Editor']) {
    await expect(access.row(name)).toContainText('Built-in');
  }
  // Support is held by Taylor and by Dana, who is disabled; Auditor by no one.
  await expect(access.row('Support').getByRole('cell').nth(2)).toHaveText('2');
  await expect(access.row('Auditor').getByRole('cell').nth(2)).toHaveText('0');
  await expect(access.createRoleButton()).toBeEnabled();
});
