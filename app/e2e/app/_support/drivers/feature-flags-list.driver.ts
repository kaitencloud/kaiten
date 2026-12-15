import { expect, type Locator, type Page } from '@playwright/test';

export class FeatureFlagsListDriver {
  constructor(private readonly page: Page) {}

  async goto(search = '') {
    await this.page.goto(`/feature-flags${search}`);
    await this.expectLoaded();
  }

  async expectLoaded() {
    await expect(
      this.page.getByRole('heading', { name: 'Feature Flags' }),
    ).toBeVisible();
  }

  searchField(): Locator {
    return this.page.getByRole('textbox', { name: 'Name', exact: true });
  }

  createLink(): Locator {
    return this.page.getByRole('link', { name: 'New Feature Flag' });
  }

  async openCreatePage() {
    await this.createLink().click();
  }

  async search(term: string) {
    await this.searchField().fill(term);
  }

  async switchToListView() {
    await this.page.getByRole('button', { name: 'List', exact: true }).click();
  }

  async openFlag(name: string) {
    await this.tableRow(name).click();
  }

  async toggleFromCard(name: string) {
    await this.card(name).getByRole('switch').click();
    // The switch asks before changing the flag for every evaluation.
    await this.page
      .getByRole('alertdialog')
      .getByRole('button', { name: /^(Enable|Disable)$/ })
      .click();
  }

  async expectFlagVisibleInTable(name: string) {
    await expect(this.tableRow(name)).toBeVisible();
  }

  async expectFlagHiddenInTable(name: string) {
    await expect(this.tableRows(name)).toHaveCount(0);
  }

  async expectFlagVisibleInList(name: string) {
    await expect(this.card(name)).toBeVisible();
  }

  async expectCardStatusVisible(name: string, status: 'Enabled' | 'Disabled') {
    const featureFlagSwitch = this.card(name).getByRole('switch');

    if (status === 'Enabled') {
      await expect(featureFlagSwitch).toBeChecked();
      return;
    }

    await expect(featureFlagSwitch).not.toBeChecked();
  }

  async expectOrder(names: string[]) {
    const actual = await this.page
      .locator('tbody tr td:first-child p.font-medium')
      .allTextContents();
    expect(actual.slice(0, names.length)).toEqual(names);
  }

  signalCount(signal: string) {
    return this.page.getByTestId(`flag-signal-${signal}`);
  }

  async expectSignalCount(signal: string, count: number) {
    await expect(this.signalCount(signal)).toHaveAttribute(
      'data-count',
      String(count),
    );
  }

  async filterBySignal(signal: string) {
    await this.signalCount(signal).getByRole('button').click();
  }

  async selectPeriod(days: number) {
    await this.page
      .getByRole('button', { name: `${days} days`, exact: true })
      .click();
  }

  async disclose(name: string) {
    const button = this.card(name).getByRole('button', {
      name: `Read details of ${name}`,
      exact: true,
    });
    await button.focus();
    await this.page.keyboard.press('Enter');
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    return this.card(name).getByRole('region', {
      name: `Complete reading of ${name}`,
      exact: true,
    });
  }

  async requestToggleFromCard(name: string) {
    await this.card(name).getByRole('switch').click();
    await expect(this.page.getByRole('alertdialog')).toBeVisible();
  }

  private card(name: string) {
    // Cards expose `data-testid="feature-flag-card"` and a `name` text node.
    // Filtering on testid + exact text node is robust against future DOM
    // tweaks (e.g. wrapper divs added between `<Card>` and the switch).
    return this.page
      .locator('[data-testid="feature-flag-card"]')
      .filter({ has: this.page.getByText(name, { exact: true }) })
      .first();
  }

  private tableRows(name: string) {
    return this.page
      .locator('tbody tr')
      .filter({ has: this.page.getByText(name, { exact: true }) });
  }

  private tableRow(name: string) {
    return this.tableRows(name).first();
  }

  async switchToCalendarView() {
    await this.page
      .getByRole('button', { name: 'Calendar', exact: true })
      .click();
    await expect(this.page.getByTestId('rollout-calendar')).toBeVisible();
  }

  calendarRows() {
    return this.page.getByTestId('rollout-calendar-row');
  }

  calendarRow(name: string) {
    return this.calendarRows().filter({
      has: this.page.getByRole('link', { name, exact: true }),
    });
  }

  calendarAxis() {
    return this.page.getByTestId('rollout-calendar-axis');
  }

  calendarCount(state: 'running' | 'scheduled' | 'complete') {
    return this.page.getByTestId('rollout-count-' + state).getByRole('button');
  }

  async expectCalendarFitsViewport() {
    // Responsive shell state follows the resize on its next render.
    await expect
      .poll(() =>
        this.page.evaluate(
          () => document.documentElement.scrollWidth <= window.innerWidth,
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        this.calendarAxis().evaluate(
          (axis) => axis.scrollWidth > axis.clientWidth,
        ),
      )
      .toBe(true);
    await expect(this.createLink()).toBeVisible();
  }
}
