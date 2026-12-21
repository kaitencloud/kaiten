import { useGrantedScopes } from '@/hooks/use-granted-scopes';
import { hasScope } from '@/lib/granted-scopes';

/**
 * Whether the signed-in session holds the scopes of a read, as far as its token says, and
 * whether the token is read yet. A read the session may not make is not asked for.
 */
export function useMayRead(scopes: readonly string[]) {
  const { isPending, scopes: granted } = useGrantedScopes();

  return {
    mayRead: !isPending && scopes.every((scope) => hasScope(granted, scope)),
    scopesPending: isPending,
  };
}
