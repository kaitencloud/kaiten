import { expect, type Locator, type Page } from '@playwright/test';

/**
 * The onboarding: the question about what the person comes to do, the menu of the
 * header, and the steps of a tour. A step is a dialog named by its title.
 */
export class GuidedToursDriver {
  constructor(private readonly page: Page) {}

  question(): Locator {
    return this.page.getByRole('dialog', {
      name: 'What brings you to Kaiten?',
    });
  }

  /** One answer of the question, by the start of its label. */
  area(label: string): Locator {
    return this.question().getByRole('button', {
      name: new RegExp(`^${label}`),
    });
  }

  startButton(): Locator {
    return this.question().getByRole('button', { name: 'Start the tour' });
  }

  menuButton(): Locator {
    return this.page.getByRole('button', { name: 'Guided tours' });
  }

  async openMenu() {
    await this.menuButton().click();
    await expect(this.page.getByRole('menu')).toBeVisible();
  }

  menuItem(name: string): Locator {
    return this.page.getByRole('menuitem', { name, exact: true });
  }

  /** An area of work of the menu, with its tours. */
  menuArea(name: string): Locator {
    return this.page
      .getByRole('menu')
      .getByRole('group', { name, exact: true });
  }

  async changeAnswer() {
    await this.openMenu();
    await this.menuItem('Change my answer').click();
    await expect(this.question()).toBeVisible();
  }

  async startFromMenu(name: string) {
    await this.openMenu();
    await this.menuItem(name).click();
  }

  step(title: string): Locator {
    return this.page.getByRole('dialog', { name: title, exact: true });
  }

  /**
   * The step is shown, at its place in the tour when `progress` is given ("2 / 9"). Its
   * target may be drawn late, on a page that loads: the tour waits for it up to five seconds.
   */
  async expectStep(title: string, progress?: string) {
    await expect(this.step(title)).toBeVisible({ timeout: 10_000 });
    if (progress) {
      await expect(
        this.step(title).getByText(progress, { exact: true }),
      ).toBeVisible();
    }
  }

  /**
   * The tour followed the person here by itself. A target that went away is given up on after
   * five seconds, which leads to the same step: only a wait well under it tells the two apart.
   */
  async expectFollowedTo(title: string) {
    await expect(this.step(title)).toBeVisible({ timeout: 2_000 });
  }

  /** Waits for the step, then goes on with its Next. */
  async next(title: string) {
    await this.expectStep(title);
    await this.nextButton(title).click();
  }

  nextButton(title: string): Locator {
    return this.step(title).getByRole('button', { name: 'Next', exact: true });
  }

  async previous(title: string) {
    await this.step(title)
      .getByRole('button', { name: 'Previous', exact: true })
      .click();
  }

  async finish(title: string) {
    await this.expectStep(title);
    await this.step(title)
      .getByRole('button', { name: 'Finish', exact: true })
      .click();
    await this.expectNoStep();
  }

  /** The offer of another tour, on the last step. */
  nextTourButton(): Locator {
    return this.page.getByRole('button', { name: /^Next tour: / });
  }

  /** No tour is running, whichever step it could be on. */
  async expectNoStep() {
    await expect(this.page.locator('.driver-popover')).toHaveCount(0);
  }
}
