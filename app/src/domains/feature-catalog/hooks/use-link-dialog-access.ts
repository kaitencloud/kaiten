import type { ActionAccess } from '@/domains/billing';
import { useMayRead } from '@/hooks/use-may-read';
import { useFeatureWriteAccess } from './use-feature-write-access';

/**
 * Whether the session may use a dialog that links: it writes a Feature, and it reads the objects
 * the picker offers, which `readScopes` names. A card offers no button otherwise, and the dialog
 * opened by its address says so and leaves. Pending while the token is being read.
 */
export function useLinkDialogAccess(
  readScopes: readonly string[],
): ActionAccess {
  const write = useFeatureWriteAccess();
  const read = useMayRead(readScopes);

  return {
    allowed: write.allowed && read.mayRead,
    isPending: write.isPending || read.scopesPending,
  };
}
