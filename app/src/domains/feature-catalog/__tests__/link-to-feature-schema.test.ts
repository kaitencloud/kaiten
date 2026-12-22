import { describe, expect, it } from 'vite-plus/test';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import {
  initialLinkToFeatureValues,
  linkToFeatureSchema,
} from '../logic/link-to-feature.schema';

const textOf = (locale: object, key: string) =>
  key
    .split('.')
    .reduce<unknown>(
      (tree, part) => (tree as Record<string, unknown>)[part],
      locale,
    );

describe('the values of the dialog that links to a Feature', () => {
  it('open with no Feature and no role', () => {
    expect(initialLinkToFeatureValues()).toEqual({
      featureSlug: '',
      role: 'none',
    });
  });

  it('cannot be sent with no Feature, which is said in both languages', () => {
    const refused = linkToFeatureSchema.safeParse(initialLinkToFeatureValues());

    expect(refused.success).toBe(false);
    const [issue] = refused.error!.issues;
    expect(issue!.path).toEqual(['featureSlug']);
    expect(textOf(en, issue!.message)).toBe('Choose a feature.');
    expect(textOf(fr, issue!.message)).toBe('Choisissez une fonctionnalité.');
  });

  it('can be sent once a Feature is chosen, with a role or without', () => {
    for (const role of ['none', 'GATING']) {
      expect(
        linkToFeatureSchema.safeParse({ featureSlug: 'new-checkout', role })
          .success,
      ).toBe(true);
    }
  });
});
