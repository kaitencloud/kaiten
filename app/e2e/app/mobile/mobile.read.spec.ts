import { devices, type Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { BillingNavDriver } from '../_support/drivers/billing-nav.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installCustomerAppMocks } from '../_support/mocks/install-customer-app-mocks';
import { installDashboardAppMocks } from '../_support/mocks/install-dashboard-app-mocks';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { createBillingOutageModel } from '../billing/billing.scenarios';
import { createCustomersListModel } from '../customers/customers.scenarios';
import { createDashboardReadModel } from '../dashboard/dashboard.scenarios';
import { createFeatureFlagsListModel } from '../feature-flags/feature-flags.scenarios';

// Pixel 5 viewport for the entire describe — 393x851 with touch + mobile UA.
// Activates the responsive layout that real users see on small screens.
// Kept narrow on purpose: smoke-level coverage, not a full mobile suite.
test.use({ ...devices['Pixel 5'] });

/** How far under the top bar of the console the title of the page starts, in px. */
async function distanceUnderTopBar(page: Page, title: string) {
  const bar = await page.getByRole('banner').boundingBox();
  const heading = await page
    .getByRole('heading', { level: 1, name: title })
    .boundingBox();

  if (!bar || !heading) {
    return Number.NaN;
  }
  return Math.round(heading.y - (bar.y + bar.height));
}

test.describe('mobile (Pixel 5) read smoke', () => {
  test('dashboard renders core metrics on mobile', async ({ page }) => {
    const model = createDashboardReadModel();

    await installDashboardAppMocks(page, model);
    await page.goto('/dashboard');

    await expect(
      page.getByRole('heading', { name: 'Dashboard' }),
    ).toBeVisible();
    const main = page.locator('main');
    await expect(
      main.getByText('Customers', { exact: true }).first(),
    ).toBeVisible();
    await expect(
      main.getByText('Needs attention', { exact: true }).first(),
    ).toBeVisible();
  });

  test('the title of a page keeps the distance of the gutter from the top bar, which ends on a line on a phone', async ({
    page,
  }) => {
    await installDashboardAppMocks(page, createDashboardReadModel());
    await page.goto('/dashboard');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Dashboard' }),
    ).toBeVisible();

    // The Pixel 5 is below `sm`, where the gutter of a page is 16 px.
    await expect.poll(() => distanceUnderTopBar(page, 'Dashboard')).toBe(16);

    // Between `sm` and `md` the gutter is 24 px.
    await page.setViewportSize({ width: 700, height: 851 });
    await expect.poll(() => distanceUnderTopBar(page, 'Dashboard')).toBe(24);

    // From `md` the bar is transparent and has no line: its own height is
    // the distance, and the page starts right under it.
    await page.setViewportSize({ width: 1024, height: 851 });
    await expect.poll(() => distanceUnderTopBar(page, 'Dashboard')).toBe(0);
  });

  test('customers list is reachable and readable on mobile', async ({
    page,
  }) => {
    const model = createCustomersListModel();
    const list = new CustomersListDriver(page);

    await installCustomerAppMocks(page, model);
    await list.goto();

    await list.expectCustomerVisible('Acme Corp');
    await list.expectCustomerVisible('Beta Industries');
  });

  test('the explanation of a billing link fits the narrowest phone, with no horizontal scroll', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);
    // Narrower than the Pixel 5: the width billing is checked at.
    await page.setViewportSize({ width: 375, height: 812 });
    await installBillingAppMocks(
      page,
      createBillingOutageModel('missingScope'),
    );

    await page.goto('/invoices');

    await nav.expectUnavailable('MISSING_SCOPE');
    const scrollWidth = await page.evaluate(
      () => document.scrollingElement?.scrollWidth ?? 0,
    );
    expect(scrollWidth).toBeLessThanOrEqual(375);
  });

  test('feature flags list renders rows on mobile', async ({ page }) => {
    const model = createFeatureFlagsListModel();
    const list = new FeatureFlagsListDriver(page);

    await installFeatureFlagAppMocks(page, model);
    await list.goto();

    await list.expectFlagVisibleInTable('Beta Access');
    await list.expectFlagVisibleInTable('Homepage Redesign');
  });

  test('the navigation drawer gives the focus back to the button that opened it', async ({
    page,
  }) => {
    await installDashboardAppMocks(page, createDashboardReadModel());
    await page.goto('/dashboard');
    const toggle = page
      .getByRole('banner')
      .getByRole('button', { name: 'Toggle Sidebar' });
    await toggle.press('Enter');
    const drawer = page.getByRole('dialog');
    await expect(drawer.locator(':focus')).toHaveCount(1);

    await page.keyboard.press('Escape');

    await expect(drawer).toHaveCount(0);
    await expect(toggle).toBeFocused();
  });
});
