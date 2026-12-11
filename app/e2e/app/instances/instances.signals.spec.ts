import { expect, test } from '../_support/app-test';
import {
  expectNoAccessibilityViolations,
  useLightTheme,
} from '../_support/assertions/accessibility';
import { CustomerDetailDriver } from '../_support/drivers/customer-detail.driver';
import { FilterToolbarDriver } from '../_support/drivers/filter-toolbar.driver';
import { InstancesListDriver } from '../_support/drivers/instances-list.driver';
import { startInLanguage } from '../_support/language';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installInstanceAppMocks } from '../_support/mocks/install-instance-app-mocks';
import { installMswMocks } from '../_support/mocks/install-app-mocks';
import { signInWithScopes } from '../_support/session-scopes';
import { createBillingDisabledModel } from '../billing/billing.scenarios';
import {
  createSignalsBillingModel,
  createSignalsDashboardModel,
  createSignalsInstancesModel,
  SIGNALS_NOW,
} from './instances.signals.scenarios';

// What the list of instances says of dates and consumption: the end of each term, the
// trial and the next due date of each subscription, the standing and the last activity of
// each instance, and the counts over them. The page is frozen at SIGNALS_NOW (7 October
// 2026, noon, UTC); the world is in `instances.signals.scenarios.ts`.

test.use({ timezoneId: 'America/Los_Angeles' });

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(SIGNALS_NOW));
  await installInstanceAppMocks(page, createSignalsInstancesModel());
});

async function install(page: Parameters<typeof installInstanceAppMocks>[0]) {
  await installBillingAppMocks(page, createSignalsBillingModel());
  await installMswMocks(page, 'dashboard', createSignalsDashboardModel());
}

test.describe('the dates and the standing of the list of instances', () => {
  test('says where each term stands, in calendar days of UTC, and keeps its three cases apart', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20);

    const term = async (name: string) => list.cell(name, 'Term end');
    await expect(await term('Initech Late')).toContainText('Oct 1, 2026');
    await expect(await term('Initech Late')).toContainText(
      'expired 6 days ago',
    );
    await expect(await term('Hooli Production')).toContainText(
      'expired 7 days ago',
    );
    await expect(await term('Initech Production')).toContainText('in 18 days');
    // Thirty days is soon, thirty-one is not.
    await expect(await term('Initech Leaving')).toContainText('in 30 days');
    await expect(await term('Initech Moving')).toContainText('in 31 days');
    await expect(
      (await term('Initech Late')).locator('[data-term]'),
    ).toHaveAttribute('data-term', 'expired');
  });

  test('reads the trial and the next due date where the Billing column is', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20);
    await list.showColumns('Trial end');

    await expect(list.billingHeader()).toBeVisible();
    const trial = await list.cell('Initech Trial', 'Trial end');
    await expect(trial).toContainText('Oct 13, 2026');
    await expect(trial).toContainText('in 6 days');
    // An instance that is not on trial has none.
    await expect(await list.cell('Initech Production', 'Trial end')).toHaveText(
      /^—/,
    );
    const renewal = await list.cell('Initech Production', 'Next due date');
    await expect(renewal).toContainText('Oct 15, 2026');
    await expect(renewal).toContainText('Renewal');
    await expect(
      await list.cell('Initech Leaving', 'Next due date'),
    ).toContainText('Subscription ends');
    await expect(
      await list.cell('Initech Late', 'Next due date'),
    ).toContainText('Past due since Sep 1, 2026');
    // A subscription that ended, and an instance nobody subscribed, are due nothing.
    await expect(
      await list.cell('Hooli Production', 'Next due date'),
    ).toHaveText(/^—/);
    await expect(await list.cell('Initech Fresh', 'Next due date')).toHaveText(
      /^—/,
    );
  });

  test('says the standing of each instance with the meter behind it, and what the window leaves unsaid', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20);

    await list.showColumns('Last activity');
    const standing = (name: string) => list.cell(name, /^Standing/);
    const production = await standing('Initech Production');
    await expect(production.locator('[data-standing]')).toHaveAttribute(
      'data-standing',
      'atLimit',
    );
    await expect(production).toContainText('Seats: 50 of 50');
    await expect(
      (await standing('Initech Trial')).locator('[data-standing]'),
    ).toHaveAttribute('data-standing', 'watch');
    await expect(
      (await standing('Initech Late')).locator('[data-standing]'),
    ).toHaveAttribute('data-standing', 'silent');
    await expect(
      (await standing('Initech Moving')).locator('[data-standing]'),
    ).toHaveAttribute('data-standing', 'healthy');
    // Created after the summary was computed: not in it, so nothing to say.
    await expect(
      (await standing('Initech Fresh')).locator('[data-standing]'),
    ).toHaveCount(0);

    // Nothing in the window is not "never".
    const quiet = await list.cell('Initech Late', 'Last activity');
    await expect(quiet).toContainText(
      'No accepted report or read since Sep 8, 2026',
    );
    await expect(quiet).not.toContainText(/never/i);
    await expect(await list.cell('Initech Fresh', 'Last activity')).toBeEmpty();
    await expect(
      await list.cell('Initech Production', 'Last activity'),
    ).toContainText('Oct 7, 2026');
  });

  test('counts, and each count narrows the list to the rows it counts', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20);

    const counts = {
      atLimit: 1,
      expired: 2,
      pastDue: 1,
      silent: 2,
      soon: 2,
      trial: 1,
      watch: 1,
    };
    for (const [signal, count] of Object.entries(counts)) {
      await expect(list.signalCard(signal), signal).toHaveAttribute(
        'data-count',
        String(count),
      );
    }

    await list.signalToggle('expired').click();
    await expect(page).toHaveURL(/\?signal=expired$/);
    await expect(list.signalToggle('expired')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect([...(await list.rowNames())].sort()).toEqual([
      'Hooli Production',
      'Initech Late',
    ]);

    // Another count replaces it, and the same one takes it off.
    await list.signalToggle('soon').click();
    await expect(page).toHaveURL(/\?signal=soon$/);
    expect([...(await list.rowNames())].sort()).toEqual([
      'Initech Leaving',
      'Initech Production',
    ]);
    await list.signalToggle('soon').click();
    await expect(page).not.toHaveURL(/signal=/);
    await expect(list.rows()).toHaveCount(14);
  });

  test('opens on the count of a link, which is pressed and narrows the rows', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await page.goto('/customers/instances?signal=pastDue');
    await list.expectLoaded();

    await expect(list.rows()).toHaveCount(1);
    await expect(list.instanceRow('Initech Late')).toBeVisible();
    await expect(list.signalToggle('pastDue')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  test('sorts each column: dates in time order with the empty ones last, standing worst first', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20);
    await list.showColumns('Trial end');

    await list.header('Term end').getByRole('button').click();
    const byTerm = await list.rowNames();
    expect(byTerm.slice(0, 5)).toEqual([
      'Hooli Production',
      'Initech Late',
      'Initech Production',
      'Initech Leaving',
      'Initech Moving',
    ]);

    await list.header('Trial end').getByRole('button').click();
    const byTrial = await list.rowNames();
    expect(byTrial[0]).toBe('Initech Trial');
    // The empty ones go last, whichever way the column is sorted.
    await list.header('Trial end').getByRole('button').click();
    expect((await list.rowNames())[0]).toBe('Initech Trial');

    await list.header('Standing').getByRole('button').click();
    const byStanding = await list.rowNames();
    expect(byStanding.slice(0, 4)).toEqual([
      'Initech Production',
      'Initech Trial',
      expect.stringMatching(/Initech Late|Hooli Production/),
      expect.stringMatching(/Initech Late|Hooli Production/),
    ]);
    expect(byStanding.at(-1)).toBe('Initech Fresh');
  });

  test('offers the new columns in the column chooser and their filters in the Filter menu', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    // Trial end and Last activity are hidden until they are chosen.
    await expect(list.header('Term end')).toBeVisible();
    await expect(list.header('Trial end')).toHaveCount(0);
    await expect(list.header('Last activity')).toHaveCount(0);
    await page.getByRole('button', { name: 'Columns' }).click();
    for (const [column, checked] of [
      ['Term end', 'true'],
      ['Trial end', 'false'],
      ['Next due date', 'true'],
      ['Standing', 'true'],
      ['Last activity', 'false'],
    ] as const) {
      await expect(
        page.getByRole('menuitemcheckbox', { name: column }),
        column,
      ).toHaveAttribute('aria-checked', checked);
    }
    await page.keyboard.press('Escape');

    // The same fields are in the Filter menu, whether their column is shown or not.
    await page.getByRole('button', { exact: true, name: 'Filter' }).click();
    for (const field of ['Term end', 'Trial running', 'Past due', 'Standing']) {
      await expect(
        page.getByRole('option', { exact: true, name: field }),
        field,
      ).toBeVisible();
    }
    await page.keyboard.press('Escape');

    // One of them narrows the rows, through the predicate of its count.
    const toolbar = new FilterToolbarDriver(page);
    await toolbar.addFilter('Standing');
    await toolbar.pick('At limit');
    await toolbar.closeEditor();
    await expect(list.rows()).toHaveCount(1);
    await expect(list.instanceRow('Initech Production')).toBeVisible();
  });

  test('remembers the columns the person chose, across a reload, until Reset', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showColumns('Trial end', 'Last activity');
    await expect(list.header('Trial end')).toBeVisible();
    await page.reload();
    await list.expectLoaded();
    await expect(list.header('Trial end')).toBeVisible();
    await expect(list.header('Last activity')).toBeVisible();

    await page.getByRole('button', { name: /^Columns/ }).click();
    await page.getByRole('menuitem', { name: 'Reset' }).click();
    await expect(list.header('Trial end')).toHaveCount(0);
    await expect(list.header('Last activity')).toHaveCount(0);
    await page.reload();
    await list.expectLoaded();
    await expect(list.header('Trial end')).toHaveCount(0);
  });

  test('has the trial count and its filter work with the trial end hidden', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20);
    await expect(list.header('Trial end')).toHaveCount(0);

    await list.signalToggle('trial').click();

    await expect.poll(() => list.rowNames()).toEqual(['Initech Trial']);
    await expect(list.header('Trial end')).toHaveCount(0);
  });

  test('says the window really read, and moves with the period', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await expect(list.windowSentence()).toHaveText(
      'Reports and reads from Sep 8, 2026',
    );
    await list.period('7 days').click();
    await expect(page).toHaveURL(/\?range=7d$/);
    await expect(list.windowSentence()).toContainText('Oct 1, 2026');
    await list.period('30 days').click();
    await expect(page).not.toHaveURL(/range=/);
  });

  test('says which record a retention cuts', async ({ page }) => {
    await installBillingAppMocks(page, createSignalsBillingModel());
    await installMswMocks(
      page,
      'dashboard',
      createSignalsDashboardModel({ usageHistoryDays: 10 }),
    );
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showColumns('Last activity');

    await expect(list.windowSentence()).toContainText(
      'reports from Sep 28, 2026 only',
    );
    await expect(list.windowSentence()).toContainText(
      'usage history is not kept further back',
    );
    await expect(
      await list.cell('Initech Late', 'Last activity'),
    ).toContainText(
      'No accepted report since Sep 28, 2026, no read since Sep 8, 2026',
    );
  });
});

test.describe('the reads that are missing', () => {
  test('a refused summary leaves the list working without the standing, its counts and its period', async ({
    page,
  }) => {
    await installBillingAppMocks(page, createSignalsBillingModel());
    const refused = createSignalsDashboardModel();
    refused.setReadError(403);
    await installMswMocks(page, 'dashboard', refused);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20);

    await expect(list.instanceRow('Initech Late')).toBeVisible();
    await expect(list.header('Standing')).toHaveCount(0);
    await expect(list.header('Last activity')).toHaveCount(0);
    for (const signal of ['atLimit', 'watch', 'silent']) {
      await expect(list.signalCard(signal)).toHaveCount(0);
    }
    // No window is known: the selected period says what it reads, and nothing more.
    await expect(list.windowSentence()).toHaveText(
      'Reports and reads over the last 30 days',
    );
    // What does not need the summary is still there.
    await expect(list.header('Term end')).toBeVisible();
    await expect(list.header('Next due date')).toBeVisible();
    // The trial count and its filter do not depend on its column being shown.
    await expect(list.header('Trial end')).toHaveCount(0);
    await expect(list.signalCard('expired')).toHaveAttribute('data-count', '2');
    await expect(list.signalCard('trial')).toHaveAttribute('data-count', '1');
    // No error, and no note about it.
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('a session that may not read the summary sends no request for it', async ({
    page,
  }) => {
    await signInWithScopes(page, ['read:instances', 'read:customers']);
    await install(page);
    const summary: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/dashboard/summary')) {
        summary.push(request.url());
      }
    });
    const list = new InstancesListDriver(page);

    await list.goto();
    await expect(list.header('Term end')).toBeVisible();

    await expect(list.header('Standing')).toHaveCount(0);
    expect(summary).toEqual([]);
  });

  test('without billing the list keeps its terms and its standing, and drops the dates of the subscription', async ({
    page,
  }) => {
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    await installMswMocks(page, 'dashboard', createSignalsDashboardModel());
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.expectRowsLoaded();

    await expect(list.billingHeader()).toHaveCount(0);
    await expect(list.header('Trial end')).toHaveCount(0);
    await expect(list.header('Next due date')).toHaveCount(0);
    await expect(list.signalCard('trial')).toHaveCount(0);
    await expect(list.signalCard('pastDue')).toHaveCount(0);
    await expect(list.header('Term end')).toBeVisible();
    await expect(list.header('Standing')).toBeVisible();
    await expect(list.signalCard('atLimit')).toHaveAttribute('data-count', '1');
  });

  test('with neither, the list has the end of the term and nothing else asked for', async ({
    page,
  }) => {
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    const refused = createSignalsDashboardModel();
    refused.setReadError(403);
    await installMswMocks(page, 'dashboard', refused);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.expectRowsLoaded();

    await expect(list.header('Term end')).toBeVisible();
    await expect(list.signalCard('expired')).toBeVisible();
    await expect(list.signalCard('soon')).toBeVisible();
    await expect(page.getByTestId(/^instance-signal-/)).toHaveCount(2);
  });
});

test.describe('read in French and checked for accessibility', () => {
  test('says the columns and the counts in French', async ({ page }) => {
    await startInLanguage(page, 'fr');
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20, 'Lignes par page');

    await expect(list.header('Fin de terme')).toBeVisible();
    await expect(list.header('Prochaine échéance')).toBeVisible();
    await expect(list.header('Situation')).toBeVisible();
    await expect(await list.cell('Initech Late', 'Fin de terme')).toContainText(
      'échu depuis 6 jours',
    );
    await expect(
      await list.cell('Initech Late', 'Prochaine échéance'),
    ).toContainText('Impayé depuis le');
    await expect(list.signalCard('expired')).toContainText('Termes échus');
    await expect(list.signalCard('atLimit')).toContainText('À la limite');
    await expect(list.windowSentence()).toContainText(
      'Relevés et lectures lus depuis le',
    );
  });

  test('has no accessibility violation, with a count selected, in the dark and the light themes', async ({
    page,
  }) => {
    await install(page);
    const list = new InstancesListDriver(page);

    await list.goto();
    await list.showRowsPerPage(20);
    await list.signalToggle('expired').click();
    await expect(list.rows()).toHaveCount(2);

    await expectNoAccessibilityViolations(page);
    await useLightTheme(page);
    await expectNoAccessibilityViolations(page);
  });
});

test.describe('the figures of a customer', () => {
  test('are cut out of the whole organization, for this customer only', async ({
    page,
  }) => {
    await install(page);
    const customer = new CustomerDetailDriver(page);

    await customer.goto('initech');

    await expect(customer.figure('instances')).toContainText('10');
    await expect(customer.figure('atLimit')).toContainText('1');
    await expect(customer.figure('watch')).toContainText('1');
    // Initech Late is silent; Hooli Production, which is silent too, is not Initech's.
    await expect(customer.figure('silent')).toContainText('1');
    await expect(customer.figure('nearestTerm')).toContainText('Oct 1, 2026');
    await expect(customer.figure('nearestTerm')).toContainText('Initech Late');
    await expect(customer.figure('nearestTerm')).toContainText(
      'expired 6 days ago',
    );
    await expect(customer.figure('trial')).toContainText('1');
    await expect(customer.figure('trial')).toContainText(
      'Next ends Oct 13, 2026',
    );
    await expect(customer.figure('pastDue')).toContainText('1');
  });

  test('keep what is read when the summary is refused, and when billing is off', async ({
    page,
  }) => {
    await installBillingAppMocks(
      page,
      createBillingDisabledModel('DEPLOYMENT_DISABLED'),
    );
    const refused = createSignalsDashboardModel();
    refused.setReadError(403);
    await installMswMocks(page, 'dashboard', refused);
    const customer = new CustomerDetailDriver(page);

    await customer.goto('initech');

    await expect(customer.figure('instances')).toContainText('10');
    await expect(customer.figure('nearestTerm')).toContainText('Oct 1, 2026');
    for (const key of ['atLimit', 'watch', 'silent', 'trial', 'pastDue']) {
      await expect(customer.figure(key), key).toHaveCount(0);
    }
  });
});
