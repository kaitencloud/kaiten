import { expect, type Locator, type Page } from '@playwright/test';

type TermLabel =
  | 'Pricing type'
  | 'Free trial'
  | 'Payment method'
  | 'Call-to-action URL';

/**
 * How a license version is sold: the card of its Overview tab, whose terms are
 * each edited in place, in a popover their value (or the pencil beside the
 * URL) opens.
 */
export class LicenseCommercialDriver {
  constructor(private readonly page: Page) {}

  card(): Locator {
    return this.page.locator('[data-slot="card"]').filter({
      has: this.page.getByText('Commercial terms', { exact: true }),
    });
  }

  /** What the card says of one of the commercial fields. */
  field(label: TermLabel): Locator {
    return this.card().getByRole('group', { name: label, exact: true });
  }

  /** The control that opens the editor of a term, titled by what it does. */
  trigger(label: TermLabel): Locator {
    return this.card().getByTitle(
      `Edit ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
      {
        exact: true,
      },
    );
  }

  /** The open editor of a term: a popover labelled by what its trigger does. */
  editor(label: TermLabel): Locator {
    return this.page.getByRole('dialog', {
      name: `Edit ${label.charAt(0).toLowerCase()}${label.slice(1)}`,
    });
  }

  async open(label: TermLabel) {
    await this.trigger(label).click();
    await expect(this.editor(label)).toBeVisible();
  }

  /** Picks a pricing type: saved at the first click. */
  async choosePricingType(name: 'Free' | 'Paid' | 'Custom') {
    await this.open('Pricing type');
    await this.editor('Pricing type')
      .getByRole('button', { name, exact: true })
      .click();
  }

  /** Picks whether sign-up captures a payment method: saved at the first click. */
  async choosePaymentMethod(name: 'Captured at sign-up' | 'Not required') {
    await this.open('Payment method');
    await this.editor('Payment method')
      .getByRole('button', { name, exact: true })
      .click();
  }

  /** The text field of the open editor of the trial or the URL. */
  input(label: 'Free trial' | 'Call-to-action URL'): Locator {
    return this.editor(label).getByRole('textbox');
  }

  save(label: 'Free trial' | 'Call-to-action URL'): Locator {
    return this.editor(label).getByRole('button', {
      name: 'Save',
      exact: true,
    });
  }

  /** Types a trial or a URL and saves it; empty clears it. */
  async type(label: 'Free trial' | 'Call-to-action URL', value: string) {
    await this.open(label);
    await this.input(label).fill(value);
    await this.save(label).click();
    await expect(this.editor(label)).toHaveCount(0);
  }
}
