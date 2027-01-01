import type { User } from '@/api-client';
import { getAuditDisplayName } from '@/lib/detail';

/**
 * The name to write for the person, or the service account, that made a change. A user the
 * API names by nothing but an id is left out rather than written as that id, which says
 * nothing to the reader, and the system user reads as Kaiten.
 */
export function authorNameOf(user: User): string | undefined {
  const name = getAuditDisplayName({ actor: user });

  return name && name !== user.id ? name : undefined;
}
