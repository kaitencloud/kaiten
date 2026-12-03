import { expect, type Locator, type Page } from '@playwright/test';

/** The list of service accounts of `/integrations/service-accounts`, and the dialog that creates one. */
export class ServiceAccountsDriver {
  constructor(private readonly page: Page) {}

  async expectLoaded() {
    await expect(
      this.page.getByRole('heading', { level: 1, name: 'Service Accounts' }),
    ).toBeVisible();
    await expect(this.account('SDK runtime')).toBeVisible();
  }

  account(name: string): Locator {
    return this.page.getByText(name, { exact: true }).first();
  }

  async expectAccountVisible(name: string) {
    await expect(this.account(name)).toBeVisible();
  }

  async openCreateDialog() {
    await this.page
      .getByRole('button', { name: 'Create Service Account', exact: true })
      .click();
  }

  nameField(): Locator {
    return this.page.getByRole('dialog').getByLabel('Name', { exact: true });
  }

  cancelButton(): Locator {
    return this.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Cancel', exact: true });
  }

  /** The cross at the corner of the dialog. */
  closeButton(): Locator {
    return this.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Close', exact: true });
  }

  createButton(): Locator {
    return this.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Create', exact: true });
  }

  async expectDialogOpen() {
    await expect(
      this.page.getByRole('dialog', { name: 'Create Service Account' }),
    ).toBeVisible();
  }

  async expectDialogClosed() {
    await expect(this.page.getByRole('dialog')).toHaveCount(0);
  }
}
