import {
  expect,
  expectDialogClosed,
  expectToast,
  test,
} from '../_support/app-test';
import { DeploymentZoneDetailDriver } from '../_support/drivers/deployment-zone-detail.driver';
import { DeploymentZoneDialogDriver } from '../_support/drivers/deployment-zone-dialog.driver';
import { DeploymentZonesListDriver } from '../_support/drivers/deployment-zones-list.driver';
import { installReleaseManagementAppMocks } from '../_support/mocks/install-release-management-app-mocks';
import { createDeploymentZoneLifecycleModel } from './release-management.scenarios';

test('creates a deployment zone from its route-driven dialog, then deletes it', async ({
  page,
}) => {
  const model = createDeploymentZoneLifecycleModel();
  const list = new DeploymentZonesListDriver(page);
  const dialog = new DeploymentZoneDialogDriver(page);
  const detail = new DeploymentZoneDetailDriver(page);

  await installReleaseManagementAppMocks(page, model);
  await list.goto();
  await list.expectZoneAbsent('Staging APAC');

  await list.openCreateDialog();
  await expect(page).toHaveURL('/releases/deployment-zones/new');
  await expect(
    page.getByRole('heading', { name: 'Create Deployment Zone' }),
  ).toBeVisible();

  // The name fills the slug in as it is typed, and the zone needs a type and a description.
  await dialog.fillDetails({
    description: 'Asia-Pacific validation cluster',
    name: 'Staging APAC',
  });
  await expect(dialog.slugField()).toHaveValue('staging-apac');
  await dialog.chooseType('Staging');
  await dialog.createButton().click();

  await expectToast(page, 'Deployment zone created successfully');
  await expect(page).toHaveURL('/releases/deployment-zones');
  await expectDialogClosed(page);
  // The list shows it without a reload, and its page opens on what was typed.
  await list.expectZoneVisible('Staging APAC');
  await list.zoneRow('Staging APAC').getByRole('cell').first().click();
  await expect(page).toHaveURL('/releases/deployment-zones/staging-apac');
  await detail.expectLoaded('Staging APAC');
  await detail.expectDescriptionVisible('Asia-Pacific validation cluster');

  await list.goto();
  await list.deleteZone('Staging APAC');

  await expectToast(page, 'Deployment zone deleted successfully');
  await list.expectZoneAbsent('Staging APAC');
  await list.expectZoneVisible('Production EU');
  // Gone for good: a fresh read of the list does not bring it back.
  await list.goto();
  await list.expectZoneAbsent('Staging APAC');
  await list.expectZoneVisible('Production EU');
});
