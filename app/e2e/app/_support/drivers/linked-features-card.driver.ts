import { expect, type Locator, type Page } from '@playwright/test';

/** The words of the card of linked Features on the page of a flag, of an entitlement or of a release. */
type LinkedFeaturesWords = {
  cardTitle: string;
  loading: string;
  problemTitle: string;
};

/** The object whose page holds the card. */
export type LinkedObjectKind = 'entitlement' | 'flag' | 'release';

export const LINKED_FEATURES_WORDS: Record<
  LinkedObjectKind,
  Record<'en' | 'fr', LinkedFeaturesWords>
> = {
  entitlement: {
    en: {
      cardTitle: 'Features',
      loading: 'Loading the linked features',
      problemTitle: 'The linked features could not be read',
    },
    fr: {
      cardTitle: 'Fonctionnalités',
      loading: 'Chargement des fonctionnalités liées',
      problemTitle: 'Les fonctionnalités liées n’ont pas pu être lues',
    },
  },
  flag: {
    en: {
      cardTitle: 'Feature',
      loading: 'Loading the linked features',
      problemTitle: 'The linked features could not be read',
    },
    fr: {
      cardTitle: 'Fonctionnalité',
      loading: 'Chargement des fonctionnalités liées',
      problemTitle: 'Les fonctionnalités liées n’ont pas pu être lues',
    },
  },
  release: {
    en: {
      cardTitle: 'Features',
      loading: 'Loading the linked features',
      problemTitle: 'The linked features could not be read',
    },
    fr: {
      cardTitle: 'Fonctionnalités',
      loading: 'Chargement des fonctionnalités liées',
      problemTitle: 'Les fonctionnalités liées n’ont pas pu être lues',
    },
  },
};

/**
 * The card that shows the Features linked to a flag ("Feature", on its Overview tab), to an
 * entitlement or to a release ("Features", on their Overview tabs): each Feature by its name, as a link to its page,
 * with the badge of its stage, or the sentence that there is none. What those pages do to a link
 * is `ObjectFeatureLinkDriver`, which builds on this one.
 */
export class LinkedFeaturesCardDriver {
  private readonly words: LinkedFeaturesWords;

  constructor(
    protected readonly page: Page,
    kind: LinkedObjectKind,
    language: 'en' | 'fr' = 'en',
  ) {
    this.words = LINKED_FEATURES_WORDS[kind][language];
  }

  /** The card, found by its title. */
  card(): Locator {
    return this.page
      .locator('main [data-slot="card"]')
      .filter({
        has: this.page.getByText(this.words.cardTitle, { exact: true }),
      })
      .first();
  }

  /** The Features listed, one row each. */
  rows(): Locator {
    return this.card().getByTestId('linked-feature');
  }

  /** One row, found by the name of its Feature. */
  row(name: string): Locator {
    return this.rows().filter({
      has: this.page.getByText(name, { exact: true }),
    });
  }

  /** The name of the Feature as a link to its page. */
  link(name: string): Locator {
    return this.row(name).getByRole('link', { name, exact: true });
  }

  /** The badge of the stage of a Feature. */
  stage(name: string): Locator {
    return this.row(name).locator('[data-stage]');
  }

  /** The names of the Features listed, in the order of the rows. */
  async names(): Promise<string[]> {
    return this.rows().evaluateAll((rows) =>
      rows.map((row) => row.querySelector('a')?.textContent?.trim() ?? ''),
    );
  }

  async expectNames(names: string[]) {
    await expect.poll(() => this.names()).toEqual(names);
  }

  /** The sentence that no Feature is linked. */
  empty(): Locator {
    return this.card().getByTestId('linked-features-empty');
  }

  /** The sentence of a session that may not list Features. */
  needsScope(): Locator {
    return this.card().getByTestId('linked-features-needs-scope');
  }

  /** The refusal of the read, with its way to ask again. */
  problem(): Locator {
    return this.card().getByTestId('linked-features-problem');
  }

  /** What stands where the Features will be while they are read. */
  skeleton(): Locator {
    return this.card().getByRole('status', { name: this.words.loading });
  }

  /** The button that shows the Features the card folds. */
  moreButton(): Locator {
    return this.card().getByRole('button', { name: /^(Show|Afficher) \d+/ });
  }
}
