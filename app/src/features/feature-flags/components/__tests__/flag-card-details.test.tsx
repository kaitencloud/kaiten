import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import { FlagRuleLadder } from '../flag-rule-ladder';
import type { FeatureFlag, Voucher } from '@/api-client';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useFixedDate } from '@/test-fixtures/fixed-date';
import { readFlag } from '../../logic/flag-signals';
import { FlagCardReading } from '../flag-card-details';

const NOW = new Date('2026-12-11T10:00:00Z');
useFixedDate(NOW);
useBillingTexts();
const flag: FeatureFlag = {
  id: 'f', name: 'Checkout', slug: 'checkout', type: 'boolean', enabled: true,
  event_name: '', metadata: {}, description: null,
  default_variant: { type: 'basic', value: 'off' },
  targetings: [{ name: 'Pilots', rule: "__kaiten.customer.slug == 'pilot'", type: 'basic', variant: 'on' }],
  variants: [{ name: 'off', description: '', value: false }, { name: 'on', description: '', value: true }, { name: 'extra', description: '', value: false }],
};
const voucher = { id: 'v', name: 'Pilot boost', status: 'ACTIVE', startsAt: '2026-11-01T00:00:00Z', expiresAt: '2026-12-31T00:00:00Z', redemptionsCount: 2, flagGrants: [{ flagSlug: 'checkout', variant: 'extra' }] } as Voucher;

function mount(hasEvaluations: boolean, vouchers?: Voucher[]) {
  const reading = readFlag({ flag, now: NOW, vouchers: vouchers ?? [], evaluation: hasEvaluations ? { count: 0, since: '2026-11-12T00:00:00Z', ratio: 0 } : undefined });
  return render(<FlagCardReading reading={reading} now={NOW} vouchers={vouchers} />);
}
beforeEach(async () => { await testI18n.changeLanguage('en'); });
describe('a flag card reading', () => {
  it.each([['en', 'Serves on', 'off to everyone else'], ['fr', 'Sert on', 'off pour tous les autres']])('distinguishes a conditional rule from the default in %s', async (language, rule, fallback) => {
    await testI18n.changeLanguage(language);
    render(<FlagRuleLadder flag={flag} now={NOW} />);
    expect(screen.getByText(rule)).toBeVisible();
    expect(screen.getByText(fallback)).toBeVisible();
  });
  it.each([['en', 'Skipped: no positive weight', 'No variant: the default has no positive weight'], ['fr', 'Ignorée : aucun poids positif', 'Aucune variante : le défaut n’a aucun poids positif']])('distinguishes an empty rule from an empty default in %s', async (language, skipped, unanswered) => {
    await testI18n.changeLanguage(language);
    const empty = { type: 'rollout_percentage' as const, distribution: { on: 0, off: -1 } };
    render(<FlagRuleLadder flag={{ ...flag, targetings: [{ ...empty, name: 'Empty', rule: 'true' }], default_variant: empty }} now={NOW} />);
    expect(screen.getByText(skipped)).toBeVisible();
    expect(screen.getByText(unanswered)).toBeVisible();
  });
  it.each([['en', 1, '1 redemption'], ['en', 2, '2 redemptions'], ['fr', 1, '1 utilisation'], ['fr', 2, '2 utilisations']] as const)('pluralizes voucher uses in %s for %s', async (language, count, text) => {
    await testI18n.changeLanguage(language);
    mount(true, [{ ...voucher, redemptionsCount: count }]);
    await userEvent.click(screen.getByRole('button'));
    expect(screen.getByText(text)).toBeVisible();
  });
  it('shows the actual share when both dated steps serve the same variant', () => {
    const same = { ...flag, targetings: [{ type: 'rollout_date' as const, name: 'Same variant', rule: 'true', start: { variant: 'on', percentage: 20, date: '2026-12-01T10:00:00Z' }, end: { variant: 'on', percentage: 60, date: '2026-12-21T10:00:00Z' } }] };
    const reading = readFlag({ flag: same, now: NOW, vouchers: [] });
    render(<FlagCardReading reading={reading} now={NOW} vouchers={[]} />);
    expect(screen.getByText('Running · 100% on on today')).toBeVisible();
  });
  it('groups repeated signal badges while explaining every affected rule', async () => {
    const repeated = { ...flag, targetings: ['First', 'Second'].map((name) => ({ type: 'basic' as const, name, rule: "__kaiten.license.slug == 'premium-v3'", variant: 'on' })) };
    const reading = readFlag({ flag: repeated, now: NOW, vouchers: [] });
    render(<FlagCardReading reading={reading} now={NOW} vouchers={[]} />);
    const badges = screen.getAllByText('Names a license version');
    expect(badges).toHaveLength(1);
    await userEvent.hover(badges[0]);
    expect(await screen.findByRole('tooltip')).toHaveTextContent('First, Second');
  });
  it('opens and closes its own disclosure with Enter and Space', async () => {
    mount(true, [voucher]);
    const user = userEvent.setup();
    const button = screen.getByRole('button', { name: 'Read details of Checkout' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    button.focus();
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-expanded', 'true');
    const detail = screen.getByRole('region', { name: 'Complete reading of Checkout' });
    expect(within(detail).getByText("__kaiten.customer.slug == 'pilot'")).toBeVisible();
    expect(within(detail).getByText('Served by rule 1')).toBeVisible();
    expect(within(detail).getByText('Served by default')).toBeVisible();
    expect(within(detail).getByText('Granted by Pilot boost')).toBeVisible();
    expect(within(detail).getByText('Pilot boost grants extra')).toBeVisible();
    expect(within(detail).getByText('2 redemptions')).toBeVisible();
    await user.keyboard(' ');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('region', { name: 'Complete reading of Checkout' })).not.toBeInTheDocument();
    expect(button).toHaveFocus();
  });
  it.each([[false, false], [true, false], [false, true], [true, true]])('works with evaluations=%s and vouchers=%s independently', async (evaluations, vouchers) => {
    mount(evaluations, vouchers ? [voucher] : undefined);
    expect(screen.queryByTestId('flag-evaluations') !== null).toBe(evaluations);
    await userEvent.click(screen.getByRole('button', { name: 'Read details of Checkout' }));
    expect(screen.queryByText('Vouchers granting a variant') !== null).toBe(vouchers);
    if (!vouchers) expect(screen.getByText('No rule or default serves this variant; voucher grants are unavailable.')).toBeVisible();
  });
  it('shows voucher status and dates, not invented redemption windows, and explains disabled grants', async () => {
    const disabled = { ...flag, enabled: false };
    const reading = readFlag({ flag: disabled, now: NOW, vouchers: [voucher] });
    render(<FlagCardReading reading={reading} now={NOW} vouchers={[voucher]} />);
    expect(screen.getByText('Rules not evaluated')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Read details of Checkout' }));
    expect(screen.getByText('This flag is disabled: voucher grants do not turn it on.')).toBeVisible();
    expect(screen.getByText(/Starts Nov 1, 2026/)).toBeVisible();
    expect(screen.getByText(/Expires Dec 31, 2026/)).toBeVisible();
    expect(screen.getByText(/Starts Nov 1, 2026/)).not.toHaveTextContent(/\d{1,2}:\d{2}/);
    expect(screen.getByText(/Expires Dec 31, 2026/)).not.toHaveTextContent(/\d{1,2}:\d{2}/);
    expect(screen.queryByText('Granted by Pilot boost')).not.toBeInTheDocument();
    expect(screen.getByText('Served by nothing')).toBeVisible();
  });
});
