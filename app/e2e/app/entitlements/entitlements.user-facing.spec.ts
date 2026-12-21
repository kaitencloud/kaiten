import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { EntitlementFormDriver } from '../_support/drivers/entitlement-form.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import {
  createDeletableEntitlementModel,
  createEmptyEntitlementsModel,
} from './entitlements.scenarios';

test('creates a user-facing entitlement', async ({ page }) => {
  const model = createEmptyEntitlementsModel();
  const list = new EntitlementsListDriver(page);
  const form = new EntitlementFormDriver(page);
  const detail = new EntitlementDetailDriver(page);

  await installEntitlementAppMocks(page, model);
  await list.goto();
  await list.openCreatePage();
  await form.expectLoaded('create');

  await form.fill({ name: 'Public Feature' });
  await expect(form.userFacingToggle()).not.toBeChecked();
  await form.userFacingToggle().click();
  await form.clickNext();
  await form.submitButton().click();
  await expect(page).toHaveURL('/catalog/entitlements/public-feature');

  // Round-trip: the page of the entitlement shows the stored flag.
  await expect(detail.fieldEditor('Change visibility')).toHaveText('Visible');
});

test('defaults to not user facing and is shown in place on the page', async ({
  page,
}) => {
  const model = createDeletableEntitlementModel();
  const detail = new EntitlementDetailDriver(page);
  const writes = recordWrites(page, /^\/api\/entitlements\/priority-support$/);

  await installEntitlementAppMocks(page, model);
  await detail.goto('priority-support');
  await detail.expectLoaded('Priority Support');
  await expect(detail.fieldEditor('Change visibility')).toHaveText('Hidden');

  await detail.setVisibility('Visible');

  await expectToast(page, 'Change saved: User facing');
  await expect(detail.fieldEditor('Change visibility')).toHaveText('Visible');
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    body: { name: 'Priority Support', userFacing: true },
    method: 'PUT',
  });
  const stored = await page.evaluate(async () =>
    (await fetch('/api/entitlements/priority-support')).json(),
  );
  expect(stored.userFacing).toBe(true);
});
