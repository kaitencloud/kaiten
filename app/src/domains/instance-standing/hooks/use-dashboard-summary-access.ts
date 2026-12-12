import { useGrantedScopes } from '@/hooks/use-granted-scopes';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { hasScope } from '@/lib/granted-scopes';

export type DashboardSummaryAccess = {
  /** Whether the session holds every scope the summary needs, as far as its token says. */
  allowed: boolean;
  /** Whether the token is still being read, so that `allowed` is not an answer yet. */
  isPending: boolean;
};

/**
 * Whether the signed-in session may read `GET /dashboard/summary`. The API
 * answers 403 unless the session holds `read:customers`, `read:instances` and
 * `read:licenses` together (`OPERATION_SCOPES.getDashboardSummary`): a session
 * with only some of them can list its instances and must not be sent to a
 * request that is refused.
 *
 * `allowed` is false while the token is being read. When the token does not say
 * which scopes it carries it is true, and a refusal of the API is the answer.
 */
export function useDashboardSummaryAccess(): DashboardSummaryAccess {
  const { isPending, scopes } = useGrantedScopes();

  return {
    allowed:
      !isPending &&
      OPERATION_SCOPES.getDashboardSummary.every((scope) =>
        hasScope(scopes, scope),
      ),
    isPending,
  };
}
