import { expect, test } from '../_support/app-test';
import { BillingNavDriver } from '../_support/drivers/billing-nav.driver';
import { VoucherDetailDriver } from '../_support/drivers/voucher-detail.driver';
import { VoucherListDriver } from '../_support/drivers/voucher-list.driver';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { BILLED_NOW } from '../billing/billed-instances';
import { updateBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { billingCapabilitiesProfiles } from '../_support/model/billing-capabilities';
import { installVouchersWorld } from './install-vouchers-world';
import {
  createVouchersBillingModel,
  createVouchersNotShippedBillingModel,
} from './vouchers.scenarios';

// Where the vouchers are, and who may do what to them. They exist where billing is on and the
// baseline grants it; the Catalog section remains readable after independent feature grant loss; a
// session that may only read sees the catalogue and the code with none of its controls.

test.describe('the entry of the navigation', () => {
  test('lists the vouchers in the catalog where the release ships them, and opens them', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);
    const list = new VoucherListDriver(page);
    await installVouchersWorld(page);

    await nav.gotoShell();
    await nav.open();

    await nav.expectEntries([
      'Invoices',
      'Licenses',
      'Entitlements',
      'Add-ons',
      'Vouchers',
    ]);
    await expect(nav.entry('Vouchers')).toHaveAttribute(
      'href',
      '/catalog/vouchers',
    );
    await nav.entry('Vouchers').click();
    await expect(page).toHaveURL('/catalog/vouchers');
    await list.expectLoaded();
    // On a page of the section, the section stays open.
    await expect(nav.catalog()).toHaveAttribute('aria-expanded', 'true');
  });

  test('stays on the entry while a voucher is read', async ({ page }) => {
    const nav = new BillingNavDriver(page);
    await installVouchersWorld(page);

    await page.goto('/catalog/vouchers/voucher-welcome');

    await expect(nav.catalog()).toHaveAttribute('aria-expanded', 'true');
    await expect(nav.entry('Vouchers')).toHaveAttribute('aria-current', 'page');
  });

  test('remains reachable when the independent grant is lost', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);
    await installVouchersWorld(page, createVouchersNotShippedBillingModel());

    await nav.gotoShell();
    await nav.open();

    await nav.expectEntries(['Invoices', 'Add-ons']);
    await expect(nav.entry('Vouchers')).toBeVisible();
  });

  test('is left out for a session that may not read them, and offered to one that may', async ({
    page,
  }) => {
    const nav = new BillingNavDriver(page);
    await signInWithScopes(page, [
      'read:billing',
      'read:instances',
      'read:addons',
    ]);
    await installVouchersWorld(page);

    await nav.gotoShell();
    await nav.open();

    await nav.expectEntries(['Invoices', 'Add-ons']);
    await expect(nav.entry('Vouchers')).toHaveCount(0);

    await signInWithScopes(page, [...SESSION_SCOPES.reader]);
    await nav.gotoShell();
    await nav.open();
    await expect(nav.entry('Vouchers')).toBeVisible();
  });
});

test.describe('after the vouchers grant is lost', () => {
  for (const path of [
    '/catalog/vouchers/new',
    '/catalog/vouchers/voucher-draft/edit',
    '/customers/instances/initech-prod/billing/redeem-voucher',
  ]) {
    test(`blocks expansion at ${path}`, async ({ page }) => {
      await installVouchersWorld(page, createVouchersNotShippedBillingModel());
      await page.goto(path);
      await new BillingNavDriver(page).expectUnavailable('FEATURE_UNAVAILABLE');
    });
  }

  test('keeps catalogue reads, archive and redemptions reachable but blocks new codes', async ({
    page,
  }) => {
    await page.clock.setFixedTime(new Date(BILLED_NOW));
    await installVouchersWorld(page, createVouchersNotShippedBillingModel());
    await page.goto('/catalog/vouchers/voucher-welcome');
    await expect(page.getByTestId('voucher-code')).toBeVisible();
    await expect(new VoucherDetailDriver(page).editors()).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Archive', exact: true }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Add a boost' })).toHaveCount(
      0,
    );

    await page.goto('/customers/instances/initech-prod/billing');
    await expect(page.getByTestId('instance-vouchers')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Apply a code' })).toHaveCount(
      0,
    );
    await expect(
      page
        .getByTestId('instance-vouchers')
        .getByRole('button', { name: /^Revoke/ })
        .first(),
    ).toBeVisible();
    await page.goto('/customers/instances/initech-fresh/billing/subscribe');
    await expect(
      page.getByRole('dialog').getByLabel(/^Base price/),
    ).toBeVisible();
    await expect(page.getByLabel(/^Voucher code/)).toHaveCount(0);
  });

  test('offers Retry for an unknown grant and recovers when it can be checked', async ({
    page,
  }) => {
    const model = createVouchersNotShippedBillingModel();
    model.setCapabilities({
      ...model.getCapabilities(),
      featureCheckUnavailable: ['vouchers'],
    });
    await installVouchersWorld(page, model);
    await page.goto('/catalog/vouchers/new');
    await new BillingNavDriver(page).expectUnavailable('UNREACHABLE');
    model.setCapabilities(billingCapabilitiesProfiles.stackWithVouchers());
    await updateBillingAppMocks(page, model);
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'New voucher', exact: true }),
    ).toBeVisible();
    await expect(page.getByTestId('billing-unavailable')).toHaveCount(0);
  });
});

test.describe('a voucher the API refuses to give', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(BILLED_NOW));
  });

  test('is explained as a missing scope, naming the one the API names, on a deep link, around the console, with nothing to retry', async ({
    page,
  }) => {
    const model = createVouchersBillingModel();
    model.vouchers.armProblem('getVoucher', {
      code: 'Auth.MissingScope',
      detail: 'missing required scope: read:vouchers',
      status: 403,
    });
    await installVouchersWorld(page, model);

    await page.goto('/catalog/vouchers/voucher-welcome');

    const error = page.getByTestId('billing-route-error');
    await expect(error).toContainText('Missing access');
    await expect(error).toContainText('read:vouchers');
    // Asking again cannot give a token the scope.
    await expect(error.getByRole('button', { name: 'Retry' })).toHaveCount(0);
  });

  test('is explained the same way where it is the discount a boost is made for', async ({
    page,
  }) => {
    const model = createVouchersBillingModel();
    model.vouchers.armProblem('getVoucher', {
      code: 'Auth.MissingScope',
      detail: 'missing required scope: read:vouchers',
      status: 403,
    });
    await installVouchersWorld(page, model);

    await page.goto('/catalog/vouchers/new?boostFor=voucher-welcome');

    const error = page.getByTestId('billing-route-error');
    await expect(error).toContainText('Missing access');
    await expect(error).toContainText('read:vouchers');
  });

  test('is read again on Retry when the API could not answer for a moment', async ({
    page,
  }) => {
    const model = createVouchersBillingModel();
    model.vouchers.armProblem('getVoucher', {
      code: 'UNAVAILABLE',
      detail: 'the service is not available',
      status: 503,
    });
    await installVouchersWorld(page, model);

    await page.goto('/catalog/vouchers/voucher-welcome');

    const error = page.getByTestId('billing-route-error');
    await error.getByRole('button', { name: 'Retry' }).click();
    await new VoucherDetailDriver(page).expectLoaded('Welcome spring');
  });
});

test.describe('a session that may only read the vouchers', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(new Date(BILLED_NOW));
    await signInWithScopes(page, [...SESSION_SCOPES.reader]);
    await installVouchersWorld(page);
  });

  test('reads the catalogue, with no way to make a voucher', async ({
    page,
  }) => {
    const list = new VoucherListDriver(page);

    await list.goto();
    await list.searchField().fill('Welcome spring');

    await expect(list.row('Welcome spring')).toContainText(
      'WELCOME-SPRING-2027',
    );
    await expect(list.newVoucher()).toHaveCount(0);
  });

  test('reads a voucher with its code and what was redeemed of it, and nothing to edit, publish, archive or revoke', async ({
    page,
  }) => {
    const detail = new VoucherDetailDriver(page);

    await detail.goto('voucher-welcome', 'Welcome spring');

    await expect(detail.code()).toHaveText('WELCOME-SPRING-2027');
    await expect(detail.redemption('initech-annual')).toBeVisible();
    await expect(detail.editLink()).toHaveCount(0);
    await expect(detail.field('Name')).toContainText('Welcome spring');
    await expect(detail.editors()).toHaveCount(0);
    await expect(detail.addBoostLink()).toHaveCount(0);
    await expect(detail.archiveButton()).toHaveCount(0);
    await expect(detail.publishButton()).toHaveCount(0);
    await expect(detail.revokeButton('initech-annual')).toHaveCount(0);
  });

  test('opens no dialog for an old link that asked to change a voucher', async ({
    page,
  }) => {
    const detail = new VoucherDetailDriver(page);

    await page.goto('/catalog/vouchers/voucher-welcome?mode=configure');
    await detail.expectLoaded('Welcome spring');

    await expect(detail.dialog()).toHaveCount(0);
    await expect(detail.editors()).toHaveCount(0);
  });
});

test.describe('a session that may write the vouchers', () => {
  test('is offered every control of the catalogue', async ({ page }) => {
    const list = new VoucherListDriver(page);
    const detail = new VoucherDetailDriver(page);
    await page.clock.setFixedTime(new Date(BILLED_NOW));
    await signInWithScopes(page, [...SESSION_SCOPES.admin]);
    await installVouchersWorld(page);

    await list.goto();
    await expect(list.newVoucher()).toBeVisible();

    await detail.goto('voucher-welcome', 'Welcome spring');
    await expect(detail.editors()).toHaveCount(4);
    await expect(detail.addBoostLink()).toBeVisible();
    await expect(detail.archiveButton()).toBeVisible();
    await expect(detail.revokeButton('initech-annual')).toBeVisible();
  });
});
