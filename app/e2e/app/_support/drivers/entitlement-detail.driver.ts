import { expect, type Locator, type Page } from '@playwright/test';
import { InlineEditDriver } from './inline-edit.driver';

/** The labels of the values of the General card, edited in place. */
export type EntitlementFieldEditor =
  | 'Edit name'
  | 'Edit description'
  | 'Change visibility'
  | 'Edit display order'
  | 'Edit warning threshold'
  | 'Edit groups'
  | 'Edit base unit'
  | 'Edit sale unit'
  | 'Edit usage reset';

/** The cadences a lifetime counter may adopt, as the editor of the usage reset lists them. */
export type ResetPeriodLabel =
  | 'Every hour'
  | 'Every day'
  | 'Every week'
  | 'Every month'
  | 'Every year';

/** The alignments of the windows, as the editor of the usage reset lists them. */
export type ResetAnchorLabel =
  | 'Calendar'
  | 'License start date'
  | 'Billing date';

/**
 * The page of an entitlement. Its values are edited in place in the General
 * card, each saved on its own; the sources of a combined entitlement are a
 * list, edited in a dialog opened from the Sources card. The type, the usage
 * source, the aggregation, what the limit applies to and the slug are fixed at
 * creation, and shown as plain text.
 */
export class EntitlementDetailDriver {
  private readonly inlineEdit: InlineEditDriver;

  constructor(private readonly page: Page) {
    // The card only: the title of the page is edited in place too, and is
    // described "Edit name" as the name of the card is.
    this.inlineEdit = new InlineEditDriver(page, this.generalCard());
  }

  async goto(entitlementSlug: string) {
    await this.page.goto(`/catalog/entitlements/${entitlementSlug}`);
  }

  async expectLoaded(name: string) {
    await expect(
      this.page.getByRole('heading', { name, level: 1 }),
    ).toBeVisible();
  }

  /**
   * The title of the page: a button named by the name it shows, inside the
   * heading. The name of the General card is a button named so too, hence the
   * heading scope.
   */
  titleButton(name: string): Locator {
    return this.page
      .getByRole('heading', { level: 1 })
      .getByRole('button', { name, exact: true });
  }

  /** Renames the entitlement from the title of the page, with Enter, and waits for the new title. */
  async renameFromTitle(currentName: string, newName: string) {
    await this.titleButton(currentName).click();
    // Once open, the field of the title is named by what it does.
    await this.page.getByRole('textbox', { name: 'Edit name' }).fill(newName);
    await this.page.keyboard.press('Enter');
    await expect(this.titleButton(newName)).toBeVisible();
  }

  /** The General card, whose values are edited in place. */
  generalCard(): Locator {
    return this.page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: /^General Information$/ })
      .locator('xpath=ancestor::*[@data-slot="card"][1]')
      .first();
  }

  /** The button that edits a value of the General card; a session that may not update entitlements has none. */
  fieldEditor(label: EntitlementFieldEditor): Locator {
    return this.inlineEdit.trigger(label);
  }

  /** The popover of the editor of a value, open. */
  fieldEditorPopover(label: EntitlementFieldEditor): Locator {
    return this.inlineEdit.editor(label);
  }

  /** Replaces a value of one line (the name, the display order, the threshold) and saves it with Enter. */
  async editField(label: EntitlementFieldEditor, value: string) {
    await this.inlineEdit.editText(label, value);
  }

  /** Types a value in the editor of a value of the card, and leaves it open, unsaved. */
  async typeFieldDraft(label: EntitlementFieldEditor, value: string) {
    await this.inlineEdit.typeDraft(label, value);
  }

  /** Replaces the description, a long text, and saves it with ⌘/Ctrl + Enter. */
  async editDescription(description: string) {
    await this.inlineEdit.editText('Edit description', description, {
      multiline: true,
    });
  }

  /** Shows the entitlement in the customer-facing components, or hides it: the pick saves it. */
  async setVisibility(visibility: 'Visible' | 'Hidden') {
    await this.inlineEdit.choose('Change visibility', visibility);
  }

  /** Sets the base unit of a number, its singular and its plural, and saves it. */
  async editBaseUnit({
    singular,
    plural,
  }: {
    singular: string;
    plural: string;
  }) {
    await this.inlineEdit.editAndSave('Edit base unit', async (editor) => {
      await editor
        .getByLabel('Unit (singular)', { exact: true })
        .fill(singular);
      await editor.getByLabel('Unit (plural)', { exact: true }).fill(plural);
    });
  }

  /** Sets the unit the entitlement is sold in, all three values or none (empty strings), and saves it. */
  async editSaleUnit({
    singular,
    plural,
    factor,
  }: {
    singular: string;
    plural: string;
    factor: string;
  }) {
    await this.inlineEdit.editAndSave('Edit sale unit', async (editor) => {
      await editor
        .getByLabel('Sale unit (singular)', { exact: true })
        .fill(singular);
      await editor
        .getByLabel('Sale unit (plural)', { exact: true })
        .fill(plural);
      await editor
        .getByLabel('Base units per sale unit', { exact: true })
        .fill(factor);
    });
  }

  /** A choice of the editor of the usage reset: the cadence ("Usage resets") or the alignment ("Window aligned on"). */
  resetChoice(
    group: 'Usage resets' | 'Window aligned on',
    option: string,
  ): Locator {
    return this.fieldEditorPopover('Edit usage reset')
      .getByRole('group', { name: group, exact: true })
      .getByRole('button', { name: option, exact: true });
  }

  /** Gives a lifetime counter a cadence and the alignment of its windows, once and for good, and saves them. */
  async adoptResetPeriod(period: ResetPeriodLabel, anchor: ResetAnchorLabel) {
    await this.inlineEdit.editAndSave('Edit usage reset', async () => {
      await this.resetChoice('Usage resets', period).click();
      await this.resetChoice('Window aligned on', anchor).click();
    });
  }

  // --- The sources of a combined entitlement ---------------------------------------

  /** The Sources card of a combined entitlement, by its column of weights. */
  sourcesCard(): Locator {
    return this.page.locator('[data-slot="card"]').filter({
      has: this.page.getByRole('columnheader', { name: 'Weight' }),
    });
  }

  /** The button of the Sources card that opens the dialog of the sources; a session that may not update has none. */
  editSourcesButton(): Locator {
    return this.page.getByRole('button', { name: 'Edit sources', exact: true });
  }

  sourcesDialog(): Locator {
    return this.page.getByRole('dialog', { name: 'Edit sources' });
  }

  /** Opens the dialog of the sources, whose lines `EntitlementFormDriver` drives as on the creation form. */
  async openSourcesDialog() {
    await this.editSourcesButton().click();
    await expect(this.sourcesDialog()).toBeVisible();
  }

  saveSourcesButton(): Locator {
    return this.sourcesDialog().getByRole('button', {
      name: 'Save',
      exact: true,
    });
  }
}
