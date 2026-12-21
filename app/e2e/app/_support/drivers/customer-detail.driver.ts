import { expect, type Locator, type Page } from '@playwright/test';
import { InlineEditDriver } from './inline-edit.driver';

/** The labels of the values of the card of the details, edited in place. */
export type CustomerFieldEditor =
  | 'Edit name'
  | 'Edit external ID'
  | 'Edit domain'
  | 'Edit billing e-mail';

/**
 * The page of a customer. The values of its card of the details are edited in
 * place: the name, the external ID, the domain and, where billing is on, the
 * billing e-mail.
 */
export class CustomerDetailDriver {
  private readonly inlineEdit: InlineEditDriver;

  constructor(private readonly page: Page) {
    // The card only: the title of the page is edited in place too, and is
    // described "Edit name" as the name of the card is.
    this.inlineEdit = new InlineEditDriver(page, this.detailsCard());
  }

  async goto(customerSlug: string) {
    await this.page.goto(`/customers/${customerSlug}`);
  }

  /** A figure of the row under the header: `instances`, `atLimit`, `watch`, `silent`, `nearestTerm`, `trial` or `pastDue`. */
  figure(key: string): Locator {
    return this.page.getByTestId(`customer-figure-${key}`);
  }

  async expectLoaded(customerName: string) {
    await expect(
      this.page
        .locator('main')
        .getByText(customerName, { exact: true })
        .first(),
    ).toBeVisible();
    await expect(this.page.getByText('Customer details')).toBeVisible();
  }

  /** A row of the card of the customer's details by its label: the row, which holds its value. */
  detailsRow(label: string): Locator {
    return this.page
      .locator('main')
      .locator('div')
      .filter({ has: this.page.getByText(label, { exact: true }) })
      .last();
  }

  /** The card of the invoices of the customer: absent where billing is. Its title is the language the page is read in. */
  invoicesCard(title = 'Invoices'): Locator {
    return this.page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: new RegExp(`^${title}$`) })
      .locator('xpath=ancestor::*[@data-slot="card"][1]')
      .first();
  }

  /** The rows of the card of the invoices of the customer. */
  invoiceRows(title?: string): Locator {
    return this.invoicesCard(title)
      .getByRole('row')
      .filter({ hasNot: this.page.getByRole('columnheader') });
  }

  invoicesEmpty(): Locator {
    return this.page.getByTestId('customer-invoices-empty');
  }

  invoicesError(): Locator {
    return this.page.getByTestId('customer-invoices-error');
  }

  loadMoreInvoices(): Locator {
    return this.invoicesCard().getByRole('button', { name: 'Load more' });
  }

  /** The card of the details of the customer, whose values are edited in place. */
  detailsCard(): Locator {
    return this.page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: /^Customer details$/ })
      .locator('xpath=ancestor::*[@data-slot="card"][1]')
      .first();
  }

  /** The button that edits a value of the card of the details; a session that may not update customers has none. */
  fieldEditor(label: CustomerFieldEditor): Locator {
    return this.inlineEdit.trigger(label);
  }

  /** The popover of the editor of a value, open. */
  fieldEditorPopover(label: CustomerFieldEditor): Locator {
    return this.inlineEdit.editor(label);
  }

  /** Replaces a value of the card of the details and saves it with Enter. */
  async editField(label: CustomerFieldEditor, value: string) {
    await this.inlineEdit.editText(label, value);
  }

  /** Types a value in the editor of a value of the card, and leaves it open, unsaved. */
  async typeFieldDraft(label: CustomerFieldEditor, value: string) {
    await this.inlineEdit.typeDraft(label, value);
  }

  /** Drops the draft of the open editor with Escape. */
  async discardFieldDraft(label: CustomerFieldEditor) {
    await this.inlineEdit.discard(label);
  }

  deleteButton(): Locator {
    return this.page.getByRole('button', { name: 'Delete' });
  }

  createInstanceButton(): Locator {
    return this.page.getByRole('button', { name: 'New Instance' });
  }

  async openCreateInstanceDialog() {
    await this.createInstanceButton().click();
  }

  /** Back to the list through the breadcrumb: a client-side navigation, so
   * whatever the page started (an Attio sync watcher) keeps running. */
  async backToList() {
    await this.page
      .getByRole('navigation', { name: 'breadcrumb' })
      .getByRole('link', { name: 'Customers', exact: true })
      .click();
  }

  /** The value of the Attio card's "Sync status" row. */
  attioSyncStatus(status: 'In progress' | 'Synced'): Locator {
    return this.page.getByText(status, { exact: true });
  }

  /** The card of the customer's instances, by its title. */
  instancesCard(): Locator {
    return this.page
      .locator('[data-slot="card-title"]')
      .filter({ hasText: /^Instances$/ })
      .locator('xpath=ancestor::*[@data-slot="card"][1]')
      .first();
  }

  /** The header of the Billing column of the card of the instances, absent where billing is not shown. */
  instancesBillingHeader(): Locator {
    return this.instancesCard().getByRole('columnheader', { name: 'Billing' });
  }

  /** The badge of the Billing column for an instance of the card. */
  instanceBillingBadge(instanceName: string): Locator {
    return this.instancesCard()
      .getByRole('row')
      .filter({ has: this.page.getByText(instanceName, { exact: true }) })
      .locator('[data-status]');
  }

  /** What the Billing column says of an instance nobody ever subscribed. */
  instanceNotSubscribed(instanceName: string): Locator {
    return this.instancesCard()
      .getByRole('row')
      .filter({ has: this.page.getByText(instanceName, { exact: true }) })
      .getByText('Not subscribed');
  }

  /** An instance in the card of the instances: the figures above it may name one too. */
  async expectInstanceVisible(instanceName: string) {
    await expect(
      this.instancesCard().getByText(instanceName, { exact: true }),
    ).toBeVisible();
  }
}
