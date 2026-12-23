import { delay, HttpResponse } from 'msw';
import type { Feature, FeatureFlag, FeatureFlagLink } from '@/api-client';
import {
  handleListFeatureLinkedFlags,
  handleListFeatures,
} from '@/api-client/msw.gen';
import {
  buildFeature,
  buildFeatureFlagLink,
} from './storybook-feature-catalog-fixtures';

/** The Features the stories of a flag's page and of an entitlement's page link to their object. */
export const CHECKOUT = buildFeature({
  name: 'New checkout',
  slug: 'new-checkout',
  stage: 'BETA',
});

export const REPORT_EXPORTS = buildFeature({
  name: 'Report exports',
  slug: 'report-exports',
  stage: 'GA',
});

export const TEAM_WORKSPACES = buildFeature({
  name: 'Team workspaces',
  slug: 'team-workspaces',
  stage: 'ALPHA',
});

export const LEGACY_IMPORTER = buildFeature({
  name: 'Legacy importer',
  slug: 'legacy-importer',
  stage: 'DEPRECATED',
});

/** A name too long for the card: it wraps inside the row, with its stage under it. */
export const LONG_NAME_FEATURE = buildFeature({
  name: 'A feature whose name is so long that it has to wrap inside its row rather than push the stage out of the card of a phone',
  slug: 'a-feature-whose-name-is-so-long',
  stage: 'GA',
});

/** Eight Features, which the card of an entitlement folds after five. */
export const MANY_FEATURES: Feature[] = [
  CHECKOUT,
  REPORT_EXPORTS,
  TEAM_WORKSPACES,
  LEGACY_IMPORTER,
  ...['Audit log', 'Single sign-on', 'Data residency', 'Custom domains'].map(
    (name) =>
      buildFeature({
        name,
        slug: name.toLowerCase().replaceAll(' ', '-'),
        stage: 'GA',
      }),
  ),
];

/** The list of Features narrowed by a flag, an entitlement or a release answers `features`. */
export const linkedFeaturesHandlers = (features: Feature[]) => [
  handleListFeatures(() =>
    HttpResponse.json({ hasMore: false, items: features }),
  ),
];

/** The read that never comes back: the card is drawn while it waits. */
export const slowLinkedFeaturesHandlers = () => [
  handleListFeatures(async () => {
    await delay('infinite');

    return HttpResponse.json({ hasMore: false, items: [] });
  }),
];

/** The read that fails with the API's words. */
export const failedLinkedFeaturesHandlers = () => [
  handleListFeatures(() =>
    HttpResponse.json(
      { code: 'UNAVAILABLE', detail: 'Features are down.', status: 503 },
      { status: 503 },
    ),
  ),
];

/** The links of a Feature answer one live link to `flag`, with `role`: what a flag's page reads the role from. */
export const linkedFlagHandlers = (
  flag: FeatureFlag,
  role: FeatureFlagLink['role'] = null,
) => [
  handleListFeatureLinkedFlags(() =>
    HttpResponse.json([
      buildFeatureFlagLink({
        flag: { id: flag.id, name: flag.name, slug: flag.slug ?? '' },
        role,
      }),
    ]),
  ),
];
