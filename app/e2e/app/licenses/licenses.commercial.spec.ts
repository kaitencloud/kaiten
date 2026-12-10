import { expect, expectToast, recordWrites, test } from '../_support/app-test';
import { LicenseCommercialDriver } from '../_support/drivers/license-commercial.driver';
import { LicenseDetailDriver } from '../_support/drivers/license-detail.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import {
  createBillingDisabledModel,
  createBillingStackModel,
} from '../billing/billing.scenarios';
import { createPricedCatalogModel } from './licenses.scenarios';

// How a version is sold, beside what it grants: its pricing type, the trial a
// subscription starts with, whether sign-up captures a payment method, and where
// a buyer is sent when the version cannot be bought self-serve. They are fields
// of the version, each edited in place on its card and saved on its own with the
// update that restates the version, and they are billing's: where billing is
// not there, there is nothing to show or to edit.

const LICENSE_WRITES = /^\/api\/licenses\/[^/]+$/;

test.describe('the commercial terms of a version', () => {
  test.beforeEach(async ({ page }) => {
    await installBillingAppMocks(page, createBillingStackModel());
  });

  test('are shown on the overview of the version, as the API has them', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await detail.goto('pro-v4', 'Pro');

    await expect(commercial.card()).toContainText('Commercial terms');
    await expect(commercial.field('Pricing type')).toContainText('Paid');
    await expect(commercial.field('Free trial')).toContainText('14 days');
    await expect(commercial.field('Payment method')).toContainText(
      'Not required',
    );
    // No call-to-action URL was ever set.
    await expect(commercial.field('Call-to-action URL')).toContainText('-');
  });

  test('are edited in place, one at a time, each saved on its own and shown once saved', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());
    const writes = recordWrites(page, LICENSE_WRITES);

    await detail.goto('pro-v4', 'Pro');

    await commercial.choosePricingType('Custom');
    await expect(commercial.field('Pricing type')).toContainText('Custom');
    await expectToast(page, 'Change saved: Pricing type');

    await commercial.type('Free trial', '30');
    await expect(commercial.field('Free trial')).toContainText('30 days');

    await commercial.choosePaymentMethod('Captured at sign-up');
    await expect(commercial.field('Payment method')).toContainText(
      'Captured at sign-up',
    );

    await commercial.type('Call-to-action URL', 'https://acme.test/contact');
    await expect(
      commercial.field('Call-to-action URL').getByRole('link'),
    ).toHaveAttribute('href', 'https://acme.test/contact');
    await expect(page).toHaveURL('/catalog/licenses/pro-v4');

    // Each update restates the version, which the API requires, read again
    // first: the last one carries the terms the three before it saved.
    await expect.poll(() => writes.length).toBe(4);
    expect(writes.map(({ body }) => body)).toEqual([
      expect.objectContaining({ pricingType: 'CUSTOM', trialPeriodDays: 14 }),
      expect.objectContaining({ pricingType: 'CUSTOM', trialPeriodDays: 30 }),
      expect.objectContaining({ requiresPaymentMethod: true }),
      {
        description: 'Pro plan, Pro 2027',
        isDefault: false,
        name: 'Pro',
        pricingType: 'CUSTOM',
        requiresPaymentMethod: true,
        selfServeCtaUrl: 'https://acme.test/contact',
        trialPeriodDays: 30,
        type: 'PAID',
        versionName: 'Pro 2027',
      },
    ]);
  });

  test('refuse a trial of less than a day or of more than a year and a URL that is not one, in the editor, before anything is sent', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());
    const writes = recordWrites(page, LICENSE_WRITES);

    await detail.goto('pro-v4', 'Pro');

    await commercial.open('Free trial');
    await commercial.input('Free trial').fill('0');
    await expect(
      commercial.editor('Free trial').getByText('Must be at least 1'),
    ).toBeVisible();
    await expect(commercial.save('Free trial')).toBeDisabled();
    await commercial.input('Free trial').fill('366');
    await expect(
      commercial.editor('Free trial').getByText('Must be 365 or less'),
    ).toBeVisible();
    await expect(commercial.save('Free trial')).toBeDisabled();
    await page.keyboard.press('Escape');

    await commercial.open('Call-to-action URL');
    await commercial.input('Call-to-action URL').fill('ftp://x');
    await expect(
      commercial
        .editor('Call-to-action URL')
        .getByText('Enter an http or https URL'),
    ).toBeVisible();
    await commercial
      .input('Call-to-action URL')
      .fill(`https://${'a'.repeat(2041)}`);
    await expect(
      commercial
        .editor('Call-to-action URL')
        .getByText('At most 2,048 characters'),
    ).toBeVisible();
    await expect(commercial.save('Call-to-action URL')).toBeDisabled();
    await page.keyboard.press('Escape');

    await expect(commercial.field('Free trial')).toContainText('14 days');
    expect(writes).toEqual([]);
  });

  test('clear a trial with 0 and a call-to-action URL with the empty string, which is how the API empties them', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());
    const writes = recordWrites(page, LICENSE_WRITES);

    // A version with a URL first, so that there is something to clear.
    await detail.goto('pro-v4', 'Pro');
    await commercial.type('Call-to-action URL', 'https://acme.test/contact');
    await expect(commercial.field('Call-to-action URL')).toContainText(
      'https://acme.test/contact',
    );

    await commercial.type('Free trial', '');
    await expect(commercial.field('Free trial')).toContainText('No trial');
    await commercial.type('Call-to-action URL', '');

    await expect.poll(() => writes.length).toBe(3);
    expect(writes[1].body).toMatchObject({ trialPeriodDays: 0 });
    expect(writes[2].body).toMatchObject({ selfServeCtaUrl: '' });
    await expect(commercial.field('Call-to-action URL')).toContainText('-');
    await expect(
      commercial.field('Call-to-action URL').getByRole('link'),
    ).toHaveCount(0);
  });

  test('send nothing for what a version never had and nobody typed', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());
    const writes = recordWrites(page, LICENSE_WRITES);

    // v2 has a trial too, but no URL: only the payment method changes.
    await detail.goto('pro-v2', 'Pro');
    await commercial.choosePaymentMethod('Captured at sign-up');

    await expectToast(page, 'Change saved: Payment method');
    const [{ body }] = writes;
    expect(body).not.toHaveProperty('selfServeCtaUrl');
    expect(body).toMatchObject({ requiresPaymentMethod: true });
  });

  test('show the refusal of a free version that holds a price, a deprecated one included, and put the pricing type back', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    // pro-v2 holds a monthly base, an overage and a deprecated annual price, all above 0.
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await detail.goto('pro-v2', 'Pro');
    await commercial.choosePricingType('Free');

    await expectToast(
      page,
      'License "pro-v2" holds 3 price(s) above 0, so it cannot be FREE: deprecate them on a new version, or keep it PAID',
    );
    await expect(commercial.field('Pricing type')).toContainText('Paid');
  });

  test('make a version with no price free', async ({ page }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await detail.goto('pro-v4', 'Pro');
    await commercial.choosePricingType('Free');

    await expectToast(page, 'Change saved: Pricing type');
    await expect(commercial.field('Pricing type')).toContainText('Free');
  });

  test('show any other refusal of the API, and put the term back', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    const model = createPricedCatalogModel();
    model.setNextProblem('updateLicense', {
      code: 'UpdateLicense.NotFound',
      detail: 'license "pro-v4" was removed in the meantime',
      status: 404,
    });
    await installLicenseAppMocks(page, model);

    await detail.goto('pro-v4', 'Pro');
    await commercial.choosePaymentMethod('Captured at sign-up');

    await expectToast(page, 'license "pro-v4" was removed in the meantime');
    await expect(commercial.field('Payment method')).toContainText(
      'Not required',
    );
  });

  test('discard what was typed on Escape', async ({ page }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());
    const writes = recordWrites(page, LICENSE_WRITES);

    await detail.goto('pro-v4', 'Pro');
    await commercial.open('Free trial');
    await commercial.input('Free trial').fill('99');
    await page.keyboard.press('Escape');

    await expect(commercial.editor('Free trial')).toHaveCount(0);
    await expect(commercial.field('Free trial')).toContainText('14 days');
    expect(writes).toEqual([]);
  });

  test('open no dialog from an old address that named the edit mode', async ({
    page,
  }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);
    await installLicenseAppMocks(page, createPricedCatalogModel());

    await page.goto('/catalog/licenses/pro-v4?mode=configure');

    await detail.expectLoaded('Pro');
    await expect(commercial.card()).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
});

test.describe('where billing is not there', () => {
  test.beforeEach(async ({ page }) => {
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    await installLicenseAppMocks(page, createPricedCatalogModel());
  });

  test('show no commercial terms', async ({ page }) => {
    const detail = new LicenseDetailDriver(page);
    const commercial = new LicenseCommercialDriver(page);

    await detail.goto('pro-v4', 'Pro');
    await detail.expectState('Draft');
    await expect(commercial.card()).toHaveCount(0);
  });
});
