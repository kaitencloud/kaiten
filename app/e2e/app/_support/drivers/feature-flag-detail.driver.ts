import { expect, type Locator, type Page } from '@playwright/test';
import { expectInVerticalOrder } from '../assertions/layout';

export class FeatureFlagDetailDriver {
  constructor(private readonly page: Page) {}

  async goto(featureFlagSlug: string) {
    await this.page.goto(`/feature-flags/${featureFlagSlug}`);
  }

  async expectLoaded(featureFlagName: string) {
    await expect(
      this.page
        .locator('main')
        .getByText(featureFlagName, { exact: true })
        .first(),
    ).toBeVisible();
    await expect(
      this.page.getByRole('tab', { name: 'Overview', exact: true }),
    ).toBeVisible();
  }

  /**
   * Edits a text value in place: the trigger is named by its value and
   * described (and titled) by `label`; the editor is a popover labelled the same.
   * The cards of the Overview tab hold them (the header's title is another one).
   */
  async editTextInPlace(label: string, value: string) {
    await this.page
      .locator('main [data-slot="card"]')
      .getByTitle(label, { exact: true })
      .click();
    const editor = this.page.getByRole('dialog', { name: label });
    await editor.getByRole('textbox').fill(value);
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor).toHaveCount(0);
  }

  /** A card of the Overview tab, found by its title. */
  overviewCard(title: string): Locator {
    return this.page.locator('main [data-slot="card"]').filter({
      has: this.page
        .locator('[data-slot="card-title"]')
        .getByText(title, { exact: true }),
    });
  }

  async openConfigure() {
    await this.page.getByRole('link', { name: 'Configure' }).click();
  }

  async openTryIt() {
    await this.page
      .getByRole('button', { name: 'Try it', exact: true })
      .click();
  }

  async openTab(tabName: string) {
    await this.page.getByRole('tab', { name: tabName, exact: true }).click();
  }

  async expectVariantVisible(variantName: string) {
    await expect(
      this.page.getByText(variantName, { exact: true }).first(),
    ).toBeVisible();
  }

  async expectTargetingRuleVisible(ruleName: string) {
    await expect(
      this.page.getByText(ruleName, { exact: true }).first(),
    ).toBeVisible();
  }

  /** The Targeting tab lists exactly these rules, in the order they are evaluated. */
  async expectTargetingRulesInOrder(ruleNames: string[]) {
    const main = this.page.locator('main');

    // Each rule carries its position (`#1`, `#2`, ...): counting them catches a
    // rule that the names given do not mention.
    await expect(main.getByText(/^#\d+$/)).toHaveCount(ruleNames.length);
    await expectInVerticalOrder(main, ruleNames);
  }

  async expectTargetingRuleAbsent(ruleName: string) {
    await expect(
      this.page.locator('main').getByText(ruleName, { exact: true }),
    ).toHaveCount(0);
  }

  async expectEvaluationSampleVisible(variantName: string) {
    await expect(
      this.page.getByText(variantName, { exact: true }).first(),
    ).toBeVisible();
  }
}
