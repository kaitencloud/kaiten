import { describe, expect, it } from 'vite-plus/test';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';

// The French of a Feature is "une fonctionnalité" and its stage "une étape". The word "feature"
// stays in French for a feature flag and nowhere else, and "stade" is not the word for a stage.

type Tree = { readonly [key: string]: Tree | string };

function textsOf(tree: Tree, path: string): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === 'string'
      ? [[`${path}.${key}`, value] as [string, string]]
      : textsOf(value, `${path}.${key}`),
  );
}

const TEXTS = [
  ...textsOf(fr.Pages.Features as Tree, 'Pages.Features'),
  ...textsOf(fr.Features.FeatureCatalog as Tree, 'Features.FeatureCatalog'),
];

const ENGLISH_TEXTS = [
  ...textsOf(en.Pages.Features as Tree, 'Pages.Features'),
  ...textsOf(en.Features.FeatureCatalog as Tree, 'Features.FeatureCatalog'),
];

// What the two languages write alike. A text that reads the same in both and is none of these was
// left in English: the French check of the end-to-end pack cannot see it, for it takes a fragment
// its French twin holds to be shared.
const WRITTEN_ALIKE = new Set([
  '2027',
  'Alpha',
  'Description',
  'Flag',
  'Note',
  'Release',
  'Releases',
  'Slug',
  'Tags',
  'Type',
]);

describe('the French of the Feature screens and of the Feature domain', () => {
  it('has texts to read', () => {
    expect(TEXTS.length).toBeGreaterThan(60);
  });

  it.each(TEXTS)('%s writes no "feature" and no "stade"', (_key, text) => {
    expect(text).not.toMatch(/\bfeatures?\b/i);
    expect(text).not.toMatch(/\bstades?\b/i);
  });

  it('leaves no text in English: one that reads the same in both languages is a word they share', () => {
    const french = new Map(TEXTS);
    const left = ENGLISH_TEXTS.filter(
      ([key, text]) => french.get(key) === text && !WRITTEN_ALIKE.has(text),
    );

    expect(ENGLISH_TEXTS).toHaveLength(TEXTS.length);
    expect(left).toEqual([]);
  });

  it('names the Feature and its stage with the words of the console', () => {
    expect(fr.Pages.Features.title).toBe('Fonctionnalités');
    expect(fr.Pages.Features.List.Columns.stage).toBe('Étape');
    expect(fr.Pages.Features.Detail.Lifecycle.Fields.stage).toBe('Étape');
    expect(fr.Pages.Features.List.Empty.title).toBe(
      'Aucune fonctionnalité pour l’instant',
    );
    expect(fr.Pages.Features.Detail.Timeline.FlagLink.linked).toBe(
      'Lié au flag <object/>',
    );
    expect(fr.Pages.Features.Detail.Timeline.EntitlementLink.linked).toBe(
      'Lié au droit <object/>',
    );
    expect(fr.Pages.Features.Detail.Timeline.FlagLink.linkedWithRole).toBe(
      'Lié au flag <object/> avec le rôle « {{role}} »',
    );
    expect(fr.Pages.Features.Stage.Warnings.ARCHIVED_WITH_GRANTED_INSTANCES).toEqual({
      counted_one:
        'Un droit auquel cette fonctionnalité est liée est encore accordé à {{count}} instance.',
      counted_other:
        'Un droit auquel cette fonctionnalité est liée est encore accordé à {{count}} instances.',
      uncounted:
        'Un droit auquel cette fonctionnalité est liée est encore accordé à des instances.',
    });
    expect(fr.Pages.Features.Stage.Warnings.ARCHIVED_WITH_CARRYING_ZONES).toEqual({
      named_one:
        '{{count}} zone de déploiement exécute actuellement une release liée à cette fonctionnalité : {{zones}}.',
      named_other:
        '{{count}} zones de déploiement exécutent actuellement une release liée à cette fonctionnalité : {{zones}}.',
      counted_one:
        '{{count}} zone de déploiement exécute actuellement une release liée à cette fonctionnalité.',
      counted_other:
        '{{count}} zones de déploiement exécutent actuellement une release liée à cette fonctionnalité.',
      uncounted:
        'Des zones de déploiement exécutent actuellement une release liée à cette fonctionnalité.',
    });
    // A flag releases a Feature, in the two places that say so.
    expect(fr.Pages.FeatureFlags.Detail.Overview.feature.empty).toBe(
      'Ce flag ne déploie aucune fonctionnalité.',
    );
    expect(fr.Pages.Features.Detail.Timeline.Stage).toEqual({
      created: 'Créée à l’étape',
      movedFrom: 'Passée de l’étape',
      movedTo: 'à l’étape',
    });
  });
});
