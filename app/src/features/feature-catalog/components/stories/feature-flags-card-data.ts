import { HttpResponse } from 'msw';
import type { FeatureFlag, FeatureFlagLink } from '@/api-client';
import {
  handleGetFeatureFlags,
  handleListFeatureLinkedFlags,
} from '@/api-client/msw.gen';
import {
  buildFeatureFlag,
  buildFeatureFlagLink,
} from '@/test-fixtures/storybook-feature-catalog-fixtures';
import { unavailable } from './feature-story-data';

// Dates at noon, so that no zone moves a link to the day before or after.
const at = (day: string) => `${day}T12:00:00.000Z`;

/** The flags of the organization: five linked to the Feature of the stories, two that are free. */
export const STORY_FLAGS: FeatureFlag[] = [
  buildFeatureFlag({ name: 'Checkout gate', slug: 'checkout-gate' }),
  buildFeatureFlag({
    metadata: { stage: 'public_beta' },
    name: 'Checkout rollout',
    slug: 'checkout-rollout',
    type: 'string',
  }),
  buildFeatureFlag({
    metadata: { stage: 'private_beta' },
    name: 'Checkout experiment',
    slug: 'checkout-experiment',
    type: 'number',
  }),
  buildFeatureFlag({ name: 'Checkout kill switch', slug: 'checkout-kill' }),
  buildFeatureFlag({
    metadata: { stage: 'limited_preview' },
    name: 'Checkout banner',
    slug: 'checkout-banner',
    type: 'object',
  }),
  buildFeatureFlag({ name: 'Import wizard', slug: 'import-wizard' }),
  buildFeatureFlag({ name: 'Dark theme toggle', slug: 'dark-theme-toggle' }),
  buildFeatureFlag({
    name: 'A flag whose name is so long that it has to wrap inside its cell rather than push the table wider than the card of a phone',
    slug: 'a-flag-whose-name-is-so-long-that-it-has-to-wrap-inside-its-cell',
  }),
];

const flagLink = (
  slug: string,
  role: FeatureFlagLink['role'],
  day: string,
) => {
  const flag = STORY_FLAGS.find((known) => known.slug === slug);

  return buildFeatureFlagLink({
    flag: { id: flag?.id, name: flag?.name, slug, type: flag?.type },
    linkedAt: at(day),
    role,
  });
};

/** Every role, and none, newest link first. */
export const LIVE_LINKS: FeatureFlagLink[] = [
  flagLink('checkout-banner', null, '2026-03-08'),
  flagLink('checkout-kill', 'KILL_SWITCH', '2026-03-07'),
  flagLink('checkout-experiment', 'AB_TEST', '2026-03-06'),
  flagLink('checkout-rollout', 'ROLLOUT', '2026-03-04'),
  flagLink('checkout-gate', 'GATING', '2026-03-03'),
];

/** A link someone unlinked, and one whose flag was deleted. */
export const ENDED_LINKS: FeatureFlagLink[] = [
  buildFeatureFlagLink({
    ended: { as: 'UNLINKED', at: at('2026-02-20') },
    flag: { name: 'Import wizard', slug: 'import-wizard' },
    linkedAt: at('2026-02-10'),
    role: 'ROLLOUT',
  }),
  buildFeatureFlagLink({
    ended: { as: 'DELETED', at: at('2026-02-25') },
    flag: { id: null, name: 'Legacy importer', slug: 'legacy-importer' },
    linkedAt: at('2026-01-21'),
    role: 'GATING',
  }),
];

/** A long name in a link. */
export const LONG_NAME_LINK = flagLink(
  'a-flag-whose-name-is-so-long-that-it-has-to-wrap-inside-its-cell',
  'GATING',
  '2026-03-09',
);

/**
 * What the links of the Feature and the flags of the organization answer: the live links, with
 * the ended ones after them when the read asks for them.
 */
export function flagCardHandlers({
  ended = ENDED_LINKS,
  flags = STORY_FLAGS,
  links = LIVE_LINKS,
}: {
  ended?: FeatureFlagLink[];
  flags?: FeatureFlag[];
  links?: FeatureFlagLink[];
} = {}) {
  return [
    handleListFeatureLinkedFlags(({ request }) =>
      HttpResponse.json(
        new URL(request.url).searchParams.get('includeEnded') === 'true'
          ? [...links, ...ended]
          : links,
      ),
    ),
    handleGetFeatureFlags(() =>
      HttpResponse.json({ hasMore: false, items: flags }),
    ),
  ];
}

/** The links cannot be read. */
export const failedLinks = () =>
  handleListFeatureLinkedFlags(() =>
    unavailable('The links could not be read.'),
  );

/** The flags of the organization cannot be read. */
export const failedFlags = () =>
  handleGetFeatureFlags(() => unavailable('The flags could not be read.'));
