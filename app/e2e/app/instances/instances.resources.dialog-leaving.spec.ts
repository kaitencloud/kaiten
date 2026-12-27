import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import { holdRequests } from '../_support/assertions/requests';
import { InstanceBillingDriver } from '../_support/drivers/instance-billing.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { InstanceResourcesDriver } from '../_support/drivers/instance-resources.driver';
import { UsageHistoryDriver } from '../_support/drivers/usage-history.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { createSubscriptionsModel } from '../billing/billing.scenarios';
import { createResourcesInstancesModel } from './instances.scenarios';

// How a person leaves the resources of an entitlement that counts per resource. It is a drawer that
// a search parameter of the Entitlements tab opens (`?resources=<entitlement>`), over whichever
// page of the tab the person is on, and it writes nothing. It is left by going back to where it was
// opened from, so that the back button never opens a drawer that is done with: the tab, or the
// list of resources when it is the usage history of one of them that is left. A drawer opened by
// its address alone has nothing of the console below it: it takes the place of its own entry with
// the page it stands over, which these specs open at the tab, without the parameter. A link that
// names no entitlement that counts per resource is dropped by the page, not left by the person. A
// drawer that is closed while the page the person went back to is still loading leaves them on
// that page: nothing goes back a second time.

const INSTANCE = '/customers/instances/nagare-production';
const TAB = `${INSTANCE}/entitlements`;
const BILLING = `${INSTANCE}/billing`;
const ENTITLEMENT = 'sources-per-competitor';
const NAME = 'Sources per competitor';

type Way = 'Close' | 'Escape' | 'Outside';

const WAYS: readonly Way[] = ['Close', 'Escape', 'Outside'];

/** The Entitlements tab, reached from the Overview of the instance: the Overview is below it. */
async function arriveOnTheTab(page: Page) {
  const detail = new InstanceDetailDriver(page);

  await arriveFromAnotherPage(page, INSTANCE, async () => {
    await detail.openTab('Entitlements & Usage');
    await expect(page).toHaveURL(TAB);
  });
  await expect(new InstanceResourcesDriver(page).summary(NAME)).toBeVisible();
}

/** Presses the drawer's button, the Escape key or the overlay beside it. */
async function press(page: Page, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Outside') {
    await new InstanceResourcesDriver(page).pressOutside();
  } else {
    await new InstanceResourcesDriver(page)
      .drawer()
      .getByRole('button', { name: 'Close' })
      .first()
      .click();
  }
}

/** Closes the drawer by its button, the Escape key or a press outside it, and waits for it to be gone. */
async function close(page: Page, way: Way) {
  await press(page, way);
  await expect(new InstanceResourcesDriver(page).drawer()).toHaveCount(0);
}

test.describe('the resources of an entitlement, opened from its row', () => {
  test.beforeEach(async ({ page }) => {
    await installInstanceAppMocks(page, createResourcesInstancesModel());
  });

  for (const way of WAYS) {
    test(`are left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const resources = new InstanceResourcesDriver(page);
      await arriveOnTheTab(page);
      await resources.open(NAME);
      await expect(page).toHaveURL(`${TAB}?resources=${ENTITLEMENT}`);

      await close(page, way);

      await expect(page).toHaveURL(TAB);
      await expect(resources.summary(NAME)).toBeVisible();
      await expect(resources.summary(NAME)).toBeFocused();
      await expectBackLeavesFor(page, INSTANCE);
      await new InstanceDetailDriver(page).expectLoaded('Nagare Production');
    });
  }

  test('lead to the usage history of a resource, which is left for the list, and the list is left for the tab', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    const resources = new InstanceResourcesDriver(page);
    await arriveOnTheTab(page);
    await resources.open(NAME);
    await resources.loadMore().click();
    await expect(resources.rows()).toHaveCount(60);
    await resources.historyLink(NAME, 'stigg').click();
    await expect(page).toHaveURL(
      `${TAB}?history=${ENTITLEMENT}&resource=stigg`,
    );
    await expect(history.drawer()).toBeVisible();
    // The drawer that took the place of another has the focus.
    await expect(history.drawer().locator(':focus')).toHaveCount(1);

    await history
      .drawer()
      .getByRole('button', { name: 'Close' })
      .first()
      .click();

    // The history was opened from the list, which is where the back button leads.
    await expect(history.drawer()).toHaveCount(0);
    await expect(page).toHaveURL(`${TAB}?resources=${ENTITLEMENT}`);
    await expect(resources.drawer()).toBeVisible();
    await expect(resources.drawer().locator(':focus')).toHaveCount(1);
    await close(page, 'Close');
    await expect(page).toHaveURL(TAB);
    await expect(resources.summary(NAME)).toBeFocused();
    await expectBackLeavesFor(page, INSTANCE);
    await new InstanceDetailDriver(page).expectLoaded('Nagare Production');
  });
});

test.describe('the resources of an entitlement, opened on the tab reached from the Billing tab', () => {
  test.beforeEach(async ({ page }) => {
    await installBillingAppMocks(page, createSubscriptionsModel());
    await installInstanceAppMocks(page, createResourcesInstancesModel());
  });

  for (const way of ['Close', 'Escape'] as const) {
    test(`are closed with ${way} while the Billing tab, which the person went back to, is still loading: the person stays on that tab`, async ({
      page,
    }) => {
      const billing = new InstanceBillingDriver(page);
      const detail = new InstanceDetailDriver(page);
      const resources = new InstanceResourcesDriver(page);
      await arriveFromAnotherPage(page, INSTANCE, async () => {
        await detail.openTab('Billing');
        await expect(page).toHaveURL(BILLING);
      });
      await detail.openTab('Entitlements & Usage');
      await expect(page).toHaveURL(TAB);
      await resources.open(NAME);
      await expect(page).toHaveURL(`${TAB}?resources=${ENTITLEMENT}`);
      // The document is reloaded, so that it has read nothing of the Billing tab: going back to it
      // waits for the API.
      const tab = await holdRequests(page, {
        methods: ['GET'],
        pathname: /^\/api\/instances\/nagare-production\/billing$/,
      });
      await page.reload();
      await expect(resources.drawer()).toBeVisible();

      // The history menu of the browser: two entries back at once, from the drawer to the Billing tab.
      await page.evaluate(() => window.history.go(-2));
      await expect.poll(tab.reached).toBeGreaterThan(0);
      // The drawer is still drawn while that tab loads, and a person who has not seen the page
      // change closes it.
      await expect(resources.drawer()).toBeVisible();
      await press(page, way);

      // The tab loads: nothing took the person further back, and the drawer is gone with the page.
      await tab.release();
      await expect(billing.notSubscribed()).toBeVisible();
      await expect(resources.drawer()).toHaveCount(0);
      await expect(page).toHaveURL(BILLING);
      await expectBackLeavesFor(page, INSTANCE);
      await detail.expectLoaded('Nagare Production');
    });
  }
});

test.describe('the resources of an entitlement, opened by its address', () => {
  test.beforeEach(async ({ page }) => {
    await installInstanceAppMocks(page, createResourcesInstancesModel());
  });

  for (const way of WAYS) {
    test(`are left with ${way} for the tab, which is then the only entry of the console`, async ({
      page,
    }) => {
      const resources = new InstanceResourcesDriver(page);
      await resources.goto('nagare-production', `?resources=${ENTITLEMENT}`);
      await expect(resources.drawer()).toBeVisible();

      await close(page, way);

      await expect(page).toHaveURL(TAB);
      await expect(resources.summary(NAME)).toBeVisible();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Nagare Production' }),
      ).toBeFocused();
      await expectOnlyEntry(page);
    });
  }

  test('keep the other parameters of the address when they are left', async ({
    page,
  }) => {
    const resources = new InstanceResourcesDriver(page);
    await resources.goto(
      'nagare-production',
      `?resources=${ENTITLEMENT}&ref=mail`,
    );
    await expect(resources.drawer()).toBeVisible();

    await close(page, 'Close');

    await expect(page).toHaveURL(`${TAB}?ref=mail`);
    await expectOnlyEntry(page);
  });

  test('are dropped by the page, not left by the person, when the entitlement does not count per resource: the tab is its only entry', async ({
    page,
  }) => {
    const resources = new InstanceResourcesDriver(page);

    await resources.goto('nagare-production', '?resources=api-calls');

    await expect(page).toHaveURL(TAB);
    await expect(resources.drawer()).toHaveCount(0);
    await expect(resources.row('API calls')).toBeVisible();
    await expectOnlyEntry(page);
  });
});

test.describe('the usage history of one resource, opened by its address', () => {
  test.beforeEach(async ({ page }) => {
    await installInstanceAppMocks(page, createResourcesInstancesModel());
  });

  test('is left for the tab without the history and the resource, the other parameters being kept: the tab is then the only entry of the console', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    const resources = new InstanceResourcesDriver(page);
    await resources.goto(
      'nagare-production',
      `?history=${ENTITLEMENT}&resource=stigg&ref=mail`,
    );
    await expect(history.drawer()).toBeVisible();

    await history.close();

    await expect(page).toHaveURL(`${TAB}?ref=mail`);
    await expect(resources.summary(NAME)).toBeVisible();
    await expectOnlyEntry(page);
  });
});
