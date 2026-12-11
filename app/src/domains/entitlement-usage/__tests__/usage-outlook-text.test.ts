import { createInstance } from 'i18next';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import { formatUsageOutlook, type UsageOutlook } from '..';
const i18n = createInstance();
beforeAll(async () => { await i18n.init({ resources: { en: { translation: en }, fr: { translation: fr } }, lng: 'en', interpolation: { escapeValue: false } }); });
const pace = (daysBeforeReset: number): Extract<UsageOutlook, { kind: 'pace' }> => ({ kind: 'pace', target: 'grant', crossing: { kind: 'ON', at: '2026-11-30T12:00:00Z', daysBeforeReset }, ceilingAfterGrant: null });
const text = (outlook: UsageOutlook, locale = 'en', compact = false) => formatUsageOutlook(outlook, { t: i18n.getFixedT(locale), locale, compact });

describe('usage outlook words', () => {
  it.each([[0, 'less than one day'], [1, '1 day before'], [2, '2 days before']])('says %s whole days without rounding up', (count, words) => {
    expect(text(pace(Number(count)))).toContain(words);
  });
  it.each([[0, 'moins d’un jour'], [1, '1 jour avant'], [2, '2 jours avant']])('uses French plurals for %s days', (count, words) => {
    expect(text(pace(Number(count)), 'fr')).toContain(words);
  });
  it('gives a short date in either language', () => {
    expect(text(pace(0), 'en', true)).toBe('Limit on Nov 30');
    expect(text(pace(0), 'fr', true)).toBe('Limite le 30 nov.');
  });
  it('names a ceiling that follows and one that does not arrive before reset', () => {
    expect(text({ ...pace(2), ceilingAfterGrant: { kind: 'AFTER_RESET' } })).toContain('The tolerated ceiling would not be reached before the reset.');
    expect(text({ kind: 'pace', target: 'grant', crossing: { kind: 'REACHED' }, ceilingAfterGrant: { kind: 'ON', at: '2026-11-30T12:00:00Z', daysBeforeReset: 0 } })).toBe('Limit already reached. The tolerated ceiling would be reached on November 30.');
  });
  it.each([
    ['en', 0, 'Tolerated ceiling already reached'],
    ['en', 15, 'Tolerated ceiling already exceeded by 15'],
    ['fr', 0, 'Plafond toléré déjà atteint'],
    ['fr', 15, 'Plafond toléré déjà dépassé de 15'],
  ] as const)('names a reached soft ceiling in %s with %s excess', (locale, overBy, expected) => {
    expect(text({ kind: 'reached', target: 'ceiling', overBy }, locale)).toBe(expected);
  });
  it('keeps the lifetime reason in the card and omits it in compact text', () => {
    expect(text({ kind: 'none', reason: 'lifetime' })).toBe('No projection: this counter has no window and never resets.');
    expect(text({ kind: 'none', reason: 'lifetime' }, 'en', true)).toBeNull();
    expect(text({ kind: 'none', reason: 'lifetime' }, 'fr', true)).toBeNull();
  });
  it('has no words for unlimited, ended, early, unused or non-additive counters', () => {
    for (const reason of ['unlimited', 'window-ended', 'too-early', 'unused', 'not-additive', 'invalid-window'] as const) expect(text({ kind: 'none', reason })).toBeNull();
  });
});
