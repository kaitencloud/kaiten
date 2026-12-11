import type { Locator } from '@playwright/test';
import { FLAG_LIST_NOW } from '@/test-fixtures/feature-flag-list-fixtures';
import { expect, test } from '../_support/app-test';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import { createFeatureFlagsAttentionModel } from './feature-flags.scenarios';

async function install(
  page: Parameters<typeof installFeatureFlagAppMocks>[0],
  billing = true,
  refused = false,
) {
  await page.clock.setFixedTime(FLAG_LIST_NOW);
  const model = createFeatureFlagsAttentionModel(billing);
  if (refused) model.setSummaryReadError('30d', 403);
  await installFeatureFlagAppMocks(page, model);
  const list = new FeatureFlagsListDriver(page);
  await list.goto();
  return list;
}

test('attention is the default order, with name ties and all headers sortable', async ({
  page,
}) => {
  const list = await install(page);
  await list.expectSignalCount('never-evaluated', 2);
  await list.expectSignalCount('voucher', 1);
  await list.expectOrder([
    'Historical Access',
    'Quiet Access',
    'Audit Format v2',
    'License Version Access',
    'Unused Variant',
  ]);
  await expect(
    page.getByRole('columnheader', { name: /Metadata/ }),
  ).toHaveCount(0);
  const headers = page.getByRole('columnheader');
  for (const header of await headers.all())
    await expect(header.getByRole('button')).toBeVisible();
  await page
    .getByRole('columnheader', { name: /Evaluations/ })
    .getByRole('button')
    .click();
  await list.expectOrder(['Signed Webhooks']);
});

test('a count narrows the same flags it counted and is independent of the name search', async ({
  page,
}) => {
  const list = await install(page);
  await list.expectSignalCount('cleanup', 2);
  await list.filterBySignal('cleanup');
  await expect(page).toHaveURL(/signal=cleanup/);
  await expect(page.locator('tbody tr')).toHaveCount(2);
  await list.expectOrder(['Audit Format v2', 'Unused Variant']);
  await list.search('Audit');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await list.expectSignalCount('cleanup', 2);
  await list.expectSignalCount('never-evaluated', 2);
});

test('periods change the recorded-zero count, respect retention and survive a view switch', async ({
  page,
}) => {
  const list = await install(page);
  await list.expectSignalCount('never-evaluated', 2);
  await list.filterBySignal('never-evaluated');
  await list.selectPeriod(90);
  await list.expectSignalCount('never-evaluated', 1);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await list.expectOrder(['Quiet Access']);
  await expect(page.getByTestId('flag-period-90d')).toContainText(
    'only 60 days',
  );
  await list.switchToListView();
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(/range=90d/);
  await expect(page).toHaveURL(/signal=never-evaluated/);
  await list.expectFlagVisibleInList('Quiet Access');
  await list.selectPeriod(30);
  await list.expectSignalCount('never-evaluated', 2);
  await expect(page).not.toHaveURL(/range=/);
});

test('a persistent summary refusal removes figures but keeps recovery controls, without retry', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/dashboard/summary'))
      requests.push(request.url());
  });
  const list = await install(page, true, true);
  await list.expectSignalCount('voucher', 1);
  await expect(page.getByTestId('flag-signal-never-evaluated')).toHaveCount(0);
  await expect(
    page.getByRole('columnheader', { name: /Evaluations/ }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('group', { name: 'Evaluation period' }),
  ).toBeVisible();
  await list.expectOrder(['Audit Format v2']);
  // Cover the first two default retry backoffs (1s and 2s) on the page's clock.
  await page.evaluate(
    () => new Promise<void>((resolve) => setTimeout(resolve, 3500)),
  );
  expect(requests).toHaveLength(1);
});

test('invalid search values open the default catalogue instead of a route error', async ({
  page,
}) => {
  await page.clock.setFixedTime(FLAG_LIST_NOW);
  await installFeatureFlagAppMocks(page, createFeatureFlagsAttentionModel());
  const list = new FeatureFlagsListDriver(page);
  await list.goto('?signal=bogus&range=14d&view=retired');
  await list.expectSignalCount('never-evaluated', 2);
  await expect(
    page.getByRole('button', { name: '30 days', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    page.getByRole('button', { name: 'Table', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('tbody tr')).toHaveCount(10);
  await list.expectOrder(['Historical Access', 'Quiet Access']);
});

for (const status of [403, 503]) {
  test(`a ${status} period failure keeps the control and thirty days recovers figures`, async ({
    page,
  }) => {
    await page.clock.setFixedTime(FLAG_LIST_NOW);
    const model = createFeatureFlagsAttentionModel();
    model.setSummaryReadError('90d', status);
    await installFeatureFlagAppMocks(page, model);
    const list = new FeatureFlagsListDriver(page);
    await list.goto();
    await list.expectSignalCount('never-evaluated', 2);
    await list.selectPeriod(90);
    await expect(page.getByTestId('flag-signal-never-evaluated')).toHaveCount(
      0,
    );
    await expect(
      page.getByRole('group', { name: 'Evaluation period', exact: true }),
    ).toBeVisible();
    await list.selectPeriod(30);
    await list.expectSignalCount('never-evaluated', 2);
    await expect(
      page.getByRole('columnheader', { name: /Evaluations/ }),
    ).toBeVisible();
    await expect(page).not.toHaveURL(/range=/);
  });
}

test('billing off sends no voucher read and leaves the remaining signals available', async ({
  page,
}) => {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.endsWith('/vouchers'))
      requests.push(request.url());
  });
  const list = await install(page, false);
  await list.expectSignalCount('never-evaluated', 2);
  await expect(page.getByTestId('flag-signal-voucher')).toHaveCount(0);
  expect(requests).toHaveLength(0);
});

test('cards unfold expressions, values and voucher facts with the keyboard, keeping View', async ({
  page,
}) => {
  const list = await install(page);
  await list.expectSignalCount('voucher', 1);
  await list.switchToListView();
  const detail = await list.disclose('Voucher Access');
  await expect(
    detail.getByText('Granted by Advanced access boost', { exact: true }),
  ).toBeVisible();
  await expect(
    detail.getByText('Advanced access boost grants advanced', { exact: true }),
  ).toBeVisible();
  await expect(
    detail.getByText('0 redemptions', { exact: true }),
  ).toBeVisible();
  await page
    .getByTestId('feature-flag-card')
    .filter({ hasText: 'Voucher Access' })
    .getByRole('link', { name: 'View', exact: true })
    .click();
  await expect(page).toHaveURL('/feature-flags/voucher-access');
});

test('toolbar, period, counts and actions stay in place at 1280 px across views', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const list = await install(page);
  await list.expectSignalCount('voucher', 1);
  const measured = async (element: Locator) => {
    await expect(element).toBeVisible();
    const box = await element.boundingBox();
    expect(box).not.toBeNull();
    return box!;
  };
  const positions = async () => ({
    toolbar: await measured(page.locator('[data-slot="filter-table-toolbar"]')),
    counts: await measured(page.locator('[data-slot="filter-table-controls"]')),
    view: await measured(
      page.getByRole('group', { name: 'Feature flags view', exact: true }),
    ),
    period: await measured(
      page.getByRole('group', { name: 'Evaluation period', exact: true }),
    ),
    primary: await measured(list.createLink()),
    search: await measured(list.searchField()),
  });
  const before = await positions();
  const center = (box: { y: number; height: number }) => box.y + box.height / 2;
  expect(
    Math.abs(center(before.period) - center(before.search)),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(center(before.period) - center(before.view)),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(center(before.period) - center(before.primary)),
  ).toBeLessThanOrEqual(1);
  await list.switchToListView();
  await list.expectFlagVisibleInList('Quiet Access');
  expect(await positions()).toEqual(before);
});

test('the card switch still asks before it changes a flag', async ({
  page,
}) => {
  const list = await install(page);
  await list.switchToListView();
  await list.requestToggleFromCard('Quiet Access');
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Quiet Access');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await list.expectCardStatusVisible('Quiet Access', 'Enabled');
  await list.toggleFromCard('Quiet Access');
  await list.expectCardStatusVisible('Quiet Access', 'Disabled');
});
