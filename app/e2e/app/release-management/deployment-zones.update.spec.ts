import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { DeploymentZoneDetailDriver } from '../_support/drivers/deployment-zone-detail.driver';
import { installReleaseManagementAppMocks } from '../_support/mocks/install-release-management-app-mocks';
import { createDeploymentZoneEditModel } from './release-management.scenarios';

// The values of a zone are edited in place on its Overview, each saved on its own. The
// update replaces the zone as a whole, so each one sends the zone as it stands with the one
// change, and never its release: a release is changed by a deployment alone.

const ZONE_WRITES = /^\/api\/deployment-zones\/production-eu$/;

// The zone of `createDeploymentZoneEditModel` as the update restates it.
const PRODUCTION_EU = {
  description: 'European production cluster',
  metadata: { cluster: 'prod-eu', region: 'eu-west-1' },
  name: 'Production EU',
  type: 'production',
};

test('updates a deployment zone in place on its page, and keeps the release it runs', async ({
  page,
}) => {
  const detail = new DeploymentZoneDetailDriver(page);
  const writes = recordWrites(page, ZONE_WRITES);

  await installReleaseManagementAppMocks(page, createDeploymentZoneEditModel());
  await page.goto('/releases/deployment-zones/production-eu');
  await detail.expectLoaded('Production EU');

  await detail.editField('Edit name', 'Production EU West');
  await expectToast(page, 'Change saved: Name');
  await detail.editField(
    'Edit description',
    'European production cluster with canary traffic enabled',
  );
  await expectToast(page, 'Change saved: Description');

  await expect.poll(() => writes.length).toBe(2);
  expect(writes.map(({ body, method }) => ({ body, method }))).toEqual([
    { body: { ...PRODUCTION_EU, name: 'Production EU West' }, method: 'PUT' },
    {
      body: {
        ...PRODUCTION_EU,
        description: 'European production cluster with canary traffic enabled',
        name: 'Production EU West',
      },
      method: 'PUT',
    },
  ]);

  await detail.expectLoaded('Production EU West');
  await detail.expectDescriptionVisible(
    'European production cluster with canary traffic enabled',
  );
  // No write sends `releaseId`, and the API reads an omitted one as "keep the current
  // release": the zone still runs v1.4.0.
  await detail.expectCurrentReleaseVisible('v1.4.0');
});

test('leads an old edit address and the old singular address to the page of the zone', async ({
  page,
}) => {
  const detail = new DeploymentZoneDetailDriver(page);

  await installReleaseManagementAppMocks(page, createDeploymentZoneEditModel());
  await page.goto('/releases/deployment-zones/production-eu/edit');
  await expect(page).toHaveURL('/releases/deployment-zones/production-eu');
  await detail.expectLoaded('Production EU');
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto('/releases/deployment-zone/production-eu');
  await expect(page).toHaveURL('/releases/deployment-zones/production-eu');
  await detail.expectLoaded('Production EU');
});
