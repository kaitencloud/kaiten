import { expect, test } from '../_support/app-test';
import { recordWrites } from '../_support/assertions/requests';
import { expectNoAccessibilityViolations } from '../_support/assertions/accessibility';
import { pickDateTime } from '../_support/drivers/date-picker.driver';
import { buildEntitlement } from '../_support/fixtures';
import { signInWithScopes } from '../_support/session-scopes';
import { BILLED_NOW } from '../billing/billed-instances';
import {
  EXCEPTIONS_TAB as BASE,
  exceptionRow as row,
  installExceptionsWorld as install,
} from './exceptions-world';
import type { Entitlement } from '@/api-client';

// Two counters the license may grant, and the combined entitlement that sums them: a
// customer reads "Credits", and an exception targets the counters behind it.
const FIRECRAWL = buildEntitlement({
  aggregationMethod: 'SUM',
  name: 'Firecrawl Credits',
  slug: 'firecrawl-credits',
});
const AI = buildEntitlement({
  aggregationMethod: 'SUM',
  name: 'AI Credits',
  slug: 'ai-credits',
});
const CREDITS: Entitlement = {
  ...buildEntitlement({
    aggregationMethod: 'SUM',
    name: 'Credits',
    slug: 'credits',
  }),
  sources: [
    { entitlementSlug: 'ai-credits', weight: '0.6' },
    { entitlementSlug: 'firecrawl-credits', weight: '0.4' },
  ],
  usageSource: 'COMBINED_USAGE',
};

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(new Date(BILLED_NOW));
  await signInWithScopes(page, [
    'read:instances',
    'write:instances',
    'read:customers',
    'read:licenses',
    'read:entitlements',
  ]);
});

test('lists every status with filter=all while billing is disabled', async ({
  page,
}) => {
  await install(page, [
    row(),
    row({ id: 'scheduled', startsAt: '2027-01-01T00:00:00Z', endsAt: null }),
    row({
      id: 'expired',
      startsAt: '2026-08-01T00:00:00Z',
      endsAt: '2026-09-01T00:00:00Z',
    }),
    row({ id: 'revoked', revokedAt: '2026-10-02T00:00:00Z' }),
  ]);
  const reads = recordWrites(page, /\/entitlement-exceptions$/, ['GET']);
  await page.goto(BASE);
  await expect(
    page.getByText('Entitlement exceptions', { exact: true }),
  ).toBeVisible();
  for (const status of ['Active', 'Scheduled', 'Expired', 'Ended'])
    await expect(page.getByText(status, { exact: true }).last()).toBeVisible();
  expect(reads.some((read) => read.search === '?filter=all')).toBe(true);
  await expectNoAccessibilityViolations(page);
});

test('creates a BOOLEAN exception with an expiry through a refreshed dialog URL', async ({
  page,
}) => {
  await install(page);
  const writes = recordWrites(page, /\/entitlement-exceptions$/);
  await page.goto(`${BASE}/exceptions/new`);
  await page.reload();
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('combobox', { name: 'Entitlement', exact: true })
    .click();
  await page.getByRole('option', { name: 'SSO', exact: true }).click();
  await expect(dialog.getByTestId('exception-lowers-warning')).toBeVisible();
  await pickDateTime(
    dialog.getByRole('button', { name: /^Ends at \(UTC\)/ }),
    '2026-11-01T09:00',
  );
  await dialog.getByLabel('Reason', { exact: true }).fill('SSO evaluation');
  await expectNoAccessibilityViolations(page);
  await dialog
    .getByRole('button', { name: 'Create exception', exact: true })
    .click();
  await expect(page).toHaveURL(BASE);
  await expect(page.getByText('SSO evaluation', { exact: true })).toBeVisible();
  expect(writes).toHaveLength(1);
  expect(writes[0]?.body).toMatchObject({
    entitlementSlug: 'sso',
    kind: 'SET',
    value: false,
    endsAt: '2026-11-01T09:00:00.000Z',
  });
});

test('says that an exception overlaps another in the dialog, with a link to it, and gives the refusal the focus', async ({
  page,
}) => {
  await install(page, [row()]);
  await page.goto(`${BASE}/exceptions/new`);
  const dialog = page.getByRole('dialog');
  await dialog
    .getByRole('combobox', { name: 'Entitlement', exact: true })
    .click();
  await page.getByRole('option', { name: 'SSO', exact: true }).click();
  await dialog.getByLabel('Reason', { exact: true }).fill('SSO evaluation');
  await dialog
    .getByRole('button', { name: 'Create exception', exact: true })
    .click();

  const refusal = dialog.getByRole('alert').filter({
    has: page.getByRole('link', { name: 'Review the existing exception' }),
  });
  await expect(refusal).toBeFocused();
  await expect(page).toHaveURL(`${BASE}/exceptions/new`);
});

test('ends an exception from a deep link and refreshes the effective provenance', async ({
  page,
}) => {
  await install(page, [row()]);
  const writes = recordWrites(page, /\/entitlement-exceptions\/exception-sso$/);
  await page.goto(`${BASE}/exceptions/exception-sso/revoke`);
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('Private evaluation reason');
  await dialog
    .getByRole('button', { name: 'End exception', exact: true })
    .dblclick();
  await expect(page).toHaveURL(BASE);
  await expect(page.getByText('Ended', { exact: true }).last()).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Provenance of SSO', exact: true }),
  ).toHaveCount(0);
  await expect(
    page.getByRole('row').filter({ hasText: 'SSO' }).first(),
  ).toContainText('Enabled');
  expect(writes).toHaveLength(1);
});

test('shows the public exception layer without its private reason', async ({
  page,
}) => {
  await install(page, [row()]);
  await page.goto(BASE);
  await page
    .getByRole('button', { name: 'Provenance of SSO', exact: true })
    .click();
  const layers = page.getByTestId('entitlement-provenance-layers');
  await expect(layers).toContainText('Exception');
  await expect(layers).toContainText('Disabled');
  await expect(layers).not.toContainText('Private evaluation reason');
});

// A combined entitlement is computed from its sources, which are what an exception changes:
// the sum follows. The API refuses an exception on it, so the picker does not offer it.
test('offers no combined entitlement for an exception, only the entitlements it sums', async ({
  page,
}) => {
  await install(page, [], undefined, [FIRECRAWL, AI, CREDITS]);
  await page.goto(`${BASE}/exceptions/new`);
  await page
    .getByRole('dialog')
    .getByRole('combobox', { name: 'Entitlement', exact: true })
    .click();

  await expect(
    page.getByRole('option', { name: 'SSO', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('option', { name: 'Firecrawl Credits', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('option', { name: 'AI Credits', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('option', { name: 'Credits', exact: true }),
  ).toHaveCount(0);
});
