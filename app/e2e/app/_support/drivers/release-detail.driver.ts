import { expect, type Locator, type Page } from '@playwright/test';

export class ReleaseDetailDriver {
  constructor(private readonly page: Page) {}

  async expectLoaded(version: string) {
    await expect(
      this.page.getByRole('heading', { name: version, level: 1 }),
    ).toBeVisible();
    await expect(
      this.page.getByRole('tab', { name: 'Overview', exact: true }),
    ).toBeVisible();
  }

  /** A card of the Overview tab, found by its title. */
  overviewCard(title: string): Locator {
    return this.page.locator('main [data-slot="card"]').filter({
      has: this.page
        .locator('[data-slot="card-title"]')
        .getByText(title, { exact: true }),
    });
  }

  /** The status badge beside the version, then the row of the Overview tab. */
  async expectStatus(status: string) {
    await expect(
      this.page.getByText(status, { exact: true }).first(),
    ).toBeVisible();
    await expect(this.page.getByText(status, { exact: true })).toHaveCount(2);
  }

  async expectLinkedZoneVisible(zoneName: string) {
    await expect(
      this.page.getByText(zoneName, { exact: true }).first(),
    ).toBeVisible();
  }

  /** The Deploy link of the header of the page, over whichever tab is open. */
  async openDeployDialog() {
    await this.page.getByRole('link', { name: 'Deploy', exact: true }).click();
  }

  /** The call of the tab of a release that runs nowhere: it leads to the same dialog. */
  async openDeployDialogFromTheEmptyTab() {
    await this.page.getByRole('link', { name: 'Deploy to a zone' }).click();
  }

  async openDeploymentZonesTab() {
    await this.page
      .getByRole('tab', { name: 'Deployment Zones', exact: true })
      .click();
  }
}
