import { expect, type Locator, type Page } from '@playwright/test';

type DeploymentZoneDetailsValues = {
  description?: string;
  name?: string;
};

export class DeploymentZoneDialogDriver {
  constructor(private readonly page: Page) {}

  cancelButton(): Locator {
    return this.dialog().getByRole('button', { name: 'Cancel', exact: true });
  }

  /** The cross at the corner of the dialog. */
  closeButton(): Locator {
    return this.dialog().getByRole('button', { name: 'Close', exact: true });
  }

  createButton(): Locator {
    return this.dialog().getByRole('button', { name: 'Create', exact: true });
  }

  async expectDialogOpen(title: string) {
    await expect(this.page.getByRole('dialog', { name: title })).toBeVisible();
  }

  async expectDialogClosed() {
    await expect(this.page.getByRole('dialog')).toHaveCount(0);
  }

  /** Picks the zone in the select of the dialog that deploys a given release. */
  async chooseZone(optionName: RegExp | string) {
    await this.dialog()
      .getByRole('combobox', { name: 'Deployment zone', exact: true })
      .click();
    await this.page.getByRole('option', { name: optionName }).click();
  }

  deployButton(): Locator {
    return this.dialog().getByRole('button', { name: 'Deploy', exact: true });
  }

  releaseField(): Locator {
    return this.dialog().getByRole('combobox', {
      name: 'Select a release',
      exact: true,
    });
  }

  // The entries of the open release list, as portalled out of the dialog.
  releaseOptions(): Locator {
    return this.page.getByRole('listbox').getByRole('option');
  }

  slugField(): Locator {
    return this.dialog().getByLabel('Slug', { exact: true });
  }

  // The type is a free-form combobox: the three classes of the console and the
  // types the organization already uses are offered.
  typeField(): Locator {
    return this.dialog()
      .locator('[data-field-name="type"]')
      .locator('[role="combobox"], button')
      .first();
  }

  updateButton(): Locator {
    return this.dialog().getByRole('button', { name: 'Update', exact: true });
  }

  async chooseRelease(optionName: RegExp | string) {
    await this.releaseField().click();
    await this.page.getByRole('option', { name: optionName }).click();
  }

  async chooseType(typeLabel: string) {
    await this.typeField().click();
    await this.page
      .locator('[data-slot="combobox-item"]')
      .filter({ hasText: typeLabel })
      .first()
      .click();
  }

  async fillDetails(values: DeploymentZoneDetailsValues) {
    if (values.name !== undefined) {
      await this.dialog().getByLabel('Name', { exact: true }).fill(values.name);
    }

    if (values.description !== undefined) {
      await this.dialog()
        .getByLabel('Description', { exact: true })
        .fill(values.description);
    }
  }

  private dialog() {
    return this.page.getByRole('dialog').last();
  }
}
