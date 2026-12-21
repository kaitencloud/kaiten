import { render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { testI18n } from '@/__tests__/test-i18n';
import type { FeatureHistoryEntry } from '@/api-client';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  ADA,
  buildFeatureHistoryEntry,
} from '../../../../../e2e/app/_support/fixtures';
import { FeatureTimeline } from '../timeline/feature-timeline';

useBillingTexts();
useTimeZone('UTC');

afterEach(async () => {
  await testI18n.changeLanguage('en');
});

type Role = 'GATING' | 'ROLLOUT' | 'AB_TEST' | 'KILL_SWITCH' | null;

const FLAG = { id: 'flag-1', name: 'New dashboard', slug: 'new-dashboard' };

let counter = 0;
const flagEntry = (
  action: 'LINKED' | 'UNLINKED' | 'DELETED' | 'ROLE_CHANGED',
  { from = null, to = null }: { from?: Role; to?: Role } = {},
): FeatureHistoryEntry =>
  buildFeatureHistoryEntry({
    by: ADA,
    flagLink: { action, flag: FLAG, fromRole: from, role: to },
    id: `entry-${(counter += 1)}`,
    occurredAt: '2026-03-12T09:00:00.000Z',
  });

const entitlementEntry = (
  action: 'LINKED' | 'UNLINKED' | 'DELETED',
): FeatureHistoryEntry =>
  buildFeatureHistoryEntry({
    by: ADA,
    entitlementLink: {
      action,
      entitlement: { id: 'ent-1', name: 'Seats', slug: 'seats' },
    },
    id: `entry-${(counter += 1)}`,
    occurredAt: '2026-03-12T09:00:00.000Z',
  });

// The sentence of each entry: the first paragraph of its row, which names the fact and the object.
function sentencesOf(entries: FeatureHistoryEntry[]) {
  render(<FeatureTimeline entries={entries} />);

  return within(screen.getByRole('list'))
    .getAllByRole('listitem')
    .map((item) => item.querySelector('p')?.textContent);
}

describe('the timeline, for the links of a Feature', () => {
  it('says the role of a flag linked with one, and nothing of it for a flag linked without', () => {
    expect(
      sentencesOf([
        flagEntry('LINKED', { to: 'GATING' }),
        flagEntry('LINKED', { to: 'ROLLOUT' }),
        flagEntry('LINKED', { to: 'AB_TEST' }),
        flagEntry('LINKED', { to: 'KILL_SWITCH' }),
        flagEntry('LINKED'),
      ]),
    ).toEqual([
      'Linked to feature flag New dashboard as Gating',
      'Linked to feature flag New dashboard as Rollout',
      'Linked to feature flag New dashboard as A/B test',
      'Linked to feature flag New dashboard as Kill switch',
      'Linked to feature flag New dashboard',
    ]);
  });

  it('says from what role to what a role changed, including from none and to none', () => {
    expect(
      sentencesOf([
        flagEntry('ROLE_CHANGED', { from: 'GATING', to: 'KILL_SWITCH' }),
        flagEntry('ROLE_CHANGED', { to: 'ROLLOUT' }),
        flagEntry('ROLE_CHANGED', { from: 'AB_TEST' }),
        flagEntry('ROLE_CHANGED'),
      ]),
    ).toEqual([
      'Role on feature flag New dashboard changed from Gating to Kill switch',
      'Role Rollout given to feature flag New dashboard',
      'Role A/B test removed from feature flag New dashboard',
      'Role changed on feature flag New dashboard',
    ]);
  });

  it('names the role a link had when it was unlinked or its flag deleted, and leaves the sentence as it was when it had none', () => {
    expect(
      sentencesOf([
        flagEntry('UNLINKED', { to: 'GATING' }),
        flagEntry('UNLINKED'),
        flagEntry('DELETED', { to: 'KILL_SWITCH' }),
        flagEntry('DELETED'),
      ]),
    ).toEqual([
      'Unlinked from feature flag New dashboard (role: Gating)',
      'Unlinked from feature flag New dashboard',
      'Feature flag New dashboard deleted while linked (role: Kill switch)',
      'Feature flag New dashboard deleted while linked',
    ]);
  });

  it('words a link to an entitlement as it did: it has no role', () => {
    expect(
      sentencesOf([
        entitlementEntry('LINKED'),
        entitlementEntry('UNLINKED'),
        entitlementEntry('DELETED'),
      ]),
    ).toEqual([
      'Linked to entitlement Seats',
      'Unlinked from entitlement Seats',
      'Entitlement Seats deleted while linked',
    ]);
  });

  it('reads an action or a role it does not know as a row that names the object, without a link', () => {
    const unknownAction = flagEntry('LINKED', { to: 'GATING' });
    unknownAction.flagLink = {
      ...unknownAction.flagLink!,
      action: 'PAUSED' as 'LINKED',
    };
    const unknownRole = flagEntry('LINKED');
    unknownRole.flagLink = {
      ...unknownRole.flagLink!,
      role: 'CANARY' as 'GATING',
    };
    const changedToUnknown = flagEntry('ROLE_CHANGED', { from: 'GATING' });
    changedToUnknown.flagLink = {
      ...changedToUnknown.flagLink!,
      role: 'CANARY' as 'GATING',
    };

    expect(sentencesOf([unknownAction, unknownRole, changedToUnknown])).toEqual([
      'Link to feature flag New dashboard changed',
      'Linked to feature flag New dashboard',
      'Link to feature flag New dashboard changed',
    ]);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('says it all in French, with the role words of the card', async () => {
    await testI18n.changeLanguage('fr');

    expect(
      sentencesOf([
        flagEntry('LINKED', { to: 'GATING' }),
        flagEntry('LINKED'),
        flagEntry('ROLE_CHANGED', { from: 'GATING', to: 'KILL_SWITCH' }),
        flagEntry('ROLE_CHANGED', { to: 'ROLLOUT' }),
        flagEntry('ROLE_CHANGED', { from: 'AB_TEST' }),
        flagEntry('UNLINKED', { to: 'ROLLOUT' }),
        flagEntry('UNLINKED'),
        flagEntry('DELETED', { to: 'AB_TEST' }),
        flagEntry('DELETED'),
        entitlementEntry('LINKED'),
      ]),
    ).toEqual([
      'Lié au flag New dashboard avec le rôle « Contrôle d’accès »',
      'Lié au flag New dashboard',
      'Rôle modifié sur le flag New dashboard : de « Contrôle d’accès » à « Coupe-circuit »',
      'Rôle « Déploiement progressif » attribué au flag New dashboard',
      'Rôle « Test A/B » retiré du flag New dashboard',
      'Lien avec le flag New dashboard retiré (rôle : « Déploiement progressif »)',
      'Lien avec le flag New dashboard retiré',
      'Flag New dashboard supprimé alors qu’il était lié (rôle : « Test A/B »)',
      'Flag New dashboard supprimé alors qu’il était lié',
      'Lié au droit Seats',
    ]);
  });
});
