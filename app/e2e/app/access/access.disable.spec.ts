import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { AccessDriver } from '../_support/drivers/access.driver';
import { installAccessAppMocks } from '../_support/mocks/install-access-app-mocks';
import { accessUserId } from './access.ids';
import { createAccessAdministratorModel } from './access.scenarios';

// Disabling a user: nothing is sent until the confirmation is accepted, the PATCH
// carries the state asked for, and the list shows the result. When the API
// refuses, the console says so in its own words and leaves the user as they were.

test('disables a user once confirmed, and the list shows them disabled', async ({
  page,
}) => {
  await installAccessAppMocks(page, createAccessAdministratorModel());
  const access = new AccessDriver(page);
  await access.goto();
  const writes = recordWrites(page, /^\/api\/users\//);

  await access.manageUser('Taylor Target');
  await access.disableUserButton().click();
  await expect(access.confirmation()).toContainText(
    'Taylor Target will lose access immediately',
  );
  expect(writes).toEqual([]);

  const sent = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  await access.confirmButton('Disable user').click();
  expect((await sent).status()).toBe(200);

  await expectToast(page, 'Access updated');
  expect(writes).toMatchObject([
    {
      body: { enabled: false },
      method: 'PATCH',
      pathname: `/api/users/${accessUserId('taylor')}/enabled`,
    },
  ]);
  await expect(access.confirmation()).toHaveCount(0);
  // The drawer stays open and now offers the way back.
  await expect(
    access.editor().getByRole('button', { name: 'Re-enable user' }),
  ).toBeVisible();
  await expect(access.row('Taylor Target')).toContainText('Disabled');
  await expect(access.row('Taylor Target')).not.toContainText('Enabled');
});

test('does not offer to disable the person signed in', async ({ page }) => {
  await installAccessAppMocks(page, createAccessAdministratorModel());
  const access = new AccessDriver(page);
  await access.goto();

  await access.manageUser('Ada Admin');

  await expect(access.disableUserButton()).toBeDisabled();
});

test('shows the refusal of the last administrator in the console words, and changes nothing', async ({
  page,
}) => {
  // The page was read while two administrators were enabled, and the API now
  // finds Bob to be the last one. It refuses with the code the console reads.
  const model = createAccessAdministratorModel();
  model.refuseNext('setUserEnabled', 'lastAdministrator');
  await installAccessAppMocks(page, model);
  const access = new AccessDriver(page);
  await access.goto();

  await access.manageUser('Bob Boss');
  await access.disableUserButton().click();
  const refused = page.waitForResponse(
    (response) => response.request().method() === 'PATCH',
  );
  await access.confirmButton('Disable user').click();

  const response = await refused;
  expect(response.status()).toBe(409);
  expect(await response.json()).toMatchObject({
    code: 'Users.LastAdministrator',
    detail: 'The last administrator cannot be demoted or disabled',
    status: 409,
  });
  await expect(access.confirmation().getByRole('alert')).toHaveText(
    'The last administrator cannot be disabled or lose the Administrator role. Assign another administrator first.',
  );
  await expect(page.locator('[data-sonner-toast]')).toHaveCount(0);
  // Still on the confirmation, with the drawer of Bob behind it.
  await expect(
    access.editor().getByText('Bob Boss', { exact: true }),
  ).toBeVisible();
  await expect(access.row('Bob Boss')).toContainText('Enabled');

  await access.confirmation().getByRole('button', { name: 'Cancel' }).click();
  await expect(access.confirmation()).toHaveCount(0);
  await expect(access.disableUserButton()).toBeEnabled();
});
