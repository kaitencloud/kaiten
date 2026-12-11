import { handleGetDashboardSummary } from '@/api-client/msw.gen';
import { problemJson } from './handler-factory';

/**
 * What the API answers to a session that lacks a scope of the dashboard summary
 * (it needs `read:customers`, `read:instances` and `read:licenses` together): a
 * 403 that names the first one missing. It stands where nothing declares the
 * summary, so that a page that adds the standing to its list, with a token that
 * says nothing of its scopes, reads as the session of a person who may not read
 * the summary does: the list works and leaves the standing out.
 */
export const dashboardSummaryRefusal = () =>
  handleGetDashboardSummary(() =>
    problemJson(
      403,
      'missing required scope: read:customers',
      'Auth.MissingScope',
    ),
  );
