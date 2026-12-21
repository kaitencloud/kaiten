import { expect, test } from '../_support/app-test';
import {
  expectNoAccessibilityViolations,
  useLightTheme,
} from '../_support/assertions/accessibility';
import { CustomersWatchDriver } from '../_support/drivers/customers-watch.driver';
import { startInLanguage } from '../_support/language';
import { installMswMocks } from '../_support/mocks/install-app-mocks';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { createBillingDisabledModel } from '../billing/billing.scenarios';
import {
  createSignalsBillingModel,
  createSignalsDashboardModel,
  createSignalsInstancesModel,
  SIGNALS_NOW,
} from '../instances/instances.signals.scenarios';

// The customers to watch, on the world of the dates and the standing (see
// `instances/instances.signals.scenarios.ts`), at 7 October 2026, noon, UTC: Initech
// gathers signals over several instances, Hooli has a term over and is silent, Soylent
// has one instance with no zone, Globex has a maintenance and nothing else and Umbrella
// has nothing to report.

test.use({ timezoneId: 'America/Los_Angeles' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(SIGNALS_NOW));
  await installInstanceAppMocks(page, createSignalsInstancesModel());
});

async function install(page: Parameters<typeof installInstanceAppMocks>[0]) {
  await installBillingAppMocks(page, createSignalsBillingModel());
  await installMswMocks(page, 'dashboard', createSignalsDashboardModel());
}

test.describe('the customers to watch', () => {
  test('lists the customers the most urgent first, with the level of each in words', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);

    await watch.goto();

    await expect
      .poll(() => watch.customerNames())
      .toEqual(['Initech', 'Hooli', 'Soylent', 'Globex', 'Umbrella']);
    for (const [name, level] of [
      ['Initech', 'To act on'],
      ['Hooli', 'To act on'],
      ['Soylent', 'To look at'],
      ['Globex', 'Nothing to report'],
      ['Umbrella', 'Nothing to report'],
    ] as const) {
      await expect(
        watch.customerRow(name).locator('[data-level]'),
        name,
      ).toHaveText(level);
    }
    await expect(watch.customerRow('Initech')).toContainText('10 instances');
  });

  test('gathers the signals of the instances of a customer, those to act on first, each with its instance', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await watch.goto();

    const initech = watch.customerRow('Initech');
    for (const kind of ['incident', 'atLimit', 'pastDue', 'termExpired']) {
      await expect(watch.signal(initech, kind).first(), kind).toBeVisible();
      await expect(
        initech.locator('[data-tone="act"]').locator(`[data-signal="${kind}"]`),
      ).toHaveCount(1);
    }
    for (const kind of [
      'degraded',
      'watch',
      'silent',
      'termSoon',
      'trial',
      'archivedVersion',
      'noZone',
    ]) {
      await expect(
        initech
          .locator('[data-tone="look"]')
          .locator(`[data-signal="${kind}"]`),
        kind,
      ).toHaveCount(1);
    }
    // A signal says its instance when one raises it, and how many when several do.
    await expect(watch.signal(initech, 'pastDue')).toContainText(
      'Initech Late',
    );
    await expect(watch.signal(initech, 'termSoon')).toContainText(
      '2 instances',
    );
    await expect(
      initech
        .locator('[data-tone="act"]')
        .getByText('To act on', { exact: true }),
    ).toBeVisible();
    await expect(
      initech
        .locator('[data-tone="look"]')
        .getByText('To look at', { exact: true }),
    ).toBeVisible();
  });

  test('says the worst status, the worst standing, the nearest term and the last activity of a customer', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await watch.goto();

    const initech = watch.customerRow('Initech');
    await expect(initech.locator('td').nth(3)).toContainText('Incident');
    await expect(initech.locator('[data-standing]')).toHaveAttribute(
      'data-standing',
      'atLimit',
    );
    await expect(initech).toContainText('Initech Production');
    await expect(initech).toContainText('Oct 1, 2026');
    await expect(initech).toContainText('expired 6 days ago');
    await expect(initech).toContainText('Initech Late');
    await expect(initech).toContainText('Oct 7, 2026, 09:12');
    // Hooli's one instance did nothing in the window, which is not never.
    await expect(watch.customerRow('Hooli')).toContainText(
      'No accepted report or read since Sep 8, 2026',
    );
    await expect(watch.customerRow('Hooli')).not.toContainText(/never/i);
  });

  test('shows a maintenance on its customer and does not count it as a signal', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await watch.goto();

    const globex = watch.customerRow('Globex');
    await expect(globex).toContainText('Maintenance');
    await expect(globex.locator('[data-signal]')).toHaveCount(0);
    await expect(globex.locator('[data-level]')).toHaveText(
      'Nothing to report',
    );
    await expect(watch.card('calm')).toHaveAttribute('data-count', '2');
  });

  test('opens a customer to list its instances with their own signals, each linking to the instance', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await watch.goto();

    await expect(watch.instanceRow('Initech Late')).toHaveCount(0);
    await watch.toggle('Initech').click();

    const late = watch.instanceRow('Initech Late');
    await expect(late).toBeVisible();
    for (const kind of ['pastDue', 'termExpired', 'silent']) {
      await expect(watch.signal(late, kind), kind).toHaveCount(1);
    }
    await expect(watch.signal(late, 'incident')).toHaveCount(0);
    await expect(watch.instanceRow('Initech Seats')).toContainText('—');
    await expect(
      watch.instanceRow('Initech Checkout').locator('[data-signal="incident"]'),
    ).toHaveCount(1);
    await expect(watch.customerRows()).toHaveCount(5);

    await late.getByRole('link', { name: 'Initech Late' }).click();
    await expect(page).toHaveURL(/\/customers\/instances\/initech-late$/);
  });

  test('has the name of a customer lead to its page, and closes a row again', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await watch.goto();
    await watch.toggle('Initech').click();
    await watch.toggle('Initech').click();
    await expect(watch.instanceRow('Initech Late')).toHaveCount(0);

    await watch
      .customerRow('Hooli')
      .getByRole('link', { name: 'Hooli' })
      .click();

    await expect(page).toHaveURL(/\/customers\/hooli$/);
  });

  test('counts the customers of each level, and each count narrows the table to them through the address', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await watch.goto();

    await expect(watch.card('act')).toHaveAttribute('data-count', '2');
    await expect(watch.card('look')).toHaveAttribute('data-count', '1');
    await expect(watch.card('calm')).toHaveAttribute('data-count', '2');
    await expect(watch.card('calm')).toContainText(
      'Customers with nothing to report',
    );

    await watch.press('act').click();
    await expect(page).toHaveURL(/\?view=watch&level=act$/);
    await expect(watch.press('act')).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(() => watch.customerNames())
      .toEqual(['Initech', 'Hooli']);
    // The counts read every customer, whatever the table shows.
    await expect(watch.card('look')).toHaveAttribute('data-count', '1');

    await watch.press('look').click();
    await expect(page).toHaveURL(/\?view=watch&level=look$/);
    await expect.poll(() => watch.customerNames()).toEqual(['Soylent']);
    await watch.press('look').click();
    await expect(page).not.toHaveURL(/level=/);
    await expect(watch.customerRows()).toHaveCount(5);
  });

  test('opens on the level of a link', async ({ page }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);

    await watch.goto('?level=calm');

    await expect
      .poll(() => watch.customerNames())
      .toEqual(['Globex', 'Umbrella']);
  });

  test('searches by the name of a customer, and sorts a column', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await watch.goto();

    await page.getByRole('textbox', { name: 'Customer' }).fill('um');
    await expect.poll(() => watch.customerNames()).toEqual(['Umbrella']);
    await page.getByRole('textbox', { name: 'Customer' }).fill('');
    await expect.poll(() => watch.customerNames()).toHaveLength(5);

    await watch.header('Customer').getByRole('button').click();
    await expect
      .poll(() => watch.customerNames())
      .toEqual(['Globex', 'Hooli', 'Initech', 'Soylent', 'Umbrella']);
  });

  test('says the window really read, and moves with the period', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await watch.goto();

    await expect(watch.windowSentence()).toHaveText(
      'Reports and reads from Sep 8, 2026',
    );
    await watch.period('7 days').click();
    await expect(page).toHaveURL(/\?view=watch&range=7d$/);
    await expect(watch.windowSentence()).toContainText('Oct 1, 2026');
    await expect(watch.customerRow('Hooli')).toContainText('since Oct 1, 2026');
  });

  test('is a view of the Customers page, chosen with its view switch, and not a tab', async ({
    page,
  }) => {
    await install(page);
    await page.goto('/customers');
    const watch = new CustomersWatchDriver(page);

    // The tabs of the section are Customers, Instances and Checkouts; the table is the view.
    await expect(page.getByRole('link', { name: 'To watch' })).toHaveCount(0);
    await expect(watch.viewButton('table')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    const switchBox = await watch.viewSwitch().boundingBox();

    await watch.choose('watch');

    await expect(page).toHaveURL(/\/customers\?view=watch$/);
    await watch.expectLoaded();
    await expect
      .poll(() => watch.customerNames())
      .toEqual(['Initech', 'Hooli', 'Soylent', 'Globex', 'Umbrella']);
    // The title, the tabs and the switch do not move, and the focus is where it was.
    expect(await watch.viewSwitch().boundingBox()).toEqual(switchBox);
    await expect(watch.viewButton('watch')).toBeFocused();
    await expect(
      page.getByRole('link', { name: 'New Customer' }),
    ).toBeVisible();

    await watch.choose('table');

    await expect(page).toHaveURL(/\/customers$/);
    await expect(watch.viewButton('table')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await watch.viewSwitch().boundingBox()).toEqual(switchBox);
    await expect(watch.viewButton('table')).toBeFocused();
  });

  test('keeps the period and the level beside the view in the address, and drops them on the table', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);

    await watch.goto('?range=90d&level=act');
    await expect(page).toHaveURL(
      /\/customers\?view=watch&range=90d&level=act$/,
    );
    await expect
      .poll(() => watch.customerNames())
      .toEqual(['Initech', 'Hooli']);

    await watch.choose('table');

    await expect(page).toHaveURL(/\/customers$/);
    await page.goto('/customers?range=7d&level=act');
    await expect(watch.viewButton('table')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(page).not.toHaveURL(/range|level/);
  });

  test('has the toolbar of each view: the search and the Filter menu of the table, the search and the columns of the watch view, and the same switch and New Customer in both', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);
    await page.goto('/customers');

    await expect(
      page.getByRole('textbox', { name: 'Name', exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole('button', { exact: true, name: 'Filter' }),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^Columns/ })).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'New Customer' }),
    ).toBeVisible();

    await watch.choose('watch');
    await watch.expectLoaded();

    await expect(page.getByRole('textbox', { name: 'Customer' })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Columns/ })).toBeVisible();
    await expect(
      page.getByRole('button', { exact: true, name: 'Filter' }),
    ).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: 'New Customer' }),
    ).toBeVisible();
  });
});

test.describe('the reads that are missing', () => {
  test('without the summary the consumption signals and the last activity are absent, and a customer with no signal has no known signal', async ({
    page,
  }) => {
    await installBillingAppMocks(page, createSignalsBillingModel());
    const refused = createSignalsDashboardModel();
    refused.setReadError(403);
    await installMswMocks(page, 'dashboard', refused);
    const watch = new CustomersWatchDriver(page);

    await watch.goto();

    await expect(watch.header('Worst standing')).toHaveCount(0);
    await expect(watch.header('Last activity')).toHaveCount(0);
    const initech = watch.customerRow('Initech');
    for (const kind of ['atLimit', 'watch', 'silent']) {
      await expect(watch.signal(initech, kind), kind).toHaveCount(0);
    }
    // What the instances and the subscriptions say stays.
    for (const kind of [
      'incident',
      'pastDue',
      'termExpired',
      'trial',
      'noZone',
    ]) {
      await expect(watch.signal(initech, kind), kind).toHaveCount(1);
    }
    await expect(
      watch.customerRow('Umbrella').locator('[data-level]'),
    ).toHaveText('No known signal');
    await expect(watch.card('calm')).toContainText(
      'Customers with no known signal',
    );
    // No window is known: the selected period says what it reads, and nothing more.
    await expect(watch.windowSentence()).toHaveText(
      'Reports and reads over the last 30 days',
    );
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('without billing past due and the trials are absent', async ({
    page,
  }) => {
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    await installMswMocks(page, 'dashboard', createSignalsDashboardModel());
    const watch = new CustomersWatchDriver(page);

    await watch.goto();

    const initech = watch.customerRow('Initech');
    await expect(watch.signal(initech, 'pastDue')).toHaveCount(0);
    await expect(watch.signal(initech, 'trial')).toHaveCount(0);
    await expect(watch.signal(initech, 'atLimit')).toHaveCount(1);
    await expect(
      watch.customerRow('Umbrella').locator('[data-level]'),
    ).toHaveText('No known signal');
    await expect(watch.card('calm')).toContainText('no known signal');
  });

  test('with neither read keeps what the instances say', async ({ page }) => {
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    const refused = createSignalsDashboardModel();
    refused.setReadError(403);
    await installMswMocks(page, 'dashboard', refused);
    const watch = new CustomersWatchDriver(page);

    await watch.goto();

    await expect
      .poll(() => watch.customerNames())
      .toEqual(['Initech', 'Hooli', 'Soylent', 'Globex', 'Umbrella']);
    await expect(watch.card('act')).toHaveAttribute('data-count', '2');
    await expect(watch.card('look')).toHaveAttribute('data-count', '1');
  });
});

test.describe('read in French and checked for accessibility', () => {
  test('says the columns, the levels and the signals in French', async ({
    page,
  }) => {
    await startInLanguage(page, 'fr');
    await install(page);
    const watch = new CustomersWatchDriver(page);

    await watch.goto();

    await expect(watch.header('Fin de terme la plus proche')).toBeVisible();
    await expect(
      watch.customerRow('Initech').locator('[data-level]'),
    ).toHaveText('À traiter');
    await expect(
      watch.customerRow('Umbrella').locator('[data-level]'),
    ).toHaveText('Rien à signaler');
    await expect(
      watch.signal(watch.customerRow('Initech'), 'termExpired'),
    ).toContainText('Terme échu');
    await expect(watch.card('act')).toContainText('Clients à traiter');
    await expect(watch.card('calm')).toContainText('Clients sans signal');
  });

  test('has no accessibility violation, a row open and a level selected, in the dark and the light themes', async ({
    page,
  }) => {
    await install(page);
    const watch = new CustomersWatchDriver(page);

    await watch.goto();
    await watch.toggle('Initech').click();
    await watch.press('act').click();
    await expect
      .poll(() => watch.customerNames())
      .toEqual(['Initech', 'Hooli']);

    await expectNoAccessibilityViolations(page);
    await useLightTheme(page);
    await expectNoAccessibilityViolations(page);
  });
});
