import type { Locator, Page } from '@playwright/test';

/**
 * The offer of a creation form to take back what was typed and not sent, which every
 * form that adopted the recovery draws the same way: in English, "Pick up where you
 * left off?" with Resume and Start over.
 */
export class FormRecoveryDriver {
  constructor(private readonly page: Page) {}

  offer(): Locator {
    return this.page
      .getByRole('status')
      .filter({ hasText: 'Pick up where you left off?' });
  }

  resumeButton(): Locator {
    return this.page.getByRole('button', { name: 'Resume', exact: true });
  }

  startOverButton(): Locator {
    return this.page.getByRole('button', { name: 'Start over', exact: true });
  }

  /**
   * What a creation says in its own form when its next request was refused: the object
   * exists, and what the form sends again is that request alone.
   */
  followUpPending(): Locator {
    return this.page
      .getByRole('status')
      .filter({ hasText: 'Created, but the next step did not go through.' });
  }

  /**
   * What the next visit to the form says of a creation whose next request was refused and
   * never retried: it names the object that was created.
   */
  followUpLater(name: string): Locator {
    return this.page
      .getByRole('status')
      .filter({ hasText: `Sending “${name}” did not finish.` });
  }

  /** The way from that notice to the object that was created, to finish what was not. */
  openCreatedLink(): Locator {
    return this.page.getByRole('link', { name: 'Open the instance' });
  }
}
