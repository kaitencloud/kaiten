import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The customers to watch, a view of the Customers page chosen with its view switch (or
 * `?view=watch`): one row per customer, opened to list its instances.
 */
export class CustomersWatchDriver {
  constructor(private readonly page: Page) {}

  /** Opens the page on the watch view through its address; `search` is what goes beside `?view=watch`, as `?level=act`. */
  async goto(search = '') {
    await this.page.goto(
      `/customers?view=watch${search ? `&${search.replace(/^\?/, '')}` : ''}`,
    );
    await this.expectLoaded();
  }

  async expectLoaded() {
    await expect(this.viewButton('watch')).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(
      this.page.getByRole('heading', { name: /^(Customers|Clients)$/ }),
    ).toBeVisible();
  }

  /** The switch of the views, in the toolbar. */
  viewSwitch(): Locator {
    return this.page.getByRole('group', {
      name: /Customers view|Affichage des clients/,
    });
  }

  /** One button of the switch: `table` or `watch`, in either language. */
  viewButton(view: 'table' | 'watch'): Locator {
    return this.viewSwitch().getByRole('button', {
      name:
        view === 'table' ? /^(Table|Tableau)$/ : /^(To watch|À surveiller)$/,
    });
  }

  /** Presses a button of the switch. */
  async choose(view: 'table' | 'watch') {
    await this.viewButton(view).click();
  }

  header(name: string): Locator {
    return this.page.getByRole('columnheader', { name });
  }

  /** The rows of customers, not those of the instances an open row lists. */
  customerRows(): Locator {
    return this.page
      .locator('tbody tr')
      .filter({ has: this.page.locator('[data-level]') });
  }

  /**
   * The names of the customers, in the order the table shows them.
   *
   * Read in one evaluation over the rows. The table filters and sorts while a
   * spec polls this, the search after a debounce: rows taken first and read one
   * by one can be gone in between, and the read of a row that is gone waits out
   * the action timeout, past the one of the poll.
   */
  async customerNames(): Promise<string[]> {
    return this.customerRows().evaluateAll((rows) =>
      rows.map(
        (row) =>
          row.querySelector('td')?.querySelector('a')?.innerText.trim() ?? '',
      ),
    );
  }

  customerRow(name: string): Locator {
    return this.customerRows().filter({
      has: this.page.getByRole('link', { exact: true, name }),
    });
  }

  /** The row of an instance listed under an open customer. */
  instanceRow(name: string): Locator {
    return this.page
      .locator('tbody tr')
      .filter({ hasNot: this.page.locator('[data-level]') })
      .filter({ has: this.page.getByRole('link', { exact: true, name }) });
  }

  toggle(customer: string): Locator {
    return this.page.getByRole('button', {
      name: new RegExp(`^(Instances of|Instances de) ${customer}$`),
    });
  }

  signal(row: Locator, kind: string): Locator {
    return row.locator(`[data-signal="${kind}"]`);
  }

  card(level: 'act' | 'look' | 'calm'): Locator {
    return this.page.getByTestId(`customer-level-${level}`);
  }

  press(level: 'act' | 'look' | 'calm'): Locator {
    return this.card(level).getByRole('button');
  }

  period(label: string): Locator {
    return this.page
      .getByRole('group', {
        name: /Period read for the standing|Période lue pour la situation/,
      })
      .getByRole('button', { name: label });
  }

  windowSentence(): Locator {
    return this.page.getByTestId('standing-window');
  }
}
