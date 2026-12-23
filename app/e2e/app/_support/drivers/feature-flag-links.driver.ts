import { expect, type Locator, type Page } from '@playwright/test';
import { InlineEditDriver } from './inline-edit.driver';

/** The words of the card of a Feature's flags, in the language it is read in. */
type FlagLinksWords = {
  cancel: string;
  cardTitle: string;
  dialogTitle: string;
  editRole: (name: string) => string;
  flagLabel: string;
  link: string;
  linkSubmit: string;
  roleLabel: string;
  searchPlaceholder: string;
  showEnded: string;
  unlinkAria: (name: string) => string;
  unlinkConfirm: string;
  unlinkTitle: (name: string) => string;
};

export const FLAG_LINKS_WORDS: Record<'en' | 'fr', FlagLinksWords> = {
  en: {
    cancel: 'Cancel',
    cardTitle: 'Feature flags',
    dialogTitle: 'Link a flag',
    editRole: (name) => `Edit the role of ${name}`,
    flagLabel: 'Flag',
    link: 'Link a flag',
    linkSubmit: 'Link',
    roleLabel: 'Role',
    searchPlaceholder: 'Search by name or slug',
    showEnded: 'Show ended links',
    unlinkAria: (name) => `Unlink ${name}`,
    unlinkConfirm: 'Unlink',
    unlinkTitle: (name) => `Unlink ${name}?`,
  },
  fr: {
    cancel: 'Annuler',
    cardTitle: 'Flags',
    dialogTitle: 'Lier un flag',
    editRole: (name) => `Modifier le rôle de ${name}`,
    flagLabel: 'Flag',
    link: 'Lier un flag',
    linkSubmit: 'Lier',
    roleLabel: 'Rôle',
    searchPlaceholder: 'Rechercher par nom ou slug',
    showEnded: 'Afficher les liens terminés',
    unlinkAria: (name) => `Délier ${name}`,
    unlinkConfirm: 'Délier',
    unlinkTitle: (name) => `Délier ${name} ?`,
  },
};

/**
 * The card of the feature flags on the page of a Feature (`/catalog/features/<slug>`): the flags
 * it is linked to with their type, their role, their beta stage and since when; the dialog that
 * links one; the role changed in place; the confirmation of an unlink; and the switch that adds the
 * links that ended. The page is opened by `FeatureCatalogDriver.gotoFeature`.
 */
export class FeatureFlagLinksDriver {
  private readonly words: FlagLinksWords;

  constructor(
    private readonly page: Page,
    language: 'en' | 'fr' = 'en',
  ) {
    this.words = FLAG_LINKS_WORDS[language];
  }

  /** The card, found by its title. */
  card(): Locator {
    return this.page
      .locator('[data-slot="card"]')
      .filter({
        has: this.page.getByText(this.words.cardTitle, { exact: true }),
      })
      .first();
  }

  /** The rows of the table, header apart. */
  rows(): Locator {
    return this.card()
      .getByRole('row')
      .filter({ has: this.page.getByRole('cell') });
  }

  /** One row, found by the name of its flag. */
  row(name: string): Locator {
    return this.rows().filter({
      has: this.page.getByText(name, { exact: true }),
    });
  }

  /** The text of each cell of a row, in the order of the columns the row has. */
  async cells(name: string): Promise<string[]> {
    return this.row(name)
      .getByRole('cell')
      .evaluateAll((cells) =>
        cells.map((cell) =>
          (cell as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
        ),
      );
  }

  /** The names of the flags listed, in the order of the rows. */
  async names(): Promise<string[]> {
    return this.rows().evaluateAll((rows) =>
      rows.map((row) => row.querySelector('td p')?.textContent?.trim() ?? ''),
    );
  }

  async expectNames(names: string[]) {
    await expect.poll(() => this.names()).toEqual(names);
  }

  /** The link to a flag's page, which a flag that is gone does not have. */
  flagLink(name: string): Locator {
    return this.row(name).getByRole('link', { name, exact: true });
  }

  // --- The ended links ----------------------------------------------------------------

  showEndedSwitch(): Locator {
    return this.card().getByRole('switch', { name: this.words.showEnded });
  }

  async showEnded(on = true) {
    const toggle = this.showEndedSwitch();
    if ((await toggle.isChecked()) !== on) {
      await toggle.click();
    }
    await expect(toggle).toBeChecked({ checked: on });
  }

  // --- States ------------------------------------------------------------------------

  empty(): Locator {
    return this.page.getByTestId('feature-flags-empty');
  }

  problem(): Locator {
    return this.page.getByTestId('feature-flags-error');
  }

  // --- Linking ----------------------------------------------------------------------

  /**
   * The link of the header to the dialog that links, an address of its own. It is drawn as a
   * button, and the empty state holds the same link.
   */
  linkButton(): Locator {
    return this.card()
      .getByRole('link', { name: this.words.link, exact: true })
      .first();
  }

  /** The address of the dialog that links, for the Feature `featureSlug`. */
  linkDialogPath(featureSlug: string): string {
    return `/catalog/features/${featureSlug}/link-flag`;
  }

  linkDialog(): Locator {
    return this.page.getByRole('dialog', { name: this.words.dialogTitle });
  }

  async openLinkDialog(): Promise<Locator> {
    await this.linkButton().click();
    const dialog = this.linkDialog();
    await expect(dialog).toBeVisible();

    return dialog;
  }

  /** The trigger of the combobox of the flag, named by its label and what it shows. */
  flagField(): Locator {
    return this.linkDialog().getByRole('button', {
      name: new RegExp(`^${this.words.flagLabel} `),
    });
  }

  /** Searches the flags of the dialog and picks the option `option` names. */
  async chooseFlag(search: string, option: string | RegExp) {
    await this.flagField().click();
    await this.page.getByPlaceholder(this.words.searchPlaceholder).fill(search);
    // The option moves up as the search leaves others out: a click before that would miss it.
    await expect(
      this.page.getByRole('option').filter({ hasNotText: search }),
    ).toHaveCount(0);
    await this.page.getByRole('option', { name: option }).click();
  }

  /** The select of the role in the dialog. */
  roleSelect(): Locator {
    return this.linkDialog().getByRole('combobox', {
      name: this.words.roleLabel,
    });
  }

  async chooseRoleInDialog(role: string) {
    await this.roleSelect().click();
    await this.page.getByRole('option', { name: role, exact: true }).click();
  }

  submitLinkButton(): Locator {
    return this.linkDialog().getByRole('button', {
      name: this.words.linkSubmit,
      exact: true,
    });
  }

  // --- The role, in place ------------------------------------------------------------

  inline(): InlineEditDriver {
    return new InlineEditDriver(this.page, this.card());
  }

  /** The button that opens the editor of the role of a flag. */
  roleTrigger(name: string): Locator {
    return this.inline().trigger(this.words.editRole(name));
  }

  async changeRole(name: string, role: string) {
    await this.inline().choose(this.words.editRole(name), role);
  }

  // --- Unlinking ---------------------------------------------------------------------

  unlinkButton(name: string): Locator {
    return this.card().getByRole('button', {
      name: this.words.unlinkAria(name),
      exact: true,
    });
  }

  unlinkDialog(name: string): Locator {
    return this.page.getByRole('alertdialog', {
      name: this.words.unlinkTitle(name),
    });
  }

  async openUnlinkDialog(name: string): Promise<Locator> {
    await this.unlinkButton(name).click();
    const dialog = this.unlinkDialog(name);
    await expect(dialog).toBeVisible();

    return dialog;
  }

  confirmUnlinkButton(name: string): Locator {
    return this.unlinkDialog(name).getByRole('button', {
      name: this.words.unlinkConfirm,
      exact: true,
    });
  }

  cancelUnlinkButton(name: string): Locator {
    return this.unlinkDialog(name).getByRole('button', {
      name: this.words.cancel,
      exact: true,
    });
  }
}
