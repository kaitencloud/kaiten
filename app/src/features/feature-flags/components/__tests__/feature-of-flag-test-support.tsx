import { HttpResponse } from 'msw';
import { server } from '@/__tests__/msw-server';
import type { Feature, FeatureFlag, FeatureFlagLink } from '@/api-client';
import {
  handleLinkFeatureToFlag,
  handleListFeatureLinkedFlags,
  handleListFeatures,
  handleUnlinkFeatureFromFlag,
} from '@/api-client/msw.gen';
import {
  buildFeature,
  buildFeatureFlag,
  buildFeatureFlagLink,
} from '../../../../../e2e/app/_support/fixtures';

/**
 * What the tests of the page of a flag share: a flag, the Features of an organization, and an API
 * that holds which Feature the flag serves and with what role, and records what was written.
 */

export const WRITER = ['read:features', 'write:features', 'read:feature_flags'];
export const READER = ['read:features', 'read:feature_flags'];

export const FLAG: FeatureFlag = buildFeatureFlag({
  name: 'Checkout gate',
  slug: 'checkout-gate',
});

export const CHECKOUT = buildFeature({
  name: 'New checkout',
  slug: 'new-checkout',
  stage: 'BETA',
});
export const EXPORTS = buildFeature({
  name: 'Report exports',
  slug: 'report-exports',
  stage: 'GA',
});
export const RETIRED = buildFeature({
  name: 'Retired importer',
  slug: 'retired-importer',
  stage: 'ARCHIVED',
});

export type Served = {
  /** Each write to a link: the verb, the Feature, the flag, and the body as sent (`''` for none). */
  writes: Array<{
    body: string;
    feature: string;
    flag: string;
    method: 'DELETE' | 'PUT';
  }>;
  /** The `flag` of each list of Features asked for: null for the whole list. */
  featureReads: Array<string | null>;
};

type ServeOptions = {
  catalogue?: Feature[];
  /** The role of the link the flag has. */
  role?: FeatureFlagLink['role'];
  /** The Feature the flag serves, if it serves one. */
  serving?: Feature | null;
};

/**
 * Serves the Features and the link of the flag, and accepts the writes, changing what the next
 * reads give. A test overrides what it wants to refuse with `server.use`.
 */
export function serveFeatureOfFlag({
  catalogue = [CHECKOUT, EXPORTS, RETIRED],
  role = null,
  serving = null,
}: ServeOptions = {}): Served {
  const served: Served = { featureReads: [], writes: [] };
  let held: { feature: Feature; role: FeatureFlagLink['role'] } | null = serving
    ? { feature: serving, role }
    : null;
  const linkOf = (linked: NonNullable<typeof held>) =>
    buildFeatureFlagLink({
      flag: { id: FLAG.id, name: FLAG.name, slug: FLAG.slug!, type: FLAG.type },
      role: linked.role,
    });
  server.use(
    handleListFeatures(({ request }) => {
      const flag = new URL(request.url).searchParams.get('flag');
      served.featureReads.push(flag);
      const items =
        flag === null ? catalogue : held === null ? [] : [held.feature];

      return HttpResponse.json({ hasMore: false, items });
    }),
    handleListFeatureLinkedFlags(({ params }) =>
      HttpResponse.json(
        held?.feature.slug === String(params.featureSlug) ? [linkOf(held)] : [],
      ),
    ),
    handleLinkFeatureToFlag(async ({ params, request }) => {
      const slug = String(params.featureSlug);
      const text = await request.text();
      const body = text === '' ? {} : (JSON.parse(text) as { role?: string });
      served.writes.push({
        body: text,
        feature: slug,
        flag: String(params.featureFlagSlug),
        method: 'PUT',
      });
      const feature = catalogue.find((known) => known.slug === slug)!;
      held = {
        feature,
        role: (body.role as FeatureFlagLink['role']) ?? null,
      };

      return HttpResponse.json(linkOf(held));
    }),
    handleUnlinkFeatureFromFlag(({ params }) => {
      served.writes.push({
        body: '',
        feature: String(params.featureSlug),
        flag: String(params.featureFlagSlug),
        method: 'DELETE',
      });
      held = null;

      return new HttpResponse(null, { status: 204 });
    }),
  );

  return served;
}
