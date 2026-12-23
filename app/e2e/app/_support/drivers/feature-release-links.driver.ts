import { expect, type Locator, type Page } from '@playwright/test';
import { expectNarrowedTo } from '../assertions/combobox';

/** The words of the card of a Feature's Releases, in the language it is read in. */
type ReleaseLinksWords = {
  cancel: string;
  cardTitle: string;
  dialogTitle: string;
  link: string;
  linkSubmit: string;
  releaseLabel: string;
  searchPlaceholder: string;
  showEnded: string;
  unlinkAria: (version: string) => string;
  unlinkConfirm: string;
  unlinkTitle: (version: string) => string;
};

export const RELEASE_LINKS_WORDS: Record<'en' | 'fr', ReleaseLinksWords> = {
  en: {
    cancel: 'Cancel',
    cardTitle: 'Releases',
    dialogTitle: 'Link a release',
    link: 'Link a release',
    linkSubmit: 'Link',
    releaseLabel: 'Release',
    searchPlaceholder: 'Search by version',
    showEnded: 'Show ended links',
    unlinkAria: (version) => `Unlink ${version}`,
    unlinkConfirm: 'Unlink',
    unlinkTitle: (version) => `Unlink ${version}?`,
  },
  fr: {
    cancel: 'Annuler',
    cardTitle: 'Releases',
    dialogTitle: 'Lier une release',
    link: 'Lier une release',
    linkSubmit: 'Lier',
    releaseLabel: 'Release',
    searchPlaceholder: 'Rechercher par version',
    showEnded: 'Afficher les liens terminés',
    unlinkAria: (version) => `Délier ${version}`,
    unlinkConfirm: 'Délier',
    unlinkTitle: (version) => `Délier ${version} ?`,
  },
};

/**
 * The card of the Releases on the page of a Feature (`/catalog/features/<slug>`): the Releases it
 * is linked to, each by its version, and since when; the dialog that links one; the confirmation
 * of an unlink; and the switch that adds the links that ended. The page is opened by
 * `FeatureCatalogDriver.gotoFeature`.
 */
export class FeatureReleaseLinksDriver {
  private readonly words: ReleaseLinksWords;

  constructor(
    private readonly page: Page,
    language: 'en' | 'fr' = 'en',
  ) {
    this.words = RELEASE_LINKS_WORDS[language];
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

  /** One row, found by the version of its Release. */
  row(version: string): Locator {
    return this.rows().filter({
      has: this.page.getByText(version, { exact: true }),
    });
  }

  /** The text of each cell of a row, in the order of the columns the row has. */
  async cells(version: string): Promise<string[]> {
    return this.row(version)
      .getByRole('cell')
      .evaluateAll((cells) =>
        cells.map((cell) =>
          (cell as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
        ),
      );
  }

  /** The versions listed, in the order of the rows. */
  async versions(): Promise<string[]> {
    return this.rows().evaluateAll((rows) =>
      rows.map((row) => row.querySelector('td p')?.textContent?.trim() ?? ''),
    );
  }

  async expectVersions(versions: string[]) {
    await expect.poll(() => this.versions()).toEqual(versions);
  }

  /** The link to a Release's page, which a Release that was deleted does not have. */
  releaseLink(version: string): Locator {
    return this.row(version).getByRole('link', { exact: true, name: version });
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
    return this.page.getByTestId('feature-releases-empty');
  }

  // --- Linking ----------------------------------------------------------------------

  /**
   * The link of the header to the dialog that links, an address of its own. It is drawn as a
   * button, and the empty state holds the same link.
   */
  linkButton(): Locator {
    return this.card()
      .getByRole('link', { exact: true, name: this.words.link })
      .first();
  }

  /** The address of the dialog that links, for the Feature `featureSlug`. */
  linkDialogPath(featureSlug: string): string {
    return `/catalog/features/${featureSlug}/link-release`;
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

  /** The trigger of the combobox of the Release, named by its label and what it shows. */
  releaseField(): Locator {
    return this.linkDialog().getByRole('button', {
      name: new RegExp(`^${this.words.releaseLabel} `),
    });
  }

  /** Searches the Releases of the dialog by `version` and picks it. */
  async chooseRelease(version: string) {
    await this.releaseField().click();
    await this.page
      .getByPlaceholder(this.words.searchPlaceholder)
      .fill(version);
    // Waits until the list has narrowed to the search before clicking.
    await expectNarrowedTo(this.page, version);
    await this.page.getByRole('option', { exact: true, name: version }).click();
  }

  submitLinkButton(): Locator {
    return this.linkDialog().getByRole('button', {
      exact: true,
      name: this.words.linkSubmit,
    });
  }

  // --- Unlinking ---------------------------------------------------------------------

  unlinkButton(version: string): Locator {
    return this.card().getByRole('button', {
      exact: true,
      name: this.words.unlinkAria(version),
    });
  }

  unlinkDialog(version: string): Locator {
    return this.page.getByRole('alertdialog', {
      name: this.words.unlinkTitle(version),
    });
  }

  async openUnlinkDialog(version: string): Promise<Locator> {
    await this.unlinkButton(version).click();
    const dialog = this.unlinkDialog(version);
    await expect(dialog).toBeVisible();

    return dialog;
  }

  confirmUnlinkButton(version: string): Locator {
    return this.unlinkDialog(version).getByRole('button', {
      exact: true,
      name: this.words.unlinkConfirm,
    });
  }

  cancelUnlinkButton(version: string): Locator {
    return this.unlinkDialog(version).getByRole('button', {
      exact: true,
      name: this.words.cancel,
    });
  }
}
