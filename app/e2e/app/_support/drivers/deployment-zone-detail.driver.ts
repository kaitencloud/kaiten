import { expect, type Locator, type Page } from '@playwright/test';
import { InlineEditDriver } from './inline-edit.driver';

/** The labels of the values of the zone edited in place on its Overview. */
export type DeploymentZoneFieldEditor =
  | 'Edit name'
  | 'Edit type'
  | 'Edit description'
  | 'Edit metadata';

/**
 * The page of a deployment zone. The values of its Overview are edited in
 * place: the name, the type, the description and the metadata.
 */
export class DeploymentZoneDetailDriver {
  private readonly inlineEdit: InlineEditDriver;

  constructor(private readonly page: Page) {
    // The cards only: the title of the page is edited in place too, and is
    // described "Edit name" as the name of the General Information card is.
    this.inlineEdit = new InlineEditDriver(
      page,
      page.locator('main [data-slot="card"]'),
    );
  }

  async expectCurrentReleaseVisible(version: string) {
    await expect(
      this.page.getByText(version, { exact: true }).first(),
    ).toBeVisible();
  }

  async expectDescriptionVisible(description: string) {
    await expect(
      this.page.getByText(description, { exact: true }).first(),
    ).toBeVisible();
  }

  async expectLoaded(zoneName: string) {
    await expect(
      this.page.getByRole('heading', { name: zoneName, level: 1 }),
    ).toBeVisible();
    await expect(
      this.page.getByRole('tab', { name: 'Overview', exact: true }),
    ).toBeVisible();
  }

  /** The button that edits a value of the Overview; a session that may not update zones has none. */
  fieldEditor(label: DeploymentZoneFieldEditor): Locator {
    return this.inlineEdit.trigger(label);
  }

  /** Replaces a text of the Overview and saves it with the keyboard. */
  async editField(label: DeploymentZoneFieldEditor, value: string) {
    await this.inlineEdit.editText(label, value, {
      multiline: label === 'Edit description' || label === 'Edit metadata',
    });
  }

  /** Picks the type of the zone among the suggested ones, which saves it. */
  async chooseType(typeLabel: string) {
    await this.inlineEdit.choose('Edit type', typeLabel);
  }

  /** The Deploy link of the header of the page. */
  async openDeployDialog() {
    await this.page.getByRole('link', { name: 'Deploy', exact: true }).click();
  }

  /** Back to the list through the breadcrumb: a client-side navigation. */
  async backToList() {
    await this.page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Deployment Zones', exact: true })
      .click();
  }

  async openPeersTab() {
    await this.page.getByRole('tab', { name: 'Peers', exact: true }).click();
  }

  async expectPeerZoneVisible(zoneName: string) {
    await expect(
      this.page.getByText(zoneName, { exact: true }).first(),
    ).toBeVisible();
  }
}
