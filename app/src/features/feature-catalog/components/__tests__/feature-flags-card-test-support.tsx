import { HttpResponse } from 'msw';
import { useState } from 'react';
import { server } from '@/__tests__/msw-server';
import type { FeatureFlag, FeatureFlagLink } from '@/api-client';
import {
  handleGetFeatureFlags,
  handleLinkFeatureToFlag,
  handleListFeatureLinkedFlags,
  handleUnlinkFeatureFromFlag,
} from '@/api-client/msw.gen';
import {
  buildFeatureFlag,
  buildFeatureFlagLink,
} from '../../../../../e2e/app/_support/fixtures';
import { FeatureFlagsCard } from '../links/feature-flags-card';
import { renderScreen } from './feature-catalog-test-support';

/**
 * What the tests of the card of a Feature's flags share: the flags of an organization, the links
 * of a Feature to some of them, the API that serves them and records what the card writes, and
 * the scopes of the people who read the card.
 */

export const WRITER = ['read:features', 'write:features', 'read:feature_flags'];
export const READER = ['read:features', 'read:feature_flags'];
export const WRITER_WITHOUT_FLAGS = ['read:features', 'write:features'];

export const FLAGS: FeatureFlag[] = [
  buildFeatureFlag({ name: 'Checkout gate', slug: 'checkout-gate' }),
  buildFeatureFlag({
    metadata: { stage: 'public_beta' },
    name: 'Checkout rollout',
    slug: 'checkout-rollout',
    type: 'string',
  }),
  buildFeatureFlag({
    metadata: { stage: 'limited_preview' },
    name: 'Checkout banner',
    slug: 'checkout-banner',
    type: 'object',
  }),
  buildFeatureFlag({ name: 'Dark theme toggle', slug: 'dark-theme-toggle' }),
  buildFeatureFlag({ name: 'Import wizard', slug: 'import-wizard' }),
  // No slug: the API names a flag by it, so such a flag cannot be linked.
  {
    ...buildFeatureFlag({ name: 'Draft flag', slug: 'draft-flag' }),
    slug: undefined,
  },
];

export const GATE = buildFeatureFlagLink({
  flag: { name: 'Checkout gate', slug: 'checkout-gate' },
  linkedAt: '2026-03-03T12:00:00.000Z',
  role: 'GATING',
});
export const ROLLOUT = buildFeatureFlagLink({
  flag: { name: 'Checkout rollout', slug: 'checkout-rollout', type: 'string' },
  linkedAt: '2026-03-04T12:00:00.000Z',
  role: 'ROLLOUT',
});
export const BANNER = buildFeatureFlagLink({
  flag: { name: 'Checkout banner', slug: 'checkout-banner', type: 'object' },
  linkedAt: '2026-03-08T12:00:00.000Z',
});
export const UNLINKED = buildFeatureFlagLink({
  ended: { as: 'UNLINKED', at: '2026-02-20T12:00:00.000Z' },
  flag: { name: 'Import wizard', slug: 'import-wizard' },
  linkedAt: '2026-02-10T12:00:00.000Z',
  role: 'ROLLOUT',
});
export const DELETED = buildFeatureFlagLink({
  ended: { as: 'DELETED', at: '2026-02-25T12:00:00.000Z' },
  flag: { id: null, name: 'Legacy importer', slug: 'legacy-importer' },
  linkedAt: '2026-01-21T12:00:00.000Z',
  role: 'GATING',
});

/** What the card asked of the API, and what it wrote. */
export type Served = {
  /** The `includeEnded` of each read of the links, in the order they were made. */
  linkReads: boolean[];
  /** How many times the flags of the organization were read. */
  flagReads: { count: number };
  /** Each write to a link: the verb, the flag, and the body as sent (`''` for none). */
  writes: Array<{ body: string; flag: string; method: 'DELETE' | 'PUT' }>;
};

type ServeOptions = {
  ended?: FeatureFlagLink[];
  flags?: FeatureFlag[];
  /** The live links, which a write changes as the API would. */
  links?: FeatureFlagLink[];
};

/**
 * Serves the links of the Feature and the flags of the organization, and accepts the writes to a
 * link, changing the links the next read gives. A test overrides what it wants to refuse with
 * `server.use`.
 */
export function serveFlagLinks({
  ended = [],
  flags = FLAGS,
  links = [GATE, ROLLOUT, BANNER],
}: ServeOptions = {}): Served {
  const served: Served = {
    flagReads: { count: 0 },
    linkReads: [],
    writes: [],
  };
  let live = [...links];
  server.use(
    handleListFeatureLinkedFlags(({ request }) => {
      const includeEnded =
        new URL(request.url).searchParams.get('includeEnded') === 'true';
      served.linkReads.push(includeEnded);

      return HttpResponse.json(includeEnded ? [...live, ...ended] : live);
    }),
    handleGetFeatureFlags(() => {
      served.flagReads.count += 1;

      return HttpResponse.json({ hasMore: false, items: flags });
    }),
    handleLinkFeatureToFlag(async ({ params, request }) => {
      const slug = String(params.featureFlagSlug);
      const text = await request.text();
      const body = text === '' ? {} : (JSON.parse(text) as { role?: string });
      served.writes.push({ body: text, flag: slug, method: 'PUT' });
      const flag = flags.find((known) => known.slug === slug);
      const link = buildFeatureFlagLink({
        flag: { name: flag?.name, slug, type: flag?.type },
        id: `link-to-${slug}`,
        role: (body.role as FeatureFlagLink['role']) ?? null,
      });
      live = [link, ...live.filter((held) => held.flag.slug !== slug)];

      return HttpResponse.json(link);
    }),
    handleUnlinkFeatureFromFlag(({ params }) => {
      const slug = String(params.featureFlagSlug);
      served.writes.push({ body: '', flag: slug, method: 'DELETE' });
      live = live.filter((held) => held.flag.slug !== slug);

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return served;
}

/** The card, with what the page does for it: it holds whether the switch of the ended links is on. */
function Card({ initiallyShowEnded }: { initiallyShowEnded: boolean }) {
  const [showEnded, setShowEnded] = useState(initiallyShowEnded);

  return (
    <FeatureFlagsCard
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
export const renderFlagsCard = (
  scopes: string[] = WRITER,
  { showEnded = false }: { showEnded?: boolean } = {},
) => renderScreen(<Card initiallyShowEnded={showEnded} />, scopes);
