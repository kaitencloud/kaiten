import { expect, type Locator, type Page } from '@playwright/test';

/** The table of deployment zones of `/releases/deployment-zones`. */
export class DeploymentZonesListDriver {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto('/releases/deployment-zones');
    await this.expectLoaded();
  }

  async expectLoaded() {
    await expect(this.zoneRow('Production EU')).toBeVisible();
  }

  zoneRow(name: string): Locator {
    return this.page
      .locator('tbody tr')
      .filter({ has: this.page.getByText(name, { exact: true }) })
      .first();
  }

  async expectZoneVisible(name: string) {
    await expect(this.zoneRow(name)).toBeVisible();
  }

  async openCreateDialog() {
    await this.page
      .getByRole('button', { name: 'Create Deployment Zone' })
      .click();
  }

  /** The Edit action of the row of a zone. */
  async openEditDialog(name: string) {
    await this.zoneRow(name)
      .getByRole('button', { name: 'Edit', exact: true })
      .click();
  }

  /** The Deploy action of the row of a zone. */
  async openDeployDialog(name: string) {
    await this.zoneRow(name)
      .getByRole('button', { name: 'Deploy', exact: true })
      .click();
  }

  /** The name cell of a row, which opens the page of the zone: the row centre can be another control. */
  async openZone(name: string) {
    await this.zoneRow(name).getByRole('cell').first().click();
  }
}
