import { expect, expectToast, test } from '../_support/app-test';
import { recordWrites } from '../_support/assertions/requests';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { createLicenseMatrixAiModel } from './licenses.scenarios';

// The licence matrix while AI usage is off for the organization: the API
// hides AI credit pools, their grants and their notes, so the matrix shows
// none of them, and holds the publication of a draft that marks one to
// decide, a mark no one can see or clear meanwhile, as AI (403
// AIUsage.Disabled). Starter v1 grants and notes AI credits; its draft, v2,
// marks them to decide, its only mark.

const LICENSE_WRITES = /^\/api\/licenses(\/|$)/;

test.describe('the licence matrix while AI is off', () => {
  test('shows no AI credit row nor note, and says AI is off when the hidden mark holds a publication', async ({
    page,
  }) => {
    await installLicenseAppMocks(
      page,
      createLicenseMatrixAiModel({ aiDisabled: true }),
    );
    const matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);

    const grid = matrix.matrix();
    await expect(grid.getByRole('rowheader', { name: 'Seats' })).toBeVisible();
    await expect(grid.getByText('AI credits')).toHaveCount(0);
    await expect(grid.getByText('Metered monthly')).toHaveCount(0);

    // The draft's one mark is hidden: nothing to decide shows, and its head
    // offers Publish.
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    const head = matrix.columnHead('Starter');
    await expect(head).not.toContainText('to decide');
    const publish = head.getByRole('button', { name: 'Publish' });
    await expect(publish).toBeEnabled();

    const writes = recordWrites(page, LICENSE_WRITES);
    await publish.click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Publish' })
      .click();
    await expectToast(page, 'AI functionality is currently unavailable.');
    expect(
      writes.map(({ method, pathname }) => `${method} ${pathname}`),
    ).toEqual(['POST /api/licenses/starter-v2/publish']);
    // Still a draft.
    await expect(head.getByRole('button', { name: 'Publish' })).toBeVisible();
  });
});
