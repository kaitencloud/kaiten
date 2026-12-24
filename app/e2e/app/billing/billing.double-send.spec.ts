import { createAddonsBillingModel } from '../addons/addons.scenarios';
import { installAddonsWorld } from '../addons/install-addons-world';
import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import {
  delayRequests,
  pressTwiceInOneFrame,
} from '../_support/assertions/requests';
import { AddonPricesDriver } from '../_support/drivers/addon-prices.driver';
import { BillingSettingsDriver } from '../_support/drivers/billing-settings.driver';
import { InvoiceDetailDriver } from '../_support/drivers/invoice-detail.driver';
import { LicenseVersionFormDriver } from '../_support/drivers/license-version-form.driver';
import { LineDrilldownDriver } from '../_support/drivers/line-drilldown.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createBilledInstancesModel } from '../instances/instances.scenarios';
import { createBilledCatalogModel } from '../licenses/licenses.scenarios';
import { BILLED_NOW } from './billed-instances';
import {
  createBillingStackModel,
  createInvoicesModel,
  createStripeBillingModel,
  createSubscriptionsModel,
} from './billing.scenarios';

// A button that waits on the state of its request waits on what was painted, which is a
// frame after the click: two presses made before that frame are two requests. These specs
// press twice in the same task, with the API slowed so that the first request is still out,
// and want one request, one toast and one file.

const PUSHES = /\/api\/invoices\/[^/]+\/retry-push$/;
const SYNCS = /\/api\/invoices\/[^/]+\/sync$/;
const RECOMPOSES = /\/api\/invoices\/[^/]+\/recompose$/;
const ORGANIZATION_EXPORTS = /\/api\/usage\/reports\/export$/;
const ADDON_PRICES = /\/api\/addons\/[^/]+\/prices$/;
const LINE_REPORTS = /\/api\/invoices\/[^/]+\/lines\/[^/]+\/reports$/;
const LICENSE_PRICES = /\/api\/licenses\/[^/]+\/prices$/;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(BILLED_NOW));
});

test.describe('pressing an action of an invoice twice in the same frame', () => {
  test('pushes the invoice again once', async ({ page }) => {
    const invoice = new InvoiceDetailDriver(page);
    const writes = recordWrites(page, PUSHES);
    await installBillingAppMocks(page, createStripeBillingModel());
    await delayRequests(page, { ms: 800, pathname: PUSHES });

    await invoice.goto('inv-f1');
    await pressTwiceInOneFrame(invoice.action('Retry push'));

    await expectToast(
      page,
      'Push requested. Kaiten checks again every few seconds.',
    );
    expect(writes).toHaveLength(1);
  });

  test('reads the invoice back from Stripe once', async ({ page }) => {
    const invoice = new InvoiceDetailDriver(page);
    const writes = recordWrites(page, SYNCS);
    await installBillingAppMocks(page, createStripeBillingModel());
    await delayRequests(page, { ms: 800, pathname: SYNCS });

    await invoice.goto('inv-s1');
    await pressTwiceInOneFrame(invoice.action('Read from Stripe'));

    await expectToast(page, 'Invoice read from Stripe');
    expect(writes).toHaveLength(1);
  });

  test('recomposes a void invoice once, and lands on its replacement', async ({
    page,
  }) => {
    const invoice = new InvoiceDetailDriver(page);
    const writes = recordWrites(page, RECOMPOSES);
    await installBillingAppMocks(page, createInvoicesModel());
    await delayRequests(page, { ms: 800, pathname: RECOMPOSES });

    await invoice.goto('inv-v2');
    await invoice.action('Recompose').click();
    await pressTwiceInOneFrame(
      invoice
        .alertDialog()
        .getByRole('button', { name: 'Recompose', exact: true }),
    );

    await expectToast(page, 'Replacement invoice composed');
    expect(writes).toHaveLength(1);
  });
});

test.describe('pressing the export of a month twice in the same frame', () => {
  test('asks for one file', async ({ page }) => {
    const settings = new BillingSettingsDriver(page);
    await installInstanceAppMocks(page, createBilledInstancesModel());
    const exports = recordWrites(page, ORGANIZATION_EXPORTS, ['GET']);
    await installBillingAppMocks(page, createSubscriptionsModel());
    await delayRequests(page, {
      methods: ['GET'],
      ms: 800,
      pathname: ORGANIZATION_EXPORTS,
    });

    await settings.gotoSettings();
    const download = page.waitForEvent('download');
    await pressTwiceInOneFrame(settings.monthButton('September 2026'));
    await download;

    await expect(settings.monthButton('September 2026')).toBeEnabled();
    expect(exports).toHaveLength(1);
  });
});

test.describe('answering the replacement of a default price twice in the same frame', () => {
  test('creates one price', async ({ page }) => {
    const prices = new AddonPricesDriver(page);
    const writes = recordWrites(page, ADDON_PRICES);
    await installAddonsWorld(page, createAddonsBillingModel());
    await delayRequests(page, { ms: 800, pathname: ADDON_PRICES });

    await prices.goto('extra-seats-v2', 'Extra seats');
    await prices.addPrice().click();
    await prices.amountField().fill('15.00');
    await prices.defaultCheckbox().check();
    await prices.createButton().click();
    await pressTwiceInOneFrame(
      prices
        .confirmation()
        .getByRole('button', { name: 'Replace the default', exact: true }),
    );

    await expectToast(page, 'Price created');
    expect(writes).toHaveLength(1);
  });
});

test.describe('pressing the export of the reports of a line twice in the same frame', () => {
  test('asks for one file', async ({ page }) => {
    const drilldown = new LineDrilldownDriver(page);
    await installBillingAppMocks(page, createInvoicesModel());
    await delayRequests(page, {
      methods: ['GET'],
      ms: 800,
      pathname: LINE_REPORTS,
    });
    await drilldown.goto('inv-p1', 'inv-p1-line-1', 'Traces overage');
    await expect(drilldown.reportRows()).not.toHaveCount(0);

    // From here on: the page read the same path to draw its reports.
    const exports = recordWrites(page, LINE_REPORTS, ['GET']);
    const download = page.waitForEvent('download');
    await pressTwiceInOneFrame(drilldown.exportButton());
    await download;

    await expect(drilldown.exportButton()).toBeEnabled();
    expect(exports).toHaveLength(1);
  });
});

test.describe('resuming a copy of prices twice in the same frame', () => {
  test('copies each price that is left once', async ({ page }) => {
    const form = new LicenseVersionFormDriver(page);
    const model = createBilledCatalogModel();
    // The first price of the new version goes through; the second is refused.
    model.setNextProblem('createPrice', {
      after: 1,
      code: 'CreateLicensePrice.OverageUnreachable',
      detail: 'an overage price needs a grant whose overage can be reached',
      status: 422,
    });
    await installBillingAppMocks(page, createBillingStackModel());
    await installLicenseAppMocks(page, model);
    await delayRequests(page, { ms: 800, pathname: LICENSE_PRICES });
    await page.goto('/catalog/licenses/versions/pro-v2?draft=true');
    await form.expectLoaded('Pro');
    await form.submit();
    const banner = page
      .getByRole('alert')
      .filter({ hasText: 'The copy of prices stopped' });
    await expect(banner).toBeVisible();

    const writes = recordWrites(page, LICENSE_PRICES);
    await pressTwiceInOneFrame(
      banner.getByRole('button', { name: 'Resume the copy' }),
    );

    await expectToast(page, 'Prices copied');
    expect(writes).toHaveLength(1);
  });
});
