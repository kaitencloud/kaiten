import type { Locator, Page } from '@playwright/test';
import { InlineEditDriver } from './inline-edit.driver';
import { ObjectFeatureLinkDriver } from './object-feature-link.driver';

/** The words of the role, which only the link of a flag has. */
type FlagRoleWords = {
  editRole: (flag: string) => string;
  roleLabel: string;
};

const FLAG_ROLE_WORDS: Record<'en' | 'fr', FlagRoleWords> = {
  en: {
    editRole: (flag) => `Edit the role of ${flag}`,
    roleLabel: 'Role',
  },
  fr: {
    editRole: (flag) => `Modifier le rôle de ${flag}`,
    roleLabel: 'Rôle',
  },
};

/**
 * The card of the Feature a flag serves: what `ObjectFeatureLinkDriver` does, and the role of the
 * link, chosen in the dialog and changed in place. The page is opened by
 * `FeatureFlagDetailDriver.goto`.
 */
export class FlagFeatureLinkDriver extends ObjectFeatureLinkDriver {
  private readonly roleWords: FlagRoleWords;

  constructor(page: Page, language: 'en' | 'fr' = 'en') {
    super(page, 'flag', language);
    this.roleWords = FLAG_ROLE_WORDS[language];
  }

  /** The select of the role in the dialog. */
  roleSelect(): Locator {
    return this.linkDialog().getByRole('combobox', {
      name: this.roleWords.roleLabel,
    });
  }

  async chooseRoleInDialog(role: string) {
    await this.roleSelect().click();
    await this.page.getByRole('option', { name: role, exact: true }).click();
  }

  inline(): InlineEditDriver {
    return new InlineEditDriver(this.page, this.card());
  }

  /** The button that opens the editor of the role the Feature gives the flag. */
  roleTrigger(flag: string): Locator {
    return this.inline().trigger(this.roleWords.editRole(flag));
  }

  async changeRole(flag: string, role: string) {
    await this.inline().choose(this.roleWords.editRole(flag), role);
  }
}
