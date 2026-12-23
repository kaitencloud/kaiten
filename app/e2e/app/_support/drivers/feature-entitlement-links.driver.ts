import { expect, type Locator, type Page } from '@playwright/test';

/** The words of the card of a Feature's entitlements, in the language it is read in. */
type EntitlementLinksWords = {
  cancel: string;
  cardTitle: string;
  dialogTitle: string;
  entitlementLabel: string;
  link: string;
  linkSubmit: string;
  searchPlaceholder: string;
  showEnded: string;
  unlinkAria: (name: string) => string;
  unlinkConfirm: string;
  unlinkTitle: (name: string) => string;
};

export const ENTITLEMENT_LINKS_WORDS: Record<
  'en' | 'fr',
  EntitlementLinksWords
> = {
  en: {
    cancel: 'Cancel',
    cardTitle: 'Entitlements',
    dialogTitle: 'Link an entitlement',
    entitlementLabel: 'Entitlement',
    link: 'Link an entitlement',
    linkSubmit: 'Link',
    searchPlaceholder: 'Search by name or slug',
    showEnded: 'Show ended links',
    unlinkAria: (name) => `Unlink ${name}`,
    unlinkConfirm: 'Unlink',
    unlinkTitle: (name) => `Unlink ${name}?`,
  },
  fr: {
    cancel: 'Annuler',
    cardTitle: 'Droits',
    dialogTitle: 'Lier un droit',
    entitlementLabel: 'Droit',
    link: 'Lier un droit',
    linkSubmit: 'Lier',
    searchPlaceholder: 'Rechercher par nom ou slug',
    showEnded: 'Afficher les liens terminés',
    unlinkAria: (name) => `Délier ${name}`,
    unlinkConfirm: 'Délier',
    unlinkTitle: (name) => `Délier ${name} ?`,
  },
};

/**
 * The card of the entitlements on the page of a Feature (`/catalog/features/<slug>`): the
 * entitlements it is linked to with their type and since when; the dialog that links one; the
 * confirmation of an unlink; and the switch that adds the links that ended. The page is opened by
 * `FeatureCatalogDriver.gotoFeature`.
 */
export class FeatureEntitlementLinksDriver {
  private readonly words: EntitlementLinksWords;

  constructor(
    private readonly page: Page,
    language: 'en' | 'fr' = 'en',
  ) {
    this.words = ENTITLEMENT_LINKS_WORDS[language];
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

  /** One row, found by the name of its entitlement. */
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

  /** The names of the entitlements listed, in the order of the rows. */
  async names(): Promise<string[]> {
    return this.rows().evaluateAll((rows) =>
      rows.map((row) => row.querySelector('td p')?.textContent?.trim() ?? ''),
    );
  }

  async expectNames(names: string[]) {
    await expect.poll(() => this.names()).toEqual(names);
  }

  /** The link to an entitlement's page, which an entitlement that is gone does not have. */
  entitlementLink(name: string): Locator {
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
    return this.page.getByTestId('feature-entitlements-empty');
  }

  problem(): Locator {
    return this.page.getByTestId('feature-entitlements-error');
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
    return `/catalog/features/${featureSlug}/link-entitlement`;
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

  /** The trigger of the combobox of the entitlement, named by its label and what it shows. */
  entitlementField(): Locator {
    return this.linkDialog().getByRole('button', {
      name: new RegExp(`^${this.words.entitlementLabel} `),
    });
  }

  /** Searches the entitlements of the dialog and picks the option `option` names. */
  async chooseEntitlement(search: string, option: string | RegExp) {
    await this.entitlementField().click();
    await this.page.getByPlaceholder(this.words.searchPlaceholder).fill(search);
    // The option moves up as the search leaves others out: a click before that would miss it.
    await expect(
      this.page.getByRole('option').filter({ hasNotText: search }),
    ).toHaveCount(0);
    await this.page.getByRole('option', { name: option }).click();
  }

  submitLinkButton(): Locator {
    return this.linkDialog().getByRole('button', {
      name: this.words.linkSubmit,
      exact: true,
    });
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
