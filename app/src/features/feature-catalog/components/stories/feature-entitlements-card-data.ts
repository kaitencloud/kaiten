import { HttpResponse } from 'msw';
import type { Entitlement, FeatureEntitlementLink } from '@/api-client';
import {
  handleListEntitlements,
  handleListFeatureLinkedEntitlements,
} from '@/api-client/msw.gen';
import {
  buildEntitlement,
  buildFeatureEntitlementLink,
} from '@/test-fixtures/storybook-feature-catalog-fixtures';
import { unavailable } from './feature-story-data';

// Dates at noon, so that no zone moves a link to the day before or after.
const at = (day: string) => `${day}T12:00:00.000Z`;

const LONG_NAME =
  'An entitlement whose name is so long that it has to wrap inside its cell rather than push the table wider than the card of a phone';
const LONG_SLUG =
  'an-entitlement-whose-name-is-so-long-that-it-has-to-wrap-inside-its-cell';

/** The entitlements of the organization: four linked to the Feature of the stories, the others free. */
export const STORY_ENTITLEMENTS: Entitlement[] = [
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
  // A combined entitlement is never granted, so a Feature cannot be linked to it.
  {
    ...buildEntitlement({ name: 'Total usage', slug: 'total-usage' }),
    usageSource: 'COMBINED_USAGE',
  },
  buildEntitlement({ name: LONG_NAME, slug: LONG_SLUG }),
];

const entitlementLink = (slug: string, day: string) => {
  const entitlement = STORY_ENTITLEMENTS.find((known) => known.slug === slug);

  return buildFeatureEntitlementLink({
    entitlement: {
      id: entitlement?.id,
      name: entitlement?.name,
      slug,
      type: entitlement?.type,
    },
    linkedAt: at(day),
  });
};

/** One of each type, newest link first. */
export const LIVE_LINKS: FeatureEntitlementLink[] = [
  entitlementLink('ai-credits', '2026-03-08'),
  entitlementLink('audit-retention', '2026-03-07'),
  entitlementLink('single-sign-on', '2026-03-04'),
  entitlementLink('seats', '2026-03-03'),
];

/** A link someone unlinked, and one whose entitlement was deleted. */
export const ENDED_LINKS: FeatureEntitlementLink[] = [
  buildFeatureEntitlementLink({
    ended: { as: 'UNLINKED', at: at('2026-02-20') },
    entitlement: { name: 'Import rows', slug: 'import-rows' },
    linkedAt: at('2026-02-10'),
  }),
  buildFeatureEntitlementLink({
    ended: { as: 'DELETED', at: at('2026-02-25') },
    entitlement: { id: null, name: 'Import quota', slug: 'import-quota' },
    linkedAt: at('2026-01-21'),
  }),
];

/** A long name in a link. */
export const LONG_NAME_LINK = entitlementLink(LONG_SLUG, '2026-03-09');

/**
 * What the links of the Feature and the entitlements of the organization answer: the live links,
 * with the ended ones after them when the read asks for them.
 */
export function entitlementCardHandlers({
  ended = ENDED_LINKS,
  entitlements = STORY_ENTITLEMENTS,
  links = LIVE_LINKS,
}: {
  ended?: FeatureEntitlementLink[];
  entitlements?: Entitlement[];
  links?: FeatureEntitlementLink[];
} = {}) {
  return [
    handleListFeatureLinkedEntitlements(({ request }) =>
      HttpResponse.json(
        new URL(request.url).searchParams.get('includeEnded') === 'true'
          ? [...links, ...ended]
          : links,
      ),
    ),
    handleListEntitlements(() =>
      HttpResponse.json({ hasMore: false, items: entitlements }),
    ),
  ];
}

/** The links cannot be read. */
export const failedEntitlementLinks = () =>
  handleListFeatureLinkedEntitlements(() =>
    unavailable('The links could not be read.'),
  );

/** The entitlements of the organization cannot be read. */
export const failedEntitlements = () =>
  handleListEntitlements(() =>
    unavailable('The entitlements could not be read.'),
  );
