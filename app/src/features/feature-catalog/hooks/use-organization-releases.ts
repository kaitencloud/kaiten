import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useMayRead } from '@/hooks/use-may-read';
import { allReleasesOptions } from '@/lib/api/all-pages-query-options';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import {
  type OrganizationReadState,
  organizationReadState,
} from '../utils/feature-links';

/**
 * A Release a person can name: the API takes its slug, a person reads its version, and its id
 * says which Release a link is to.
 */
export type OrganizationRelease = { id: string; slug: string; version: string };

/** What a screen of a Feature knows of the Releases of the organization. */
type OrganizationReleases = {
  /** Why the read failed, when it did. */
  error: unknown;
  /** The Releases that have a slug, in the order the API lists them, once they are read. */
  releases: readonly OrganizationRelease[] | undefined;
  /** Asks again after a failure. */
  retry: () => void;
  state: OrganizationReadState;
};

/**
 * The Releases of the organization, the newest first as the API lists them. The read is
 * secondary: nothing waits on it, it is not retried behind what draws it, and it is made only
 * for a session whose token holds the scope of listing Releases, which a token made for the
 * Features alone does not. `enabled` is off for a screen that has no use for them. A Release
 * with no slug cannot be named, since the API takes the slug, so it is not offered.
 */
export function useOrganizationReleases({
  enabled = true,
}: { enabled?: boolean } = {}): OrganizationReleases {
  const { mayRead, scopesPending } = useMayRead(OPERATION_SCOPES.listReleases);
  const { data, error, isError, refetch } = useQuery({
    ...allReleasesOptions(),
    enabled: enabled && mayRead,
    retry: false,
  });
  const state = organizationReadState({
    hasData: data !== undefined,
    isError,
    mayRead,
    scopesPending,
  });
  const releases = useMemo(
    () =>
      data?.items.flatMap(({ id, slug, version }) =>
        slug ? [{ id, slug, version }] : [],
      ),
    [data],
  );

  return {
    error,
    releases: state === 'ready' ? releases : undefined,
    retry: () => void refetch(),
    state,
  };
}
