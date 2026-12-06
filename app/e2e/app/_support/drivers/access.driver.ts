import { expect, type Locator, type Page } from '@playwright/test';
import { pressOutsideSheet } from '../assertions/overlay';

/**
 * The page of access (`/settings/access`): the users and the roles of the organization, the rows
 * found by the name of a user or a role, the sheet of a user, the dialog of a role, which an
 * address opens by its search, and the confirmations that disabling a user and deleting a role ask
 * for.
 */
export class AccessDriver {
  constructor(private readonly page: Page) {}

  async goto(tab: 'roles' | 'users' = 'users') {
    await this.page.goto(`/settings/access?tab=${tab}`);
    await this.expectLoaded();
  }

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

  /**
   * The rows of the table on show, header apart. Found by their tags and not their role: an
   * editor or a confirmation opened over the table hides it from the accessibility tree, and the
   * rows are still what the page shows behind it.
   */
  rows(): Locator {
    return this.page.locator('tr').filter({ has: this.page.locator('td') });
  }

  /** One row, found by the name of its user or its role. */
  row(name: string): Locator {
    return this.rows().filter({ hasText: name });
  }

  /** The button of the row of a user, which says Manage, or View to a session that may not write. */
  manageUserButton(name: string): Locator {
    return this.page.getByRole('button', { name: `Manage ${name}` });
  }

  manageRoleButton(name: string): Locator {
    return this.page.getByRole('button', { name: `Manage role ${name}` });
  }

  createRoleButton(): Locator {
    return this.page.getByRole('button', { name: 'Create role' });
  }

  async manageUser(name: string) {
    await this.manageUserButton(name).click();
  }

  async manageRole(name: string) {
    await this.manageRoleButton(name).click();
  }

  async createRole() {
    await this.createRoleButton().click();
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

  /**
   * The drawer of a user, or the dialog of a role. Found by its role attribute: a confirmation
   * opened over it hides it from the accessibility tree, and it is still what the page shows
   * behind it.
   */
  editor(): Locator {
    return this.page.locator('[role="dialog"]');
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

  /** The confirmation that disabling a user or deleting a role asks for, whichever it is. */
  confirmation(): Locator {
    return this.page.getByRole('alertdialog');
  }

  /** The button of the confirmation that accepts it. */
  confirmButton(label: 'Delete role' | 'Disable user'): Locator {
    return this.confirmation().getByRole('button', { name: label });
  }

  /** The button of the sheet of a user that opens the confirmation of disabling them. */
  disableUserButton(): Locator {
    return this.editor().getByRole('button', { name: 'Disable user' });
  }

  /** The buttons that change a user, which a session that may not write never sees. */
  userWriteControls(): Locator {
    return this.editor().getByRole('button', {
      name: /^(Save profile|Save access|Disable user|Re-enable user)$/,
    });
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
