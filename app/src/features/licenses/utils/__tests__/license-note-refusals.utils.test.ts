import { describe, expect, it } from 'vite-plus/test';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import {
  NOTE_REFUSAL_KEYS,
  getNoteRefusal,
  getRefusedEntitlementSlugs,
} from '../license-note-refusals.utils';

const lookup = (tree: unknown, key: string): unknown =>
  key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object'
          ? (node as Record<string, unknown>)[part]
          : undefined,
      tree,
    );

describe('getNoteRefusal', () => {
  it('names each refusal of the notes and of a publication they hold', () => {
    expect(getNoteRefusal('PublishLicense.CellsToDecide')).toBe(
      'cellsToDecide',
    );
    expect(
      getNoteRefusal('UpdateLicenseEntitlementNotes.ToDecideOnDraftOnly'),
    ).toBe('toDecideOnDraftOnly');
    expect(
      getNoteRefusal('UpdateLicenseEntitlementNotes.EntitlementGranted'),
    ).toBe('entitlementGranted');
    expect(
      getNoteRefusal('UpdateLicenseEntitlementNotes.EntitlementIsCombined'),
    ).toBe('entitlementIsCombined');
  });

  it('leaves every other code to the caller', () => {
    expect(getNoteRefusal('PublishLicense.NotADraft')).toBeUndefined();
    expect(getNoteRefusal(undefined)).toBeUndefined();
  });
});

describe('NOTE_REFUSAL_KEYS', () => {
  it('says each refusal in English and in French', () => {
    for (const key of Object.values(NOTE_REFUSAL_KEYS)) {
      expect(typeof lookup(en, key)).toBe('string');
      expect(typeof lookup(fr, key)).toBe('string');
    }
  });
});

describe('getRefusedEntitlementSlugs', () => {
  it('reads the slugs the refusal lists, in order', () => {
    expect(
      getRefusedEntitlementSlugs([
        { value: 'audit-log' },
        { value: 'sso' },
        { value: { not: 'a slug' } },
      ]),
    ).toEqual(['audit-log', 'sso']);
    expect(getRefusedEntitlementSlugs(undefined)).toEqual([]);
  });
});
