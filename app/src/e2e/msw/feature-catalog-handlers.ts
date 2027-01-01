import { HttpResponse } from 'msw/http';
import {
  handleChangeFeatureStage,
  handleCreateFeature,
  handleDeleteFeature,
  handleGetFeature,
  handleListFeatureHistory,
  handleListFeatures,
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
  checkStageChangeBody,
} from '../../../e2e/app/_support/model/feature-catalog-checks';
import {
  checkHistoryQuery,
  checkListQuery,
  featureHistoryQueryOf,
  featureListQueryOf,
} from '../../../e2e/app/_support/model/feature-catalog-queries';
import { withErrorHandling } from './handler-factory';
import { noop, type PersistMswState } from './persistence';

const FAILED = 'Unexpected Feature catalogue mock error';

/**
 * The API's check of the scope an operation needs. It comes after the schema
 * has read the request, which is the framework's, and before anything the
 * operation itself decides (a missing Feature, a conflict, a cursor, a blank
 * note): a token that says what it carries must carry it (`read:features` or
 * `write:features`). A request with no token, or a token that says nothing of
 * its scopes, is served.
 */
function requireScope(request: Request, operation: FeatureCatalogOperation) {
  const token = request.headers
    .get('Authorization')
    ?.match(/^Bearer (.+)$/)?.[1];
  const granted = decodeGrantedScopes(token);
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
 * The seven operations of the Features, answered by their model. A refusal of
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
          const result = model.changeFeatureStage(params.featureSlug, body);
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
  ];
};
