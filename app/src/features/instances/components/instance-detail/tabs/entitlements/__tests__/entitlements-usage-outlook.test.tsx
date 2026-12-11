import { render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import en from '@/lib/i18n/locales/en';
import fr from '@/lib/i18n/locales/fr';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { getEntitlementsMetrics, type InstanceEntitlementRow } from '../../../../../utils/instance-detail-entitlements.utils';
import { EntitlementsUsageCard } from '../entitlements-usage-card';
import { buildUsageColumn } from '../entitlements-usage-column';

const NOW = Date.parse('2026-11-11T00:00:00Z');
useFixedDate(NOW);
beforeAll(() => {
  testI18n.addResourceBundle('en', 'translation', en, true, true);
  testI18n.addResourceBundle('fr', 'translation', fr, true, true);
});
afterEach(async () => { await testI18n.changeLanguage('en'); });
const row = (overrides: Partial<InstanceEntitlementRow> = {}): InstanceEntitlementRow => ({
  entitlementId: 'ent-calls', entitlementGroups: [], entitlementName: 'Calls', entitlementSlug: 'calls', entitlementType: 'NUMBER', catalogueEntitlementType: 'NUMBER',
  value: 600, threshold: 1000, enabled: true, limitCapExceededOveragePercent: 0,
  currentPeriodStart: '2026-11-01T00:00:00Z', currentPeriodEnd: '2026-12-01T00:00:00Z',
  warningThresholdPercent: 80, aggregationMethod: 'SUM', unitSingular: 'call', unitPlural: 'calls', ...overrides,
});
function renderReading(mode: 'card' | 'column', original: InstanceEntitlementRow, locale = 'en') {
  if (mode === 'card') return render(<EntitlementsUsageCard entitlementsMetrics={getEntitlementsMetrics([original])} locale={locale} now={NOW} />);
  const column = buildUsageColumn(testI18n.t, locale, NOW);
  if (typeof column.cell !== 'function') throw new Error('Missing usage renderer');
  return render(<>{column.cell({ row: { original } } as never)}</>);
}

describe.each(['card', 'column'] as const)('usage outlook in the %s', (mode) => {
  it('shows the warning on the grant and a date at this pace', () => {
    const { container } = renderReading(mode, row());
    expect(container.querySelector('[data-segment="warning"]')).toHaveStyle({ left: '80%' });
    expect(screen.getByText('Warning threshold 80 %')).toBeInTheDocument();
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(mode === 'card' ? 'At the present pace, the limit will be reached on November 17, 13 days before the reset' : 'Limit on Nov 17');
  });
  it('holds until reset for a healthy low pace', () => {
    renderReading(mode, row({ value: 100 }));
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(mode === 'card' ? 'the reset will arrive before the limit is reached' : 'Holds until the reset');
  });
  it('keeps the near-limit status and its dated outlook', () => {
    const { container } = renderReading(mode, row({ value: 900 }));
    expect(container.querySelector('[data-status="NEAR_LIMIT"]')).not.toBeNull();
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(mode === 'card' ? 'the limit will be reached on' : 'Limit on');
  });
  it('aims at the tolerated ceiling after the grant', () => {
    const { container } = renderReading(mode, row({ value: 1050, limitCapExceededOveragePercent: 10 }));
    expect(container.querySelector('[data-status="IN_ALLOWANCE"]')).not.toBeNull();
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(mode === 'card' ? 'the tolerated ceiling will be reached on' : 'Ceiling on');
  });
  it.each([[1000, 'Limit already reached'], [1030, 'Limit already exceeded by 30 calls']] as const)('states %s as a fact', (value, text) => {
    renderReading(mode, row({ value }));
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(text);
  });
  it('uses the singular unit for a one-unit overrun', () => {
    renderReading(mode, row({ value: 1001 }));
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent('Limit already exceeded by 1 call');
  });
  it('adds no unit when the catalogue supplies none', () => {
    renderReading(mode, row({ value: 1001, unitSingular: null, unitPlural: null }));
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(/^Limit already exceeded by 1$/);
  });
  it('still states a reached lifetime wall as a fact without a date', () => {
    renderReading(mode, row({ value: 1000, currentPeriodStart: null, currentPeriodEnd: null }));
    if (mode === 'card') expect(screen.getByTestId('usage-outlook')).toHaveTextContent('Limit already reached');
    else expect(screen.queryByTestId('usage-outlook')).toBeNull();
  });
  it('explains lifetime instead of dating it, without removing its warning', () => {
    const { container } = renderReading(mode, row({ currentPeriodStart: null, currentPeriodEnd: null }));
    if (mode === 'card') expect(screen.getByTestId('usage-outlook')).toHaveTextContent('No projection: this counter has no window and never resets.');
    else expect(screen.queryByTestId('usage-outlook')).toBeNull();
    expect(container.querySelector('[data-segment="warning"]')).not.toBeNull();
  });
  it.each([
    { threshold: -1 },
    { usageSource: 'COMBINED_USAGE' as const },
    { resources: { count: 3, atLimit: 1 } },
    { catalogueEntitlementType: 'NUMBER_AI_CREDIT' as const },
  ])('shows no misleading warning or outlook for %j', (overrides) => {
    const { container } = renderReading(mode, row(overrides));
    expect(container.querySelector('[data-segment="warning"]')).toBeNull();
    expect(screen.queryByTestId('usage-outlook')).toBeNull();
  });
  it.each([0, 1])('shows no warning mark or label for a zero grant with %s used', (value) => {
    const { container } = renderReading(mode, row({ threshold: 0, value }));
    expect(container.querySelector('[data-segment="warning"]')).toBeNull();
    expect(screen.queryByText('Warning threshold 80 %')).toBeNull();
  });
  it.each([[125, 'Tolerated ceiling already reached'], [140, 'Tolerated ceiling already exceeded by 15 calls']] as const)('names a reached soft ceiling at %s', (value, text) => {
    renderReading(mode, row({ threshold: 100, limitCapExceededOveragePercent: 25, value }));
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(text);
  });
  it('keeps the resource summary', () => {
    renderReading(mode, row({ resources: { count: 3, atLimit: 1 } }));
    expect(screen.getByText('3 resources, 1 at limit')).toBeInTheDocument();
  });
  it('does not draw a date or warning from an expired window', () => {
    const { container } = renderReading(mode, row({ currentPeriodEnd: '2026-11-10T00:00:00Z', value: 1200 }));
    expect(screen.queryByTestId('usage-outlook')).toBeNull();
    expect(container.querySelector('[data-segment="warning"]')).toBeNull();
  });
  it.each(['AVERAGE', 'MIN', 'MAX', 'LATEST'] as const)('never dates %s', (aggregationMethod) => {
    renderReading(mode, row({ aggregationMethod }));
    expect(screen.queryByTestId('usage-outlook')).toBeNull();
  });
  it('uses the French words and dates', async () => {
    await testI18n.changeLanguage('fr');
    renderReading(mode, row(), 'fr');
    expect(screen.getByText('Seuil d’avertissement 80 %')).toBeInTheDocument();
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(mode === 'card' ? 'Au rythme actuel, la limite sera atteinte le 17 novembre, 13 jours avant la remise à zéro' : 'Limite le 17 nov.');
  });
});

describe.each(['en', 'fr'] as const)('a soft ceiling beside the figures in %s', (locale) => {
  it.each([125, 140])('names the ceiling, not the grant, with %s used', async (value) => {
    await testI18n.changeLanguage(locale);
    const { container } = renderReading('card', row({ threshold: 100, value, limitCapExceededOveragePercent: 25, unitSingular: locale === 'fr' ? 'appel' : 'call', unitPlural: locale === 'fr' ? 'appels' : 'calls' }), locale);
    expect(screen.getByText(String(value))).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(container).toHaveTextContent(locale === 'fr' ? '(+25 % de dépassement)' : '(+25% overage)');
    const sentence = value === 125
      ? (locale === 'fr' ? 'Plafond toléré déjà atteint' : 'Tolerated ceiling already reached')
      : (locale === 'fr' ? 'Plafond toléré déjà dépassé de 15 appels' : 'Tolerated ceiling already exceeded by 15 calls');
    expect(screen.getByTestId('usage-outlook')).toHaveTextContent(sentence);
    expect(screen.getByTestId('usage-outlook')).not.toHaveTextContent(locale === 'fr' ? 'Limite déjà' : 'Limit already');
  });
});
