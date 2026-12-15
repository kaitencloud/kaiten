import { HttpResponse } from 'msw/http';
import {
  handleGetBillingCapabilities,
  handleGetDashboardSummary,
  handleListVouchers,
} from '@/api-client/msw.gen';
import type { FeatureFlagAppModel } from '../../../e2e/app/_support/model/feature-flag-app-model';
import {
  ALL_BILLING_FEATURES,
  billingCapabilities,
} from '../../../e2e/app/_support/model/billing-capabilities';
import { asFallback, problemJson, statusForError } from './handler-factory';

function refusal(error: unknown) {
  const status = statusForError(error);
  return problemJson(
    status,
    'Optional flag reading unavailable',
    status === 403 ? 'Auth.MissingScope' : 'UNAVAILABLE',
  );
}

/** Optional catalogue readings for an isolated flag scenario; installed owners take precedence. */
export function featureFlagReadingHandlers(model: FeatureFlagAppModel) {
  if (!model.listReadings) return [];
  return [
    asFallback(
      handleGetBillingCapabilities({
        body: billingCapabilities({
          enabled: model.listReadings.billingEnabled,
          features: ALL_BILLING_FEATURES,
        }),
      }),
    ),
    asFallback(
      handleGetDashboardSummary(({ request }) => {
        try {
          return HttpResponse.json(
            model.getListSummary(
              new URL(request.url).searchParams.get('range'),
            ),
          );
        } catch (error) {
          return refusal(error);
        }
      }),
    ),
    asFallback(
      handleListVouchers(() => {
        try {
          return HttpResponse.json({
            hasMore: false,
            items: model.listVouchers(),
          });
        } catch (error) {
          return refusal(error);
        }
      }),
    ),
  ];
}
