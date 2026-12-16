import { expect, test } from '../_support/app-test';
import { startInLanguage } from '../_support/language';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installDashboardAppMocks } from '../_support/mocks/install-dashboard-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { createBillingDisabledModel } from '../billing/billing.scenarios';
import {
  createSignalsBillingModel,
  createSignalsDashboardModel,
  createSignalsInstancesModel,
  SIGNALS_NOW,
} from '../instances/instances.signals.scenarios';

// The world of the customers to watch (`customers.watch.spec.ts`), at 7 October 2026:
// Initech and Hooli to act on, Soylent to look at, two customers with nothing to report.
test.describe('dashboard customers', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(SIGNALS_NOW));
    await installInstanceAppMocks(page, createSignalsInstancesModel());
    await installDashboardAppMocks(page, createSignalsDashboardModel());
  });

  test('names the customers to watch in the order of their own view, and opens it', async ({
    page,
  }) => {
    await installBillingAppMocks(page, createSignalsBillingModel());
    await page.goto('/dashboard?range=7d');

    const card = page.getByTestId('dashboard-to-watch');
    await expect(card.getByRole('link', { name: 'Initech' })).toBeVisible();
    expect(
      await card.locator('[data-slot="card-content"] a').allTextContents(),
    ).toEqual(['Initech', 'Hooli', 'Soylent']);
    await expect(card.locator('[data-signal="pastDue"]').first()).toBeVisible();

    await card.getByRole('link', { name: 'To watch' }).click();
    await expect(page).toHaveURL(/\/customers\?view=watch&range=7d$/);
  });

  test('where billing is off the customers to watch go without it', async ({
    page,
  }) => {
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    await page.goto('/dashboard');

    const card = page.getByTestId('dashboard-to-watch');
    await expect(card.getByRole('link', { name: 'Initech' })).toBeVisible();
    await expect(card.locator('[data-signal="pastDue"]')).toHaveCount(0);
  });

  for (const view of ['customers', 'integration']) {
    test(`on a phone in French the cards of ${view} keep to the screen`, async ({
      page,
    }) => {
      await page.setViewportSize({ height: 800, width: 375 });
      await startInLanguage(page, 'fr');
      await installBillingAppMocks(page, createSignalsBillingModel());
      await page.goto(`/dashboard?view=${view}`);

      await expect(
        page.locator('main [data-slot="table"]').first(),
      ).toBeVisible();
      for (const card of await page.locator('main [data-slot="card"]').all()) {
        const box = await card.boundingBox();
        expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(375);
      }
    });
  }
});
