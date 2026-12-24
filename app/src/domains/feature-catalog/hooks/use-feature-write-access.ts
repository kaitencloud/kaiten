import { useGrantedScopes } from '@/hooks/use-granted-scopes';
import {
  type ApiOperationId,
  OPERATION_SCOPES,
} from '@/lib/api/operation-scopes.gen';
import { hasScope } from '@/lib/granted-scopes';

// What writing a Feature is: every operation that changes one. Each takes its scope from the
// generated table, so a rename of an operation is a type error and a scope the API gains for
// one of them is asked for here.
const FEATURE_WRITE_OPERATIONS = [
  'createFeature',
  'updateFeature',
  'deleteFeature',
  'changeFeatureStage',
  'linkFeatureToFlag',
  'unlinkFeatureFromFlag',
  'linkFeatureToEntitlement',
  'unlinkFeatureFromEntitlement',
  'linkFeatureToRelease',
  'unlinkFeatureFromRelease',
] as const satisfies readonly ApiOperationId[];

/** Whether the session may write a Feature, as far as its scopes say, and whether they are known yet. */
type FeatureWriteAccess = {
  allowed: boolean;
  /** The token is still being read: `allowed` is not an answer yet. */
  isPending: boolean;
};

/**
 * Whether the signed-in session holds the scopes that writing a Feature takes: false while
 * the token is being read, and true when the token does not say which scopes it carries
 * (the API then has the last word, with a 403 the screens show). The controls that lead to
 * a write are not drawn while it is pending or when it refuses, and a dialog opened by its
 * address leaves when it does (`useLeaveRestrictedDialog`). This is display only: the API
 * checks the scope of every call.
 */
export function useFeatureWriteAccess(): FeatureWriteAccess {
  const { isPending, scopes } = useGrantedScopes();
  const allowed =
    !isPending &&
    FEATURE_WRITE_OPERATIONS.every((operation) =>
      OPERATION_SCOPES[operation].every((scope) => hasScope(scopes, scope)),
    );

  return { allowed, isPending };
}
