import { expect, type Locator, type Page } from '@playwright/test';
import { test } from '../_support/app-test';
import { CustomersWatchDriver } from '../_support/drivers/customers-watch.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installMswMocks } from '../_support/mocks/install-app-mocks';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createFeatureFlagsListModel } from '../feature-flags/feature-flags.scenarios';
import {
  createSignalsBillingModel,
  createSignalsDashboardModel,
  createSignalsInstancesModel,
  SIGNALS_NOW,
} from '../instances/instances.signals.scenarios';
import { createLicenseMatrixModel } from '../licenses/licenses.scenarios';

// The pages that choose between views with the view switch (Customers, Licenses, Feature
// Flags) keep their toolbar where it is when the view changes: the same top edge, the same
// switch and primary button, and the same gap to what is under the toolbar, which is the
// one gap of the list pages. Measured with bounding boxes, in pixels.

test.use({ viewport: { height: 900, width: 1440 } });

/** The gap between the toolbar and what is under it, of every list page. */
const GAP = 16;

type Box = { height: number; width: number; x: number; y: number };

const box = async (locator: Locator): Promise<Box> => {
  const found = await locator.boundingBox();
  expect(found, 'not on the page').not.toBeNull();

  return found as Box;
};

/** What a view says of where its toolbar is: its top, the switch, the primary button, the gap under it. */
async function layoutOf(page: Page, primary: Locator) {
  const toolbar = page.locator('[data-slot="filter-table-toolbar"]').first();
  const group = page.getByRole('group', {
    name: /(Customers|Licenses|Feature flags) view/,
  });
  const toolbarBox = await box(toolbar);
  const below = await box(toolbar.locator('xpath=following-sibling::*[1]'));

  return {
    gap: below.y - (toolbarBox.y + toolbarBox.height),
    primary: await box(primary),
    switch: await box(group),
    toolbarTop: toolbarBox.y,
  };
}

test.describe('the pages with a view switch keep their toolbar in place', () => {
  test('Feature Flags, the reference: the same in the table and in the list, and 16 px under the toolbar', async ({
    page,
  }) => {
    await installFeatureFlagAppMocks(page, createFeatureFlagsListModel());
    const flags = new FeatureFlagsListDriver(page);
    await flags.goto();
    const primary = flags.createLink();
    const table = await layoutOf(page, primary);

    await page.getByRole('button', { exact: true, name: 'List' }).click();
    await expect(
      page.getByRole('button', { exact: true, name: 'List' }),
    ).toHaveAttribute('aria-pressed', 'true');
    const list = await layoutOf(page, primary);

    expect(list).toEqual(table);
    expect(table.gap).toBe(GAP);
  });

  test('Customers: the table and the customers to watch have the toolbar, the switch and "New Customer" in the same place, and the same gap as Feature Flags', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(SIGNALS_NOW));
    await installInstanceAppMocks(page, createSignalsInstancesModel());
    await installBillingAppMocks(page, createSignalsBillingModel());
    await installMswMocks(page, 'dashboard', createSignalsDashboardModel());
    await page.goto('/customers');
    const watch = new CustomersWatchDriver(page);
    await expect(watch.viewButton('table')).toBeVisible();
    const primary = page.getByRole('link', { name: 'New Customer' });
    const table = await layoutOf(page, primary);

    await watch.choose('watch');
    await watch.expectLoaded();
    await expect(page.getByTestId('customer-level-act')).toBeVisible();
    const toWatch = await layoutOf(page, primary);

    expect(toWatch).toEqual(table);
    expect(table.gap).toBe(GAP);
    // Under the toolbar of the watch view: the period control, the counts, then the table,
    // with the same gap between each of them.
    const controls = page.locator('[data-slot="filter-table-controls"]');
    const period = await box(controls.getByRole('group').first());
    const counts = await box(page.getByTestId('customer-level-act'));
    const rows = await box(page.locator('[data-slot="filter-table-content"]'));
    const periodBottom = period.y + period.height;
    const countsBottom = (await box(controls)).y + (await box(controls)).height;
    expect(counts.y - periodBottom).toBe(GAP);
    expect(rows.y - countsBottom).toBe(GAP);
  });

  test('Licenses: the list and the matrix have the toolbar, the switch and "New License" in the same place, and the same gap as Feature Flags', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixModel());
    await page.goto('/catalog/licenses');
    const licenses = new LicensesListDriver(page);
    await licenses.expectLoaded();
    const primary = page.getByRole('link', { name: 'New License' });
    const list = await layoutOf(page, primary);

    await licenses.openMatrix();
    await expect(
      page.getByRole('table', {
        name: 'Licenses compared, entitlement by entitlement',
      }),
    ).toBeVisible();
    const matrix = await layoutOf(page, primary);

    expect(matrix).toEqual(list);
    expect(list.gap).toBe(GAP);
  });

  test('Instances: the period control, the counts, the toolbar and the table are one gap apart', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(SIGNALS_NOW));
    await installInstanceAppMocks(page, createSignalsInstancesModel());
    await installBillingAppMocks(page, createSignalsBillingModel());
    await installMswMocks(page, 'dashboard', createSignalsDashboardModel());
    await page.goto('/customers/instances');
    await expect(page.getByTestId('instance-signal-expired')).toBeVisible();

    const controls = page.locator('[data-slot="filter-table-controls"]');
    const period = await box(controls.getByRole('group').first());
    const counts = await box(page.getByTestId('instance-signal-expired'));
    const controlsBox = await box(controls);
    const toolbar = await box(
      page.locator('[data-slot="filter-table-toolbar"]'),
    );
    const table = await box(page.locator('[data-slot="filter-table-content"]'));

    expect(counts.y - (period.y + period.height)).toBe(GAP);
    expect(toolbar.y - (controlsBox.y + controlsBox.height)).toBe(GAP);
    expect(table.y - (toolbar.y + toolbar.height)).toBe(GAP);
  });
});
