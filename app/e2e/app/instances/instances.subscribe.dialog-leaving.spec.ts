import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import {
  arriveFromAnotherPage,
  expectBackLeavesFor,
  expectOnlyEntry,
  followInAnotherTab,
} from '../_support/assertions/history';
import { InstanceBillingDriver } from '../_support/drivers/instance-billing.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { createSubscriptionsModel } from '../billing/billing.scenarios';
import { createBilledInstancesModel } from './instances.scenarios';

// How a person leaves the dialog that subscribes an instance. It is a route of its own over the
// Billing tab, left by going back to where it was opened from, so that the back button never
// opens a dialog that is done with and the tab is in the history once. A dialog opened by its
// address alone has nothing of the console below it: it takes the place of its own entry with the
// tab. It does not leave when it writes: it turns into a view of the subscription that started,
// which a Close button leaves, and whose link to the invoice takes the place of the dialog's entry.

const BETA = '/customers/instances/beta-staging';
const TAB = `${BETA}/billing`;

type Way = 'Cancel' | 'Close' | 'Escape';

const WAYS: readonly Way[] = ['Cancel', 'Close', 'Escape'];

/** The Billing tab, reached from the Overview of the instance: the Overview is below it. */
async function arriveOnTheTab(page: Page) {
  const detail = new InstanceDetailDriver(page);

  await arriveFromAnotherPage(page, BETA, async () => {
    await detail.openTab('Billing');
    await expect(page).toHaveURL(TAB);
  });
  await expect(new InstanceBillingDriver(page).notSubscribed()).toBeVisible();
}

/** Closes the open dialog, by its Cancel button, its cross or the Escape key, and waits for it to be gone. */
async function leave(page: Page, way: Way) {
  const dialog = new InstanceBillingDriver(page).dialog();

  if (way === 'Escape') {
    await page.keyboard.press('Escape');
  } else if (way === 'Close') {
    await dialog.getByRole('button', { exact: true, name: 'Close' }).click();
  } else {
    await dialog.getByRole('button', { exact: true, name: 'Cancel' }).click();
  }
  await expect(dialog).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await new InstanceBillingDriver(page).freezeTime();
  await installInstanceAppMocks(page, createBilledInstancesModel());
  await installBillingAppMocks(page, createSubscriptionsModel());
});

test.describe('the dialog that subscribes an instance, opened from the Billing tab', () => {
  for (const way of WAYS) {
    test(`is left with ${way} for the tab, and the back button leaves the tab for the page before it`, async ({
      page,
    }) => {
      const billing = new InstanceBillingDriver(page);
      await arriveOnTheTab(page);
      await billing.openSubscribe();
      await expect(page).toHaveURL(`${TAB}/subscribe`);

      await leave(page, way);

      await expect(page).toHaveURL(TAB);
      await expect(billing.notSubscribed()).toBeVisible();
      await expectBackLeavesFor(page, BETA);
      await new InstanceDetailDriver(page).expectLoaded('Beta Staging');
    });
  }

  for (const way of ['Close', 'Escape'] as const) {
    test(`is left with ${way} once the subscription started, for the tab, which shows it, and the back button does not open the dialog`, async ({
      page,
    }) => {
      const billing = new InstanceBillingDriver(page);
      await arriveOnTheTab(page);
      await billing.openSubscribe();
      await billing.confirmButton().click();
      await expect(billing.started()).toBeVisible();
      // Writing does not leave: the dialog stays on its address.
      await expect(page).toHaveURL(`${TAB}/subscribe`);

      if (way === 'Escape') {
        await page.keyboard.press('Escape');
        await expect(billing.dialog()).toHaveCount(0);
      } else {
        await billing.close();
      }

      await expect(page).toHaveURL(TAB);
      await expect(billing.subscriptionCard()).toContainText('Active');
      await expectBackLeavesFor(page, BETA);
      await new InstanceDetailDriver(page).expectLoaded('Beta Staging');
    });
  }

  test('takes the place of its entry with the invoice of the first period when the link of the started view is followed, and the back button leads to the tab', async ({
    page,
  }) => {
    const billing = new InstanceBillingDriver(page);
    await arriveOnTheTab(page);
    await billing.openSubscribe();
    await billing.confirmButton().click();

    await billing
      .started()
      .getByRole('link', { name: 'View the invoice' })
      .click();

    await expect(page).toHaveURL(/\/invoices\/[^/]+$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Activation invoice',
    );
    // The form of a write that is done with is not what the back button leads to: the tab is.
    await expectBackLeavesFor(page, TAB);
    await expect(billing.subscriptionCard()).toContainText('Active');
    await expectBackLeavesFor(page, BETA);
    await new InstanceDetailDriver(page).expectLoaded('Beta Staging');
  });

  test('stays on the view of the subscription that started when its link is followed with ctrl held, which opens a tab, and keeps its entry', async ({
    page,
  }) => {
    const billing = new InstanceBillingDriver(page);
    await arriveOnTheTab(page);
    await billing.openSubscribe();
    await billing.confirmButton().click();
    await expect(billing.started()).toBeVisible();

    await followInAnotherTab(
      page,
      billing.started().getByRole('link', { name: 'View the invoice' }),
    );

    await expect(billing.started()).toBeVisible();
    await expect(page).toHaveURL(`${TAB}/subscribe`);
    // The entries are where they were: the tab and the page before it are one and two steps back.
    await expectBackLeavesFor(page, TAB);
    await expectBackLeavesFor(page, BETA);
    await new InstanceDetailDriver(page).expectLoaded('Beta Staging');
  });
});

test.describe('the dialog that subscribes an instance, opened by its address', () => {
  test('is left with Cancel for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const billing = new InstanceBillingDriver(page);
    await page.goto(`${TAB}/subscribe`);
    await expect(billing.basePriceField()).toBeVisible();

    await leave(page, 'Cancel');

    await expect(page).toHaveURL(TAB);
    await expect(billing.tab()).toHaveAttribute('aria-selected', 'true');
    await expect(billing.notSubscribed()).toBeVisible();
    await expectOnlyEntry(page);
  });

  test('is left with Close once the subscription started, for the tab, which is then the only entry of the console', async ({
    page,
  }) => {
    const billing = new InstanceBillingDriver(page);
    await page.goto(`${TAB}/subscribe`);
    await expect(billing.basePriceField()).toBeVisible();
    await billing.confirmButton().click();
    await expect(billing.started()).toBeVisible();

    await billing.close();

    await expect(page).toHaveURL(TAB);
    await expect(billing.subscriptionCard()).toContainText('Active');
    await expectOnlyEntry(page);
  });

  test('takes the place of its only entry with the invoice when the link of the started view is followed', async ({
    page,
  }) => {
    const billing = new InstanceBillingDriver(page);
    await page.goto(`${TAB}/subscribe`);
    await expect(billing.basePriceField()).toBeVisible();
    await billing.confirmButton().click();

    await billing
      .started()
      .getByRole('link', { name: 'View the invoice' })
      .click();

    await expect(page).toHaveURL(/\/invoices\/[^/]+$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(
      'Activation invoice',
    );
    await expectOnlyEntry(page);
  });
});
