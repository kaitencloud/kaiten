import { expect, test } from '../_support/app-test';
import { AccessDriver } from '../_support/drivers/access.driver';
import { installAccessAppMocks } from '../_support/mocks/install-access-app-mocks';
import { createAccessReaderModel } from './access.scenarios';

// A session that holds `read:users` and not `write:users` reads the directory and
// is offered nothing to change it with. What it holds is what `GET /me` says.

test('gives a reader the lists, and no control that writes', async ({
  page,
}) => {
  await installAccessAppMocks(page, createAccessReaderModel());
  const access = new AccessDriver(page);
  await access.goto();

  await expect(access.rows()).toHaveCount(3);
  const open = access.manageUserButton('Taylor Target');
  await expect(open).toHaveText('View');
  await open.click();
  await expect(access.editor().getByText('taylor@example.com')).toBeVisible();
  await expect(access.userWriteControls()).toHaveCount(0);
  await access.closeButton().click();

  await access.openRolesTab();
  await expect(access.manageRoleButton('Support')).toHaveText('View');
  await expect(access.createRoleButton()).toHaveCount(0);
  await access.manageRole('Support');
  await expect(access.editor()).toContainText('Read-only');
  await expect(access.deleteButton()).toHaveCount(0);
});
