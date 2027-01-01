import type { Page } from '@playwright/test';
import { expect, test } from '../_support/app-test';
import { recordWrites } from '../_support/assertions/requests';
import { expectToast } from '../_support/assertions/toast';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createBillingStackModel } from '../billing/billing.scenarios';
import { createLicenseMatrixSaveModel } from './licenses.scenarios';

// Saving the licence matrix: a review first, then each touched column brought
// to its target. The matrix never writes on a published version: a published
// column's changes go to a draft of its family. Nothing is published but from
// a draft's own head.

const LICENSE_WRITES = /^\/api\/licenses(\/|$)/;

type Write = { body: unknown; method: string; pathname: string };

const calls = (writes: Write[]) =>
  writes.map(({ method, pathname }) => `${method} ${pathname}`);

const grantSlugs = (writes: Write[], licenseSlug: string) =>
  writes
    .filter(
      (write) =>
        write.method === 'POST' &&
        write.pathname === `/api/licenses/${licenseSlug}/entitlements`,
    )
    .map(
      (write) => (write.body as { entitlementSlug: string }).entitlementSlug,
    );

/** Someone else, in another tab, sets Seats on Pro v1. */
async function seatsSavedElsewhere(page: Page, value: number) {
  await page.evaluate(
    (limit) =>
      fetch('/api/licenses/pro/entitlements/seats', {
        body: JSON.stringify({
          limitCapExceededOveragePercent: 0,
          value: { type: 'number', value: limit },
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'PUT',
      }),
    value,
  );
}

const seatsSent = (writes: Write[]) =>
  writes.find(
    (write) =>
      (write.body as { entitlementSlug?: string } | null)?.entitlementSlug ===
      'seats',
  )?.body;

test.describe('saving the licence matrix', () => {
  test('saves a published column as a new draft with its grants, and copies its active prices', async ({
    page,
  }) => {
    await installBillingAppMocks(page, createBillingStackModel());
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Pro', '80');
    await matrix.toggle('SSO', 'Pro');
    await matrix.openReview();

    const pro = matrix.reviewed('Pro');
    await expect(pro).toContainText('v1, published → v2, draft');
    await expect(pro).toContainText('The changes go to a new draft');
    await expect(pro.getByRole('listitem')).toHaveText([
      /Seats.*from 50, soft limit \+20% to 80/,
      /SSO.*from Included to Not included/,
    ]);
    expect(writes).toEqual([]);

    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');

    // One draft, stated as one, of Pro's family, with its terms.
    const created = writes.filter(
      (write) => write.pathname === '/api/licenses',
    );
    expect(created).toHaveLength(1);
    expect(created[0]?.body).toMatchObject({
      familyId: 'family-pro',
      isDefault: false,
      lifecycleState: 'DRAFT',
      name: 'Pro',
      type: 'PAID',
    });
    // Its grants: the base's with the edits, SSO excluded, so not granted.
    expect(grantSlugs(writes, 'pro-v2').sort()).toEqual(['branding', 'seats']);
    expect(
      writes.find(
        (write) =>
          write.pathname === '/api/licenses/pro-v2/entitlements' &&
          (write.body as { entitlementSlug: string }).entitlementSlug ===
            'seats',
      )?.body,
    ).toEqual({
      entitlementSlug: 'seats',
      limitCapExceededOveragePercent: 0,
      value: { type: 'number', value: 80 },
    });
    // The active price only, after the grants; nothing on Pro v1, nothing published.
    const prices = writes.filter(
      (write) => write.pathname === '/api/licenses/pro-v2/prices',
    );
    expect(prices.map((write) => write.body)).toEqual([
      expect.objectContaining({
        displayLabel: 'Pro, monthly',
        unitAmountDecimal: '4900',
      }),
    ]);
    expect(
      calls(writes).filter((call) => /\/licenses\/pro(\/|$)/.test(call)),
    ).toEqual([]);
    expect(calls(writes).some((call) => call.endsWith('/publish'))).toBe(false);

    // The column now shows the draft, saved.
    await expect(page).toHaveURL(/versions=pro%3Apro-v2/);
    await expect(await matrix.cell('Seats', 'Pro')).toHaveAccessibleName('80');
    await expect(await matrix.value('SSO', 'Pro')).toHaveAccessibleName(
      'Not included',
    );
    await expect(matrix.changes()).toHaveCount(0);
    // The button that opened the sheet went with the line of changes.
    await expect(
      page.getByRole('heading', { level: 1, name: 'Licenses' }),
    ).toBeFocused();
  });

  test('continues the family draft, sending only what differs', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    // Starter v1 is published, and its family has a draft, v2.
    await matrix.setLimit('Seats', 'Starter', '15');
    await matrix.openReview();

    const starter = matrix.reviewed('Starter');
    const choice = starter.getByRole('group', {
      name: 'Where the changes to Starter go',
    });
    await expect(
      choice.getByRole('button', { name: 'Continue v2, draft' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect(
      choice.getByRole('button', { name: 'Start another draft from v1' }),
    ).toBeVisible();
    // "Before" is what the draft holds.
    await expect(starter.getByRole('listitem')).toHaveText(/from 20 to 15/);

    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');
    expect(calls(writes)).toEqual([
      'PUT /api/licenses/starter-v2/entitlements/seats',
    ]);
    await expect(page).toHaveURL(/versions=starter%3Astarter-v2/);
    await expect(await matrix.cell('Seats', 'Starter')).toHaveAccessibleName(
      '15',
    );
  });

  test('a save that stops half-way keeps the draft it made, and saving again completes it', async ({
    page,
  }) => {
    const model = createLicenseMatrixSaveModel();
    // The second grant meets the organization's limit on grants, which the API
    // answers in the middle of a save as it would anywhere else.
    model.setNextProblem('associateGrant', {
      after: 1,
      code: 'AssociateEntitlementWithLicense.LicenseEntitlementLimitReached',
      detail:
        'License entitlement creation limit reached for this organization',
      status: 409,
    });
    await installLicenseAppMocks(page, model);
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.setLimit('Exports', 'Pro', '5');
    await matrix.openReview();
    await matrix.saveButton().click();

    await expectToast(
      page,
      'The save of Pro stopped: License entitlement creation limit reached for this organization',
    );
    // The draft made stays, shown in Pro's column, with what is left marked.
    await expect(page).toHaveURL(/versions=pro%3Apro-v2/);
    await expect(matrix.changes()).toContainText(
      '3 unsaved changes on 1 license version',
    );
    await expect(await matrix.value('SSO', 'Pro')).toHaveAccessibleName(
      'Included, changed from Not included, not saved',
    );
    await expect(await matrix.cell('Seats', 'Pro')).toHaveAccessibleName(
      '50, soft limit +20%',
    );

    await matrix.openReview();
    await expect(matrix.reviewed('Pro')).toContainText('v2, draft');
    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');

    // One draft in all: the second save completed it.
    expect(
      writes.filter((write) => write.pathname === '/api/licenses'),
    ).toHaveLength(1);
    expect(grantSlugs(writes, 'pro-v2').sort()).toEqual([
      'branding',
      'exports',
      'seats',
      'sso',
      // The refused one, sent again by the second save.
      'sso',
    ]);
    await expect(matrix.changes()).toHaveCount(0);
    await expect(await matrix.cell('Exports', 'Pro')).toHaveAccessibleName('5');
  });

  test('says on Discard what a save that stopped half-way already wrote on the draft it continued', async ({
    page,
  }) => {
    const model = createLicenseMatrixSaveModel();
    // Seats goes to the Starter v2 draft; Exports, the next grant, is refused.
    model.setNextProblem('associateGrant', {
      code: 'AssociateEntitlementWithLicense.LicenseEntitlementLimitReached',
      detail:
        'License entitlement creation limit reached for this organization',
      status: 409,
    });
    await installLicenseAppMocks(page, model);
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Starter', '15');
    await matrix.setLimit('Exports', 'Starter', '5');
    await matrix.openReview();
    await matrix.saveButton().click();

    await expectToast(
      page,
      'The save of Starter stopped: License entitlement creation limit reached for this organization',
    );
    expect(calls(writes)).toEqual([
      'PUT /api/licenses/starter-v2/entitlements/seats',
      'POST /api/licenses/starter-v2/entitlements',
    ]);
    await expect(matrix.changes()).toContainText('1 unsaved change');

    await matrix.changes().getByRole('button', { name: 'Discard' }).click();
    const question = page.getByRole('alertdialog');
    await expect(question).toContainText(
      'A save that stopped part-way already wrote some of the changes on draft Starter v2: they stay there, and the draft will not get the rest.',
    );
    await expect(question).not.toContainText('Nothing was sent');
  });

  test('lists a cell saved by someone else since the matrix read it, and reloads it', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, /^\/api\/licenses\/pro-v2/);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Pro', '80');
    await matrix.toggle('SSO', 'Pro');
    // Someone else changes Seats on Pro v1 meanwhile.
    await seatsSavedElsewhere(page, 70);

    await matrix.openReview();
    const conflicts = matrix.review().getByRole('alert');
    await expect(conflicts).toContainText('Changed since the matrix was read');
    await expect(conflicts).toContainText('Seats in Pro v1: now 70, yours 80');
    await expect(matrix.saveButton()).toHaveText('Overwrite and save');

    // Reload takes their value; the rest of the changes stay.
    await conflicts.getByRole('button', { name: 'Reload' }).click();
    await expect(conflicts).toBeHidden();
    await expect(matrix.saveButton()).toHaveText('Save as drafts');
    await expect(matrix.reviewed('Pro').getByRole('listitem')).toHaveText([
      /SSO/,
    ]);
    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');

    expect(seatsSent(writes)).toMatchObject({
      value: { type: 'number', value: 70 },
    });
  });

  test('overwrites a cell saved by someone else when asked', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, /^\/api\/licenses\/pro-v2/);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Pro', '80');
    await seatsSavedElsewhere(page, 70);
    await matrix.openReview();
    await expect(matrix.review().getByRole('alert')).toContainText(
      'Seats in Pro v1: now 70, yours 80',
    );

    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');
    expect(seatsSent(writes)).toMatchObject({
      value: { type: 'number', value: 80 },
    });
  });

  test('stops the save on a cell saved again after the review showed it, and shows it', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.setLimit('Seats', 'Pro', '80');
    await seatsSavedElsewhere(page, 70);
    await matrix.openReview();
    const conflicts = matrix.review().getByRole('alert');
    await expect(conflicts).toContainText('now 70, yours 80');
    // Saved once more, between the review and the click.
    await seatsSavedElsewhere(page, 75);
    writes.length = 0;

    await matrix.saveButton().click();

    await expect(conflicts).toContainText('Seats in Pro v1: now 75, yours 80');
    await expect(matrix.review()).toBeVisible();
    expect(writes).toEqual([]);
  });

  test('publishes a draft from its head, after its confirmation', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    // A published column offers no publication.
    await expect(
      matrix.columnHead('Pro').getByRole('button', { name: 'Publish' }),
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    const publish = matrix
      .columnHead('Starter')
      .getByRole('button', { name: 'Publish' });
    // Not while the draft has a change not saved: it would go without it.
    await matrix.setLimit('Seats', 'Starter', '25');
    await expect(publish).toBeDisabled();
    await matrix.changes().getByRole('button', { name: 'Discard' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Discard' })
      .click();
    await expect(publish).toBeEnabled();
    await publish.click();
    const confirm = page.getByRole('alertdialog');
    await expect(confirm).toContainText('Publish Starter v2?');
    await confirm.getByRole('button', { name: 'Publish' }).click();

    await expectToast(page, 'Version published');
    expect(calls(writes)).toEqual(['POST /api/licenses/starter-v2/publish']);
    await expect(
      matrix.columnHead('Starter').getByRole('button', { name: 'Publish' }),
    ).toHaveCount(0);
  });

  test('adds a new licence as a column, and shows the refusal of the allowance', async ({
    page,
  }) => {
    // Three families, and room for one more.
    await installLicenseAppMocks(
      page,
      createLicenseMatrixSaveModel({ familyLimit: 4 }),
    );
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);

    await matrix.goto(2);
    await matrix.fillNewLicense('Team', 'The entitlements of Pro v1');

    await expectToast(page, 'Team was created as a draft.');
    await expect(matrix.newLicenseDialog()).toBeHidden();
    await expect(matrix.columnHeads()).toHaveCount(3);
    await expect(await matrix.cell('Seats', 'Team')).toHaveAccessibleName(
      '50, soft limit +20%',
    );
    const created = writes.filter(
      (write) => write.pathname === '/api/licenses',
    );
    expect(created[0]?.body).toMatchObject({
      lifecycleState: 'DRAFT',
      name: 'Team',
    });
    expect(created[0]?.body).not.toHaveProperty('familyId');
    expect(grantSlugs(writes, 'team-5').sort()).toEqual([
      'branding',
      'seats',
      'sso',
    ]);

    // A fifth family is one too many: refused, and nothing is created.
    await matrix.fillNewLicense('Enterprise', 'No entitlement');
    await expectToast(
      page,
      'License creation limit reached for this organization',
    );
    await expect(matrix.newLicenseDialog()).toBeVisible();
    await matrix
      .newLicenseDialog()
      .getByRole('button', { name: 'Cancel' })
      .click();
    await expect(matrix.columnHeads()).toHaveCount(3);
  });

  test('adds the new licence to the licences the link lists', async ({
    page,
  }) => {
    await installLicenseAppMocks(page, createLicenseMatrixSaveModel());
    const matrix = new LicenseMatrixDriver(page);
    const shown = () =>
      new URL(page.url()).searchParams.get('families')?.split(',') ?? [];

    await matrix.goto(2);
    // Legacy shown as well: the link now lists the licences it shows.
    await page.getByRole('button', { name: '2 licenses' }).click();
    await page.getByRole('menuitemcheckbox', { name: /Legacy/ }).click();
    await page.keyboard.press('Escape');
    await expect(matrix.columnHeads()).toHaveCount(3);
    await expect.poll(shown).toHaveLength(3);
    const listed = shown();

    await matrix.fillNewLicense('Team', 'No entitlement');

    await expectToast(page, 'Team was created as a draft.');
    await expect(matrix.columnHeads()).toHaveCount(4);
    await expect.poll(shown).toHaveLength(4);
    expect(shown().slice(0, 3)).toEqual(listed);
    await expect(matrix.columnHead('Team')).toBeVisible();
  });
});
