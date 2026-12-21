import { expect, type Locator, type Page } from '@playwright/test';

export class InstancesListDriver {
  constructor(private readonly page: Page) {}

  async goto() {
    await this.page.goto('/customers/instances');
    await this.expectLoaded();
  }

  async expectLoaded() {
    await expect(
      this.page.getByRole('heading', { name: 'Instances' }),
    ).toBeVisible();
  }

  /**
   * Shows more rows of the table at a time than the ten it opens with, for a spec
   * that reads a row the first page would leave out.
   */
  async showRowsPerPage(size: 20 | 30 | 50, label = 'Rows per page') {
    await this.page.getByRole('combobox', { name: label }).click();
    await this.page
      .getByRole('option', { exact: true, name: String(size) })
      .click();
  }

  /** The headers of the table, in order. */
  columnHeaders(): Locator {
    return this.page.getByRole('columnheader');
  }

  /** The header of the Billing column, absent where billing is not shown. */
  billingHeader(): Locator {
    return this.page.getByRole('columnheader', { name: 'Billing' });
  }

  /**
   * The badge of the Billing column of an instance. It is told from the others of the
   * row by the status it carries, which is the API's: `TRIAL`, `ACTIVE`, `PAST_DUE`,
   * `CANCELED`.
   */
  billingBadge(name: string): Locator {
    return this.instanceRow(name).locator('[data-status]');
  }

  /** What the Billing column says of an instance nobody ever subscribed: a dash, which a screen reader reads as this. */
  notSubscribed(name: string, text = 'Not subscribed'): Locator {
    return this.instanceRow(name).getByText(text);
  }

  /** The placeholders that hold the place of the badges while the subscriptions are read. */
  billingPlaceholders(): Locator {
    return this.page.getByTestId('billing-cell-pending');
  }

  /**
   * The cell of an instance under a header, found by the header's name so that a
   * column that is left out moves none of the others.
   */
  async cell(name: string, header: string | RegExp): Promise<Locator> {
    const headers = await this.columnHeaders().allInnerTexts();
    const index = headers.findIndex((text) =>
      typeof header === 'string' ? text.trim() === header : header.test(text),
    );
    if (index < 0) {
      throw new Error(
        `The list has no column "${header}": ${headers.join(', ')}`,
      );
    }

    return this.instanceRow(name).locator('td').nth(index);
  }

  /**
   * Shows columns that are hidden until the person chooses them (the trial end, the
   * last activity), from the Columns menu, and closes the menu.
   */
  async showColumns(...names: string[]) {
    await this.page
      .getByRole('button', { name: /^(Columns|Colonnes)/ })
      .click();
    for (const name of names) {
      const item = this.page.getByRole('menuitemcheckbox', { name });
      if ((await item.getAttribute('aria-checked')) !== 'true') {
        await item.click();
      }
    }
    await this.page.keyboard.press('Escape');
    await expect(this.page.getByRole('menu')).toHaveCount(0);
  }

  /** The header of a column of the dates and the standing, absent where its read is. */
  header(name: string): Locator {
    return this.page.getByRole('columnheader', { name });
  }

  /** The names of the rows, in the order the table shows them. */
  async rowNames(): Promise<string[]> {
    return this.page.locator('tbody tr td:first-child').allInnerTexts();
  }

  /** The count card of a signal: `expired`, `soon`, `trial`, `pastDue`, `atLimit`, `watch` or `silent`. */
  signalCard(signal: string): Locator {
    return this.page.getByTestId(`instance-signal-${signal}`);
  }

  /** The button of a count card, which narrows the list to it. */
  signalToggle(signal: string): Locator {
    return this.signalCard(signal).getByRole('button');
  }

  /** The buttons of the period the standing is read over. */
  period(label: string): Locator {
    return this.page
      .getByRole('group', {
        name: /Period read for the standing|Période lue pour la situation/,
      })
      .getByRole('button', { name: label });
  }

  /**
   * What the selected period says it covers: the window really read once it is known, else
   * the days it reads. It is the description of the period's button, for a screen reader,
   * and the text of its tooltip.
   */
  windowSentence(): Locator {
    return this.page.getByTestId('standing-window');
  }

  searchField(): Locator {
    return this.page.getByRole('textbox', { name: 'Name', exact: true });
  }

  createLink(): Locator {
    return this.page.getByRole('link', { name: 'New Instance' });
  }

  private instanceRows(name: string): Locator {
    return this.page
      .locator('tbody tr')
      .filter({ has: this.page.getByText(name, { exact: true }) });
  }

  /** Every row of the table, whatever it holds: what a spec counts to know that nothing was created twice. */
  rows(): Locator {
    return this.page.locator('tbody tr');
  }

  instanceRow(name: string): Locator {
    return this.instanceRows(name).first();
  }

  deleteAction(name: string): Locator {
    return this.instanceRow(name).getByRole('button', { name: 'Delete' });
  }

  // One control, two labels: an orphan instance is deployed, a deployed one is
  // migrated.
  deployAction(name: string): Locator {
    return this.instanceRow(name).getByRole('button', { name: 'Deploy' });
  }

  migrateAction(name: string): Locator {
    return this.instanceRow(name).getByRole('button', { name: 'Migrate' });
  }

  async openCreateDialog() {
    await this.createLink().click();
  }

  async search(term: string) {
    await this.searchField().fill(term);
  }

  async openInstance(name: string) {
    await this.instanceRow(name).click();
  }

  async openDeleteDialog(name: string) {
    await this.deleteAction(name).click();
  }

  async openDeployDialog(name: string) {
    await this.deployAction(name).click();
  }

  async openMigrateDialog(name: string) {
    await this.migrateAction(name).click();
  }

  /** Waits for the rows of the list: what a spec counts the requests of the page after. */
  async expectRowsLoaded() {
    await expect(this.page.locator('tbody tr').first()).toBeVisible();
  }

  async expectInstanceVisible(name: string) {
    await expect(this.instanceRow(name)).toBeVisible();
  }

  async expectInstanceHidden(name: string) {
    await expect(this.instanceRows(name)).toHaveCount(0);
  }
}
