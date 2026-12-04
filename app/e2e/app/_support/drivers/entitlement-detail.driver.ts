import { expect, type Locator, type Page } from '@playwright/test';

export class EntitlementDetailDriver {
  constructor(private readonly page: Page) {}

  editButton(): Locator {
    return this.page.getByRole('button', { name: 'Edit', exact: true });
  }

  /** The Edit button of the Overview: it opens the dialog that changes the entitlement. */
  async startEdit() {
    await this.editButton().click();
  }

  async expectLoaded(name: string) {
    await expect(
      this.page.getByRole('heading', { name, level: 1 }),
    ).toBeVisible();
  }
}
