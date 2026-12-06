import { expect, test } from '../_support/app-test';
import { recordGraphQL } from '../_support/assertions/requests';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { installBillingAppMocks } from '../_support/mocks/install-billing-app-mocks';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createBillingStackModel } from '../billing/billing.scenarios';
import { createLicenseMatrixAddonsModel } from './licenses.scenarios';

// What add-ons grant, in the licence matrix where billing is on: a cell a
// family does not grant says which published add-on of the family does. The
// add-on grants are read once per family shown, whichever of its versions;
// a family whose read fails says nothing of add-ons, and a notice names it.
// An add-on of Starter grants SSO; the read of Pro's add-ons fails while the
// licensing authority cannot answer.

const addonReads = (requests: ReturnType<typeof recordGraphQL>) =>
  requests.filter(
    ({ operationName }) => operationName === 'LicenseMatrixAddonGrants',
  ).length;

test.describe('what add-ons grant, in the licence matrix', () => {
  test.beforeEach(async ({ page }) => {
    await installBillingAppMocks(page, createBillingStackModel());
    await installLicenseAppMocks(page, createLicenseMatrixAddonsModel());
  });

  test('says which add-on grants a cell, reads each family once, and names the family whose read failed', async ({
    page,
  }) => {
    const requests = recordGraphQL(page);
    const matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);

    // Starter v1 grants no SSO: its add-on does.
    await expect(await matrix.cell('SSO', 'Starter')).toContainText(
      'Add-on · SSO pack',
    );
    // Pro's read failed: its cells say nothing of add-ons, and the notice
    // says so.
    const notice = page.getByText(
      'What add-ons grant on Pro could not be read: those cells do not say which add-on grants them.',
    );
    await expect(notice).toBeVisible();
    await expect(matrix.matrix().getByText(/Add-on/)).toHaveCount(1);
    await expect.poll(() => addonReads(requests)).toBe(2);

    // Another version of Starter shown reads nothing again: the read is the
    // family's. Its draft grants SSO itself.
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await expect(await matrix.value('SSO', 'Starter')).toHaveAccessibleName(
      /Included/,
    );
    expect(addonReads(requests)).toBe(2);

    // "Try again" reads the family that failed, and only it.
    await page.getByRole('button', { name: 'Try again' }).click();
    await expect.poll(() => addonReads(requests)).toBe(3);
    expect(
      requests
        .filter(
          ({ operationName }) => operationName === 'LicenseMatrixAddonGrants',
        )
        .at(-1)?.variables,
    ).toEqual({ licenseSlug: 'pro' });
    await expect(notice).toBeVisible();
  });
});
