import { expect, type Locator, type Page } from '@playwright/test';
import { FilterToolbarDriver } from './filter-toolbar.driver';
import { InlineEditDriver } from './inline-edit.driver';
import { showRowsPerPage } from './rows-per-page.driver';

/** The words of the editors of the page of a Feature, in the language it is read in. */
export type FeatureEditorWords = {
  editName: string;
  editDescription: string;
  editTags: string;
  editTarget: string;
  save: string;
  targetStage: string;
  unit: string;
  year: string;
  /** The name of the button that takes a tag back. */
  removeTag: (tag: string) => string;
};

export const FEATURE_EDITOR_WORDS: Record<'en' | 'fr', FeatureEditorWords> = {
  en: {
    editDescription: 'Edit description',
    editName: 'Edit name',
    editTags: 'Edit tags',
    editTarget: 'Edit target',
    removeTag: (tag) => `Remove ${tag}`,
    save: 'Save',
    targetStage: 'Target stage',
    unit: 'Unit',
    year: 'Year',
  },
  fr: {
    editDescription: 'Modifier la description',
    editName: 'Modifier le nom',
    editTags: 'Modifier les tags',
    editTarget: 'Modifier la cible',
    removeTag: (tag) => `Retirer ${tag}`,
    save: 'Enregistrer',
    targetStage: 'Étape visée',
    unit: 'Unité',
    year: 'Année',
  },
};

/** A change of the target of a Feature, as its editor is filled. */
export type FeatureTargetChange = {
  /** The label of the choice: `Q2`, `H1` or `March`. */
  index?: string;
  stage: string;
  unit?: 'Half-year' | 'Month' | 'Quarter' | 'Year';
  year?: string;
};

/**
 * The Features of the product: the list at `/catalog/features`, with its search, its Filter
 * menu, its sort and its pager, and the page of one Feature at `/catalog/features/<slug>`,
 * with its details, its lifecycle and its timeline. The console holds every Feature and
 * filters them itself, so a filter or a search changes the rows with no request. A Feature is
 * changed on its page, in place: its name in the title, its description, its tags and its
 * target where each is shown.
 */
export class FeatureCatalogDriver extends FilterToolbarDriver {
  protected searchPlaceholder = 'Name or slug';

  private readonly words: FeatureEditorWords;

  constructor(page: Page, language: 'en' | 'fr' = 'en') {
    super(page);
    this.words = FEATURE_EDITOR_WORDS[language];
  }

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
   * links, the title apart, which a session that may write renames in place. A session that may
   * not write a Feature is offered none, and the header is then all the page names the Feature by.
   */
  async headerActions(): Promise<string[]> {
    return this.header()
      .locator('a[href], button')
      .evaluateAll((controls) =>
        controls
          .filter((control) => !control.closest('h1'))
          .map((control) => (control.textContent ?? '').trim()),
      );
  }

  /**
   * The header offers exactly these, in this order. It is read again until it does: the controls
   * of a Feature are drawn once the scopes of the session are known, not with the page.
   */
  async expectHeaderActions(names: string[]) {
    await expect.poll(() => this.headerActions()).toEqual(names);
  }

  // --- Editing the page in place ------------------------------------------------------

  /** The values of the page edited in place, by the description of their buttons. */
  inline(): InlineEditDriver {
    return new InlineEditDriver(this.page);
  }

  /** The button of the title, which renames the Feature: absent for a session that may not write. */
  nameEditor(): Locator {
    return this.inline().trigger(this.words.editName);
  }

  descriptionEditor(): Locator {
    return this.inline().trigger(this.words.editDescription);
  }

  tagsEditor(): Locator {
    return this.inline().trigger(this.words.editTags);
  }

  targetEditor(): Locator {
    return this.inline().trigger(this.words.editTarget);
  }

  /** Every editor of the page, which a session that may not write a Feature has none of. */
  editors(): Locator[] {
    return [
      this.nameEditor(),
      this.descriptionEditor(),
      this.tagsEditor(),
      this.targetEditor(),
    ];
  }

  /** Renames the Feature from its title, which saves on Enter. */
  async rename(name: string) {
    await this.nameEditor().click();
    const input = this.page.getByRole('textbox', {
      exact: true,
      name: this.words.editName,
    });
    await input.fill(name);
    await input.press('Enter');
    await expect(input).toBeHidden();
  }

  /** Replaces the description, which saves on ⌘/Ctrl + Enter. An empty one takes it away. */
  async editDescription(description: string) {
    await this.inline().editText(this.words.editDescription, description, {
      multiline: true,
    });
  }

  /** Adds and takes back tags in their editor, then saves them. */
  async editTags({
    add = [],
    remove = [],
  }: {
    add?: string[];
    remove?: string[];
  }) {
    await this.inline().editAndSave(
      this.words.editTags,
      async (editor) => {
        for (const tag of remove) {
          await editor
            .getByRole('button', { name: this.words.removeTag(tag) })
            .click();
        }
        const input = editor.getByRole('combobox');
        for (const tag of add) {
          await input.fill(tag);
          await input.press('Enter');
        }
      },
      this.words.save,
    );
  }

  /** The editor of the target, opened. */
  async openTargetEditor(): Promise<Locator> {
    return this.inline().open(this.words.editTarget);
  }

  /** A select of the editor of the target, by its label. */
  targetSelect(editor: Locator, label: string): Locator {
    return editor.getByRole('combobox', { exact: true, name: label });
  }

  /** Picks an option of a select of the editor of the target, whose list opens in a layer of its own. */
  async chooseInTarget(editor: Locator, label: string, option: string) {
    await this.targetSelect(editor, label).click();
    await this.page.getByRole('option', { exact: true, name: option }).click();
  }

  /**
   * Fills the editor of the target: the stage aimed at, then the unit, the year and the half,
   * quarter or month, each only when it is given. "No target" takes the target away.
   */
  async fillTarget(
    editor: Locator,
    { index, stage, unit, year }: FeatureTargetChange,
  ) {
    await this.chooseInTarget(editor, this.words.targetStage, stage);
    if (unit) {
      await this.chooseInTarget(editor, this.words.unit, unit);
    }
    if (year !== undefined) {
      await editor.getByLabel(this.words.year, { exact: true }).fill(year);
    }
    if (index) {
      await this.chooseInTarget(
        editor,
        unit && unit !== 'Year' ? unit : 'Quarter',
        index,
      );
    }
  }

  /** Aims the Feature at a stage and a period from the editor of its target, and saves it. */
  async aimAt(change: FeatureTargetChange) {
    const editor = await this.openTargetEditor();
    await this.fillTarget(editor, change);
    await editor
      .getByRole('button', { exact: true, name: this.words.save })
      .click();
    await expect(editor).toBeHidden();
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

  /** The entries of one kind: `created`, `moved`, `target`, `flagLink`, `entitlementLink`, `releaseLink` or `other`. */
  entriesOfKind(
    kind:
      | 'created'
      | 'moved'
      | 'target'
      | 'flagLink'
      | 'entitlementLink'
      | 'releaseLink'
      | 'other',
  ): Locator {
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

  /**
   * The links of an entry, to what it names while it exists: the flag, the entitlement or the
   * Release of a link, or the Release of a move.
   */
  entryLinks(entry: Locator): Locator {
    return entry.getByRole('link');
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
