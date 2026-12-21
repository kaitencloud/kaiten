import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The page of one voucher: its code with a copy button in the header, what it does in plain
 * language beside its details, what was redeemed of it with the way to revoke each, and the
 * actions its state offers (finish a draft, add a boost, publish, archive); what a published
 * voucher lets change is edited in place in its Details card. A voucher is addressed by
 * its id and never by its code.
 */
export class VoucherDetailDriver {
  constructor(private readonly page: Page) {}

  async goto(voucherId: string, title: string) {
    await this.page.goto(`/catalog/vouchers/${voucherId}`);
    await this.expectLoaded(title);
  }

  async expectLoaded(title: string) {
    await expect(
      this.page.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible();
  }

  title(): Locator {
    return this.page.getByRole('heading', { level: 1 });
  }

  /** The state, written next to the name. */
  async expectState(state: string) {
    await expect(
      this.title().locator('xpath=..').getByText(state, { exact: true }),
    ).toBeVisible();
  }

  code(): Locator {
    return this.page.getByTestId('voucher-code');
  }

  copyButton(): Locator {
    return this.page.getByRole('button', { name: 'Copy the code' });
  }

  /** The header: the name, the state, the kind and the code under them. */
  header(): Locator {
    return this.page.locator('section').filter({ has: this.title() });
  }

  /** The line of the header that says only the end of the code, to a session that cannot read it. */
  codeHint(): Locator {
    return this.header().getByText(/^Code ending in /);
  }

  summary(): Locator {
    return this.page.getByTestId('voucher-summary');
  }

  /** The card that says what the voucher does, in plain language. */
  offerCard(): Locator {
    return this.page
      .locator('[data-slot="card"]')
      .filter({ has: this.page.getByText('What it does', { exact: true }) });
  }

  /** The card of the figures that place the voucher: kind, state, redemptions and dates. */
  detailsCard(): Locator {
    return this.page
      .locator('[data-slot="card"]')
      .filter({ has: this.page.getByText('Details', { exact: true }) });
  }

  redemptionsCard(): Locator {
    return this.page.locator('[data-slot="card"]').filter({
      has: this.page.getByText('The instances that redeemed this voucher.'),
    });
  }

  // --- What was redeemed ------------------------------------------------------------

  redemptions(): Locator {
    return this.page
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell') });
  }

  redemption(instanceSlug: string): Locator {
    return this.redemptions().filter({ hasText: instanceSlug });
  }

  noRedemptions(): Locator {
    return this.page.getByTestId('voucher-redemptions-empty');
  }

  revokeButton(instanceSlug: string): Locator {
    return this.redemption(instanceSlug).getByRole('button', {
      name: /^Revoke/,
    });
  }

  dialog(): Locator {
    return this.page.getByRole('dialog');
  }

  reasonField(): Locator {
    return this.dialog().getByLabel(/Reason/);
  }

  confirmRevoke(): Locator {
    return this.dialog().getByRole('button', { exact: true, name: 'Revoke' });
  }

  // --- What the state offers --------------------------------------------------------

  editLink(): Locator {
    return this.page.getByRole('link', { exact: true, name: 'Edit' });
  }

  addBoostLink(): Locator {
    return this.page.getByRole('link', { name: 'Add a boost' });
  }

  publishButton(): Locator {
    return this.page.getByRole('button', { exact: true, name: 'Publish' });
  }

  archiveButton(): Locator {
    return this.page.getByRole('button', { exact: true, name: 'Archive' });
  }

  confirmation(): Locator {
    return this.page.getByRole('alertdialog');
  }

  async confirm(label: string) {
    await this.confirmation()
      .getByRole('button', { exact: true, name: label })
      .click();
  }

  // --- What a published voucher lets change, edited in place ----------------------

  /**
   * The value of the Details card that opens its editor in place, by what it does
   * ("Edit name"): the description and the tooltip of the trigger.
   */
  editor(label: string): Locator {
    return this.detailsCard().getByTitle(label, { exact: true });
  }

  /** Every value of the Details card that can be edited in place. */
  editors(): Locator {
    return this.detailsCard().locator('[data-slot="popover-trigger"]');
  }

  /** The popover an editor opens (the calendar of the end opens over it). */
  editorPopup(): Locator {
    return this.page.locator('[data-slot="popover-content"]').first();
  }

  /** What the Details card shows of the voucher, by the label of its row. */
  field(label: string): Locator {
    return this.detailsCard()
      .locator('div')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .last();
  }

  nameField(): Locator {
    return this.editorPopup().getByLabel('Name', { exact: true });
  }

  descriptionField(): Locator {
    return this.editorPopup().getByLabel('Description', { exact: true });
  }

  expiresAtField(): Locator {
    return this.editorPopup().getByRole('button', {
      name: /^Can be redeemed until/,
    });
  }

  maxRedemptionsField(): Locator {
    return this.editorPopup().getByLabel('Maximum number of redemptions', {
      exact: true,
    });
  }

  saveButton(): Locator {
    return this.editorPopup().getByRole('button', {
      exact: true,
      name: 'Save',
    });
  }

  /** The Cancel of an editor: the way out that is not a write. */
  cancelButton(): Locator {
    return this.editorPopup().getByRole('button', {
      exact: true,
      name: 'Cancel',
    });
  }
}
