import { HttpResponse } from 'msw';
import { useState } from 'react';
import { server } from '@/__tests__/msw-server';
import type { Entitlement, FeatureEntitlementLink } from '@/api-client';
import {
  handleLinkFeatureToEntitlement,
  handleListEntitlements,
  handleListFeatureLinkedEntitlements,
  handleUnlinkFeatureFromEntitlement,
} from '@/api-client/msw.gen';
import {
  buildEntitlement,
  buildFeatureEntitlementLink,
} from '../../../../../e2e/app/_support/fixtures';
import { FeatureEntitlementsCard } from '../links/feature-entitlements-card';
import { renderScreen } from './feature-catalog-test-support';

/**
 * What the tests of the card of a Feature's entitlements share: the entitlements of an
 * organization, the links of a Feature to some of them, the API that serves them and records what
 * the card writes, and the scopes of the people who read the card.
 */

export const WRITER = ['read:features', 'write:features', 'read:entitlements'];
export const READER = ['read:features', 'read:entitlements'];
export const WRITER_WITHOUT_ENTITLEMENTS = ['read:features', 'write:features'];

export const ENTITLEMENTS: Entitlement[] = [
  buildEntitlement({ name: 'Seats', slug: 'seats' }),
  buildEntitlement({
    name: 'Single sign-on',
    slug: 'single-sign-on',
    type: 'BOOLEAN',
  }),
  buildEntitlement({
    name: 'Audit retention',
    slug: 'audit-retention',
    type: 'CONFIG',
  }),
  buildEntitlement({
    name: 'AI credits',
    slug: 'ai-credits',
    type: 'NUMBER_AI_CREDIT',
  }),
  buildEntitlement({ name: 'API calls', slug: 'api-calls' }),
  buildEntitlement({ name: 'Import rows', slug: 'import-rows' }),
  // A combined entitlement is never granted: the API refuses a link to it.
  {
    ...buildEntitlement({ name: 'Total usage', slug: 'total-usage' }),
    usageSource: 'COMBINED_USAGE',
  },
  // No slug: the API names an entitlement by it, so such an entitlement cannot be linked.
  {
    ...buildEntitlement({ name: 'Draft entitlement', slug: 'draft' }),
    slug: undefined,
  },
];

export const SEATS = buildFeatureEntitlementLink({
  entitlement: { name: 'Seats', slug: 'seats', type: 'NUMBER' },
  linkedAt: '2026-03-03T12:00:00.000Z',
});
export const SSO = buildFeatureEntitlementLink({
  entitlement: {
    name: 'Single sign-on',
    slug: 'single-sign-on',
    type: 'BOOLEAN',
  },
  linkedAt: '2026-03-04T12:00:00.000Z',
});
export const RETENTION = buildFeatureEntitlementLink({
  entitlement: {
    name: 'Audit retention',
    slug: 'audit-retention',
    type: 'CONFIG',
  },
  linkedAt: '2026-03-08T12:00:00.000Z',
});
export const UNLINKED = buildFeatureEntitlementLink({
  ended: { as: 'UNLINKED', at: '2026-02-20T12:00:00.000Z' },
  entitlement: { name: 'Import rows', slug: 'import-rows' },
  linkedAt: '2026-02-10T12:00:00.000Z',
});
export const DELETED = buildFeatureEntitlementLink({
  ended: { as: 'DELETED', at: '2026-02-25T12:00:00.000Z' },
  entitlement: { id: null, name: 'Import quota', slug: 'import-quota' },
  linkedAt: '2026-01-21T12:00:00.000Z',
});

/** What the card asked of the API, and what it wrote. */
export type Served = {
  /** How many times the entitlements of the organization were read. */
  entitlementReads: { count: number };
  /** The `includeEnded` of each read of the links, in the order they were made. */
  linkReads: boolean[];
  /** Each write to a link: the verb and the entitlement. */
  writes: Array<{ entitlement: string; method: 'DELETE' | 'PUT' }>;
};

type ServeOptions = {
  ended?: FeatureEntitlementLink[];
  entitlements?: Entitlement[];
  /** The live links, which a write changes as the API would. */
  links?: FeatureEntitlementLink[];
};

/**
 * Serves the links of the Feature and the entitlements of the organization, and accepts the
 * writes to a link, changing the links the next read gives. A test overrides what it wants to
 * refuse with `server.use`.
 */
export function serveEntitlementLinks({
  ended = [],
  entitlements = ENTITLEMENTS,
  links = [SEATS, SSO, RETENTION],
}: ServeOptions = {}): Served {
  const served: Served = {
    entitlementReads: { count: 0 },
    linkReads: [],
    writes: [],
  };
  let live = [...links];
  server.use(
    handleListFeatureLinkedEntitlements(({ request }) => {
      const includeEnded =
        new URL(request.url).searchParams.get('includeEnded') === 'true';
      served.linkReads.push(includeEnded);

      return HttpResponse.json(includeEnded ? [...live, ...ended] : live);
    }),
    handleListEntitlements(() => {
      served.entitlementReads.count += 1;

      return HttpResponse.json({ hasMore: false, items: entitlements });
    }),
    handleLinkFeatureToEntitlement(({ params }) => {
      const slug = String(params.entitlementSlug);
      served.writes.push({ entitlement: slug, method: 'PUT' });
      const known = entitlements.find((candidate) => candidate.slug === slug);
      const link = buildFeatureEntitlementLink({
        entitlement: { name: known?.name, slug, type: known?.type },
        id: `link-to-${slug}`,
      });
      live = [link, ...live.filter((held) => held.entitlement.slug !== slug)];

      return HttpResponse.json(link);
    }),
    handleUnlinkFeatureFromEntitlement(({ params }) => {
      const slug = String(params.entitlementSlug);
      served.writes.push({ entitlement: slug, method: 'DELETE' });
      live = live.filter((held) => held.entitlement.slug !== slug);

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return served;
}

/** The card, with what the page does for it: it holds whether the switch of the ended links is on. */
function Card({ initiallyShowEnded }: { initiallyShowEnded: boolean }) {
  const [showEnded, setShowEnded] = useState(initiallyShowEnded);

  return (
    <FeatureEntitlementsCard
      featureSlug="new-checkout"
      onShowEndedChange={setShowEnded}
      showEnded={showEnded}
    />
  );
}

/**
 * Renders the card of a Feature, in a session whose token carries `scopes`, with the switch of the
 * ended links off unless `showEnded` says otherwise.
 */
export const renderEntitlementsCard = (
  scopes: string[] = WRITER,
  { showEnded = false }: { showEnded?: boolean } = {},
) => renderScreen(<Card initiallyShowEnded={showEnded} />, scopes);
