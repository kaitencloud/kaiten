import { expect, type Locator, type Page } from '@playwright/test';

type CustomerFormValues = {
  billingEmail?: string;
  domain?: string;
  externalCustomerId?: string;
  name?: string;
};

/** The dialog that creates a customer: an existing one is edited in place on its page (`CustomerDetailDriver`). */
export class CustomerFormDriver {
  constructor(private readonly page: Page) {}

  nameField(): Locator {
    return this.page.getByLabel('Name', { exact: true });
  }

  externalIdField(): Locator {
    return this.page.getByLabel('External ID', { exact: true });
  }

  domainField(): Locator {
    return this.page.getByLabel('Domain', { exact: true });
  }

  /** Only there where billing is on: the address the invoices of the customer are addressed to. */
  billingEmailField(): Locator {
    return this.page.getByLabel('Billing e-mail', { exact: true });
  }

  dialog(): Locator {
    return this.page.getByRole('dialog');
  }

  cancelButton(): Locator {
    return this.dialog().getByRole('button', { name: 'Cancel' });
  }

  /** The cross at the corner of the dialog. */
  closeButton(): Locator {
    return this.dialog().getByRole('button', { name: 'Close' });
  }

  async expectDialogOpen(title: string) {
    await expect(this.page.getByRole('dialog', { name: title })).toBeVisible();
  }

  async expectDialogClosed() {
    await expect(this.dialog()).toHaveCount(0);
  }

  createButton(): Locator {
    return this.page.getByRole('button', { name: 'Create Customer' });
  }

  async fill(values: CustomerFormValues) {
    if (values.name !== undefined) {
      await this.nameField().fill(values.name);
    }

    if (values.externalCustomerId !== undefined) {
      await this.externalIdField().fill(values.externalCustomerId);
    }

    if (values.domain !== undefined) {
      await this.domainField().fill(values.domain);
    }

    if (values.billingEmail !== undefined) {
      await this.billingEmailField().fill(values.billingEmail);
    }
  }
}
