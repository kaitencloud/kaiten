import { expect, type Locator } from '@playwright/test';
import { FilterToolbarDriver } from './filter-toolbar.driver';
import { showRowsPerPage } from './rows-per-page.driver';

/**
 * The Features of the product: the list at `/catalog/features`, with its search, its Filter
 * menu, its sort and its pager, and the page of one Feature at `/catalog/features/<slug>`,
 * with its details, its lifecycle and its timeline. The console holds every Feature and
 * filters them itself, so a filter or a search changes the rows with no request.
 */
export class FeatureCatalogDriver extends FilterToolbarDriver {
  protected searchPlaceholder = 'Name or slug';

  // --- The list ---------------------------------------------------------------------

  async gotoList(title = 'Features') {
    await this.page.goto('/catalog/features');
    await this.expectListLoaded(title);
  }

  async expectListLoaded(title = 'Features') {
    await expect(
      this.page.getByRole('heading', { level: 1, name: title }),
    ).toBeVisible();
  }

  /** The rows of the table, header apart. */
  rows(): Locator {
    return this.page
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell') });
  }

  /** One row, found by the name of its Feature. */
  row(name: string): Locator {
    return this.rows().filter({
      has: this.page.getByText(name, { exact: true }),
    });
  }

  /** The names of the Features listed, in the order of the rows. */
  async names(): Promise<string[]> {
    return this.rows().evaluateAll((rows) =>
      rows.map(
        (row) =>
          row.querySelector('a[data-row-link] p')?.textContent?.trim() ?? '',
      ),
    );
  }

  async expectNames(names: string[]) {
    await expect.poll(() => this.names(), { timeout: 15_000 }).toEqual(names);
  }

  /** The link of a row, which is what a click on the row follows: the actions of a row are links too. */
  link(name: string): Locator {
    return this.row(name).locator('a[data-row-link]');
  }

  async open(name: string) {
    await this.link(name).click();
  }

  /**
   * What the actions of a row offer, in the order they are drawn: the name of each button and
   * link of its last cell, which the link to the Feature is not part of. A session that may not
   * write a Feature has no such cell, and its last cell holds nothing to press.
   */
  async rowActions(name: string): Promise<string[]> {
    return this.row(name)
      .getByRole('cell')
      .last()
      .locator('a[href], button')
      .evaluateAll((controls) =>
        controls.map(
          (control) =>
            control.getAttribute('aria-label') ??
            (control.textContent ?? '').trim(),
        ),
      );
  }

  /** The actions of a row are exactly these, in this order: read again until they are. */
  async expectRowActions(name: string, names: string[]) {
    await expect.poll(() => this.rowActions(name)).toEqual(names);
  }

  /** The scrolled region that holds the table, which a keyboard reaches so that it can scroll it. */
  tableRegion(): Locator {
    return this.page.locator('[data-slot="table-container"]');
  }

  /** The button in the header of a sortable column, by the name the column shows: it sorts the table when it is pressed. */
  sortButton(column: string): Locator {
    return this.page
      .getByRole('columnheader')
      .filter({ hasText: new RegExp(`^${column}$`) })
      .getByRole('button');
  }

  /** The stage badge of a row. */
  stageOf(name: string): Locator {
    return this.row(name).locator('[data-stage]').first();
  }

  /** The target of a row: its stage badge and its period, or "No target". */
  targetOf(name: string): Locator {
    return this.row(name).getByRole('cell').nth(2);
  }

  /** The tags of a row, with the "+n" that names the rest. */
  tagsOf(name: string): Locator {
    return this.row(name).getByRole('cell').nth(3);
  }

  /** The link that opens the dialog of a new Feature: at the end of the toolbar, and in the empty state. */
  createLink(): Locator {
    return this.page.getByRole('link', { name: 'Create Feature' });
  }

  /** The edit action of a row of the list: an icon, named by the Feature it edits. */
  rowEditLink(name: string): Locator {
    return this.row(name).getByRole('link', { name: `Edit ${name}` });
  }

  /** What the pager says it shows: "Showing 1-10 of 230 records". */
  records(): Locator {
    return this.page.getByText(/^Showing \d+-\d+ of \d+ records$/);
  }

  /** What the page says when the organization has no Feature. */
  empty(): Locator {
    return this.page.getByTestId('features-empty');
  }

  /** What the table says when a search or a filter hides every row. */
  filteredEmpty(): Locator {
    return this.page.getByTestId('features-filtered-empty');
  }

  /**
   * Picks options of a filter of the list, setting the filter if it is not set and opening
   * its chip if it is, and closes its editor: the filters of the list hold several values.
   */
  private async pickOptions(field: string, options: string[]) {
    const chip = this.chips().filter({ hasText: field });
    if ((await chip.count()) > 0) {
      await chip.getByRole('button').first().click();
    } else {
      await this.addFilter(field);
    }
    for (const option of options) {
      await this.pick(option);
    }
    await this.closeEditor();
  }

  /** Narrows the list to the Features at any of these stages, from the Filter menu. */
  async filterByStages(...stages: string[]) {
    await this.pickOptions('Stage', stages);
  }

  /** Narrows the list to the Features that carry any of these tags, from the Filter menu. */
  async filterByTags(...tags: string[]) {
    await this.pickOptions('Tags', tags);
  }

  /** Shows more rows of the table at a time than the ten it opens with. */
  async showRowsPerPage(size: 20 | 30 | 50) {
    await showRowsPerPage(this.page, size);
  }

  // --- The page of a Feature --------------------------------------------------------

  async gotoFeature(slug: string, name: string) {
    await this.page.goto(`/catalog/features/${slug}`);
    await this.expectPageLoaded(name);
  }

  async expectPageLoaded(name: string) {
    await expect(
      this.page.getByRole('heading', { level: 1, name }),
    ).toBeVisible();
  }

  title(): Locator {
    return this.page.getByRole('heading', { level: 1 });
  }

  /** The header: the name, the stage badge and the description. */
  header(): Locator {
    return this.page.locator('section').filter({ has: this.title() });
  }

  /**
   * What the header offers to do, in the order it is drawn: the name of each of its buttons and
   * links. A session that may not write a Feature is offered none, and the header is then all
   * the page names the Feature by.
   */
  async headerActions(): Promise<string[]> {
    return this.header()
      .locator('a[href], button')
      .evaluateAll((controls) =>
        controls.map((control) => (control.textContent ?? '').trim()),
      );
  }

  /**
   * The header offers exactly these, in this order. It is read again until it does: the controls
   * of a Feature are drawn once the scopes of the session are known, not with the page.
   */
  async expectHeaderActions(names: string[]) {
    await expect.poll(() => this.headerActions()).toEqual(names);
  }

  /** The link, in the header of the page of a Feature, that opens its dialog over the page. */
  editLink(): Locator {
    return this.header().getByRole('link', { name: 'Edit' });
  }

  /** The card of what names the Feature: its slug, description, tags and dates, by its title. */
  detailsCard(title = 'Details'): Locator {
    return this.card(title);
  }

  /** The card of where the Feature stands: its stage and since when, and its target, by its title. */
  lifecycleCard(title = 'Lifecycle'): Locator {
    return this.card(title);
  }

  private card(title: string): Locator {
    return this.page.locator('[data-slot="card"]').filter({
      has: this.page.locator('[data-slot="card-title"]', { hasText: title }),
    });
  }

  /** The line of a card that carries `label`: its label and its value. */
  field(card: Locator, label: string): Locator {
    return card.getByText(label, { exact: true }).locator('xpath=..');
  }

  // --- The timeline -----------------------------------------------------------------

  /** The list of entries, found by what it holds, so that it reads in any language. */
  timeline(): Locator {
    return this.page
      .getByRole('list')
      .filter({ has: this.page.locator('li[data-kind]') });
  }

  /** The entries read so far, newest first. */
  entries(): Locator {
    return this.timeline().getByRole('listitem');
  }

  /** The entries of one kind: `created`, `moved`, `target` or `other`. */
  entriesOfKind(kind: 'created' | 'moved' | 'target' | 'other'): Locator {
    return this.timeline().locator(`li[data-kind="${kind}"]`);
  }

  /** The entries of a change of target: `set`, `postponed`, `broughtForward`, `changed` or `removed`. */
  entriesOfChange(
    change: 'set' | 'postponed' | 'broughtForward' | 'changed' | 'removed',
  ): Locator {
    return this.timeline().locator(`li[data-change="${change}"]`);
  }

  /** The entry made at an instant, which two entries may share: the nth one, newest first. */
  entryAt(instant: string, nth = 0): Locator {
    return this.entries()
      .filter({ has: this.page.locator(`time[datetime="${instant}"]`) })
      .nth(nth);
  }

  /** The texts of the entries read, newest first: what each says, with its date. */
  async entryTexts(): Promise<string[]> {
    return this.entries().evaluateAll((items) =>
      items.map((item) => (item.textContent ?? '').replace(/\s+/g, ' ').trim()),
    );
  }

  async expectEntryCount(count: number) {
    await expect(this.entries()).toHaveCount(count);
  }

  loadMore(): Locator {
    return this.page.getByRole('button', { name: 'Load more' });
  }

  /** The refusal of the first page of the timeline, with the API's words and a way to ask again. */
  timelineError(): Locator {
    return this.page.getByTestId('feature-timeline-error');
  }

  /** What the timeline says when the history is empty. */
  timelineEmpty(): Locator {
    return this.page.getByTestId('feature-timeline-empty');
  }
}
