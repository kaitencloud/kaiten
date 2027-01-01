import { HttpResponse } from 'msw/http';
import {
  handleGetFeatureFlags,
  handleListEntitlements,
  handleListFeatureLinkedEntitlements,
  handleListFeatureLinkedFlags,
  handleListFeatureLinkedReleases,
  handleListFeatures,
  handleListReleases,
} from '@/api-client/msw.gen';

/**
 * What the reads of a Feature's links answer when no model of the Features is served beside the
 * page that asks: nothing is linked. A page of a flag, an entitlement or a Release asks which
 * Features are linked to it, and the page of a Feature asks what it is linked to, so that each
 * still draws when the others are not part of its world.
 */

/**
 * `GET /features` narrowed by a flag, an entitlement or a Release: an empty page. The list with
 * no such filter is not answered here, so that a page that reads every Feature still declares
 * them.
 */
export const emptyLinkedFeaturesRead = () =>
  handleListFeatures(({ request }) => {
    const query = new URL(request.url).searchParams;
    if (
      !query.get('flag') &&
      !query.get('entitlement') &&
      !query.get('release')
    ) {
      return undefined;
    }

    return HttpResponse.json({ hasMore: false, items: [] });
  });

/**
 * The flags of the organization: none. The card of a Feature's flags reads them, when the session may,
 * for the beta stage of each flag it is linked to and for the flags a new link can be made to.
 */
export const emptyFlagsRead = () =>
  handleGetFeatureFlags(() => HttpResponse.json({ hasMore: false, items: [] }));

/**
 * The entitlements of the organization: none. The card of a Feature's entitlements reads them, when
 * the session may, for the entitlements a new link can be made to.
 */
export const emptyEntitlementsRead = () =>
  handleListEntitlements(() =>
    HttpResponse.json({ hasMore: false, items: [] }),
  );

/**
 * The Releases of the organization: none. The card of a Feature's Releases reads them, when the
 * session may link one, for the Releases a new link can be made to.
 */
export const emptyReleasesRead = () =>
  handleListReleases(() => HttpResponse.json({ hasMore: false, items: [] }));

/**
 * The seven reads, for the network of the unit tests and of the stories, which a test or a story
 * that declares its own answer replaces.
 */
export const emptyFeatureLinkReads = () => [
  handleListFeatureLinkedFlags(() => HttpResponse.json([])),
  handleListFeatureLinkedEntitlements(() => HttpResponse.json([])),
  handleListFeatureLinkedReleases(() => HttpResponse.json([])),
  emptyLinkedFeaturesRead(),
  emptyFlagsRead(),
  emptyEntitlementsRead(),
  emptyReleasesRead(),
];
