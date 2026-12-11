import { expect, test } from '../_support/app-test';
import { FeatureFlagsListDriver } from '../_support/drivers/feature-flags-list.driver';
import { installFeatureFlagAppMocks } from '../_support/mocks/install-feature-flag-app-mocks';
import {
  createRolloutCalendarFeatureFlagsModel,
  ROLLOUT_CALENDAR_NOW,
} from './feature-flags.scenarios';

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(ROLLOUT_CALENDAR_NOW));
  await installFeatureFlagAppMocks(
    page,
    createRolloutCalendarFeatureFlagsModel(),
  );
});

test('does not read activity or vouchers on a calendar address, but loads them on the table', async ({
  page,
}) => {
  const reads = { summary: [] as string[], vouchers: [] as string[] };
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.endsWith('/dashboard/summary')) reads.summary.push(request.url());
    if (path.endsWith('/vouchers')) reads.vouchers.push(request.url());
  });
  const capabilities = page.waitForResponse((response) =>
    new URL(response.url()).pathname.endsWith('/billing/capabilities'),
  );
  const flags = new FeatureFlagsListDriver(page);
  await flags.goto('?view=calendar');
  await capabilities;
  await expect(flags.calendarRows()).toHaveCount(10);
  expect(reads.summary).toEqual([]);
  expect(reads.vouchers).toEqual([]);
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page.getByTestId('flag-signal-never-evaluated')).toHaveAttribute(
    'data-count',
    '2',
  );
  await expect(page.getByTestId('flag-signal-voucher')).toHaveAttribute(
    'data-count',
    '1',
  );
  expect(reads.summary).toHaveLength(1);
  expect(reads.vouchers).toHaveLength(1);
  await flags.switchToCalendarView();
  await expect(flags.calendarRows()).toHaveCount(10);
  expect(reads.summary).toHaveLength(1);
  expect(reads.vouchers).toHaveLength(1);
  await flags.switchToListView();
  await expect(page.getByTestId('flag-signal-voucher')).toHaveAttribute(
    'data-count',
    '1',
  );
});

test('opens the calendar through the switch, reading configuration at exactly 50 percent', async ({
  page,
}) => {
  const flags = new FeatureFlagsListDriver(page);
  await flags.goto();
  await flags.switchToCalendarView();
  await expect(page).toHaveURL('/feature-flags?view=calendar');
  await expect(flags.calendarRows()).toHaveCount(10);
  await expect(flags.calendarRow('Halfway Release')).toContainText(
    'standard → premium, 50% today',
  );
  await expect(flags.calendarRow('Scheduled Release')).toContainText(
    'starts in 11 days',
  );
  await expect(flags.calendarRow('Scheduled Release')).not.toContainText(
    '% today',
  );
  await expect(flags.calendarRow('Default Release')).toContainText(
    'Default rollout',
  );
  await expect(flags.calendarRow('Disabled Release')).toContainText(
    'Flag disabled: the ramp does not apply',
  );
  await expect(
    page.getByRole('region', { name: 'Fixed splits, no date' }),
  ).toContainText('premium: 75%');
  await flags.calendarRow('Halfway Release').getByRole('link').click();
  await expect(page).toHaveURL('/feature-flags/half');
});

test('opens by address, narrows with a count without changing the axis, and strips state on other views', async ({
  page,
}) => {
  const flags = new FeatureFlagsListDriver(page);
  await flags.goto('?view=calendar');
  const axis = flags.calendarAxis();
  const from = await axis.getAttribute('data-from');
  const to = await axis.getAttribute('data-to');
  await flags.calendarCount('scheduled').click();
  await expect(page).toHaveURL('/feature-flags?view=calendar&state=scheduled');
  await expect(flags.calendarRows()).toHaveCount(2);
  await expect(
    page.getByRole('region', { name: 'In the next 30 days' }),
  ).toContainText('Halfway Release');
  await expect(axis).toHaveAttribute('data-from', from!);
  await expect(axis).toHaveAttribute('data-to', to!);
  await expect(flags.calendarCount('running')).toHaveAccessibleName(
    '6 Running',
  );
  await flags.calendarCount('scheduled').click();
  await expect(flags.calendarRows()).toHaveCount(10);
  await flags.calendarCount('running').click();
  await flags.switchToListView();
  await expect(page).toHaveURL('/feature-flags?view=list');
  await page.getByRole('button', { name: 'Table', exact: true }).click();
  await expect(page).toHaveURL('/feature-flags');
});

test('falls back to the unfiltered calendar for an invalid state in the address', async ({
  page,
}) => {
  const flags = new FeatureFlagsListDriver(page);
  await flags.goto('?view=calendar&state=upcoming');
  await expect(flags.calendarRows()).toHaveCount(10);
  for (const state of ['running', 'scheduled', 'complete'] as const) {
    await expect(flags.calendarCount(state)).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  }
  await expect(flags.calendarRow('Halfway Release')).toContainText(
    'ends in 10 days',
  );
  await expect(flags.calendarRow('Scheduled Release')).toContainText(
    'starts in 11 days',
  );
});

test('keeps period and signal controls on the table and list, but only time counts on the calendar', async ({
  page,
}) => {
  const flags = new FeatureFlagsListDriver(page);
  await flags.goto('?range=90d&signal=cleanup');
  await expect(
    page.getByRole('group', { name: 'Evaluation period' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Columns/ })).toBeVisible();
  await expect(
    page.locator('[data-slot="filter-table-controls"] [data-signal]'),
  ).toHaveCount(6);
  await flags.switchToListView();
  await expect(page).toHaveURL(/view=list/);
  await expect(page).toHaveURL(/range=90d/);
  await expect(page).toHaveURL(/signal=cleanup/);
  await flags.switchToCalendarView();
  await expect(page).toHaveURL('/feature-flags?view=calendar');
  await expect(flags.calendarRows()).toHaveCount(10);
  await expect(
    page.getByRole('group', { name: 'Evaluation period' }),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Columns/ })).toHaveCount(0);
  await expect(
    page.locator('[data-slot="filter-table-controls"] [data-signal]'),
  ).toHaveCount(0);
  await flags.calendarCount('running').click();
  await flags.switchToListView();
  await expect(page).toHaveURL('/feature-flags?view=list');
  await expect(
    page.getByRole('group', { name: 'Evaluation period' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Columns/ })).toBeVisible();
  await expect(page.locator('[data-testid^="rollout-count-"]')).toHaveCount(0);
});

test('the combined model summary covers the exact flag catalogue', () => {
  const model = createRolloutCalendarFeatureFlagsModel();
  const flags = model.listFeatureFlags();
  expect(flags).toHaveLength(18);
  expect(new Set(flags.map((flag) => flag.slug)).size).toBe(18);
  for (const range of ['7d', '30d', '90d']) {
    const summary = model.getListSummary(range)!.featureFlags!;
    expect(summary.perFlag.map((flag) => flag.slug)).toEqual(
      flags.map((flag) => flag.slug),
    );
    expect(summary.total).toBe(18);
    expect(summary.enabled).toBe(flags.filter((flag) => flag.enabled).length);
    expect(summary.evaluations).toBe(
      summary.perFlag.reduce((total, flag) => total + flag.evaluations, 0),
    );
    const flagsWithoutEvaluations = flags.filter(
      (flag) =>
        !flag.enabled ||
        flag.slug === 'quiet-access' ||
        (flag.slug === 'historical-access' && range !== '90d'),
    );
    expect(summary.notEvaluated).toBe(flagsWithoutEvaluations.length);
    expect(
      summary.perFlag
        .filter((row) => row.evaluations === 0)
        .map((row) => row.slug),
    ).toEqual(flagsWithoutEvaluations.map((flag) => flag.slug));
  }
});

test('keeps counts global while name search narrows flags, with an explicit empty state', async ({
  page,
}) => {
  const flags = new FeatureFlagsListDriver(page);
  await flags.goto('?view=calendar&state=running');
  await flags.search('Halfway');
  await expect(flags.calendarRows()).toHaveCount(1);
  await expect(flags.calendarCount('running')).toHaveAccessibleName(
    '6 Running',
  );
  await flags.search('missing release');
  await expect(flags.calendarRows()).toHaveCount(0);
  await expect(page.getByRole('status')).toContainText(
    'No dated rollout matches the name search and quick filters.',
  );
});

test('exposes bar details on keyboard focus and contains horizontal scrolling on a phone', async ({
  page,
}) => {
  const flags = new FeatureFlagsListDriver(page);
  await flags.goto('?view=calendar');
  const bar = flags
    .calendarRow('Second Rule Release')
    .getByTestId('rollout-calendar-bar');
  await expect(bar).toHaveAccessibleDescription(
    /50% today.*50% is reached.*1 rule above.*never enters the ramp/,
  );
  await bar.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(bar).toBeFocused();
  await expect(page.getByRole('tooltip')).toContainText('1 rule above');
  await page.keyboard.press('Escape');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(flags.calendarAxis()).toBeVisible();
  await flags.expectCalendarFitsViewport();
  await bar.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(page.getByRole('tooltip')).toBeVisible();
  await flags.expectCalendarFitsViewport();
});
