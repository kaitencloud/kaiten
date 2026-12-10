import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { EntitlementDetailDriver } from '../_support/drivers/entitlement-detail.driver';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import {
  createEntitlementsListModel,
  createThresholdEntitlementModel,
} from './entitlements.scenarios';

// The API replaces an entitlement on every PUT and stores 0 for a numeric one sent
// without `warningThresholdPercent` (the warning is off). Only an AI credit pool has an
// editor for it, so every update of another number echoes the stored value; without
// that, an edit of anything else would drop it. The mock behaves like the API, which
// is what makes these tests mean something.
test('keeps the early-warning threshold when another field is edited in place', async ({
  page,
}) => {
  const model = createThresholdEntitlementModel();
  const detail = new EntitlementDetailDriver(page);
  const writes = recordWrites(page, /^\/api\/entitlements\/api-calls$/);

  await installEntitlementAppMocks(page, model);
  await detail.goto('api-calls');
  await detail.expectLoaded('API Calls');
  // A number that is not a credit pool has no editor of the threshold.
  await expect(detail.fieldEditor('Edit warning threshold')).toHaveCount(0);

  await detail.editDescription('API calls included in every plan');

  await expectToast(page, 'Change saved: Description');
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).toMatchObject({
    description: 'API calls included in every plan',
    warningThresholdPercent: 80,
  });
  const stored = await page.evaluate(async () =>
    (await fetch('/api/entitlements/api-calls')).json(),
  );
  expect(stored.warningThresholdPercent).toBe(80);
});

test('keeps the early-warning threshold when the entitlement is renamed in place', async ({
  page,
}) => {
  const model = createThresholdEntitlementModel();

  await installEntitlementAppMocks(page, model);
  const detail = new EntitlementDetailDriver(page);
  await detail.goto('api-calls');
  // The title is a button named by the name it shows, and a button again once the
  // rename is saved and read back.
  await detail.renameFromTitle('API Calls', 'API calls (renamed)');

  const stored = await page.evaluate(async () =>
    (await fetch('/api/entitlements/api-calls')).json(),
  );
  expect(stored.name).toBe('API calls (renamed)');
  expect(stored.warningThresholdPercent).toBe(80);
});

// The API returns 0 for the threshold of every type, but refuses any threshold on a
// boolean or a config entitlement. Echoing that 0 back would fail every save of one.
test('renames a boolean entitlement in place, which carries no threshold', async ({
  page,
}) => {
  const model = createEntitlementsListModel();

  await installEntitlementAppMocks(page, model);
  const detail = new EntitlementDetailDriver(page);
  await detail.goto('advanced-analytics');
  // The title is a button named by the name it shows, and a button again once the
  // rename is saved and read back.
  await detail.renameFromTitle(
    'Advanced Analytics',
    'Advanced analytics (renamed)',
  );

  const stored = await page.evaluate(async () =>
    (await fetch('/api/entitlements/advanced-analytics')).json(),
  );
  expect(stored.name).toBe('Advanced analytics (renamed)');
});

test('saves the description of a boolean entitlement in place, with no threshold', async ({
  page,
}) => {
  const model = createEntitlementsListModel();
  const detail = new EntitlementDetailDriver(page);
  const writes = recordWrites(
    page,
    /^\/api\/entitlements\/advanced-analytics$/,
  );

  await installEntitlementAppMocks(page, model);
  await detail.goto('advanced-analytics');
  await detail.expectLoaded('Advanced Analytics');
  await detail.editDescription('Advanced dashboards');

  await expectToast(page, 'Change saved: Description');
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0].body).not.toHaveProperty('warningThresholdPercent');
  const stored = await page.evaluate(async () =>
    (await fetch('/api/entitlements/advanced-analytics')).json(),
  );
  expect(stored.description).toBe('Advanced dashboards');
});
