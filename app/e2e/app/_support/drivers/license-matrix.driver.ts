import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The Matrix tab of the Licenses page: its cells, the line of unsaved
 * changes, the review sheet that saves them, and the dialog of a new licence.
 */
export class LicenseMatrixDriver {
  constructor(private readonly page: Page) {}

  matrix(): Locator {
    return this.page.getByRole('table', {
      name: 'Licenses compared, entitlement by entitlement',
    });
  }

  columnHeads(): Locator {
    return this.matrix()
      .getByRole('columnheader')
      .filter({ hasNot: this.page.getByText('Entitlement', { exact: true }) });
  }

  columnHead(license: string): Locator {
    return this.columnHeads().filter({ hasText: license }).first();
  }

  async goto(columns: number) {
    await this.page.goto('/catalog/licenses?view=matrix');
    await expect(this.columnHeads()).toHaveCount(columns);
  }

  /** The cell of an entitlement's row under a licence. */
  async cell(entitlement: string, license: string): Promise<Locator> {
    await expect(this.columnHead(license)).toBeVisible();
    const heads = await this.columnHeads().allInnerTexts();
    const index = heads.findIndex((head) => head.startsWith(license));
    expect(index, `no column ${license}`).toBeGreaterThanOrEqual(0);

    return this.matrix()
      .getByRole('row')
      .filter({
        has: this.page.getByRole('rowheader', { name: entitlement }),
      })
      .first()
      .getByRole('cell')
      .nth(index);
  }

  /** Includes or excludes a `BOOLEAN` in one click. */
  async toggle(entitlement: string, license: string) {
    await (await this.cell(entitlement, license)).getByRole('button').click();
  }

  /** Sets a number cell to a hard limit. */
  async setLimit(entitlement: string, license: string, limit: string) {
    await (await this.cell(entitlement, license)).getByRole('button').click();
    const editor = this.page.getByRole('form', { name: `Edit ${entitlement}` });
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: 'Limit', exact: true }).click();
    await editor.getByRole('textbox', { name: 'Limit' }).fill(limit);
    await editor.getByRole('button', { name: 'Hard' }).click();
    await editor.getByRole('button', { name: 'Apply' }).click();
    await expect(editor).toBeHidden();
  }

  changes(): Locator {
    return this.page.getByRole('region', { name: 'Unsaved changes' });
  }

  review(): Locator {
    return this.page.getByRole('dialog').filter({
      has: this.page.getByRole('heading', { name: 'Review changes' }),
    });
  }

  /** Opens the review, once it has read the licences again. */
  async openReview() {
    await this.changes()
      .getByRole('button', { name: 'Review changes' })
      .click();
    await expect(this.review()).toBeVisible();
    await expect(
      this.review().getByText('Reading the licenses again…'),
    ).toBeHidden();
  }

  /** The section of the review about one licence. */
  reviewed(license: string): Locator {
    return this.review().getByRole('region', { name: license });
  }

  saveButton(): Locator {
    return this.review().getByRole('button', {
      name: /^(Save as drafts|Overwrite and save)$/,
    });
  }

  newLicenseDialog(): Locator {
    return this.page.getByRole('dialog').filter({
      has: this.page.getByRole('heading', { name: 'New license' }),
    });
  }

  /** Opens "+", names the licence and picks what it starts with. */
  async fillNewLicense(name: string, start: string) {
    await this.matrix().getByRole('button', { name: 'New license' }).click();
    const dialog = this.newLicenseDialog();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('textbox', { name: 'Name' }).fill(name);
    await dialog.getByRole('combobox', { name: 'Starts with' }).click();
    await this.page.getByRole('option', { name: start }).click();
    await dialog.getByRole('button', { name: 'Create the draft' }).click();
  }
}
