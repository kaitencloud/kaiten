import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
} from '../_support/assertions/history';
import {
  holdRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { InstanceBillingDriver } from '../_support/drivers/instance-billing.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { UsageHistoryDriver } from '../_support/drivers/usage-history.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { InstanceAppModel } from '../_support/model/instance-app-model';
import { createSubscriptionsModel } from '../billing/billing.scenarios';
import { createBilledInstancesModel } from './instances.scenarios';

// How a person leaves the usage history of an entitlement of an instance. It is a drawer that a
// search parameter of the page opens (`?history=<entitlement>`), over whichever page of the tab
// the person is on, and it writes nothing. It is left by going back to where it was opened from, so
// that the back button never opens a drawer that is done with: the Entitlements tab, or the Billing
// tab when it was opened from the banner that says an invoice would be held. A drawer opened by its
// address alone has nothing of the console below it: it takes the place of its own entry with the
// page it stands over, which these specs open at the tab, without the parameter, and without the
// period that only lives with it. Its period is written with a replace, and a history that names no
// counter of the instance is dropped by the page, not left by the person. A drawer that is closed
// while the page the back button led to is still loading leaves the person on that page: nothing
// goes back a second time. A period chosen in it then is not written on that page's address.

const ACME = '/customers/instances/acme-production';
const TAB = `${ACME}/entitlements`;
const BILLING = `${ACME}/billing`;

type Way = 'Close' | 'Escape' | 'Outside';

const WAYS: readonly Way[] = ['Close', 'Escape', 'Outside'];

/** The Entitlements tab, reached from the Overview of the instance: the Overview is below it. */
async function arriveOnTheTab(page: Page) {
  const detail = new InstanceDetailDriver(page);

  await arriveFromAnotherPage(page, ACME, async () => {
    await detail.openTab('Entitlements & Usage');
    await expect(page).toHaveURL(TAB);
  });
  await expect(new UsageHistoryDriver(page).link('API Calls')).toBeVisible();
}

/** Presses the drawer's button, the Escape key or the overlay beside it. */
async function press(page: Page, way: Way) {
  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Outside') {
    await new UsageHistoryDriver(page).pressOutside();
  } else {
    await new UsageHistoryDriver(page)
      .drawer()
      .getByRole('button', { name: 'Close' })
      .first()
      .click();
  }
}

/** Closes the drawer by its button, the Escape key or a press outside it, and waits for it to be gone. */
async function close(page: Page, way: Way) {
  await press(page, way);
  await expect(new UsageHistoryDriver(page).drawer()).toHaveCount(0);
}

/** Installs the world, with the instances the spec reads: a slot keeps the first model it is given. */
async function installWorld(
  page: Page,
  instances = createBilledInstancesModel(),
) {
  await new UsageHistoryDriver(page).freezeTime();
  await installBillingAppMocks(page, createSubscriptionsModel());
  await installInstanceAppMocks(page, instances);
}

test.describe('the usage history, opened from the row of a counter', () => {
  test.beforeEach(async ({ page }) => {
    await installWorld(page);
  });

  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const history = new UsageHistoryDriver(page);
      await arriveOnTheTab(page);
      await history.open('API Calls');
      await expect(page).toHaveURL(`${TAB}?history=api-calls`);

      await close(page, way);

      await expect(page).toHaveURL(TAB);
      await expect(history.link('API Calls')).toBeVisible();
      await expect(history.link('API Calls')).toBeFocused();
      await expectBackLeavesFor(page, ACME);
      await new InstanceDetailDriver(page).expectLoaded('Acme Production');
    });
  }

  test('is left once by a Close pressed twice in one task: the page before the tab is still one step back', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await arriveOnTheTab(page);
    await history.open('API Calls');

    await pressTwiceInOneFrame(
      history.drawer().getByRole('button', { name: 'Close' }).first(),
    );

    await expect(history.drawer()).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectBackLeavesFor(page, ACME);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
  });

  test('takes its period away when it is left, and the back button leaves the tab for the page before it: the period piled up no entry', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await arriveOnTheTab(page);
    await history.open('API Calls');

    await history.setPeriod('2026-09-10', '2026-09-15');
    await expect
      .poll(() => new URL(page.url()).searchParams.get('from'))
      .toBe('2026-09-10T00:00:00.000Z');
    expect(new URL(page.url()).searchParams.get('to')).toBe(
      '2026-09-15T00:00:00.000Z',
    );

    await close(page, 'Close');

    await expect(page).toHaveURL(TAB);
    await expectBackLeavesFor(page, ACME);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
  });
});

test.describe('the usage history, opened from the Billing tab by the banner that says an invoice would be held', () => {
  test.beforeEach(async ({ page }) => {
    await installWorld(page);
  });

  test('is left for the Billing tab, and the back button leaves the Billing tab for the page before it', async ({
    page,
  }) => {
    const billing = new InstanceBillingDriver(page);
    const detail = new InstanceDetailDriver(page);
    const history = new UsageHistoryDriver(page);
    await arriveFromAnotherPage(page, ACME, async () => {
      await detail.openTab('Billing');
      await expect(page).toHaveURL(BILLING);
    });
    await billing
      .wouldHoldBanner()
      .getByRole('link', {
        name: 'See its usage history',
      })
      .click();
    await expect(page).toHaveURL(`${TAB}?history=api-calls`);
    await expect(history.drawer()).toBeVisible();

    await close(page, 'Close');

    // Where it was opened from, and not the tab it stands over.
    await expect(page).toHaveURL(BILLING);
    await expect(billing.wouldHoldBanner()).toBeVisible();
    await expect(
      billing
        .wouldHoldBanner()
        .getByRole('link', { name: 'See its usage history' }),
    ).toBeFocused();
    await expectBackLeavesFor(page, ACME);
    await detail.expectLoaded('Acme Production');
  });

  /**
   * The drawer, opened from the banner of the Billing tab, once the back button has led to that
   * tab and it is still loading. Answers the hold on the request the tab waits for. The date of
   * the page is frozen (`installWorld`), and the router reads it to know when its loading screen
   * takes the place of the drawer: the drawer stays drawn for as long as the request is held.
   */
  async function goBackToALoadingBillingTab(page: Page) {
    const billing = new InstanceBillingDriver(page);
    const detail = new InstanceDetailDriver(page);
    const history = new UsageHistoryDriver(page);
    await arriveFromAnotherPage(page, ACME, async () => {
      await detail.openTab('Billing');
      await expect(page).toHaveURL(BILLING);
    });
    await billing
      .wouldHoldBanner()
      .getByRole('link', { name: 'See its usage history' })
      .click();
    await expect(page).toHaveURL(`${TAB}?history=api-calls`);
    await expect(history.drawer()).toBeVisible();
    // The document is reloaded, so that it has read nothing of the Billing tab: going back to it
    // waits for the API.
    const tab = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/instances\/acme-production\/billing$/,
    });
    await page.reload();
    await expect(history.drawer()).toBeVisible();

    await page.goBack();
    await expect.poll(tab.reached).toBeGreaterThan(0);
    // The drawer is still drawn while that tab loads.
    await expect(history.drawer()).toBeVisible();

    return tab;
  }

  /** The tab loads: the person is on it, the drawer is gone with the page, and Back leaves it once. */
  async function expectTheBillingTab(page: Page) {
    await expect(
      new InstanceBillingDriver(page).wouldHoldBanner(),
    ).toBeVisible();
    await expect(new UsageHistoryDriver(page).drawer()).toHaveCount(0);
    await expect(page).toHaveURL(BILLING);
    await expectBackLeavesFor(page, ACME);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
  }

  for (const way of ['Close', 'Escape'] as const) {
    test(`is closed with ${way} while the Billing tab, which the back button led to, is still loading: the person stays on that tab`, async ({
      page,
    }) => {
      const tab = await goBackToALoadingBillingTab(page);

      // A person who has not seen the page change closes the drawer: nothing takes them further back.
      await press(page, way);

      await tab.release();
      await expectTheBillingTab(page);
    });
  }

  test('writes no period on the address of the Billing tab, which the back button led to, when one is chosen while that tab is still loading', async ({
    page,
  }) => {
    const tab = await goBackToALoadingBillingTab(page);

    await new UsageHistoryDriver(page).setFrom('2026-09-10');

    await expect(page).toHaveURL(BILLING);
    await tab.release();
    await expectTheBillingTab(page);
  });
});

test.describe('the usage history, opened by its address', () => {
  test.beforeEach(async ({ page }) => {
    await installWorld(page);
  });

  test('is left with its button for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await history.gotoEntitlements('acme-production', '?history=api-calls');
    await expect(history.drawer()).toBeVisible();

    await close(page, 'Close');

    await expect(page).toHaveURL(TAB);
    await expect(history.link('API Calls')).toBeVisible();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Acme Production' }),
    ).toBeFocused();
    await expectOnlyEntry(page);
  });

  test('is left with Escape for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await history.gotoEntitlements('acme-production', '?history=api-calls');
    await expect(history.drawer()).toBeVisible();

    await close(page, 'Escape');

    await expect(page).toHaveURL(TAB);
    await expectOnlyEntry(page);
  });

  test('takes its period away when it is left, for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await history.gotoEntitlements(
      'acme-production',
      '?history=api-calls&from=2026-09-20T00:00:00.000Z&to=2026-09-25T00:00:00.000Z',
    );
    await expect(history.drawer()).toBeVisible();
    await expect(history.rows()).toHaveCount(24);

    await close(page, 'Close');

    await expect(page).toHaveURL(TAB);
    await expectOnlyEntry(page);
  });

  test('is dropped by the page, not left by the person, when it names no counter of the instance: the tab is its only entry', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await history.gotoEntitlements(
      'acme-production',
      '?history=no-such-counter',
    );

    await expect(history.link('API Calls')).toBeVisible();
    await expect(page).toHaveURL(TAB);
    await expect(history.drawer()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});

// A slug that reads as a number is written between quotes by the router, which reads it back as the
// slug: the drawer is the one the address names, and it is left.
test.describe('the usage history of a counter whose slug reads as a number', () => {
  test.beforeEach(async ({ page }) => {
    const state = JSON.parse(
      JSON.stringify(createBilledInstancesModel().serializeForMsw()).replaceAll(
        'api-calls',
        '2024',
      ),
    ) as ReturnType<
      ReturnType<typeof createBilledInstancesModel>['serializeForMsw']
    >;
    await installWorld(page, InstanceAppModel.fromSerialized(state));
  });

  test('is left with its button for the tab, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await arriveOnTheTab(page);
    await history.open('API Calls');
    expect(new URL(page.url()).searchParams.get('history')).toBe('"2024"');

    await close(page, 'Close');

    await expect(page).toHaveURL(TAB);
    await expectBackLeavesFor(page, ACME);
    await new InstanceDetailDriver(page).expectLoaded('Acme Production');
  });

  test('is left with its button, when it is opened by its address, for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await history.gotoEntitlements('acme-production', '?history=%222024%22');
    await expect(history.drawer()).toBeVisible();

    await close(page, 'Close');

    await expect(page).toHaveURL(TAB);
    await expect(history.link('API Calls')).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('is opened by a slug typed without quotes, which the address then writes between them, and is left with its button for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const history = new UsageHistoryDriver(page);
    await history.gotoEntitlements('acme-production', '?history=2024');
    await expect(history.drawer()).toBeVisible();
    await expect(page).toHaveURL(`${TAB}?history=%222024%22`);

    await close(page, 'Close');

    await expect(page).toHaveURL(TAB);
    await expect(history.link('API Calls')).toBeVisible();
    await expectOnlyEntry(page);
  });
});
