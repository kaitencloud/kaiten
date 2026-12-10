import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The "⋯" menu that holds the actions of a detail page's header on a screen
 * narrower than `md` (768 px), where the page hides its buttons.
 */
export class PageActionsMenuDriver {
  constructor(private readonly page: Page) {}

  button(): Locator {
    return this.page.getByRole('button', { exact: true, name: 'Actions' });
  }

  menu(): Locator {
    return this.page.getByRole('menu');
  }

  /** Opens the menu and chooses an action; it runs once the menu has closed. */
  async choose(name: string) {
    await this.button().click();
    await expect(this.menu()).toBeVisible();
    await this.menu().getByRole('menuitem', { exact: true, name }).click();
    await expect(this.menu()).toBeHidden();
  }
}
