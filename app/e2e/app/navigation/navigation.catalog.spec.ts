import { expect, test } from '../_support/app-test';
import { BillingNavDriver } from '../_support/drivers/billing-nav.driver';
import { EntitlementsListDriver } from '../_support/drivers/entitlements-list.driver';
import { FeatureCatalogDriver } from '../_support/drivers/feature-catalog.driver';
import { LicensesListDriver } from '../_support/drivers/licenses-list.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installEntitlementAppMocks } from '../_support/mocks/install-entitlement-app-mocks';
import { installFeatureCatalogAppMocks } from '../_support/mocks/install-feature-catalog-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createBillingDisabledModel } from '../billing/billing.scenarios';
import { createEmptyEntitlementsModel } from '../entitlements/entitlements.scenarios';
import { createFeatureCatalogModel } from '../feature-catalog/feature-catalog.scenarios';
import { createLicenseCatalogModel } from '../licenses/licenses.scenarios';

// The licenses, the entitlements and the Features are the catalog: one entry of the side
// navigation, with the licenses first, on every deployment. The add-ons and the
// vouchers join it where billing ships them (see `billing.navigation.spec.ts`).

// The library of lucide that draws the catalog, apart from the license it holds.
const CATALOG_ICON = /(^|\s)lucide-square-library(\s|$)/;

test.describe('the catalog of the navigation', () => {
  test.beforeEach(async ({ page }) => {
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    await installLicenseAppMocks(page, createLicenseCatalogModel());
    await installEntitlementAppMocks(page, createEmptyEntitlementsModel());
    await installFeatureCatalogAppMocks(page, createFeatureCatalogModel());
  });

  test('lists the licenses, the entitlements and the Features where billing is off, and nothing of billing', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);

    await nav.gotoShell();
    await nav.open();

    await expect(nav.entry('Licenses')).toHaveAttribute(
      'href',
      '/catalog/licenses',
    );
    await expect(nav.entry('Entitlements')).toHaveAttribute(
      'href',
      '/catalog/entitlements',
    );
    await expect(nav.entry('Features')).toHaveAttribute(
      'href',
      '/catalog/features',
    );
    expect(await nav.catalogEntries()).toEqual([
      'Licenses',
      'Entitlements',
      'Features',
    ]);
    await nav.expectNoBillingEntries();
  });

  test('is drawn with the icon of a library', async ({ page }) => {
    const nav = new BillingNavDriver(page);

    await nav.gotoShell();

    await expect(nav.catalogIcon()).toHaveClass(CATALOG_ICON);
  });

  test('opens by itself on a page of the catalog and marks the entry of the page', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);
    const licenses = new LicensesListDriver(page);
    const entitlements = new EntitlementsListDriver(page);

    await licenses.goto();

    await expect(nav.catalog()).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.entry('Licenses')).toHaveAttribute('aria-current', 'page');
    await expect(nav.entry('Entitlements')).not.toHaveAttribute(
      'aria-current',
      'page',
    );

    await nav.entry('Entitlements').click();

    await expect(page).toHaveURL('/catalog/entitlements');
    await entitlements.expectLoaded();
    await expect(nav.entry('Entitlements')).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  test('leads to the Features and marks their entry, on the list and on a Feature', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);
    const features = new FeatureCatalogDriver(page);
    const licenses = new LicensesListDriver(page);

    await licenses.goto();
    await nav.entry('Features').click();

    await expect(page).toHaveURL('/catalog/features');
    await features.expectListLoaded();
    await expect(nav.entry('Features')).toHaveAttribute('aria-current', 'page');
    await expect(nav.entry('Licenses')).not.toHaveAttribute(
      'aria-current',
      'page',
    );

    await features.open('Dark mode');

    await features.expectPageLoaded('Dark mode');
    await expect(nav.entry('Features')).toHaveAttribute('aria-current', 'page');
  });

  test('opens on the licenses at /catalog', async ({ page }) => {
    const licenses = new LicensesListDriver(page);

    await page.goto('/catalog');

    await expect(page).toHaveURL('/catalog/licenses');
    await licenses.expectLoaded();
  });

  test('puts the catalog in the breadcrumbs of its pages', async ({ page }) => {
    const licenses = new LicensesListDriver(page);
    const breadcrumbs = page.getByRole('navigation', { name: 'breadcrumb' });

    await licenses.goto();

    await expect(
      breadcrumbs.getByRole('link', { name: 'Catalog' }),
    ).toHaveAttribute('href', '/catalog');
    await expect(
      breadcrumbs.getByText('Licenses', { exact: true }),
    ).toBeVisible();
    await expect(page).toHaveTitle('Licenses · Catalog · Kaiten');
  });
});
