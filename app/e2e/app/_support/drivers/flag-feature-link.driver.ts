import { expect, type Locator, type Page } from '@playwright/test';
import { InlineEditDriver } from './inline-edit.driver';
import { LinkedFeaturesCardDriver } from './linked-features-card.driver';

/** The words of what the page of a flag does to its link, in the language it is read in. */
type FlagFeatureWords = {
  cancel: string;
  dialogTitle: string;
  editRole: (flag: string) => string;
  featureLabel: string;
  link: string;
  roleLabel: string;
  searchPlaceholder: string;
  submit: string;
  unlinkAria: (feature: string) => string;
  unlinkConfirm: string;
  unlinkTitle: (feature: string) => string;
};

export const FLAG_FEATURE_WORDS: Record<'en' | 'fr', FlagFeatureWords> = {
  en: {
    cancel: 'Cancel',
    dialogTitle: 'Link to a feature',
    editRole: (flag) => `Edit the role of ${flag}`,
    featureLabel: 'Feature',
    link: 'Link to a feature',
    roleLabel: 'Role',
    searchPlaceholder: 'Search by name',
    submit: 'Link',
    unlinkAria: (feature) => `Unlink from ${feature}`,
    unlinkConfirm: 'Unlink',
    unlinkTitle: (feature) => `Unlink from ${feature}?`,
  },
  fr: {
    cancel: 'Annuler',
    dialogTitle: 'Lier à une fonctionnalité',
    editRole: (flag) => `Modifier le rôle de ${flag}`,
    featureLabel: 'Fonctionnalité',
    link: 'Lier à une fonctionnalité',
    roleLabel: 'Rôle',
    searchPlaceholder: 'Rechercher par nom',
    submit: 'Lier',
    unlinkAria: (feature) => `Délier de la fonctionnalité ${feature}`,
    unlinkConfirm: 'Délier',
    unlinkTitle: (feature) => `Délier de « ${feature} » ?`,
  },
};

/**
 * The card of the Feature a flag serves, with what the page of the flag does to the link: the link
 * to the dialog that links one, at an address of its own; the role changed in place; and the
 * unlink with its confirmation. The page is opened by `FeatureFlagDetailDriver.goto`.
 */
export class FlagFeatureLinkDriver extends LinkedFeaturesCardDriver {
  private readonly flagWords: FlagFeatureWords;

  constructor(page: Page, language: 'en' | 'fr' = 'en') {
    super(page, 'flag', language);
    this.flagWords = FLAG_FEATURE_WORDS[language];
  }

  // --- Linking ----------------------------------------------------------------------

  /** The link to the dialog that links, drawn as a button, which a flag with no Feature has. */
  linkButton(): Locator {
    return this.card().getByRole('link', {
      name: this.flagWords.link,
      exact: true,
    });
  }

  /** The address of the dialog that links, for the flag `flagSlug`. */
  linkDialogPath(flagSlug: string): string {
    return `/feature-flags/${flagSlug}/link-feature`;
  }

  linkDialog(): Locator {
    return this.page.getByRole('dialog', { name: this.flagWords.dialogTitle });
  }

  async openLinkDialog(): Promise<Locator> {
    await this.linkButton().click();
    const dialog = this.linkDialog();
    await expect(dialog).toBeVisible();

    return dialog;
  }

  /** The trigger of the combobox of the Feature, named by its label and what it shows. */
  featureField(): Locator {
    return this.linkDialog().getByRole('button', {
      name: new RegExp(`^${this.flagWords.featureLabel} `),
    });
  }

  searchField(): Locator {
    return this.page.getByPlaceholder(this.flagWords.searchPlaceholder);
  }

  /** Searches the Features of the dialog and picks the option `option` names. */
  async chooseFeature(search: string, option: string | RegExp) {
    await this.featureField().click();
    await this.searchField().fill(search);
    await this.page.getByRole('option', { name: option }).click();
  }

  /** The select of the role in the dialog. */
  roleSelect(): Locator {
    return this.linkDialog().getByRole('combobox', {
      name: this.flagWords.roleLabel,
    });
  }

  async chooseRoleInDialog(role: string) {
    await this.roleSelect().click();
    await this.page.getByRole('option', { name: role, exact: true }).click();
  }

  submitLinkButton(): Locator {
    return this.linkDialog().getByRole('button', {
      name: this.flagWords.submit,
      exact: true,
    });
  }

  // --- The role, in place ------------------------------------------------------------

  inline(): InlineEditDriver {
    return new InlineEditDriver(this.page, this.card());
  }

  /** The button that opens the editor of the role the Feature gives the flag. */
  roleTrigger(flag: string): Locator {
    return this.inline().trigger(this.flagWords.editRole(flag));
  }

  async changeRole(flag: string, role: string) {
    await this.inline().choose(this.flagWords.editRole(flag), role);
  }

  // --- Unlinking ---------------------------------------------------------------------

  unlinkButton(feature: string): Locator {
    return this.card().getByRole('button', {
      name: this.flagWords.unlinkAria(feature),
      exact: true,
    });
  }

  unlinkDialog(feature: string): Locator {
    return this.page.getByRole('alertdialog', {
      name: this.flagWords.unlinkTitle(feature),
    });
  }

  async openUnlinkDialog(feature: string): Promise<Locator> {
    await this.unlinkButton(feature).click();
    const dialog = this.unlinkDialog(feature);
    await expect(dialog).toBeVisible();

    return dialog;
  }

  confirmUnlinkButton(feature: string): Locator {
    return this.unlinkDialog(feature).getByRole('button', {
      name: this.flagWords.unlinkConfirm,
      exact: true,
    });
  }

  cancelUnlinkButton(feature: string): Locator {
    return this.unlinkDialog(feature).getByRole('button', {
      name: this.flagWords.cancel,
      exact: true,
    });
  }
}
