import { render, screen, waitFor, within } from '@testing-library/react';
import { HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { server } from '@/__tests__/msw-server';
import { testI18n } from '@/__tests__/test-i18n';
import type { FeatureHistoryEntry, FeatureRelease } from '@/api-client';
import { handleGetFeatureFlags } from '@/api-client/msw.gen';
import { useBillingTexts } from '@/test-fixtures/billing-test-support';
import { useTimeZone } from '@/test-fixtures/time-zone';
import {
  ADA,
  buildFeature,
  buildFeatureFlag,
  buildFeatureHistoryEntry,
  DELETED_RELEASE,
} from '../../../../../e2e/app/_support/fixtures';
import { FeatureTimeline } from '../timeline/feature-timeline';
import { FeatureTimelineCard } from '../timeline/feature-timeline-card';
import { renderScreen, serveFeature } from './feature-catalog-test-support';

vi.mock('@tanstack/react-router', async () =>
  (await import('./feature-catalog-test-support')).createRouterModule(),
);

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

const V140 = { id: 'release-1-4-0', slug: 'release-1-4-0', version: 'v1.4.0' };

const releaseEntry = (
  action: string,
  release: FeatureRelease = V140,
): FeatureHistoryEntry =>
  buildFeatureHistoryEntry({
    by: ADA,
    carried: { action: action as 'LINKED', release },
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

  it('words a link to a Release, which has no role', () => {
    expect(
      sentencesOf([
        releaseEntry('LINKED'),
        releaseEntry('UNLINKED'),
        releaseEntry('DELETED'),
        releaseEntry('PAUSED'),
      ]),
    ).toEqual([
      'Linked to release v1.4.0',
      'Unlinked from release v1.4.0',
      'Release v1.4.0 deleted while linked',
      'Link to release v1.4.0 changed',
    ]);
  });

  it('names a Release by a link to its page while it exists, and in plain text once it was deleted', () => {
    sentencesOf([
      releaseEntry('LINKED'),
      releaseEntry('DELETED', DELETED_RELEASE),
    ]);

    expect(screen.getByRole('link', { name: 'v1.4.0' })).toHaveAttribute(
      'href',
      '/releases/release-1-4-0',
    );
    expect(screen.getByText('v1.2.0')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'v1.2.0' })).toBeNull();
  });

  it('writes a version that looks like a tag or a value of a text as it is', () => {
    expect(
      sentencesOf([
        releaseEntry('LINKED', {
          id: 'release-odd',
          slug: 'release-odd',
          version: '<object/> {{name}}',
        }),
      ]),
    ).toEqual(['Linked to release <object/> {{name}}']);
  });

  it('draws a CARRIED entry that names no Release as its date and its author, with no sentence', () => {
    // What the timeline has no words for: an entry about something else a Feature is carried by.
    const namesNoRelease = buildFeatureHistoryEntry({
      by: ADA,
      id: 'entry-carried',
      kind: 'CARRIED',
      occurredAt: '2026-03-12T09:00:00.000Z',
    });
    render(<FeatureTimeline entries={[namesNoRelease]} />);

    const item = within(screen.getByRole('list')).getByRole('listitem');
    expect(item).toHaveAttribute('data-kind', 'other');
    expect(item.textContent).toBe('Mar 12, 2026, 09:00 AMby Ada Lovelace');
  });

  it('reads an action or a role it does not know as a row that names the object', () => {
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
    // The object is still named by a link to its page.
    expect(
      screen.getAllByRole('link', { name: 'New dashboard' }),
    ).toHaveLength(3);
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
        releaseEntry('LINKED'),
        releaseEntry('UNLINKED'),
        releaseEntry('DELETED'),
        releaseEntry('PAUSED'),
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
      'Lié à la release v1.4.0',
      'Lien avec la release v1.4.0 retiré',
      'Release v1.4.0 supprimée alors qu’elle était liée',
      'Lien avec la release v1.4.0 modifié',
    ]);
  });
});

// The entry of a link to an object that was deleted since: the API clears its id on every entry.
const deletedObject = (entry: FeatureHistoryEntry): FeatureHistoryEntry => ({
  ...entry,
  ...(entry.flagLink
    ? {
        flagLink: {
          ...entry.flagLink,
          flag: { ...entry.flagLink.flag, id: null },
        },
      }
    : {}),
  ...(entry.entitlementLink
    ? {
        entitlementLink: {
          ...entry.entitlementLink,
          entitlement: { ...entry.entitlementLink.entitlement, id: null },
        },
      }
    : {}),
});

const hrefOf = (name: string) =>
  screen.getByRole('link', { name }).getAttribute('href');

describe('the timeline, for the pages of what was linked', () => {
  it('names a flag and an entitlement as links to their pages, the name alone', () => {
    render(
      <FeatureTimeline
        entries={[
          flagEntry('LINKED', { to: 'GATING' }),
          entitlementEntry('LINKED'),
        ]}
      />,
    );

    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(hrefOf('New dashboard')).toBe('/feature-flags/new-dashboard');
    expect(hrefOf('Seats')).toBe('/catalog/entitlements/seats');
  });

  it('keeps the link of an object that was unlinked and still exists', () => {
    render(
      <FeatureTimeline
        entries={[flagEntry('UNLINKED'), entitlementEntry('UNLINKED')]}
      />,
    );

    expect(hrefOf('New dashboard')).toBe('/feature-flags/new-dashboard');
    expect(hrefOf('Seats')).toBe('/catalog/entitlements/seats');
  });

  it('writes the name of an object that was deleted as plain text, on every entry of it', () => {
    const entries = [
      flagEntry('DELETED'),
      flagEntry('LINKED', { to: 'GATING' }),
      entitlementEntry('DELETED'),
      entitlementEntry('LINKED'),
    ].map(deletedObject);

    expect(sentencesOf(entries)).toEqual([
      'Feature flag New dashboard deleted while linked',
      'Linked to feature flag New dashboard as Gating',
      'Entitlement Seats deleted while linked',
      'Linked to entitlement Seats',
    ]);
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('leads to a renamed flag at the slug it has now, under the name of the fact', () => {
    render(
      <FeatureTimeline
        entries={[flagEntry('LINKED')]}
        flags={[
          buildFeatureFlag({
            id: 'flag-1',
            name: 'Dashboard',
            slug: 'dashboard',
          }),
        ]}
      />,
    );

    expect(hrefOf('New dashboard')).toBe('/feature-flags/dashboard');
    expect(screen.queryByText('Dashboard')).toBeNull();
  });

  // A name is shown as it was written, whatever it looks like to the translation.
  const AWKWARD = 'x </object> <object/> <1>z</1> <b>bold</b> {{role}} {{- from}} &amp; $t(Common.cancel)';

  it.each([
    ['en', `Role on feature flag ${AWKWARD} changed from Gating to Rollout`, `Linked to entitlement ${AWKWARD}`],
    [
      'fr',
      `Rôle modifié sur le flag ${AWKWARD} : de « Contrôle d’accès » à « Déploiement progressif »`,
      `Lié au droit ${AWKWARD}`,
    ],
  ])(
    'writes a name that holds tags and braces as it is, in %s',
    async (language, flagSentence, entitlementSentence) => {
      await testI18n.changeLanguage(language);
      const flag = flagEntry('ROLE_CHANGED', { from: 'GATING', to: 'ROLLOUT' });
      flag.flagLink = { ...flag.flagLink!, flag: { ...FLAG, name: AWKWARD } };
      const entitlement = entitlementEntry('LINKED');
      entitlement.entitlementLink = {
        ...entitlement.entitlementLink!,
        entitlement: { id: 'ent-1', name: AWKWARD, slug: 'seats' },
      };

      expect(sentencesOf([flag, entitlement])).toEqual([
        flagSentence,
        entitlementSentence,
      ]);
      expect(
        screen.getAllByRole('link').map((link) => link.textContent),
      ).toEqual([AWKWARD, AWKWARD]);
    },
  );
});

// The card reads the flags of the organization itself: an entry holds the slug of its day only.
describe('the card of the timeline', () => {
  it('leads to a renamed flag at the slug the organization lists for it now', async () => {
    const feature = buildFeature({
      name: 'New checkout',
      slug: 'new-checkout',
    });
    serveFeature(feature, [flagEntry('LINKED')]);
    server.use(
      handleGetFeatureFlags(() =>
        HttpResponse.json({
          hasMore: false,
          items: [
            buildFeatureFlag({
              id: 'flag-1',
              name: 'Dashboard',
              slug: 'dashboard',
            }),
          ],
        }),
      ),
    );

    renderScreen(<FeatureTimelineCard featureSlug="new-checkout" />);

    await waitFor(() =>
      expect(hrefOf('New dashboard')).toBe('/feature-flags/dashboard'),
    );
  });
});
