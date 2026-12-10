import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The page of one version of an add-on: its title, its tabs, and the card that says what
 * it is, edits its values in place and holds what can be done to it. The tabs have drivers of their own
 * (`AddonGrantsDriver`, `AddonPricesDriver`, `AddonCompatibilityDriver`).
 */
export class AddonDetailDriver {
  constructor(private readonly page: Page) {}

  /** Opens a version by its URL, and waits for the title it is shown under. */
  async goto(slug: string, title: string) {
    await this.page.goto(`/catalog/addons/${slug}`);
    await expect(
      this.page.getByRole('heading', { name: title, level: 1 }),
    ).toBeVisible();
  }

  /** Back to the catalogue through the breadcrumb: a client-side navigation. */
  async backToList() {
    await this.page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Add-ons', exact: true })
      .click();
  }

  /** The page shows the version under its title, whichever tab is open. */
  async expectLoaded(title: string) {
    await expect(
      this.page.getByRole('heading', { name: title, level: 1 }),
    ).toBeVisible();
  }

  tab(name: string): Locator {
    return this.page.getByRole('tab', { exact: true, name });
  }

  tabs(): Locator {
    return this.page.getByRole('tab');
  }

  detailsCard(): Locator {
    return this.page
      .locator('[data-slot="card"]')
      .filter({ hasText: 'Add-on details' });
  }

  /** What the card says of the version, by the label of its row. */
  field(label: string): Locator {
    return this.detailsCard()
      .locator('div')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .last();
  }

  action(label: string): Locator {
    return this.detailsCard().getByRole('button', { exact: true, name: label });
  }

  /**
   * The value of the card that opens its editor in place, by what it does ("Edit
   * name"): the description and the tooltip of the trigger.
   */
  editor(label: string): Locator {
    return this.detailsCard().getByTitle(label, { exact: true });
  }

  /** Every value of the card that can be edited in place. */
  editors(): Locator {
    return this.detailsCard().locator('[data-slot="popover-trigger"]');
  }

  /** The popover an editor opens. */
  editorPopup(): Locator {
    return this.page.locator('[data-slot="popover-content"]');
  }

  /**
   * Edits one value in place: opens its editor, types the value in the field the
   * editor names and saves it with the button, as Enter does.
   */
  async editInPlace(label: string, field: string, value: string) {
    await this.editor(label).click();
    await this.editorPopup().getByLabel(field, { exact: true }).fill(value);
    await this.editorPopup()
      .getByRole('button', { exact: true, name: 'Save' })
      .click();
    await expect(this.editorPopup()).toHaveCount(0);
  }

  async expectState(state: string) {
    await expect(
      this.detailsCard().getByText(state, { exact: true }),
    ).toBeVisible();
  }

  /** The confirmation every publish, archive, unarchive and deletion asks for. */
  confirmation(): Locator {
    return this.page.getByRole('alertdialog');
  }

  async confirm(label: string) {
    await this.confirmation()
      .getByRole('button', { exact: true, name: label })
      .click();
    await expect(this.confirmation()).toHaveCount(0);
  }
}
