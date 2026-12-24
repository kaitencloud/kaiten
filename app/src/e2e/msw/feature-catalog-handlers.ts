import { HttpResponse } from 'msw/http';
import {
  handleChangeFeatureStage,
  handleCreateFeature,
  handleDeleteFeature,
  handleGetFeature,
  handleGetFeatureFlags,
  handleLinkFeatureToEntitlement,
  handleLinkFeatureToFlag,
  handleLinkFeatureToRelease,
  handleListFeatureHistory,
  handleListFeatureLinkedEntitlements,
  handleListEntitlements,
  handleListFeatureLinkedFlags,
  handleListFeatureLinkedReleases,
  handleListFeatures,
  handleUnlinkFeatureFromEntitlement,
  handleUnlinkFeatureFromFlag,
  handleUnlinkFeatureFromRelease,
  handleUpdateFeature,
} from '@/api-client/msw.gen';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { decodeGrantedScopes, hasScope } from '@/lib/scope-claims';
import { BillingProblem } from '../../../e2e/app/_support/model/billing-problem';
import type {
  FeatureCatalogAppModel,
  FeatureCatalogOperation,
} from '../../../e2e/app/_support/model/feature-catalog-app-model';
import {
  checkFeatureBody,
  checkFlagLinkBody,
  checkStageChangeBody,
} from '../../../e2e/app/_support/model/feature-catalog-checks';
import {
  checkHistoryQuery,
  checkLinkListQuery,
  checkListQuery,
  featureHistoryQueryOf,
  featureListQueryOf,
  linkListQueryOf,
} from '../../../e2e/app/_support/model/feature-catalog-queries';
import { asFallback, withErrorHandling } from './handler-factory';
import { noop, type PersistMswState } from './persistence';

const FAILED = 'Unexpected Feature catalogue mock error';

const emptyPage = { body: { hasMore: false, items: [] } };

/** What the token of a request says it may do: null when there is none, or it says nothing. */
function grantedScopesOf(request: Request) {
  const token = request.headers
    .get('Authorization')
    ?.match(/^Bearer (.+)$/)?.[1];

  return decodeGrantedScopes(token);
}

/**
 * The API's check of the scope an operation needs. It comes after the schema
 * has read the request, which is the framework's, and before anything the
 * operation itself decides (a missing Feature, a conflict, a cursor, a blank
 * note): a token that says what it carries must carry it (`read:features` or
 * `write:features`). A request with no token, or a token that says nothing of
 * its scopes, is served.
 */
function requireScope(request: Request, operation: FeatureCatalogOperation) {
  const granted = grantedScopesOf(request);
  for (const scope of OPERATION_SCOPES[operation]) {
    if (!hasScope(granted, scope)) {
      throw new BillingProblem(
        403,
        'Auth.MissingScope',
        `missing required scope: ${scope}`,
      );
    }
  }
}

/**
 * The sixteen operations of the Features, those of their links to flags, to entitlements and to
 * Releases included, answered by their model. A refusal of
 * the model is a problem document with its code, and the state is saved after
 * a write, and after a call that met a refusal a spec armed, whose countdown
 * is part of it.
 */
export const featureCatalogHandlers = (
  model: FeatureCatalogAppModel,
  persist: PersistMswState = noop,
) => {
  // A read changes nothing but the countdown of a refusal a spec armed for it.
  const afterRead = (operation: FeatureCatalogOperation) => {
    if (model.isArmed(operation)) {
      persist();
    }
  };

  return [
    handleListFeatures(
      withErrorHandling(
        FAILED,
        ({ request }) => {
          const query = featureListQueryOf(new URL(request.url).searchParams);
          checkListQuery(query);
          requireScope(request, 'listFeatures');
          const page = model.listFeatures(query);
          afterRead('listFeatures');

          return HttpResponse.json(page);
        },
        persist,
      ),
    ),
    handleCreateFeature(
      withErrorHandling(
        FAILED,
        async ({ request }) => {
          const body = await request.json();
          checkFeatureBody(body);
          requireScope(request, 'createFeature');
          const feature = model.createFeature(body);
          persist();

          return HttpResponse.json(feature, { status: 201 });
        },
        persist,
      ),
    ),
    handleGetFeature(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          requireScope(request, 'getFeature');
          const feature = model.getFeature(params.featureSlug);
          afterRead('getFeature');

          return HttpResponse.json(feature);
        },
        persist,
      ),
    ),
    handleUpdateFeature(
      withErrorHandling(
        FAILED,
        async ({ params, request }) => {
          const body = await request.json();
          checkFeatureBody(body);
          requireScope(request, 'updateFeature');
          const feature = model.updateFeature(params.featureSlug, body);
          persist();

          return HttpResponse.json(feature);
        },
        persist,
      ),
    ),
    handleDeleteFeature(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          requireScope(request, 'deleteFeature');
          model.deleteFeature(params.featureSlug);
          persist();

          return new HttpResponse(null, { status: 204 });
        },
        persist,
      ),
    ),
    handleChangeFeatureStage(
      withErrorHandling(
        FAILED,
        async ({ params, request }) => {
          const body = await request.json();
          checkStageChangeBody(body);
          requireScope(request, 'changeFeatureStage');
          // A warning names deployment zones only to a caller that may read them.
          const result = model.changeFeatureStage(params.featureSlug, body, {
            zonesReadable: hasScope(
              grantedScopesOf(request),
              'read:deployment_zones',
            ),
          });
          persist();

          return HttpResponse.json(result);
        },
        persist,
      ),
    ),
    handleListFeatureHistory(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          const query = featureHistoryQueryOf(
            new URL(request.url).searchParams,
          );
          checkHistoryQuery(query);
          requireScope(request, 'listFeatureHistory');
          const page = model.listFeatureHistory(params.featureSlug, query);
          afterRead('listFeatureHistory');

          return HttpResponse.json(page);
        },
        persist,
      ),
    ),
    handleListFeatureLinkedFlags(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          const query = linkListQueryOf(new URL(request.url).searchParams);
          checkLinkListQuery(query);
          requireScope(request, 'listFeatureLinkedFlags');
          const links = model.listFeatureLinkedFlags(params.featureSlug, query);
          afterRead('listFeatureLinkedFlags');

          return HttpResponse.json(links);
        },
        persist,
      ),
    ),
    handleLinkFeatureToFlag(
      withErrorHandling(
        FAILED,
        async ({ params, request }) => {
          // The body may be left out: a link with no role.
          const text = await request.text();
          const body = text === '' ? undefined : JSON.parse(text);
          checkFlagLinkBody(body);
          requireScope(request, 'linkFeatureToFlag');
          const link = model.linkFeatureToFlag(
            params.featureSlug,
            params.featureFlagSlug,
            body,
          );
          persist();

          return HttpResponse.json(link);
        },
        persist,
      ),
    ),
    handleUnlinkFeatureFromFlag(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          requireScope(request, 'unlinkFeatureFromFlag');
          model.unlinkFeatureFromFlag(
            params.featureSlug,
            params.featureFlagSlug,
          );
          persist();

          return new HttpResponse(null, { status: 204 });
        },
        persist,
      ),
    ),
    handleListFeatureLinkedEntitlements(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          const query = linkListQueryOf(new URL(request.url).searchParams);
          checkLinkListQuery(query);
          requireScope(request, 'listFeatureLinkedEntitlements');
          const links = model.listFeatureLinkedEntitlements(
            params.featureSlug,
            query,
          );
          afterRead('listFeatureLinkedEntitlements');

          return HttpResponse.json(links);
        },
        persist,
      ),
    ),
    handleLinkFeatureToEntitlement(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          requireScope(request, 'linkFeatureToEntitlement');
          const link = model.linkFeatureToEntitlement(
            params.featureSlug,
            params.entitlementSlug,
          );
          persist();

          return HttpResponse.json(link);
        },
        persist,
      ),
    ),
    handleUnlinkFeatureFromEntitlement(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          requireScope(request, 'unlinkFeatureFromEntitlement');
          model.unlinkFeatureFromEntitlement(
            params.featureSlug,
            params.entitlementSlug,
          );
          persist();

          return new HttpResponse(null, { status: 204 });
        },
        persist,
      ),
    ),
    handleListFeatureLinkedReleases(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          const query = linkListQueryOf(new URL(request.url).searchParams);
          checkLinkListQuery(query);
          requireScope(request, 'listFeatureLinkedReleases');
          const links = model.listFeatureLinkedReleases(
            params.featureSlug,
            query,
          );
          afterRead('listFeatureLinkedReleases');

          return HttpResponse.json(links);
        },
        persist,
      ),
    ),
    handleLinkFeatureToRelease(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          requireScope(request, 'linkFeatureToRelease');
          const link = model.linkFeatureToRelease(
            params.featureSlug,
            params.releaseSlug,
          );
          persist();

          return HttpResponse.json(link);
        },
        persist,
      ),
    ),
    handleUnlinkFeatureFromRelease(
      withErrorHandling(
        FAILED,
        ({ params, request }) => {
          requireScope(request, 'unlinkFeatureFromRelease');
          model.unlinkFeatureFromRelease(
            params.featureSlug,
            params.releaseSlug,
          );
          persist();

          return new HttpResponse(null, { status: 204 });
        },
        persist,
      ),
    ),
    // The pickers of a link read the flags and the entitlements, which the models of those
    // answer when the page serves them: without them, there is none to offer.
    asFallback(handleGetFeatureFlags(emptyPage)),
    asFallback(handleListEntitlements(emptyPage)),
  ];
};
