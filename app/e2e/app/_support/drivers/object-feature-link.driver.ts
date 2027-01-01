import { expect, type Locator, type Page } from '@playwright/test';
import { expectNarrowedTo } from '../assertions/combobox';
import {
  LinkedFeaturesCardDriver,
  type LinkedObjectKind,
} from './linked-features-card.driver';

/** The words of what the page of a flag, of an entitlement or of a release does to a link, in the language it is read in. */
type ObjectFeatureLinkWords = {
  cancel: string;
  dialogTitle: string;
  featureLabel: string;
  link: string;
  searchPlaceholder: string;
  submit: string;
  unlinkAria: (feature: string) => string;
  unlinkConfirm: string;
  unlinkTitle: (feature: string) => string;
};

export const OBJECT_FEATURE_LINK_WORDS: Record<
  'en' | 'fr',
  ObjectFeatureLinkWords
> = {
  en: {
    cancel: 'Cancel',
    dialogTitle: 'Link to a feature',
    featureLabel: 'Feature',
    link: 'Link to a feature',
    searchPlaceholder: 'Search by name',
    submit: 'Link',
    unlinkAria: (feature) => `Unlink from ${feature}`,
    unlinkConfirm: 'Unlink',
    unlinkTitle: (feature) => `Unlink from ${feature}?`,
  },
  fr: {
    cancel: 'Annuler',
    dialogTitle: 'Lier à une fonctionnalité',
    featureLabel: 'Fonctionnalité',
    link: 'Lier à une fonctionnalité',
    searchPlaceholder: 'Rechercher par nom',
    submit: 'Lier',
    unlinkAria: (feature) => `Délier de la fonctionnalité ${feature}`,
    unlinkConfirm: 'Délier',
    unlinkTitle: (feature) => `Délier de « ${feature} » ?`,
  },
};

const LINK_DIALOG_PATHS = {
  entitlement: (slug: string) => `/catalog/entitlements/${slug}/link-feature`,
  flag: (slug: string) => `/feature-flags/${slug}/link-feature`,
  release: (slug: string) => `/releases/${slug}/link-feature`,
};

/**
 * The card of linked Features of a flag, of an entitlement or of a release, with what its page does to a link:
 * the link to the dialog that links a Feature, at an address of its own, and the unlink with its
 * confirmation. The page is opened by the driver of the page of the object.
 */
export class ObjectFeatureLinkDriver extends LinkedFeaturesCardDriver {
  private readonly linkWords: ObjectFeatureLinkWords;

  constructor(
    page: Page,
    private readonly kind: LinkedObjectKind,
    language: 'en' | 'fr' = 'en',
  ) {
    super(page, kind, language);
    this.linkWords = OBJECT_FEATURE_LINK_WORDS[language];
  }

  // --- Linking ----------------------------------------------------------------------

  /** The link to the dialog that links, drawn as a button, in the header of the card. */
  linkButton(): Locator {
    return this.card().getByRole('link', {
      name: this.linkWords.link,
      exact: true,
    });
  }

  /** The address of the dialog that links, for the object `slug`. */
  linkDialogPath(slug: string): string {
    return LINK_DIALOG_PATHS[this.kind](slug);
  }

  linkDialog(): Locator {
    return this.page.getByRole('dialog', { name: this.linkWords.dialogTitle });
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
      name: new RegExp(`^${this.linkWords.featureLabel} `),
    });
  }

  searchField(): Locator {
    return this.page.getByPlaceholder(this.linkWords.searchPlaceholder);
  }

  /** Searches the Features of the dialog and picks the option `option` names. */
  async chooseFeature(search: string, option: string | RegExp) {
    await this.featureField().click();
    await this.searchField().fill(search);
    // Waits until the list has narrowed to the search before clicking.
    await expectNarrowedTo(this.page, search);
    await this.page.getByRole('option', { name: option }).click();
  }

  submitLinkButton(): Locator {
    return this.linkDialog().getByRole('button', {
      name: this.linkWords.submit,
      exact: true,
    });
  }

  // --- Unlinking ---------------------------------------------------------------------

  unlinkButton(feature: string): Locator {
    return this.card().getByRole('button', {
      name: this.linkWords.unlinkAria(feature),
      exact: true,
    });
  }

  unlinkDialog(feature: string): Locator {
    return this.page.getByRole('alertdialog', {
      name: this.linkWords.unlinkTitle(feature),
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
      name: this.linkWords.unlinkConfirm,
      exact: true,
    });
  }

  cancelUnlinkButton(feature: string): Locator {
    return this.unlinkDialog(feature).getByRole('button', {
      name: this.linkWords.cancel,
      exact: true,
    });
  }
}
