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
import { DeploymentZoneDialogDriver } from '../_support/drivers/deployment-zone-dialog.driver';
import { ReleaseDetailDriver } from '../_support/drivers/release-detail.driver';
import { ReleaseListDriver } from '../_support/drivers/release-list.driver';
import { ReleaseManagementTabsDriver } from '../_support/drivers/release-management-tabs.driver';
import { installReleaseManagementAppMocks } from '../_support/mocks/install-release-management-app-mocks';
import {
  createDeploymentFlowModel,
  createSupersededReleaseModel,
} from './release-management.scenarios';

// How a person leaves the dialog that deploys a release to a zone they pick. It has an address of
// its own, over the page of the release, and is left by going back to where it was opened from, so
// that a dialog opened from a tab of the release returns to that tab and the back button never
// opens a dialog that is done with. A dialog opened by its address alone has nothing below it: it
// takes the place of its own entry with the page of the release. A write that is on its way when
// the back button is pressed leaves the person where they went, and a dialog that is left twice
// before the browser has gone back is left once.

const WRITES = /^\/api\/deployment-zones(\/.*)?$/;

const DEPLOYMENTS = '/releases/deployments';
const RELEASE = '/releases/release-1-4-0';
const ZONES_TAB = `${RELEASE}/deployment-zones`;
// A release that runs nowhere: its tab of zones offers the dialog too.
const PLANNED = '/releases/release-1-6-0';
const COMPONENTS = '/releases/components';

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

/** The page of the release, reached by its row in the list of deployments: that list is below it. */
async function arriveOnTheRelease(page: Page, version = 'v1.4.0') {
  const list = new ReleaseListDriver(page);

  await arriveFromAnotherPage(page, DEPLOYMENTS, () =>
    list.openRelease(version),
  );
  await new ReleaseDetailDriver(page).expectLoaded(version);
}

/** The tab of the zones of the release, reached from its Overview: the Overview is below it. */
async function arriveOnTheTab(
  page: Page,
  release = RELEASE,
  version = 'v1.4.0',
) {
  const detail = new ReleaseDetailDriver(page);

  await arriveFromAnotherPage(page, release, () =>
    detail.openDeploymentZonesTab(),
  );
  await expect(page).toHaveURL(`${release}/deployment-zones`);
  await detail.expectLoaded(version);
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

test.describe('the dialog that deploys a release, opened from the Overview of the release', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the Overview, and the back button leaves the release for the list`, async ({
      page,
    }) => {
      const detail = new ReleaseDetailDriver(page);
      const dialog = new DeploymentZoneDialogDriver(page);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await arriveOnTheRelease(page);
      await detail.openDeployDialog();
      await dialog.expectDialogOpen('Deploy v1.4.0');
      await expect(page).toHaveURL(`${RELEASE}/deploy`);

      await close(page, dialog, way);

      await expect(page).toHaveURL(RELEASE);
      await detail.expectLoaded('v1.4.0');
      await expectBackLeavesFor(page, DEPLOYMENTS);
    });
  }

  test('is left by a save for the Overview, and the back button leaves the release for the list', async ({
    page,
  }) => {
    const detail = new ReleaseDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheRelease(page);
    await detail.openDeployDialog();
    await dialog.chooseZone('Sandbox');

    await dialog.deployButton().click();

    await expectToast(page, 'Release deployed successfully');
    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(RELEASE);
    await detail.expectLoaded('v1.4.0');
    expect(writes).toHaveLength(1);
    await expectBackLeavesFor(page, DEPLOYMENTS);
  });
});

test.describe('the dialog that deploys a release, opened from the tab of its zones', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the Overview`, async ({
      page,
    }) => {
      const detail = new ReleaseDetailDriver(page);
      const dialog = new DeploymentZoneDialogDriver(page);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await arriveOnTheTab(page);
      await detail.openDeployDialog();
      await dialog.expectDialogOpen('Deploy v1.4.0');
      await expect(page).toHaveURL(`${RELEASE}/deploy`);

      await close(page, dialog, way);

      // The dialog is drawn over the release, and the person comes back to the tab they were on.
      await expect(page).toHaveURL(ZONES_TAB);
      await detail.expectLinkedZoneVisible('Production EU');
      await expectBackLeavesFor(page, RELEASE);
    });
  }

  test('is left by a save for the tab, which shows the zone the release runs in, and the back button leaves the tab for the Overview', async ({
    page,
  }) => {
    const detail = new ReleaseDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheTab(page);
    await detail.openDeployDialog();
    await dialog.chooseZone('Sandbox');

    await dialog.deployButton().click();

    await expectToast(page, 'Release deployed successfully');
    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(ZONES_TAB);
    await detail.expectLinkedZoneVisible('Sandbox');
    await expectBackLeavesFor(page, RELEASE);
  });

  test('is left with Cancel for the tab when it is opened by the call of a tab that lists no zone', async ({
    page,
  }) => {
    const detail = new ReleaseDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(
      page,
      createSupersededReleaseModel(),
    );
    await arriveOnTheTab(page, PLANNED, 'v1.6.0');
    await detail.openDeployDialogFromTheEmptyTab();
    await dialog.expectDialogOpen('Deploy v1.6.0');
    await expect(page).toHaveURL(`${PLANNED}/deploy`);

    await close(page, dialog, 'Cancel');

    await expect(page).toHaveURL(`${PLANNED}/deployment-zones`);
    await expectBackLeavesFor(page, PLANNED);
  });
});

test.describe('the dialog that deploys a release, opened by its address', () => {
  test('is left with Cancel for the page of the release, which is then the only entry of the console', async ({
    page,
  }) => {
    const detail = new ReleaseDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await page.goto(`${RELEASE}/deploy`);
    await dialog.expectDialogOpen('Deploy v1.4.0');

    await close(page, dialog, 'Cancel');

    await expect(page).toHaveURL(RELEASE);
    await detail.expectLoaded('v1.4.0');
    await expectOnlyEntry(page);
  });

  test('is left by a save for the page of the release, which is then the only entry of the console', async ({
    page,
  }) => {
    const detail = new ReleaseDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await page.goto(`${RELEASE}/deploy`);
    await dialog.chooseZone('Sandbox');

    await dialog.deployButton().click();

    await expectToast(page, 'Release deployed successfully');
    await expect(page).toHaveURL(RELEASE);
    await detail.expectLoaded('v1.4.0');
    await dialog.expectDialogClosed();
    await expectOnlyEntry(page);
  });
});

// Addresses that the router matches as the route's own, and that the route does not write.
const ODD_ADDRESSES = [
  { how: 'in other capitals', path: '/Releases/release-1-4-0/Deploy' },
  { how: 'with two slashes at the end', path: `${RELEASE}/deploy//` },
] as const;

for (const { how, path } of ODD_ADDRESSES) {
  test.describe(`the dialog that deploys a release, opened by an address typed ${how}, which the router matches as well`, () => {
    test('is left with Cancel for the page of the release, then by a save that is sent once', async ({
      page,
    }) => {
      const detail = new ReleaseDetailDriver(page);
      const dialog = new DeploymentZoneDialogDriver(page);
      const writes = recordWrites(page, WRITES);
      await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
      await page.goto(path);
      await dialog.expectDialogOpen('Deploy v1.4.0');
      await close(page, dialog, 'Cancel');
      await expect(page).toHaveURL(RELEASE);
      await detail.expectLoaded('v1.4.0');

      await page.goto(path);
      await dialog.chooseZone('Sandbox');
      await dialog.deployButton().click();

      await expectToast(page, 'Release deployed successfully');
      await expect(page).toHaveURL(RELEASE);
      await dialog.expectDialogClosed();
      expect(writes).toHaveLength(1);
    });
  });
}

test.describe('the dialog that deploys a release, left twice before the browser has gone back', () => {
  test('is left once by a Cancel pressed twice in one task: the page before the tab is still one step back', async ({
    page,
  }) => {
    const detail = new ReleaseDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    await arriveOnTheTab(page);
    await detail.openDeployDialog();
    await dialog.expectDialogOpen('Deploy v1.4.0');

    await pressTwiceInOneFrame(dialog.cancelButton());

    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(ZONES_TAB);
    await expectBackLeavesFor(page, RELEASE);
  });
});

test.describe('a deploy from the dialog that deploys a release that is on its way', () => {
  test('leaves the person on the tab when the back button is pressed before the answer, which still tells them: a toast, and the zone in the tab', async ({
    page,
  }) => {
    const detail = new ReleaseDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    const writes = recordWrites(page, WRITES);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, {
      ms: 1500,
      pathname: /^\/api\/deployment-zones\/sandbox$/,
    });
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    // The Overview is below the tab: the back button could lead further than the tab.
    await arriveOnTheTab(page);
    await detail.openDeployDialog();
    await dialog.chooseZone('Sandbox');
    await dialog.deployButton().click();

    await page.goBack();

    await dialog.expectDialogClosed();
    await expect(page).toHaveURL(ZONES_TAB);
    // The answer comes: the tab shows the zone, and the person is still on it.
    await expectToast(page, 'Release deployed successfully');
    await detail.expectLinkedZoneVisible('Sandbox');
    await expect(page).toHaveURL(ZONES_TAB);
    await dialog.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });

  test('leaves the person on the page they went back to when the answer comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const detail = new ReleaseDetailDriver(page);
    const dialog = new DeploymentZoneDialogDriver(page);
    const writes = recordWrites(page, WRITES);
    await installReleaseManagementAppMocks(page, createDeploymentFlowModel());
    // The components, the list of releases by its tab, then a release by its row: three pages
    // below the dialog.
    await arriveFromAnotherPage(page, COMPONENTS, () =>
      new ReleaseManagementTabsDriver(page).openReleases(),
    );
    await new ReleaseListDriver(page).openRelease('v1.4.0');
    await detail.expectLoaded('v1.4.0');
    await detail.openDeployDialog();
    await dialog.expectDialogOpen('Deploy v1.4.0');
    // The document is reloaded, so that it has read nothing of the components: going back to
    // their page waits for the API.
    const deploy = await holdRequests(page, {
      pathname: /^\/api\/deployment-zones\/sandbox$/,
    });
    const componentsPage = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/components$/,
    });
    await page.reload();
    await dialog.expectDialogOpen('Deploy v1.4.0');
    await dialog.chooseZone('Sandbox');
    await dialog.deployButton().click();
    await expect.poll(deploy.reached).toBe(1);

    // Back to the page of the components, which waits for the API.
    await page.evaluate(() => window.history.go(-3));
    await expect.poll(componentsPage.reached).toBeGreaterThan(0);

    // The answer comes while that page loads: nothing takes the person to the release.
    await deploy.release();
    await expectToast(page, 'Release deployed successfully');
    await expect(page).toHaveURL(COMPONENTS);
    await componentsPage.release();
    await expect(page).toHaveURL(COMPONENTS);
    await dialog.expectDialogClosed();
    expect(writes).toHaveLength(1);
  });
});
