import { expect, type Locator, type Page } from '@playwright/test';

type ComponentValues = {
  description?: string;
  name?: string;
  version?: string;
};

/** The catalog of components of `/releases/components`, and the dialog that creates one. */
export class ComponentsCatalogDriver {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto('/releases/components');
    await this.expectLoaded();
  }

  async expectLoaded() {
    await expect(
      this.page.getByRole('heading', { name: 'Components', level: 1 }),
    ).toBeVisible();
    await expect(
      this.page.getByText('API Gateway', { exact: true }).first(),
    ).toBeVisible();
  }

  async expectComponentVisible(name: string) {
    await expect(
      this.page.getByText(name, { exact: true }).first(),
    ).toBeVisible();
  }

  async openCreateDialog() {
    await this.page
      .getByRole('button', { name: 'Create Component', exact: true })
      .click();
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
      this.page.getByRole('dialog', { name: 'Create Component' }),
    ).toBeVisible();
  }

  async expectDialogClosed() {
    await expect(this.page.getByRole('dialog')).toHaveCount(0);
  }

  async fill(values: ComponentValues) {
    if (values.name !== undefined) {
      await this.page.getByLabel('Name', { exact: true }).fill(values.name);
    }
    if (values.version !== undefined) {
      await this.page
        .getByLabel('Version', { exact: true })
        .fill(values.version);
    }
    if (values.description !== undefined) {
      await this.page
        .getByLabel('Description', { exact: true })
        .fill(values.description);
    }
  }
}
