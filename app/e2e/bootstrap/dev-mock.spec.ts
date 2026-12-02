import { expect, test } from '@playwright/test';
import { startInLanguage } from '../app/_support/language';

test('dev:mock boots its own world and reads it after reload without a stack', async ({
  page,
}) => {
  const errors: string[] = [];
  const webhookRequests: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });
  page.on('request', (request) => {
    if (/\/api\/webhooks(?:[/?]|$)/.test(request.url()))
      webhookRequests.push(request.url());
  });
  await page.goto('/customers');
  await expect(
    page.getByRole('heading', { name: 'Customers', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('cell', { name: 'Gamma Labs', exact: true }),
  ).toBeVisible();
  await page.reload();
  await expect(
    page.getByRole('cell', { name: 'Acme Corp', exact: true }),
  ).toBeVisible();
  expect(errors).toEqual([]);
  // dev:mock serves no webhooks, and the console does not ask for them: a request
  // that can only end in a 404 would sit in the network tab of every page.
  expect(webhookRequests).toEqual([]);
});

test('dev:mock answers every request of the billing screens of the instances, the customers, the add-ons and the settings', async ({
  page,
}) => {
  // Fourteen screens, each compiled by the dev server on its first visit: a cold
  // server on a CI runner takes longer than the default 30 seconds.
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });

  // An instance that bills: its subscription, the invoice it will issue, its invoices.
  await page.goto('/customers/instances/globex-production/billing');
  await expect(page.locator('a[href^="/invoices/"]').first()).toBeVisible();
  // One that nobody bills yet, and the dialog that subscribes it with its prices.
  await page.goto('/customers/instances/gamma-production/billing/subscribe');
  await expect(
    page.getByRole('dialog').getByRole('combobox', { name: /Base price/ }),
  ).toBeVisible();
  // The add-ons an instance holds, and the dialog that adds one with the price of each.
  await page.goto('/customers/instances/globex-staging/billing');
  await expect(page.getByTestId('instance-addons')).toBeVisible();
  await page.goto('/customers/instances/globex-staging/billing/attach-addon');
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: /Add-on/ })
    .click();
  await page.getByRole('option').first().click();
  await expect(page.getByTestId('attach-addon-details')).toBeVisible();
  // The catalogue of add-ons, and what a version grants, is sold for and fits.
  await page.goto('/catalog/addons');
  await expect(
    page.getByRole('heading', { name: 'Add-ons', level: 1 }),
  ).toBeVisible();
  await page.goto('/catalog/addons/extra-seats/entitlements');
  await expect(
    page.getByRole('row').filter({ hasText: 'Seats' }),
  ).toBeVisible();
  await page.goto('/catalog/addons/extra-seats/prices');
  await expect(
    page.getByRole('row').filter({ hasText: 'Extra seat, monthly' }),
  ).toBeVisible();
  // The draft of the seats rates the calls it adds: a metered price beside its flat fee.
  await page.goto('/catalog/addons/extra-seats-v2/prices');
  await expect(
    page.getByRole('row').filter({ hasText: 'API calls, extra pack' }),
  ).toContainText('Usage-based');
  await page.goto('/catalog/addons/extra-seats/compatibility');
  await expect(
    page.getByRole('list', { name: 'Compatible licenses' }),
  ).toBeVisible();
  // The seats of an instance that holds add-ons and redeemed a boost say how their limit is
  // composed, and a limit only the license grants is a figure.
  await page.goto('/customers/instances/globex-staging/entitlements');
  await page
    .getByRole('button', { name: /limit of Seats is composed/ })
    .first()
    .click();
  await expect(page.getByTestId('limit-provenance')).toHaveText(
    /^10 license \+ 2 × 5 add-on × 2 voucher =\s40$/,
  );
  const calls = page.getByRole('row').filter({ hasText: 'API Calls' });
  await expect(calls).toBeVisible();
  await expect(calls.getByTestId('limit-provenance-trigger')).toHaveCount(0);
  // The journal of usage of a counter, a page of it.
  await page.goto(
    '/customers/instances/globex-production/entitlements?history=api-calls',
  );
  await expect(page.getByTestId('usage-history-reports')).toBeVisible();
  // An invoice with the lines of add-ons: the usage of the pack attached mid-period and the
  // fee of the one removed before the boundary, each named from what the instance has held,
  // and the reports behind the usage.
  await page.goto('/invoices/inv-globex-production-renewal');
  await expect(page.getByText('From the add-on Export pack')).toBeVisible();
  await expect(
    page.getByText(/^From the add-on Onboarding pack, removed on /),
  ).toBeVisible();
  await page.goto(
    '/invoices/inv-globex-production-renewal/lines/inv-globex-production-renewal-line-3',
  );
  await expect(page.getByTestId('line-addon')).toHaveText('Export pack');
  await expect(page.getByTestId('usage-window-sum').first()).toBeVisible();
  // The preview of an invoice of a version, priced with an add-on whose meter gets a sample.
  await page.goto('/catalog/licenses/business/prices');
  await page
    .getByRole('button', { name: 'Preview invoice', exact: true })
    .click();
  const preview = page.getByRole('dialog');
  await expect(
    preview.getByRole('group', { name: 'Usage', exact: true }),
  ).toBeVisible();
  await preview.getByRole('button', { name: 'Add an add-on' }).click();
  await preview.getByRole('button', { name: /Choose an add-on/ }).click();
  await page.getByRole('option', { name: /Export pack/ }).click();
  await preview.getByLabel('Report Exports').fill('150');
  await preview.getByRole('button', { name: 'Run preview' }).click();
  await expect(
    preview.getByRole('region', { name: 'Invoice preview' }),
  ).toBeVisible();
  // A customer with its billing e-mail and its invoices.
  await page.goto('/customers/globex');
  await expect(page.locator('a[href^="/invoices/"]').first()).toBeVisible();
  // The settings of billing, and the export of the data.
  await page.goto('/settings/billing');
  await expect(page.getByTestId('billing-defaults')).toBeVisible();
  await page.goto('/settings');
  await expect(page.getByTestId('export-data')).toBeVisible();

  expect(errors).toEqual([]);
});

test('dev:mock answers every request of the vouchers, of what an instance redeemed and of the invoice a discount is on', async ({
  page,
}) => {
  // Seven screens, each compiled by the dev server on its first visit.
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });

  // The catalogue of vouchers.
  await page.goto('/catalog/vouchers');
  await expect(
    page.getByRole('heading', { name: 'Vouchers', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: 'Launch discount' }),
  ).toBeVisible();
  // A voucher with its code in the header, what it does in words and the instances that
  // redeemed it.
  await page.goto('/catalog/vouchers/voucher-launch');
  await expect(page.getByTestId('voucher-code')).not.toBeEmpty();
  await expect(page.getByTestId('voucher-summary')).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: 'globex-staging' }),
  ).toBeVisible();
  // The wizard reads the entitlements a boost can change.
  await page.goto('/catalog/vouchers/new');
  await page.getByRole('button', { name: /^Boost/ }).click();
  await page.getByLabel(/^Name/).fill('More of everything');
  await page.getByRole('button', { name: /^Next/ }).click();
  await page.getByRole('button', { name: /Add a change/ }).click();
  await page
    .getByTestId('voucher-grant-row')
    .getByRole('button')
    .first()
    .click();
  await expect(page.getByRole('option').first()).toBeVisible();
  // What an instance redeemed, and the dialog that checks a code against it.
  await page.goto('/customers/instances/globex-staging/billing');
  await expect(page.getByTestId('instance-vouchers')).toBeVisible();
  await page.goto(
    '/customers/instances/globex-production/billing/redeem-voucher',
  );
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Voucher code/).fill('double-seats-globex');
  await dialog.getByRole('button', { name: /^Check the code/ }).click();
  await expect(page.getByTestId('redeem-verdict-valid')).toBeVisible();
  // The invoice a discount is on, with how the discount was composed.
  await page.goto('/invoices/inv-acme-production-activation');
  await expect(page.getByTestId('invoice-line-discount')).toBeVisible();

  expect(errors).toEqual([]);
});

test('dev:mock answers every request of Stripe: its connector, the health of billing, an invoice it collects, the provider of a contract and the payment method of a customer', async ({
  page,
}) => {
  // Eight screens, each compiled by the dev server on its first visit.
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });

  // The tile of the connectors, among the connected ones, and the page of the connector,
  // whose key is a password that is never read back.
  await page.goto('/integrations/connectors');
  await expect(
    page.getByRole('button', { name: 'Manage' }).first(),
  ).toBeVisible();
  await page.goto('/integrations/connectors/stripe');
  await expect(page.getByTestId('stripe-settings')).toBeVisible();
  await expect(page.getByLabel('Restricted API key')).toHaveAttribute(
    'type',
    'password',
  );
  // Where Stripe stands in the settings of billing, and what needs attention.
  await page.goto('/settings/billing');
  await expect(page.getByTestId('billing-provider-stripe')).toContainText(
    'Connected',
  );
  await expect(page.getByTestId('billing-provider-sync')).toBeVisible();
  await expect(
    page
      .getByTestId('billing-health-tiles')
      .or(page.getByTestId('billing-health-clear')),
  ).toBeVisible();
  // An invoice Stripe collects, how its amounts compare, and one whose push failed.
  await page.goto('/invoices/inv-acme-us-renewal-2');
  await expect(page.getByTestId('invoice-provider-links')).toBeVisible();
  await expect(page.getByTestId('reconciliation')).toContainText('Differ');
  await expect(page.getByTestId('reconciliation-due-date')).toContainText(
    'Due date in Stripe',
  );
  await page.goto('/invoices/inv-acme-us-renewal-4');
  await expect(page.getByTestId('invoice-push-error')).toBeVisible();
  // The provider of a contract that Stripe collects, and the invoices still open.
  await page.goto('/customers/instances/acme-us/billing/terms');
  await expect(
    page.getByRole('dialog').getByRole('combobox', { name: /Collected by/ }),
  ).toBeVisible();
  // The payment method of two customers, and the portal that follows from it.
  await page.goto('/customers/globex');
  await expect(page.getByTestId('payment-method')).toContainText(
    'Visa ending in 4242',
  );
  await page.goto('/customers/acme-corp');
  await expect(page.getByTestId('payment-method')).toContainText(
    'Last charge failed',
  );

  expect(errors).toEqual([]);
});

test('dev:mock answers every request of the publishable keys: the list with and without the revoked ones, the page of the dialogs and the Integrations entry', async ({
  page,
}) => {
  // Four screens, each compiled by the dev server on its first visit.
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });

  // The keys of the world: live ones and revoked ones, only their last four characters.
  await page.goto('/integrations/publishable-keys');
  await expect(
    page.getByRole('heading', { name: 'Publishable keys', level: 1 }),
  ).toBeVisible();
  await expect(
    page.getByRole('row').filter({ hasText: 'Pricing page' }),
  ).toContainText('…x9Qa');
  await expect(
    page.getByRole('row').filter({ hasText: 'Docs site' }),
  ).toHaveCount(0);
  // Billing is on, so the section of the navigation lists the page.
  await expect(
    page
      .locator('[data-sidebar="content"]')
      .getByRole('link', { name: 'Publishable keys', exact: true }),
  ).toBeVisible();
  await page.getByRole('switch', { name: 'Include revoked' }).click();
  await expect(
    page.getByRole('row').filter({ hasText: 'Docs site' }),
  ).toContainText('Revoked');
  // A key issued is shown once, and listed by its last four characters after.
  await page.goto('/integrations/publishable-keys/new');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Label/).fill('Checkout');
  await dialog.getByRole('button', { name: 'Create key' }).click();
  await expect(dialog.getByTestId('created-key')).toHaveValue(/^pk_/);
  await dialog.getByRole('button', { name: 'Done' }).click();
  // (The staging storefront's row says "Anonymous checkout", so the new key is found by its start.)
  await expect(page.getByRole('row', { name: /^Checkout …/ })).toBeVisible();
  // And one is changed, from its own address: the staging storefront opens the anonymous
  // checkout on Cloudflare's test widget, with a secret stored that the form never shows.
  await page.goto(
    '/integrations/publishable-keys/publishable-key-staging/edit',
  );
  await expect(page.getByRole('dialog').getByLabel(/^Label/)).toHaveValue(
    'Staging storefront',
  );
  await expect(
    page.getByRole('dialog').getByRole('switch', {
      name: 'Allow anonymous checkout',
    }),
  ).toHaveAttribute('aria-checked', 'true');
  await expect(
    page.getByRole('dialog').getByTestId('turnstile-secret-status'),
  ).toBeVisible();

  expect(errors).toEqual([]);
});

test('dev:mock answers the Billing column of the lists of instances, a page of subscriptions at a time', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });

  // The list of instances: each state of a subscription, and an instance nobody bills.
  await page.goto('/customers/instances');
  await expect(
    page.getByRole('columnheader', { name: 'Billing' }),
  ).toBeVisible();
  const state = (name: string) =>
    page.getByRole('row').filter({ hasText: name }).locator('[data-status]');
  await expect(state('Globex Production')).toHaveText('Past due');
  await expect(state('Beta Staging')).toHaveText('Trial');
  await expect(state('Acme Legacy')).toHaveText('Canceled');
  await expect(state('Globex Staging')).toHaveText('Cancels at period end');
  await expect(state('Acme Production')).toHaveText('Active');
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: 'Gamma Production' })
      .getByText('Not subscribed'),
  ).toBeAttached();
  // The card of a customer's instances reads the same subscriptions.
  await page.goto('/customers/globex');
  await expect(
    page
      .getByRole('row')
      .filter({ hasText: 'Globex Production' })
      .locator('[data-status]'),
  ).toHaveText('Past due');

  expect(errors).toEqual([]);
});

test('dev:mock answers the prices of the licenses in one document, for the list and for the plans of a subscription', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });
  const prices: string[] = [];
  page.on('request', (request) => {
    const { pathname } = new URL(request.url());
    if (
      request.method() === 'GET' &&
      /\/api\/licenses\/[^/]+\/prices$/.test(pathname)
    ) {
      prices.push(pathname);
    }
  });

  // How each family is sold: its fees and usage, free, or on request.
  await page.goto('/catalog/licenses');
  const family = (name: string) =>
    page
      .locator('[data-slot="accordion-item"]')
      .filter({ has: page.getByText(name, { exact: true }) })
      .getByTestId('license-price-summary');
  await expect(family('Business')).toHaveText(
    '$99.00/month·$990.00/year+ usage',
  );
  await expect(family('Enterprise')).toHaveText('Custom pricing');
  await expect(family('Trial')).toHaveText('Free');

  // The plans an instance can move to: the versions on sale, from the same document.
  await page.goto('/customers/instances/globex-production/billing/plan-change');
  await page.getByRole('combobox', { name: /New plan/ }).click();
  await expect(page.getByRole('option').first()).toBeVisible();
  expect(await page.getByRole('option').count()).toBeGreaterThan(0);

  // No version had its prices read apart.
  expect(prices).toEqual([]);
  expect(errors).toEqual([]);
});

test('dev:mock answers every request of the Features: the list, a Feature and its timeline', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });

  // The list reads every Feature of the world, and the Features entry leads to it.
  await page.goto('/catalog/features');
  await expect(
    page.getByRole('heading', { name: 'Features', level: 1 }),
  ).toBeVisible();
  await expect(page.getByText('Showing 1-10 of 12 records')).toBeVisible();
  await expect(
    page.getByText('Homepage redesign', { exact: true }),
  ).toBeVisible();
  // A Feature, whose timeline names the Release a change of stage came with.
  await page.goto('/catalog/features/notification-hub');
  await expect(
    page.getByRole('heading', { name: 'Notification hub', level: 1 }),
  ).toBeVisible();
  await expect(page.getByRole('list', { name: 'Timeline' })).toBeVisible();
  await expect(
    page.getByRole('list', { name: 'Timeline' }).getByRole('listitem'),
  ).toHaveCount(4);
  await expect(page.getByRole('link', { name: 'v1.4.0' })).toHaveAttribute(
    'href',
    '/releases/release-1-4-0',
  );
  // One whose target was postponed twice.
  await page.goto('/catalog/features/homepage-redesign');
  await expect(
    page
      .getByRole('list', { name: 'Timeline' })
      .getByText('Target postponed', { exact: true }),
  ).toHaveCount(2);

  expect(errors).toEqual([]);
});

// The audit trail of the world records the creation of one Feature and the move of another, each
// as the history of that Feature tells it, who made it included.
for (const [language, created, stageChanged] of [
  ['en', 'Feature created', 'Feature stage changed'],
  ['fr', 'Fonctionnalité créée', 'Étape de la fonctionnalité modifiée'],
] as const) {
  test(`dev:mock draws the creation of a Feature and the move of another in its audit trail, in ${language === 'en' ? 'English' : 'French'}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('console', (message) => {
      if (message.text().includes('[MSW] Unhandled API request:'))
        errors.push(message.text());
    });
    await startInLanguage(page, language);

    await page.goto('/audit-trail');

    await expect(
      page.getByRole('button', { name: new RegExp(created) }),
    ).toContainText('Ada Lovelace');
    await expect(
      page.getByRole('button', { name: new RegExp(stageChanged) }),
    ).toContainText('Alan Turing');
    expect(errors).toEqual([]);
  });
}

test('dev:mock serves the settings of a family and an entitlement on the billing date', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });

  // Starter falls back to the free Trial license and reminds of a trial's end five days before.
  await page.goto('/catalog/licenses');
  // Business is public, has a paid version and names no fallback: its row warns about
  // it, and Starter, which falls back to Trial, does not.
  const warnings = page.getByTestId('license-family-fallback-warning');
  await expect(warnings).toHaveCount(1);
  await expect(warnings).toContainText(
    'anonymous checkout with an amount due today',
  );
  await page.getByRole('link', { name: 'Settings of Starter' }).click();
  const dialog = page.getByRole('dialog');
  await expect(
    dialog.getByRole('combobox', { name: /When a subscription ends/ }),
  ).toContainText('Trial');
  await expect(
    dialog.getByRole('textbox', { name: /^Trial reminder/ }),
  ).toHaveValue('5');

  // The reports an organization exports are counted per billing period, which is fixed once set:
  // the page of the entitlement shows it as plain text, with no editor of the usage reset.
  await page.goto('/catalog/entitlements/report-exports');
  const general = page
    .locator('main [data-slot="card"]')
    .filter({ hasText: 'General Information' });
  await expect(general).toContainText('Window aligned on');
  await expect(general).toContainText('Billing date');
  await expect(general.getByTitle('Edit usage reset')).toHaveCount(0);

  expect(errors).toEqual([]);
});

test('dev:mock answers every request of Plan & usage: the session, the portal, the plans and the checkout on Kaiten Cloud', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  const kaitenCloud: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });
  page.on('request', (request) => {
    if (request.url().startsWith('https://kaiten-cloud.test/api/'))
      kaitenCloud.push(new URL(request.url()).pathname);
  });

  // The settings offer the page: dev:mock names the Kaiten Cloud its mocks stand for.
  await page.goto('/settings');
  await page.getByRole('link', { name: 'Open plan & usage' }).click();
  await expect(page.locator('[data-slot="current-plan-price"]')).toHaveText(
    '$0.00/month',
  );
  // What the plan has used, the quotas nothing caps included.
  await expect(page.locator('[data-slot="license-usage-quota"]')).toHaveCount(
    4,
  );
  await page.getByRole('button', { name: 'Select plan' }).click();
  await expect(page).toHaveURL(/\?plan=kaiten-growth-v1$/);
  await expect(
    page.locator('[data-slot="checkout-flow"]').getByRole('status'),
  ).toHaveText('$79.00');

  expect(new Set(kaitenCloud)).toEqual(
    new Set([
      '/api/public/catalog',
      '/api/public/session/checkout',
      '/api/public/session/invoices',
      '/api/public/session/portal',
    ]),
  );
  expect(errors).toEqual([]);
});

test('dev:mock counts an entitlement per resource: its figure is the highest counter, which a report and a deletion move', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.text().includes('[MSW] Unhandled API request:'))
      errors.push(message.text());
  });
  const resources =
    '/api/instances/acme-production/entitlements/sources-per-competitor/resources';
  // The calls of the vendor's product, which the mocks of the page answer as the API does.
  const report = (resource: string) =>
    page.evaluate(async (path) => {
      const response = await fetch(path, {
        body: JSON.stringify({
          behavior: 'append',
          value: { type: 'number', value: 1 },
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
      });

      return response.status;
    }, `${resources}/${resource}/usage`);
  const forget = (resource: string) =>
    page.evaluate(async (path) => {
      const response = await fetch(path, { method: 'DELETE' });

      return response.status;
    }, `${resources}/${resource}`);
  const drawer = page.getByTestId('entitlement-resources');
  const keys = drawer.locator('tbody tr td:first-child');
  const summary = page
    .getByRole('row')
    .filter({ hasText: 'Sources per Competitor' })
    .getByTestId('entitlement-resources-summary');

  // Acme Production follows three competitors, one of them at the limit of 4: the row says
  // so beside its figure, and the drawer lists them in the order of their keys.
  await page.goto('/customers/instances/acme-production/entitlements');
  await expect(summary).toHaveText('3 resources, 1 at limit');
  await summary.click();
  await expect(keys).toHaveText(['paid', 'schematic', 'stigg']);
  // The vendor's product reports another competitor and forgets one: the figure and the list
  // are computed from the counters again, and a reload keeps them.
  expect(await report('ahrefs')).toBe(200);
  expect(await forget('schematic')).toBe(204);
  await page.goto(
    '/customers/instances/acme-production/entitlements?resources=sources-per-competitor',
  );
  await expect(keys).toHaveText(['ahrefs', 'paid', 'stigg']);
  await drawer.getByRole('button', { name: 'Close' }).first().click();
  await expect(summary).toHaveText('3 resources, 0 at limit');

  expect(errors).toEqual([]);
});
