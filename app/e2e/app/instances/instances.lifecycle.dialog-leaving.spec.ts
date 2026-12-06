import type { Page } from '@playwright/test';
import { expect, expectToast, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
  followInAnotherTab,
} from '../_support/assertions/history';
import {
  delayRequests,
  holdRequests,
  pressTwiceInOneFrame,
  recordWrites,
} from '../_support/assertions/requests';
import { InstanceBillingDriver } from '../_support/drivers/instance-billing.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { InstanceLifecycleDriver } from '../_support/drivers/instance-lifecycle.driver';
import {
  installBillingAppMocks,
  updateBillingAppMocks,
} from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import {
  createLifecycleBillingModel,
  createLifecycleInstancesModel,
} from '../billing/lifecycle-world';

// How a person leaves the three dialogs of the life of a subscription: the one that cancels it,
// the one that changes its plan and the one that changes its payment terms. Each is a route of
// its own over the Billing tab, left by going back to where it was opened from, so that the back
// button never opens a dialog that is done with and the tab is in the history once. A dialog
// opened by its address alone has nothing of the console below it: it takes the place of its own
// entry with the tab. The dialog that cancels does not leave when it writes: it turns into a view
// of what was done, which a Close button leaves, and whose link to the final invoice takes the
// place of the dialog's entry. A write that is on its way when the back button is pressed leaves
// the person where they went, and a dialog that is left twice before the browser has gone back is
// left once. The six dialogs over the tab are wired the same way: the spec proves the wiring of
// each, and what they share on the plan change and the payment terms. The dialog that subscribes
// an instance, whose own spec proves its wiring, has a second opener here: the toast that says a
// cancellation scheduled for the end of the period cannot be taken back, because it ended meanwhile.

const WRITES = /^\/api\/instances\/[^/]+\/billing(\/.*)?$/;
const SCHEDULED_CHANGE = /^\/api\/instances\/[^/]+\/billing\/scheduled-change$/;

const INITECH = '/customers/instances/initech-prod';
const TAB = `${INITECH}/billing`;
const ENTITLEMENTS = `${INITECH}/entitlements`;
// The instance whose cancellation is scheduled for the end of the period.
const LEAVING = '/customers/instances/initech-leaving';

type Way = 'Dismiss' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Dismiss', 'Close', 'Escape'];

/** The Billing tab of an instance, reached from another page of it, which is then below it. */
async function arriveOnTheTab(page: Page, from = INITECH) {
  const billing = new InstanceBillingDriver(page);
  const detail = new InstanceDetailDriver(page);

  await arriveFromAnotherPage(page, from, async () => {
    await detail.openTab('Billing');
    await expect(page).toHaveURL(TAB);
  });
  await expect(billing.subscriptionCard()).toBeVisible();
}

/**
 * Leaves the open dialog by the button that dismisses it (`Cancel`, or what the dialog calls
 * it), its cross or the Escape key, and waits for it to be gone.
 */
async function leave(page: Page, way: Way, dismiss = 'Cancel') {
  const dialog = new InstanceLifecycleDriver(page).dialog();

  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await dialog.getByRole('button', { exact: true, name: 'Close' }).click();
  } else {
    await dialog.getByRole('button', { exact: true, name: dismiss }).click();
  }
  await expect(dialog).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await new InstanceBillingDriver(page).freezeTime();
  await installInstanceAppMocks(page, createLifecycleInstancesModel());
  await installBillingAppMocks(page, createLifecycleBillingModel());
});

test.describe('the dialog that cancels a subscription, opened from the Billing tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const lifecycle = new InstanceLifecycleDriver(page);
      await arriveOnTheTab(page);
      await lifecycle.openCancel('Initech Production');
      await expect(page).toHaveURL(`${TAB}/cancel`);

      await leave(page, way, 'Keep the subscription');

      await expect(page).toHaveURL(TAB);
      await expect(lifecycle.actions()).toBeVisible();
      await expectBackLeavesFor(page, INITECH);
      await new InstanceDetailDriver(page).expectLoaded('Initech Production');
    });
  }

  test('is left with Close once the cancellation was accepted, for the tab, which shows it, and the back button does not open the dialog', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await arriveOnTheTab(page);
    await lifecycle.openCancel('Initech Production');
    await lifecycle.cancelConfirmButton().click();
    await expect(lifecycle.canceled()).toBeVisible();
    // Writing does not leave: the dialog stays on its address.
    await expect(page).toHaveURL(`${TAB}/cancel`);

    await lifecycle.close();

    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.cancellationNotice()).toBeVisible();
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });

  test('is left with Escape once the cancellation was accepted, for the tab', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await arriveOnTheTab(page);
    await lifecycle.openCancel('Initech Production');
    await lifecycle.cancelConfirmButton().click();
    await expect(lifecycle.canceled()).toBeVisible();

    await page.keyboard.press('Escape');

    await expect(lifecycle.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expectBackLeavesFor(page, INITECH);
  });

  test('takes the place of its entry with the final invoice when the link of the canceled view is followed, and the back button leads to the tab', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await arriveOnTheTab(page);
    await lifecycle.openCancel('Initech Production');
    await lifecycle.chooseCancelMode('Immediately');
    await lifecycle.reasonField().fill('Contract ended');
    await lifecycle.cancelConfirmButton().click();

    await lifecycle
      .canceled()
      .getByRole('link', { name: 'View the invoice' })
      .click();

    await expect(page).toHaveURL(/\/invoices\/[^/]+$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Final invoice',
    );
    // The form of a write that is done with is not what the back button leads to: the tab is.
    await expectBackLeavesFor(page, TAB);
    await expect(lifecycle.actions()).toHaveCount(0);
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });

  test('stays on the view of the cancellation when its link is followed with ctrl held, which opens a tab, and keeps its entry', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await arriveOnTheTab(page);
    await lifecycle.openCancel('Initech Production');
    await lifecycle.chooseCancelMode('Immediately');
    await lifecycle.reasonField().fill('Contract ended');
    await lifecycle.cancelConfirmButton().click();
    await expect(lifecycle.canceled()).toBeVisible();

    await followInAnotherTab(
      page,
      lifecycle.canceled().getByRole('link', { name: 'View the invoice' }),
    );

    await expect(lifecycle.canceled()).toBeVisible();
    await expect(page).toHaveURL(`${TAB}/cancel`);
    // The entries are where they were: the tab and the page before it are one and two steps back.
    await expectBackLeavesFor(page, TAB);
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });
});

test.describe('the dialog that cancels a subscription, opened by its address', () => {
  test('is left with the button that keeps the subscription for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await page.goto(`${TAB}/cancel`);
    await expect(lifecycle.cancelConfirmButton()).toBeVisible();

    await leave(page, 'Dismiss', 'Keep the subscription');

    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.actions()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('is left with Close once the cancellation was accepted, for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await page.goto(`${TAB}/cancel`);
    await expect(lifecycle.cancelConfirmButton()).toBeVisible();
    await lifecycle.cancelConfirmButton().click();
    await expect(lifecycle.canceled()).toBeVisible();

    await lifecycle.close();

    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.cancellationNotice()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('takes the place of its only entry with the final invoice when the link of the canceled view is followed', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await page.goto(`${TAB}/cancel`);
    await expect(lifecycle.cancelConfirmButton()).toBeVisible();
    await lifecycle.chooseCancelMode('Immediately');
    await lifecycle.cancelConfirmButton().click();

    await lifecycle
      .canceled()
      .getByRole('link', { name: 'View the invoice' })
      .click();

    await expect(page).toHaveURL(/\/invoices\/[^/]+$/);
    await expectOnlyEntry(page);
  });
});

test.describe('the dialog that changes the plan, opened from the Billing tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const lifecycle = new InstanceLifecycleDriver(page);
      await arriveOnTheTab(page);
      await lifecycle.openPlanChange('Initech Production');
      await expect(page).toHaveURL(`${TAB}/plan-change`);

      await leave(page, way);

      await expect(page).toHaveURL(TAB);
      await expect(lifecycle.actions()).toBeVisible();
      await expectBackLeavesFor(page, INITECH);
      await new InstanceDetailDriver(page).expectLoaded('Initech Production');
    });
  }

  test('is left by a save for the tab, which shows the change, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await arriveOnTheTab(page);
    await lifecycle.openPlanChange('Initech Production');
    await lifecycle.choosePlan(/Pro v3/);

    await lifecycle.schedulePlanButton().click();

    await expectToast(page, 'The plan change is scheduled');
    await expect(lifecycle.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.scheduledChangeNotice()).toContainText(
      'Changes to Pro v3 ($39.00/month) on Oct 15, 2026 (UTC)',
    );
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });
});

test.describe('the dialog that changes the plan, opened by its address', () => {
  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await page.goto(`${TAB}/plan-change`);
    await expect(lifecycle.planField()).toBeVisible();

    await leave(page, 'Dismiss');

    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.actions()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await page.goto(`${TAB}/plan-change`);
    await lifecycle.choosePlan(/Pro v3/);

    await lifecycle.schedulePlanButton().click();

    await expectToast(page, 'The plan change is scheduled');
    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.scheduledChangeNotice()).toBeVisible();
    await expect(lifecycle.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});

// Addresses that the router matches as the route's own, and that the route does not write: the
// dialog is left, and what it writes is sent once.
const ODD_ADDRESSES = [
  {
    how: 'in other capitals',
    address: '/Customers/Instances/initech-prod/Billing/Plan-Change',
  },
  {
    how: 'with two slashes at the end',
    address: `${TAB}/plan-change//`,
  },
] as const;

for (const { address, how } of ODD_ADDRESSES) {
  test.describe(`the dialog that changes the plan, opened by an address typed ${how}, which the router matches as well`, () => {
    test('is left with Cancel for the tab, which is then the only entry of the console', async ({
      page,
    }) => {
      const lifecycle = new InstanceLifecycleDriver(page);
      await page.goto(address);
      await expect(lifecycle.planField()).toBeVisible();

      await leave(page, 'Dismiss');

      await expect(page).toHaveURL(TAB);
      await expect(lifecycle.actions()).toBeVisible();
      await expectOnlyEntry(page);
    });

    test('is left by a save for the tab, which is sent once and is then the only entry of the console', async ({
      page,
    }) => {
      const lifecycle = new InstanceLifecycleDriver(page);
      const writes = recordWrites(page, SCHEDULED_CHANGE);
      await page.goto(address);
      await lifecycle.choosePlan(/Pro v3/);

      await lifecycle.schedulePlanButton().click();

      await expectToast(page, 'The plan change is scheduled');
      await expect(page).toHaveURL(TAB);
      await expect(lifecycle.scheduledChangeNotice()).toBeVisible();
      await expect(lifecycle.dialog()).toHaveCount(0);
      expect(writes).toHaveLength(1);
      await expectOnlyEntry(page);
    });
  });
}

test.describe('the dialog that changes the payment terms, opened from the Billing tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const lifecycle = new InstanceLifecycleDriver(page);
      await arriveOnTheTab(page);
      await lifecycle.openTerms('Initech Production');
      await expect(page).toHaveURL(`${TAB}/terms`);

      await leave(page, way);

      await expect(page).toHaveURL(TAB);
      await expect(lifecycle.actions()).toBeVisible();
      await expectBackLeavesFor(page, INITECH);
      await new InstanceDetailDriver(page).expectLoaded('Initech Production');
    });
  }

  test('is left by a save for the tab, which shows the terms, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const billing = new InstanceBillingDriver(page);
    const lifecycle = new InstanceLifecycleDriver(page);
    await arriveOnTheTab(page);
    await lifecycle.openTerms('Initech Production');
    await lifecycle.daysField().fill('45');

    await lifecycle.saveTermsButton().click();

    await expectToast(page, 'The payment terms are saved');
    await expect(lifecycle.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(
      billing.row(billing.subscriptionCard(), 'Payment terms'),
    ).toContainText('Payable within 45 days');
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });
});

test.describe('the dialog that changes the payment terms, opened by its address', () => {
  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await page.goto(`${TAB}/terms`);
    await expect(lifecycle.daysField()).toBeVisible();

    await leave(page, 'Dismiss');

    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.actions()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('is left by a save for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await page.goto(`${TAB}/terms`);
    await lifecycle.daysField().fill('45');

    await lifecycle.saveTermsButton().click();

    await expectToast(page, 'The payment terms are saved');
    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.dialog()).toHaveCount(0);
    await expectOnlyEntry(page);
  });
});

test.describe('the dialog that subscribes an instance, opened from the toast that says its subscription ended meanwhile', () => {
  test('is left with Cancel for the tab, and the back button leaves the tab for the page before it', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    const model = createLifecycleBillingModel();
    model.subscriptions.armProblem('reactivateSubscription', {
      code: 'ReactivateSubscription.Canceled',
      detail: 'the subscription is already canceled',
      status: 409,
    });
    await arriveFromAnotherPage(page, LEAVING, async () => {
      await new InstanceDetailDriver(page).openTab('Billing');
      await expect(page).toHaveURL(`${LEAVING}/billing`);
    });
    await expect(lifecycle.reactivateButton()).toBeVisible();
    // The refusal is armed once the tab has read the subscription.
    await updateBillingAppMocks(page, model);
    await lifecycle.reactivateButton().click();
    await expectToast(page, 'the subscription is already canceled');
    await page
      .locator('[data-sonner-toast]')
      .getByRole('button', { name: 'Subscribe again' })
      .click();
    await expect(page).toHaveURL(`${LEAVING}/billing/subscribe`);
    await expect(lifecycle.dialog()).toBeVisible();

    await leave(page, 'Dismiss');

    await expect(page).toHaveURL(`${LEAVING}/billing`);
    await expectBackLeavesFor(page, LEAVING);
    await new InstanceDetailDriver(page).expectLoaded('Initech Leaving');
  });
});

test.describe('a dialog over the Billing tab that is left twice before the browser has gone back', () => {
  test('is left once by a Cancel pressed twice in one task: the page before the tab is still one step back', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    await arriveOnTheTab(page);
    await lifecycle.openTerms('Initech Production');

    await pressTwiceInOneFrame(
      lifecycle.dialog().getByRole('button', { exact: true, name: 'Cancel' }),
    );

    await expect(lifecycle.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.actions()).toBeVisible();
    await expectBackLeavesFor(page, INITECH);
    await new InstanceDetailDriver(page).expectLoaded('Initech Production');
  });
});

test.describe('a change of plan that is on its way', () => {
  test('leaves the person on the tab when the back button is pressed before the answer, which still tells them: a toast, and the change on the tab', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    const writes = recordWrites(page, SCHEDULED_CHANGE, ['PUT']);
    // Long enough for the back button to be pressed and its page drawn before the answer.
    await delayRequests(page, {
      methods: ['PUT'],
      ms: 1500,
      pathname: SCHEDULED_CHANGE,
    });
    await arriveOnTheTab(page);
    await lifecycle.openPlanChange('Initech Production');
    await lifecycle.choosePlan(/Pro v3/);
    await lifecycle.schedulePlanButton().click();

    await page.goBack();

    await expect(lifecycle.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(TAB);
    // The answer comes: the tab shows the change, and the person is still on it.
    await expectToast(page, 'The plan change is scheduled');
    await expect(lifecycle.scheduledChangeNotice()).toBeVisible();
    await expect(page).toHaveURL(TAB);
    await expect(lifecycle.dialog()).toHaveCount(0);
    expect(writes).toHaveLength(1);
    // Nothing took the person further back: the page before the tab is one step away.
    await expectBackLeavesFor(page, INITECH);
  });

  test('leaves the person on the page they went back to when the answer comes while that page is still loading: a toast, and nothing more', async ({
    page,
  }) => {
    const lifecycle = new InstanceLifecycleDriver(page);
    const writes = recordWrites(page, WRITES, ['PUT']);
    // The page the person goes back to is the Entitlements tab, that the Billing tab was reached from.
    await arriveOnTheTab(page, ENTITLEMENTS);
    await lifecycle.openPlanChange('Initech Production');
    // The document is reloaded, so that it has read nothing of the Entitlements tab: going back to
    // it waits for the API.
    const change = await holdRequests(page, {
      methods: ['PUT'],
      pathname: SCHEDULED_CHANGE,
    });
    const tab = await holdRequests(page, {
      methods: ['GET'],
      pathname: /^\/api\/instances\/initech-prod\/entitlement-exceptions$/,
    });
    await page.reload();
    await expect(lifecycle.planField()).toBeVisible();
    await lifecycle.choosePlan(/Pro v3/);
    await lifecycle.schedulePlanButton().click();
    await expect.poll(change.reached).toBe(1);

    // Two pages back: the Entitlements tab, which waits for the API.
    await page.evaluate(() => window.history.go(-2));
    await expect.poll(tab.reached).toBeGreaterThan(0);

    // The answer comes while that tab loads: nothing takes the person anywhere else.
    await change.release();
    await expectToast(page, 'The plan change is scheduled');
    await expect(page).toHaveURL(ENTITLEMENTS);
    await tab.release();
    await expect(
      page.getByText('Entitlement exceptions', { exact: true }),
    ).toBeVisible();
    await expect(lifecycle.dialog()).toHaveCount(0);
    await expect(page).toHaveURL(ENTITLEMENTS);
    expect(writes).toHaveLength(1);
    await expectOnlyEntry(page);
  });
});
