import type { Page } from '@playwright/test';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  delayRequests,
  holdRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { DeploymentZoneDetailDriver } from '../_support/drivers/deployment-zone-detail.driver';
import { DeploymentZoneDialogDriver } from '../_support/drivers/deployment-zone-dialog.driver';
import { DeploymentZonesListDriver } from '../_support/drivers/deployment-zones-list.driver';
import { ReleaseManagementTabsDriver } from '../_support/drivers/release-management-tabs.driver';
import { installReleaseManagementAppMocks } from '../_support/mocks/install-release-management-app-mocks';
import {
  createDeploymentFlowModel,
  createNumericSlugZoneModel,
} from './release-management.scenarios';

// How a person leaves the dialogs of the deployment zones: the one that creates a zone, the one
// that changes it and the one that deploys a release to it. Each has an address of its own and is
// drawn over the list of zones, and is left by going back to where it was opened from, so that the
// back button never opens a dialog that is done with. The edit and the deploy of a zone are opened
// from the list and from the page of the zone: the page of the zone is where they return to when
// they were opened from it, though they are drawn over the list. A dialog opened by its address
// alone has nothing below it: it takes the place of its own entry with the list. A write that is
// on its way when the back button is pressed leaves the person where they went, and a dialog that
// is left twice before the browser has gone back is left once.

const WRITES = /^\/api\/deployment-zones(\/.*)?$/;

const RELEASES = '/releases';
const COMPONENTS = '/releases/components';
const LIST = '/releases/deployment-zones';
const EU = `${LIST}/production-eu`;

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

/** The list, reached by its tab from the releases: that page is below it. */
async function arriveOnTheList(page: Page) {
  const tabs = new ReleaseManagementTabsDriver(page);

  await arriveFromAnotherPage(page, RELEASES, () => tabs.openDeploymentZones());
  await new DeploymentZonesListDriver(page).expectLoaded();
}

/**
 * The list, reached from the page of the components by the tab of the zones: that page is below
 * it, and a document reloaded on a dialog over the list has read nothing of it.
 */
async function arriveOnTheListFromTheComponents(page: Page) {
  const tabs = new ReleaseManagementTabsDriver(page);

  await arriveFromAnotherPage(page, COMPONENTS, () =>
    tabs.openDeploymentZones(),
  );
  await new DeploymentZonesListDriver(page).expectLoaded();
}

/** The page of the zone, reached by its row in the list: the list is below it. */
async function arriveOnTheZone(page: Page) {
  const list = new DeploymentZonesListDriver(page);

  await arriveFromAnotherPage(page, LIST, () => list.openZone('Production EU'));
  await new DeploymentZoneDetailDriver(page).expectLoaded('Production EU');
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key, and waits for it to be gone. */
async function close(page: Page, dialog: DeploymentZoneDialogDriver, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await dialog.closeButton().click();
  } else {
    await dialog.cancelButton().click();
  }
  await dialog.expectDialogClosed();
}

test.describe('the dialog that creates a deployment zone, opened from the list', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const dialog = new DeploymentZoneDialogDriver(page);
      const list = new DeploymentZonesListDriver(page);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await arriveOnTheList(page);
      await list.openCreateDialog();
      await dialog.expectDialogOpen('Create Deployment Zone');
      await expect(page).toHaveURL(`${LIST}/new`);

      await close(page, dialog, way);

      await expect(page).toHaveURL(LIST);
      await list.expectLoaded();
      await expectBackLeavesFor(page, RELEASES);
    });
  }

  test('is left by a save for the list, which shows the zone created, and the back button leaves the list for the page before it', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();
    await dialog.fillDetails({
      description: 'Edge cluster for the demo',
      name: 'Demo Edge',
    });

    await dialog.createButton().click();

    await expectToast(page, 'Deployment zone created successfully');
    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectZoneVisible('Demo Edge');
    expect(writes).toHaveLength(1);
    // The creation is not in the history: the list is there once.
    await expectBackLeavesFor(page, RELEASES);
  });
});

test.describe('the dialog that changes a deployment zone, opened from the list', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const dialog = new DeploymentZoneDialogDriver(page);
      const list = new DeploymentZonesListDriver(page);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await arriveOnTheList(page);
      await list.openEditDialog('Production EU');
      await dialog.expectDialogOpen('Edit Deployment Zone');
      await expect(page).toHaveURL(`${EU}/edit`);

      await close(page, dialog, way);

      await expect(page).toHaveURL(LIST);
      await list.expectLoaded();
      await expectBackLeavesFor(page, RELEASES);
    });
  }

  test('is left by a save for the list, which shows what was saved, and the back button leaves the list for the page before it', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheList(page);
    await list.openEditDialog('Production EU');
    await dialog.expectDialogOpen('Edit Deployment Zone');
    await dialog.fillDetails({ name: 'Production EU West' });

    await dialog.updateButton().click();

    await expectToast(page, 'Deployment zone updated successfully');
    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectZoneVisible('Production EU West');
    await expectBackLeavesFor(page, RELEASES);
  });
});

test.describe('the dialog that changes a deployment zone, opened from the page of the zone', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the page of the zone, and the back button leaves that page for the list`, async ({
      page,
    }) => {
      const detail = new DeploymentZoneDetailDriver(page);
      const dialog = new DeploymentZoneDialogDriver(page);
      const list = new DeploymentZonesListDriver(page);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await arriveOnTheZone(page);
      await detail.openEditDialog();
      await dialog.expectDialogOpen('Edit Deployment Zone');
      await expect(page).toHaveURL(`${EU}/edit`);

      await close(page, dialog, way);

      // The dialog is drawn over the list, and the person comes back to where they were.
      await expect(page).toHaveURL(EU);
      await detail.expectLoaded('Production EU');
      await expectBackLeavesFor(page, LIST);
      await list.expectLoaded();
    });
  }

  test('is left by a save for the page of the zone, which shows what was saved, and the back button leaves that page for the list, which shows it as well', async ({
    page,
  }) => {
    const detail = new DeploymentZoneDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheZone(page);
    await detail.openEditDialog();
    await dialog.fillDetails({
      description: 'European production, canary on',
      name: 'Production EU West',
    });

    await dialog.updateButton().click();

    await expectToast(page, 'Deployment zone updated successfully');
    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(EU);
    await detail.expectLoaded('Production EU West');
    await detail.expectDescriptionVisible('European production, canary on');
    await expectBackLeavesFor(page, LIST);
    await list.expectZoneVisible('Production EU West');
  });
});

test.describe('the dialog that deploys a release to a zone, opened from the list', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the list, and the back button leaves the list for the page before it`, async ({
      page,
    }) => {
      const dialog = new DeploymentZoneDialogDriver(page);
      const list = new DeploymentZonesListDriver(page);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await arriveOnTheList(page);
      await list.openDeployDialog('Production EU');
      await dialog.expectDialogOpen('Deploy a release to Production EU');
      await expect(page).toHaveURL(`${EU}/deploy`);

      await close(page, dialog, way);

      await expect(page).toHaveURL(LIST);
      await list.expectLoaded();
      await expectBackLeavesFor(page, RELEASES);
    });
  }

  test('is left by a save for the list, which shows the release deployed, and the back button leaves the list for the page before it', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheList(page);
    await list.openDeployDialog('Production EU');
    await dialog.chooseRelease(/v1\.5\.0-rc1/);

    await dialog.deployButton().click();

    await expectToast(page, 'Release deployed successfully');
    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await expect(list.zoneRow('Production EU')).toContainText('v1.5.0-rc1');
    await expectBackLeavesFor(page, RELEASES);
  });
});

test.describe('the dialog that deploys a release to a zone, opened from the page of the zone', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the page of the zone, and the back button leaves that page for the list`, async ({
      page,
    }) => {
      const detail = new DeploymentZoneDetailDriver(page);
      const dialog = new DeploymentZoneDialogDriver(page);
      const list = new DeploymentZonesListDriver(page);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await arriveOnTheZone(page);
      await detail.openDeployDialog();
      await dialog.expectDialogOpen('Deploy a release to Production EU');
      await expect(page).toHaveURL(`${EU}/deploy`);

      await close(page, dialog, way);

      await expect(page).toHaveURL(EU);
      await detail.expectLoaded('Production EU');
      await expectBackLeavesFor(page, LIST);
      await list.expectLoaded();
    });
  }

  test('is left by a save for the page of the zone, which shows the release deployed, and the back button leaves that page for the list, which shows it as well', async ({
    page,
  }) => {
    const detail = new DeploymentZoneDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheZone(page);
    await detail.openDeployDialog();
    await dialog.chooseRelease(/v1\.5\.0-rc1/);

    await dialog.deployButton().click();

    await expectToast(page, 'Release deployed successfully');
    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(EU);
    await detail.expectLoaded('Production EU');
    await detail.expectCurrentReleaseVisible('v1.5.0-rc1');
    await expectBackLeavesFor(page, LIST);
    await expect(list.zoneRow('Production EU')).toContainText('v1.5.0-rc1');
  });
});

test.describe('a dialog of the deployment zones opened by its address', () => {
  test('that creates a zone is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await page.goto(`${LIST}/new`);
    await dialog.expectDialogOpen('Create Deployment Zone');

    await close(page, dialog, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new DeploymentZonesListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that creates a zone is left by a save for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await page.goto(`${LIST}/new`);
    await dialog.fillDetails({
      description: 'Edge cluster for the demo',
      name: 'Demo Edge',
    });

    await dialog.createButton().click();

    await expectToast(page, 'Deployment zone created successfully');
    await expect(page).toHaveURL(LIST);
    await new DeploymentZonesListDriver(page).expectZoneVisible('Demo Edge');
    await dialog.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that changes a zone is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await page.goto(`${EU}/edit`);
    await dialog.expectDialogOpen('Edit Deployment Zone');

    await close(page, dialog, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new DeploymentZonesListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that changes a zone is left by a save for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await page.goto(`${EU}/edit`);
    await dialog.fillDetails({ name: 'Production EU West' });

    await dialog.updateButton().click();

    await expectToast(page, 'Deployment zone updated successfully');
    await expect(page).toHaveURL(LIST);
    await new DeploymentZonesListDriver(page).expectZoneVisible(
      'Production EU West',
    );
    await dialog.expectDialogClosed();
    await expectOnlyEntry(page);
  });

  test('that deploys a release is left with Cancel for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await page.goto(`${EU}/deploy`);
    await dialog.expectDialogOpen('Deploy a release to Production EU');

    await close(page, dialog, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new DeploymentZonesListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that deploys a release is left by a save for the list, which is then the only entry of the console', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await page.goto(`${EU}/deploy`);
    await dialog.chooseRelease(/v1\.5\.0-rc1/);

    await dialog.deployButton().click();

    await expectToast(page, 'Release deployed successfully');
    await expect(page).toHaveURL(LIST);
    await expect(
      new DeploymentZonesListDriver(page).zoneRow('Production EU'),
    ).toContainText('v1.5.0-rc1');
    await dialog.expectDialogClosed();
    await expectOnlyEntry(page);
  });
});

test.describe('the dialogs of a zone whose slug reads as a number', () => {
  const NUMERIC = `${LIST}/2024`;

  test('that changes the zone is left with Cancel for the list when it is opened from the list', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    await installReleaseManagementAppMocks(page, createNumericSlugZoneModel());
    await arriveOnTheList(page);
    await list.openEditDialog('Edge 2024');
    await dialog.expectDialogOpen('Edit Deployment Zone');
    await expect(page).toHaveURL(`${NUMERIC}/edit`);

    await close(page, dialog, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await expectBackLeavesFor(page, RELEASES);
  });

  test('that changes the zone is left with Cancel for the list, which is then the only entry of the console, when its address is opened', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createNumericSlugZoneModel());
    await page.goto(`${NUMERIC}/edit`);
    await dialog.expectDialogOpen('Edit Deployment Zone');

    await close(page, dialog, 'Cancel');

    await expect(page).toHaveURL(LIST);
    await new DeploymentZonesListDriver(page).expectLoaded();
    await expectOnlyEntry(page);
  });

  test('that deploys a release is left by a save for the page of the zone, which shows the release deployed, when it is opened from there', async ({
    page,
  }) => {
    const detail = new DeploymentZoneDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    await installReleaseManagementAppMocks(page, createNumericSlugZoneModel());
    await arriveFromAnotherPage(page, LIST, () => list.openZone('Edge 2024'));
    await detail.expectLoaded('Edge 2024');
    await detail.openDeployDialog();
    await dialog.chooseRelease(/v1\.5\.0-rc1/);

    await dialog.deployButton().click();

    await expectToast(page, 'Release deployed successfully');
    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(NUMERIC);
    await detail.expectLoaded('Edge 2024');
    await detail.expectCurrentReleaseVisible('v1.5.0-rc1');
    await expectBackLeavesFor(page, LIST);
  });
});

// Addresses that the router matches as the route's own, and that the route does not write.
const ODD_ADDRESSES = [
  {
    how: 'in other capitals',
    paths: {
      create: '/Releases/Deployment-Zones/New',
      deploy: '/Releases/Deployment-Zones/production-eu/Deploy',
      edit: '/Releases/Deployment-Zones/production-eu/Edit',
    },
  },
  {
    how: 'with two slashes at the end',
    paths: {
      create: `${LIST}/new//`,
      deploy: `${EU}/deploy//`,
      edit: `${EU}/edit//`,
    },
  },
] as const;

for (const { how, paths } of ODD_ADDRESSES) {
  test.describe(`a dialog of the deployment zones opened by an address typed ${how}, which the router matches as well`, () => {
    test('that creates a zone is left with Cancel for the list, then by a save that is sent once, and the list is the only entry of the console', async ({
      page,
    }) => {
      const dialog = new DeploymentZoneDialogDriver(page);
      const writes = recordWrites(page, WRITES);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await page.goto(paths.create);
      await dialog.expectDialogOpen('Create Deployment Zone');
      await close(page, dialog, 'Cancel');
      await expect(page).toHaveURL(LIST);

      await page.goto(paths.create);
      await dialog.fillDetails({
        description: 'Edge cluster for the demo',
        name: 'Demo Edge',
      });
      await dialog.createButton().click();

      await expectToast(page, 'Deployment zone created successfully');
      await expect(page).toHaveURL(LIST);
      await dialog.expectDialogClosed();
      expect(writes).toHaveLength(1);
    });

    test('that changes a zone is left with Cancel for the list, then by a save that is sent once', async ({
      page,
    }) => {
      const dialog = new DeploymentZoneDialogDriver(page);
      const writes = recordWrites(page, WRITES);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await page.goto(paths.edit);
      await dialog.expectDialogOpen('Edit Deployment Zone');
      await close(page, dialog, 'Cancel');
      await expect(page).toHaveURL(LIST);

      await page.goto(paths.edit);
      await dialog.fillDetails({ name: 'Production EU West' });
      await dialog.updateButton().click();

      await expectToast(page, 'Deployment zone updated successfully');
      await expect(page).toHaveURL(LIST);
      await dialog.expectDialogClosed();
      expect(writes).toHaveLength(1);
    });

    test('that deploys a release is left with Cancel for the list, which is then the only entry of the console', async ({
      page,
    }) => {
      const dialog = new DeploymentZoneDialogDriver(page);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await page.goto(paths.deploy);
      await dialog.expectDialogOpen('Deploy a release to Production EU');

      await close(page, dialog, 'Cancel');

      await expect(page).toHaveURL(LIST);
      await new DeploymentZonesListDriver(page).expectLoaded();
      await expectOnlyEntry(page);
    });
  });
}

test.describe('a dialog of the deployment zones that is left twice before the browser has gone back', () => {
  test('that creates a zone is left once by a Cancel pressed twice in one task: the page before the list is still one step back', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheList(page);
    await list.openCreateDialog();
    await dialog.expectDialogOpen('Create Deployment Zone');

    await pressTwiceInOneFrame(dialog.cancelButton());

    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    await expectBackLeavesFor(page, RELEASES);
  });

  test('that deploys a release is left once by a Cancel pressed twice in one task: the page of the zone is still one step back', async ({
    page,
  }) => {
    const detail = new DeploymentZoneDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheZone(page);
    await detail.openDeployDialog();
    await dialog.expectDialogOpen('Deploy a release to Production EU');

    await pressTwiceInOneFrame(dialog.cancelButton());

    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(EU);
    await detail.expectLoaded('Production EU');
    await expectBackLeavesFor(page, LIST);
    await list.expectLoaded();
  });
});

test.describe('a write of a dialog of the deployment zones that is on its way', () => {
  test('leaves the person on the list when the back button is pressed before the answer of a creation, which still tells them: a toast, and the zone in the list', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, {
      ms: 1500,
      pathname: /^\/api\/deployment-zones$/,
    });
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await list.goto();
    await list.openCreateDialog();
    await dialog.fillDetails({
      description: 'Edge cluster for the demo',
      name: 'Demo Edge',
    });
    await dialog.createButton().click();

    await page.goBack();

    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    // The answer comes: nothing takes the person anywhere.
    await expectToast(page, 'Deployment zone created successfully');
    await list.expectZoneVisible('Demo Edge');
    await expect(page).toHaveURL(LIST);
    await dialog.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the page they went back to when the answer of a creation comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheListFromTheComponents(page);
    await list.openCreateDialog();
    // The document is reloaded, so that it has read nothing of the components: going back to
    // their page waits for the API.
    const creation = await holdRequests(page, {
      pathname: /^\/api\/deployment-zones$/,
    });
    const componentsPage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/components$/,
    });
    await page.reload();
    await dialog.expectDialogOpen('Create Deployment Zone');
    await dialog.fillDetails({
      description: 'Edge cluster for the demo',
      name: 'Demo Edge',
    });
    await dialog.createButton().click();
    await expect.poll(creation.reached).toBe(1);

    // Two pages back: the page of the components, which the list was reached from.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(componentsPage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the list.
    await creation.release();
    await expectToast(page, 'Deployment zone created successfully');
    await expect(page).toHaveURL(COMPONENTS);
    await componentsPage.release();
    await expect(page).toHaveURL(COMPONENTS);
    await dialog.expectDialogClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });

  test('leaves the person on the page they went back to when the answer of a deploy comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheListFromTheComponents(page);
    await list.openDeployDialog('Production EU');
    // The document is reloaded, so that it has read nothing of the components: going back to
    // their page waits for the API.
    const deploy = await holdRequests(page, {
      pathname: /^\/api\/deployment-zones\/production-eu$/,
    });
    const componentsPage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/components$/,
    });
    await page.reload();
    await dialog.expectDialogOpen('Deploy a release to Production EU');
    await dialog.chooseRelease(/v1\.5\.0-rc1/);
    await dialog.deployButton().click();
    await expect.poll(deploy.reached).toBe(1);

    // Two pages back: the page of the components, which the list was reached from.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(componentsPage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the list.
    await deploy.release();
    await expectToast(page, 'Release deployed successfully');
    await expect(page).toHaveURL(COMPONENTS);
    await componentsPage.release();
    await expect(page).toHaveURL(COMPONENTS);
    await dialog.expectDialogClosed();
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });

  test('leaves the person on the list when the back button is pressed before the answer of a deploy, which still tells them: a toast, and the release in the list', async ({
    page,
  }) => {
    const dialog = new DeploymentZoneDialogDriver(page);
    const list = new DeploymentZonesListDriver(page);
    const writes = recordWrites(page, WRITES);
    await delayRequests(page, {
      ms: 1500,
      pathname: /^\/api\/deployment-zones\/production-eu$/,
    });
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    // The page has an entry below the list: the back button could lead further than the list.
    await arriveOnTheList(page);
    await list.openDeployDialog('Production EU');
    await dialog.chooseRelease(/v1\.5\.0-rc1/);
    await dialog.deployButton().click();

    await page.goBack();

    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(LIST);
    await list.expectLoaded();
    // The answer comes: the list shows the release, and the person is still on it.
    await expectToast(page, 'Release deployed successfully');
    await expect(list.zoneRow('Production EU')).toContainText('v1.5.0-rc1');
    await expect(page).toHaveURL(LIST);
    await dialog.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });
});
