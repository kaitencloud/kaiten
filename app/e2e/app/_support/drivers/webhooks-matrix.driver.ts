import { expect, type Locator, type Page } from '@playwright/test';

/** The read-only event matrix, found through its public labels in either language. */
export class WebhooksMatrixDriver {
  constructor(private readonly page: Page) {}

  grid(): Locator {
    return this.page.getByRole('table', {
      name: /^(Webhook event matrix|Matrice des événements des webhooks)$/,
    });
  }

  searchField(): Locator {
    return this.page.getByRole('searchbox', {
      name: /^(Search events|Rechercher des événements)$/,
    });
  }

  onlyUnheard(): Locator {
    return this.page.getByRole('switch', {
      name: /^(Only events without a webhook|Événements sans webhook uniquement)$/,
    });
  }

  view(): Locator {
    return this.page.getByRole('button', { name: /^(Matrix|Matrice)$/ });
  }

  group(name: string): Locator {
    return this.grid().getByRole('button', { name: new RegExp(`^${name} ·`) });
  }

  row(name: string): Locator {
    return this.grid()
      .getByRole('row')
      .filter({ has: this.page.getByText(name, { exact: true }) });
  }

  edit(host: string): Locator {
    const link = (name: string) =>
      this.grid().getByRole('link', { name, exact: true });
    return link(`Edit webhook ${host}`).or(link(`Modifier le webhook ${host}`));
  }

  async gotoMatrix(unheard = false) {
    await this.page.goto(
      `/integrations/webhooks?view=matrix${unheard ? '&unheard=true' : ''}`,
    );
    await expect(this.view()).toHaveAttribute('aria-pressed', 'true');
  }

  async openFromSwitch() {
    await this.page.goto('/integrations/webhooks');
    await this.view().click();
    await expect(this.grid()).toBeVisible();
  }

  async search(query: string) {
    await this.searchField().fill(query);
  }

  async openGroup(name: string) {
    const button = this.group(name);
    if ((await button.getAttribute('aria-expanded')) !== 'true')
      await button.click();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
  }
}
