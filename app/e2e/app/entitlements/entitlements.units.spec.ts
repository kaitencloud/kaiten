import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { EntitlementFormDriver } from '../_support/drivers/entitlement-form.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import {
  createEmptyEntitlementsModel,
  createUnitEntitlementModel,
} from './entitlements.scenarios';

test('creates an entitlement sold in a different unit', async ({ page }) => {
  const model = createEmptyEntitlementsModel();
  const list = new EntitlementsListDriver(page);
  const form = new EntitlementFormDriver(page);
  const detail = new EntitlementDetailDriver(page);

  await installEntitlementAppMocks(page, model);
  await list.goto();
  await list.openCreatePage();
  await form.expectLoaded('create');

  await form.fill({ name: 'Seats' });
  await form.clickNext();
  await form.fillUnits({
    unitSingular: 'seat',
    unitPlural: 'seats',
    saleUnitSingular: 'pack',
    saleUnitPlural: 'packs',
    saleUnitFactor: 3,
  });
  await form.submitButton().click();
  await expect(page).toHaveURL('/catalog/entitlements/seats');

  // Round-trip: the page of the entitlement shows the stored units and what they amount to.
  await expect(detail.fieldEditor('Edit base unit')).toHaveText('seat / seats');
  await expect(detail.fieldEditor('Edit sale unit')).toHaveText('pack / packs');
  await expect(detail.generalCard()).toContainText('1 pack = 3 seats');
});

const SEATS_WRITES = /^\/api\/entitlements\/seats$/;

test('changes the base unit and the sale unit in place on the page', async ({
  page,
}) => {
  const model = createUnitEntitlementModel();
  const detail = new EntitlementDetailDriver(page);
  const writes = recordWrites(page, SEATS_WRITES);

  await installEntitlementAppMocks(page, model);
  await detail.goto('seats');
  await detail.expectLoaded('Seats');

  await detail.editBaseUnit({ singular: 'user', plural: 'users' });
  await expectToast(page, 'Change saved: Base unit');
  await expect(detail.fieldEditor('Edit base unit')).toHaveText('user / users');

  await detail.editSaleUnit({
    singular: 'bundle',
    plural: 'bundles',
    factor: '5',
  });
  await expectToast(page, 'Change saved: Sale unit');
  await expect(detail.fieldEditor('Edit sale unit')).toHaveText(
    'bundle / bundles',
  );
  await expect(detail.generalCard()).toContainText('1 bundle = 5 users');

  await expect.poll(() => writes.length).toBe(2);
  expect(writes[0].body).toMatchObject({
    saleUnitFactor: 3,
    saleUnitPlural: 'packs',
    saleUnitSingular: 'pack',
    unitPlural: 'users',
    unitSingular: 'user',
  });
  expect(writes[1].body).toMatchObject({
    saleUnitFactor: 5,
    saleUnitPlural: 'bundles',
    saleUnitSingular: 'bundle',
    unitPlural: 'users',
    unitSingular: 'user',
  });
});

test('clears the sale unit in place, which keeps the base unit', async ({
  page,
}) => {
  const model = createUnitEntitlementModel();
  const detail = new EntitlementDetailDriver(page);
  const writes = recordWrites(page, SEATS_WRITES);

  await installEntitlementAppMocks(page, model);
  await detail.goto('seats');
  await detail.expectLoaded('Seats');

  await detail.editSaleUnit({ singular: '', plural: '', factor: '' });

  await expectToast(page, 'Change saved: Sale unit');
  await expect(detail.fieldEditor('Edit sale unit')).toHaveText('n/a');
  await expect(detail.generalCard()).not.toContainText('Calculation');
  await expect(detail.fieldEditor('Edit base unit')).toHaveText('seat / seats');
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    unitPlural: 'seats',
    unitSingular: 'seat',
  });
  expect(writes[0].body).not.toHaveProperty('saleUnitSingular');
  expect(writes[0].body).not.toHaveProperty('saleUnitPlural');
  expect(writes[0].body).not.toHaveProperty('saleUnitFactor');
  const stored = await page.evaluate(async () =>
    (await fetch('/api/entitlements/seats')).json(),
  );
  expect(stored.saleUnitFactor ?? null).toBeNull();
  expect(stored.unitSingular).toBe('seat');
});
