import { expect, expectToast, test } from '../_support/app-test';
import { recordWrites } from '../_support/assertions/requests';
import { LicenseMatrixDriver } from '../_support/drivers/license-matrix.driver';
import { installLicenseAppMocks } from '../_support/mocks/install-license-app-mocks';
import { SESSION_SCOPES, signInWithScopes } from '../_support/session-scopes';
import { createLicenseMatrixNotesModel } from './licenses.scenarios';

// The note of a matrix cell, and "to decide": a text kept beside the grant,
// and a mark a draft's cell carries while what it grants is open. A note's
// text is written on any version, in place; a mark is a draft's, never with a
// grant, and holds the draft's publication.

const LICENSE_WRITES = /^\/api\/licenses(\/|$)/;

const NEW_DRAFT = 'not saved: goes to a new draft of this license';

type Write = { body: unknown; method: string; pathname: string };

const calls = (writes: Write[]) =>
  writes.map(({ method, pathname }) => `${method} ${pathname}`);

test.describe('the notes of the licence matrix', () => {
  test.beforeEach(async ({ page }) => {
    await installLicenseAppMocks(page, createLicenseMatrixNotesModel());
  });

  test('shows a note and a cell to decide, counts them in the head and holds the publication', async ({
    page,
  }) => {
    const matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);

    // A note is a discreet mark; its text is in the cell's name and tooltip.
    const seats = await matrix.value('Seats', 'Starter');
    await expect(seats).toHaveAccessibleName(
      '10 Note: Per seat, billed yearly',
    );
    await expect(
      (await matrix.cell('Seats', 'Starter')).locator(
        '[data-slot="note-mark"]',
      ),
    ).toBeVisible();

    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await expect(await matrix.value('Exports', 'Starter')).toHaveAccessibleName(
      'To decide Note: Ask sales whether exports stay in Starter',
    );
    const head = matrix.columnHead('Starter');
    await expect(head).toContainText('1 to decide');
    const publish = head.getByRole('button', { name: 'Publish' });
    await expect(publish).toBeDisabled();

    // A value decides the cell: saved, the mark goes, its text stays, and the
    // draft can be published.
    const writes = recordWrites(page, LICENSE_WRITES);
    await matrix.setLimit('Exports', 'Starter', '5');
    await expect(await matrix.value('Exports', 'Starter')).toHaveAccessibleName(
      '5, changed from To decide, not saved Note: Ask sales whether exports stay in Starter',
    );
    await matrix.openReview();
    await expect(matrix.reviewed('Starter').getByRole('listitem')).toHaveText([
      /Exports.*from Not included to 5/,
      /Note on Exports.*To decide · “Ask sales whether exports stay in Starter”.*“Ask sales whether exports stay in Starter”/,
    ]);
    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');

    // The grant first, then one write of the notes.
    expect(calls(writes)).toEqual([
      'POST /api/licenses/starter-v2/entitlements',
      'PUT /api/licenses/starter-v2/entitlement-notes',
    ]);
    expect(writes[1]?.body).toEqual({
      entries: [
        {
          entitlementSlug: 'exports',
          note: 'Ask sales whether exports stay in Starter',
          toDecide: false,
        },
      ],
    });
    await expect(head).not.toContainText('to decide');
    await expect(publish).toBeEnabled();
  });

  test('writes a note’s text on a published version in place, and makes no draft', async ({
    page,
  }) => {
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);
    await matrix.goto(2);

    await matrix.writeNote('Seats', 'Starter', 'Per seat, billed monthly');
    await expect(await matrix.value('Seats', 'Starter')).toHaveAccessibleName(
      '10 Note: Per seat, billed monthly Note changed, not saved.',
    );
    await expect(matrix.changes()).toContainText('1 unsaved change');

    await matrix.openReview();
    const starter = matrix.reviewed('Starter');
    await expect(starter).toContainText(
      'v1: its notes, written on it. What its instances get does not change.',
    );
    await expect(starter.getByRole('listitem')).toHaveText([
      /Note on Seats.*“Per seat, billed yearly”.*“Per seat, billed monthly”/,
    ]);
    await matrix.saveButton().click();
    await expectToast(page, 'Notes saved. Nothing else changed.');

    expect(writes).toEqual([
      {
        body: {
          entries: [
            {
              entitlementSlug: 'seats',
              note: 'Per seat, billed monthly',
              toDecide: false,
            },
          ],
        },
        method: 'PUT',
        pathname: '/api/licenses/starter/entitlement-notes',
      },
    ]);
    await expect(await matrix.value('Seats', 'Starter')).toHaveAccessibleName(
      '10 Note: Per seat, billed monthly',
    );
    await expect(matrix.changes()).toHaveCount(0);
  });

  test('marks a published cell to decide: a new draft takes its base’s notes, the mark, and its grants first', async ({
    page,
  }) => {
    const matrix = new LicenseMatrixDriver(page);
    const writes = recordWrites(page, LICENSE_WRITES);
    await matrix.goto(2);

    await matrix.writeNote('Exports', 'Pro', 'Decide with sales', true);
    await expect(await matrix.value('Exports', 'Pro')).toHaveAccessibleName(
      `To decide, changed from Not included, ${NEW_DRAFT} Note: Decide with sales Note changed, not saved.`,
    );

    await matrix.openReview();
    const pro = matrix.reviewed('Pro');
    await expect(pro).toContainText('v1, published → v2, draft');
    await expect(pro).toContainText('Takes the note of v1.');
    await expect(pro.getByRole('listitem')).toHaveText([
      /Note on Exports.*No note.*To decide · “Decide with sales”/,
    ]);
    await matrix.saveButton().click();
    await expectToast(page, 'Saved on 1 draft. Nothing was published.');

    const order = calls(writes);
    expect(order[0]).toBe('POST /api/licenses');
    expect(order.at(-1)).toBe('PUT /api/licenses/pro-v2/entitlement-notes');
    // Between them, the grants of v1 copied on the draft, one each: Seats with
    // its soft limit, SSO, and Branding's configuration.
    expect(order.slice(1, -1)).toEqual(
      Array.from({ length: 3 }, () => 'POST /api/licenses/pro-v2/entitlements'),
    );
    const grants = writes.slice(1, -1).map((write) => write.body);
    expect(grants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          entitlementSlug: 'seats',
          limitCapExceededOveragePercent: 20,
          value: { type: 'number', value: 50 },
        }),
        expect.objectContaining({
          entitlementSlug: 'sso',
          value: { type: 'boolean', value: true },
        }),
        expect.objectContaining({
          entitlementSlug: 'branding',
          value: { type: 'object', value: { theme: 'dark' } },
        }),
      ]),
    );
    expect(writes.at(-1)?.body).toEqual({
      entries: [
        {
          entitlementSlug: 'exports',
          note: 'Decide with sales',
          toDecide: true,
        },
        { entitlementSlug: 'sso', note: 'SAML only', toDecide: false },
      ],
    });
    // Nothing is written on Pro v1.
    expect(order.filter((call) => /\/licenses\/pro(\/|$)/.test(call))).toEqual(
      [],
    );

    // The column shows the draft, its cell to decide, and its publication held.
    await expect(page).toHaveURL(/versions=pro%3Apro-v2/);
    await expect(await matrix.value('Exports', 'Pro')).toHaveAccessibleName(
      'To decide Note: Decide with sales',
    );
    await expect(await matrix.value('SSO', 'Pro')).toHaveAccessibleName(
      'Included Note: SAML only',
    );
    await expect(matrix.columnHead('Pro')).toContainText('1 to decide');
    await expect(
      matrix.columnHead('Pro').getByRole('button', { name: 'Publish' }),
    ).toBeDisabled();
  });

  test('says which cells are to decide when the API refuses to publish a draft', async ({
    page,
  }) => {
    await page.goto('/catalog/licenses/starter-v2');
    await page.getByRole('button', { name: 'Publish', exact: true }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Publish', exact: true })
      .click();

    await expectToast(
      page,
      'This version still has entitlements to decide: Exports. Decide them, or clear their mark, before publishing it.',
    );
  });

  test('a session that may not update the licences reads the notes and edits none', async ({
    page,
  }) => {
    await signInWithScopes(page, SESSION_SCOPES.reader);
    const matrix = new LicenseMatrixDriver(page);
    await matrix.goto(2);

    await expect(await matrix.cell('Seats', 'Starter')).toHaveAccessibleName(
      '10 Note: Per seat, billed yearly',
    );
    await page.getByRole('button', { name: 'v2 draft →' }).click();
    await expect(await matrix.cell('Exports', 'Starter')).toHaveAccessibleName(
      'To decide Note: Ask sales whether exports stay in Starter',
    );
    await expect(
      matrix.matrix().getByRole('cell').getByRole('button'),
    ).toHaveCount(0);
  });
});
