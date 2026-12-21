import { expect, type Locator, type Page } from '@playwright/test';
import { InlineEditDriver } from './inline-edit.driver';

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The page of an instance. Its values are edited in place on the Overview: the
 * name, the description, the customer and the lifecycle stage in the card of
 * the details, the license (the pencil beside the plan) and its period in the
 * License card, and the declared metadata in the Metadata card.
 */
export class InstanceDetailDriver {
  private readonly inlineEdit: InlineEditDriver;

  constructor(private readonly page: Page) {
    // The cards of the Overview: the title of the page is edited in place too,
    // and is described "Edit name" as the name of the card is.
    this.inlineEdit = new InlineEditDriver(
      page,
      page.locator('main [data-slot="card"]'),
    );
  }

  async goto(instanceSlug: string) {
    await this.page.goto(`/customers/instances/${instanceSlug}`);
  }

  async expectLoaded(instanceName: string) {
    await expect(
      this.page
        .locator('main')
        .getByText(instanceName, { exact: true })
        .first(),
    ).toBeVisible();
    await expect(
      this.page.getByText('Overview', { exact: true }),
    ).toBeVisible();
  }

  deleteButton(): Locator {
    return this.page.getByRole('button', { name: 'Delete' });
  }

  /**
   * The button that edits a value of the Overview, by what it does: "Edit name",
   * "Edit description", "Change customer", "Change lifecycle stage", "Change
   * license", "Change license period", "Edit <metadata field>". A session that
   * may not update the instance has none.
   */
  fieldEditor(label: string): Locator {
    return this.inlineEdit.trigger(label);
  }

  /** Replaces a text of the card of the details and saves it with Enter (⌘/Ctrl + Enter for the description). */
  async editField(label: 'Edit name' | 'Edit description', value: string) {
    await this.inlineEdit.editText(label, value, {
      multiline: label === 'Edit description',
    });
  }

  async changeCustomer(customerName: string) {
    await this.inlineEdit.choose('Change customer', customerName);
  }

  async changeLifecycleStage(stageLabel: string) {
    await this.inlineEdit.choose('Change lifecycle stage', stageLabel);
  }

  // Options read "<name> v<version>": versions of one product share a name.
  async changeLicense(optionLabel: string) {
    await this.inlineEdit.choose('Change license', optionLabel);
  }

  /** Pushes the end of the license period a year further, and applies it. */
  async extendLicensePeriodByOneYear() {
    await this.inlineEdit.editAndSave(
      'Change license period',
      (editor) =>
        editor.getByRole('button', { name: '+1 year', exact: true }).click(),
      'Apply',
    );
  }

  /** Sets a text value of the Metadata card, by the label its field declares. */
  async editMetadataText(fieldLabel: string, value: string) {
    await this.inlineEdit.editAndSave(`Edit ${fieldLabel}`, (editor) =>
      editor.getByLabel(fieldLabel, { exact: true }).fill(value),
    );
  }

  /** Back to the list through the breadcrumb: a client-side navigation. */
  async backToList() {
    await this.page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Instances', exact: true })
      .click();
  }

  /** Opens a tab of the page by its name. */
  async openTab(tabName: string) {
    await this.page.getByRole('tab', { name: tabName, exact: true }).click();
  }

  async expectCustomerVisible(customerName: string) {
    await expect(
      this.detailsCard().getByText(customerName, { exact: true }),
    ).toBeVisible();
  }

  async expectLicenseVisible(licenseName: string) {
    await expect(
      this.licenseCard().getByText(licenseName, { exact: true }),
    ).toBeVisible();
  }

  releaseCard(): Locator {
    return this.card('Release');
  }

  deployButton(): Locator {
    return this.releaseCard().getByRole('button', { name: 'Deploy' });
  }

  migrateButton(): Locator {
    return this.releaseCard().getByRole('button', { name: 'Migrate' });
  }

  // Shown in place of the release rows while the instance has no zone.
  releaseEmptyState(): Locator {
    return this.releaseCard().getByText('Not deployed yet', { exact: true });
  }

  async expectDeploymentZoneVisible(zoneName: string) {
    await expect(
      this.releaseCard().getByText(zoneName, { exact: true }),
    ).toBeVisible();
  }

  async expectTabVisible(tabName: string) {
    await expect(
      this.page.getByRole('tab', { name: tabName, exact: true }),
    ).toBeVisible();
  }

  private card(title: string) {
    return this.page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: new RegExp(`^${escapeRegExp(title)}$`) })
      .locator('xpath=ancestor::*[@data-slot="card"][1]')
      .first();
  }

  metadataCard(): Locator {
    return this.card('Metadata');
  }

  async expectMetadataRow(label: string, value: string) {
    const row = this.metadataCard()
      .locator('div')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .last();
    await expect(row).toContainText(value);
  }

  private detailsCard() {
    return this.card('Instance Details');
  }

  private licenseCard() {
    return this.card('License');
  }
}
