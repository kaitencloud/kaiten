import { expect, type Locator, type Page } from '@playwright/test';
import { pressOutsideSheet } from '../assertions/overlay';

/**
 * The page of access (`/settings/access`): the users and the roles of the organization, the sheet
 * of a user, and the dialog of a role, which an address opens by its search.
 */
export class AccessDriver {
  constructor(private readonly page: Page) {}

  async expectLoaded() {
    await expect(
      this.page.getByRole('heading', { level: 1, name: 'Users & roles' }),
    ).toBeVisible();
    await expect(this.page.getByRole('tab', { name: /^Users/ })).toBeVisible();
  }

  /** The link of the page of settings that leads here. */
  async openFromSettings() {
    await this.page
      .getByRole('link', { name: 'Manage users & roles', exact: true })
      .click();
  }

  /** The entry of the side navigation that leads to the page of settings, pinned at its foot. */
  async openSettingsFromTheNavigation() {
    await this.page
      .locator('[data-sidebar="footer"]')
      .getByRole('link', { name: 'Settings', exact: true })
      .click();
  }

  async openRolesTab() {
    await this.page.getByRole('tab', { name: /^Roles/ }).click();
  }

  async manageUser(name: string) {
    await this.page.getByRole('button', { name: `Manage ${name}` }).click();
  }

  async manageRole(name: string) {
    await this.page
      .getByRole('button', { name: `Manage role ${name}` })
      .click();
  }

  async createRole() {
    await this.page.getByRole('button', { name: 'Create role' }).click();
  }

  async expectRoleVisible(name: string) {
    await expect(
      this.page.getByRole('button', { name: `Manage role ${name}` }),
    ).toBeVisible();
  }

  async expectRoleGone(name: string) {
    await expect(
      this.page.getByRole('button', { name: `Manage role ${name}` }),
    ).toHaveCount(0);
  }

  async expectEditorOpen(title: string) {
    await expect(this.page.getByRole('dialog', { name: title })).toBeVisible();
  }

  async expectEditorClosed() {
    await expect(this.page.getByRole('dialog')).toHaveCount(0);
  }

  /** The Close button: at the foot of the sheet of a user, and the cross of the dialog of a role. */
  closeButton(): Locator {
    return this.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Close', exact: true });
  }

  cancelButton(): Locator {
    return this.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Cancel', exact: true });
  }

  /** A press on the page outside the sheet, on the dimmed part of it. */
  async pressOutside() {
    await pressOutsideSheet(this.page);
  }

  nameField(): Locator {
    return this.page.getByRole('dialog').getByLabel('Name', { exact: true });
  }

  slugField(): Locator {
    return this.page.getByRole('dialog').getByLabel('Role identifier');
  }

  saveButton(): Locator {
    return this.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Save', exact: true });
  }

  deleteButton(): Locator {
    return this.page
      .getByRole('dialog')
      .getByRole('button', { name: 'Delete role' });
  }

  /** The question asked before what was typed is discarded. */
  discardQuestion(): Locator {
    return this.page.getByRole('alertdialog', {
      name: 'Discard unsaved changes?',
    });
  }

  /** The confirmation of the deletion of a role. */
  deleteQuestion(): Locator {
    return this.page.getByRole('alertdialog', { name: 'Delete this role?' });
  }

  /** The notice that says the user or the role the address names does not exist. */
  missingNotice(): Locator {
    return this.page.getByRole('alert').filter({
      hasText: 'This user or role no longer exists',
    });
  }
}
