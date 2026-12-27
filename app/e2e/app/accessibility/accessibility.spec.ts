import { expect, test } from '../_support/app-test';
import {
  expectNoAccessibilityViolations,
  useLightTheme,
} from '../_support/assertions/accessibility';
import { BillingNavDriver } from '../_support/drivers/billing-nav.driver';
import { CustomersListDriver } from '../_support/drivers/customers-list.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { FeatureFlagDetailDriver } from '../_support/drivers/feature-flag-detail.driver';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { InstanceDetailDriver } from '../_support/drivers/instance-detail.driver';
import { InstancesListDriver } from '../_support/drivers/instances-list.driver';
import { ReleaseManagementTabsDriver } from '../_support/drivers/release-management-tabs.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installCustomerAppMocks } from '../_support/mocks/install-customer-app-mocks';
import { installDashboardAppMocks } from '../_support/mocks/install-dashboard-app-mocks';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { installReleaseManagementAppMocks } from '../_support/mocks/install-release-management-app-mocks';
import {
  createBillingDisabledModel,
  createBillingOutageModel,
} from '../billing/billing.scenarios';
import { createCustomersListModel } from '../customers/customers.scenarios';
import {
  createDashboardBillingModel,
  createDashboardFlagsModel,
  createDashboardReadModel,
} from '../dashboard/dashboard.scenarios';
import { createEntitlementsListModel } from '../entitlements/entitlements.scenarios';
import {
  createEditableFeatureFlagModel,
  createFeatureFlagsListModel,
} from '../feature-flags/feature-flags.scenarios';
import {
  createEditableInstanceModel,
  createInstancesListModel,
} from '../instances/instances.scenarios';
import { createReleaseManagementReadModel } from '../release-management/release-management.scenarios';

test.describe('accessibility smoke', () => {
  test('dashboard has no WCAG A/AA violations', async ({ page }) => {
    const model = createDashboardReadModel();

    await installDashboardAppMocks(page, model);
    await page.goto('/dashboard');

    await expect(
      page
        .getByTestId('dashboard-to-watch')
        .getByRole('link', { name: 'Ninja Osaka' }),
    ).toBeVisible();
    await expectNoAccessibilityViolations(page);
  });

  test('the offer view of the dashboard has no WCAG A/AA violations', async ({
    page,
  }) => {
    await installDashboardAppMocks(page, createDashboardReadModel());
    await installFeatureFlagAppMocks(page, createDashboardFlagsModel());
    await page.goto('/dashboard?view=offer');

    await expect(page.getByTestId('dashboard-rollouts')).toContainText(
      'New Ordering Flow',
    );
    await expectNoAccessibilityViolations(page);
  });

  test('the billing view of the dashboard has no WCAG A/AA violations', async ({
    page,
  }) => {
    await installDashboardAppMocks(page, createDashboardReadModel());
    await installBillingAppMocks(page, createDashboardBillingModel());
    await page.goto('/dashboard?view=billing');

    await expect(page.getByTestId('dashboard-trials')).toContainText(
      'Demo Restaurant',
    );
    await expectNoAccessibilityViolations(page);
  });

  test('customers list has no WCAG A/AA violations', async ({ page }) => {
    const model = createCustomersListModel();
    const list = new CustomersListDriver(page);

    await installCustomerAppMocks(page, model);
    await list.goto();

    await expectNoAccessibilityViolations(page);
  });

  test('feature flags list has no WCAG A/AA violations', async ({ page }) => {
    const model = createFeatureFlagsListModel();
    const list = new FeatureFlagsListDriver(page);

    await installFeatureFlagAppMocks(page, model);
    await list.goto();

    await expectNoAccessibilityViolations(page);
  });

  test('a feature flag without a description has no WCAG A/AA violations', async ({
    page,
  }) => {
    const detail = new FeatureFlagDetailDriver(page);

    await installFeatureFlagAppMocks(
      page,
      createEditableFeatureFlagModel(null),
    );
    await detail.goto('checkout-experiment');
    await detail.expectLoaded('Checkout Experiment');
    // The header repeats the sentence: this one is the card's, on the button that edits it.
    await expect(
      page.getByTitle('Edit description', { exact: true }),
    ).toContainText('No description provided.');

    await expectNoAccessibilityViolations(page);
    await useLightTheme(page);
    await expectNoAccessibilityViolations(page);
  });

  test('the status of a flag under the pointer keeps its contrast, in the light theme', async ({
    page,
  }) => {
    const detail = new FeatureFlagDetailDriver(page);

    await installFeatureFlagAppMocks(page, createEditableFeatureFlagModel());
    await detail.goto('checkout-experiment');
    await detail.expectLoaded('Checkout Experiment');
    await useLightTheme(page);
    await page.getByTitle('Edit status', { exact: true }).hover();

    await expectNoAccessibilityViolations(page);
  });

  test('release-management workspace has no WCAG A/AA violations', async ({
    page,
  }) => {
    const model = createReleaseManagementReadModel();
    const tabs = new ReleaseManagementTabsDriver(page);

    await installReleaseManagementAppMocks(page, model);
    await page.goto('/releases');
    await tabs.expectVisible();
    await expect(
      page.getByRole('heading', { name: 'Releases', level: 1 }),
    ).toBeVisible();

    await expectNoAccessibilityViolations(page);
  });

  test('instances list has no WCAG A/AA violations', async ({ page }) => {
    const model = createInstancesListModel();
    const list = new InstancesListDriver(page);

    await installInstanceAppMocks(page, model);
    await list.goto();

    await expectNoAccessibilityViolations(page);
  });

  test('an instance without a description has no WCAG A/AA violations', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);

    await installInstanceAppMocks(
      page,
      createEditableInstanceModel({ description: '' }),
    );
    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');
    await expect(detail.fieldEditor('Edit description')).toContainText(
      'Add a description',
    );

    await expectNoAccessibilityViolations(page);
    await useLightTheme(page);
    await expectNoAccessibilityViolations(page);
  });

  test('a degraded status under the pointer keeps its contrast, in either theme', async ({
    page,
  }) => {
    const detail = new InstanceDetailDriver(page);

    await installInstanceAppMocks(
      page,
      createEditableInstanceModel({ status: 'DEGRADED' }),
    );
    await detail.goto('acme-production');
    await detail.expectLoaded('Acme Production');
    const status = page.getByRole('button', {
      name: 'Degraded Operational Status',
    });

    const isUnderThePointer = () =>
      status.evaluate((badge) => badge.matches(':hover'));

    // At rest its contrast is fine: the case proves nothing unless the pointer
    // is over the badge when axe reads the page.
    await status.hover();
    expect(await isUnderThePointer()).toBe(true);
    await expectNoAccessibilityViolations(page);
    await useLightTheme(page);
    // An axe run opens and closes a page of its own: hover the badge again.
    await status.hover();
    expect(await isUnderThePointer()).toBe(true);
    await expectNoAccessibilityViolations(page);
  });

  test('entitlements list has no WCAG A/AA violations', async ({ page }) => {
    const model = createEntitlementsListModel();
    const list = new EntitlementsListDriver(page);

    await installEntitlementAppMocks(page, model);
    await list.goto();

    await expectNoAccessibilityViolations(page);
  });

  for (const [name, model, reason] of [
    [
      'billing is off',
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
      'DEPLOYMENT_DISABLED',
    ],
    [
      'the session lacks the scope of billing',
      createBillingOutageModel('missingScope'),
      'MISSING_SCOPE',
    ],
  ] as const) {
    test(`the explanation of a billing link has no WCAG A/AA violations when ${name}`, async ({
      page,
    }) => {
      const nav = new BillingNavDriver(page);
      await installBillingAppMocks(page, model);

      await page.goto('/invoices');

      await nav.expectUnavailable(reason);
      await expectNoAccessibilityViolations(page);
    });
  }
});
