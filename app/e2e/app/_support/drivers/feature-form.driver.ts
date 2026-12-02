import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The dialog that creates a Feature and the one that changes it: `/catalog/features/new`, the
 * list with the dialog over it, and `/catalog/features/<slug>?mode=configure`, the page of a
 * Feature with its dialog over it. Its fields, its tags, its target and its refusals are the
 * same in both, and what tells them apart is the title and the button that sends it. The links
 * that open it are the list's and the page's: `FeatureCatalogDriver`.
 */
export class FeatureFormDriver {
  constructor(private readonly page: Page) {}

  /** The dialog of a Feature, new or changed. */
  dialog(): Locator {
    return this.page.getByRole('dialog');
  }

  async expectDialogOpen(title: 'New Feature' | 'Edit Feature') {
    await expect(this.dialog()).toBeVisible();
    await expect(
      this.dialog().getByRole('heading', { name: title }),
    ).toBeVisible();
  }

  async expectDialogClosed() {
    await expect(this.dialog()).toHaveCount(0);
  }

  /** Opens the dialog of a new Feature from the list, by the link a person follows: the one that `FeatureCatalogDriver.createLink` finds. */
  async openCreateDialog() {
    await this.page.getByRole('link', { name: 'Create Feature' }).click();
    await this.expectDialogOpen('New Feature');
  }

  /** Goes to the address of the dialog of a new Feature: the list, with the dialog over it. */
  async gotoNew() {
    await this.page.goto('/catalog/features/new');
    await this.expectDialogOpen('New Feature');
  }

  /**
   * Goes to the address of the dialog that changes a Feature: its page, with the dialog over
   * it. The page behind a dialog is out of reach of a role, so it is the title of the tab that
   * says it is the Feature's.
   */
  async gotoEdit(slug: string, name: string) {
    await this.page.goto(`/catalog/features/${slug}?mode=configure`);
    await this.expectDialogOpen('Edit Feature');
    await expect(this.page).toHaveTitle(
      `${name} · Features · Catalog · Kaiten`,
    );
  }

  nameField(): Locator {
    return this.dialog().getByLabel(/^Name/);
  }

  slugField(): Locator {
    return this.dialog().getByLabel(/^Slug/);
  }

  descriptionField(): Locator {
    return this.dialog().getByLabel(/^Description/);
  }

  /** The stage a new Feature is created at: a new Feature's only. */
  stageSelect(): Locator {
    return this.dialog().getByRole('combobox', { exact: true, name: 'Stage' });
  }

  /** The tags input, whose chips and suggestions are the dialog's. */
  tagsInput(): Locator {
    return this.dialog().getByRole('combobox', { exact: true, name: 'Tags' });
  }

  /** The tags of the chips of the dialog, in the order they are drawn. */
  chipTags(): Promise<string[]> {
    return this.dialog()
      .locator('[data-slot="combobox-chip"]')
      .evaluateAll((chips) =>
        chips.map((chip) => (chip.textContent ?? '').trim()),
      );
  }

  removeTagButton(tag: string): Locator {
    return this.dialog().getByRole('button', { name: `Remove ${tag}` });
  }

  /** The reason a tag was not added, under the tags input. */
  tagRefusal(): Locator {
    return this.dialog().getByTestId('feature-tag-refusal');
  }

  targetStageSelect(): Locator {
    return this.dialog().getByRole('combobox', { name: 'Target stage' });
  }

  unitSelect(): Locator {
    return this.dialog().getByRole('combobox', { name: 'Unit' });
  }

  yearField(): Locator {
    return this.dialog().getByLabel('Year', { exact: true });
  }

  /** The select of the half, the quarter or the month, which carries the name of the unit. */
  indexSelect(unit: 'Half-year' | 'Month' | 'Quarter'): Locator {
    return this.dialog().getByRole('combobox', { exact: true, name: unit });
  }

  /** The button that sends the dialog. */
  submitButton(label: 'Create Feature' | 'Update Feature'): Locator {
    return this.dialog().getByRole('button', { name: label });
  }

  /** The refusal of a slug that another Feature has, under the slug. */
  slugTaken(): Locator {
    return this.dialog().getByText('Another feature already has this slug.');
  }

  /** The refusal that no field is to blame for, above the buttons. */
  refusal(): Locator {
    return this.dialog().getByTestId('feature-refusal');
  }

  /** Picks an option of a select of the dialog, whose list opens in a layer of its own. */
  async choose(select: Locator, option: string) {
    await select.click();
    await this.page.getByRole('option', { exact: true, name: option }).click();
  }

  /** Adds tags to the dialog, one by one, as they are typed and entered. */
  async addTags(...tags: string[]) {
    for (const tag of tags) {
      await this.tagsInput().fill(tag);
      await this.tagsInput().press('Enter');
    }
  }

  /**
   * Aims the Feature at a stage and a period, by the fields of the dialog. The unit, the
   * year and the half, quarter or month are set only when they are given.
   */
  async aimAt({
    index,
    stage,
    unit,
    year,
  }: {
    /** The label of the choice: `Q2`, `H1` or `March`. */
    index?: string;
    stage: string;
    unit?: 'Half-year' | 'Month' | 'Quarter' | 'Year';
    year?: string;
  }) {
    await this.choose(this.targetStageSelect(), stage);
    if (unit) {
      await this.choose(this.unitSelect(), unit);
    }
    if (year !== undefined) {
      await this.yearField().fill(year);
    }
    if (index) {
      await this.choose(
        this.indexSelect(unit && unit !== 'Year' ? unit : 'Quarter'),
        index,
      );
    }
  }
}
