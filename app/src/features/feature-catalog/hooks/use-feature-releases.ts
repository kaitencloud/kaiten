import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useGrantedScopes } from '@/hooks/use-granted-scopes';
import { allReleasesOptions } from '@/lib/api/all-pages-query-options';
import { OPERATION_SCOPES } from '@/lib/api/operation-scopes.gen';
import { hasScope } from '@/lib/granted-scopes';

/** A Release a change of stage can name: the API takes its slug, and a person its version. */
export type FeatureReleaseChoice = { slug: string; version: string };

/** What the dialog of a change of stage has to say about the Releases it offers. */
type FeatureReleases = {
  /** Asks again after a failure. */
  retry: () => void;
  /** The Releases that have a slug, in the order the API lists them, once they are read. */
  releases: readonly FeatureReleaseChoice[];
  /**
   * `needsScope`: the session may not list Releases, so none is read. `loading` and `failed`
   * are the read on its way and refused. `empty`: the organization has no Release to name.
   */
  state: 'empty' | 'failed' | 'loading' | 'needsScope' | 'ready';
};

const NO_RELEASES: readonly FeatureReleaseChoice[] = [];

/**
 * The Releases of the organization that a change of stage can name. Naming one is optional,
 * so nothing waits on them: the read does not suspend, is not retried behind the dialog and
 * is made only for a session whose token holds the scope of listing Releases, which a token
 * made for the Features alone does not. A Release with no slug cannot be named, since the
 * API takes the slug, so it is not offered.
 */
export function useFeatureReleases(): FeatureReleases {
  const { isPending: scopesPending, scopes } = useGrantedScopes();
  const mayList =
    !scopesPending &&
    OPERATION_SCOPES.listReleases.every((scope) => hasScope(scopes, scope));
  const { data, isError, refetch } = useQuery({
    ...allReleasesOptions(),
    enabled: mayList,
    retry: false,
  });
  const releases = useMemo(
    () =>
      data
        ? data.items.flatMap(({ slug, version }) =>
            slug ? [{ slug, version }] : [],
          )
        : NO_RELEASES,
    [data],
  );
  const retry = () => void refetch();

  if (!scopesPending && !mayList) {
    return { releases: NO_RELEASES, retry, state: 'needsScope' };
  }
  if (data) {
    return {
      releases,
      retry,
      state: releases.length === 0 ? 'empty' : 'ready',
    };
  }

  return {
    releases: NO_RELEASES,
    retry,
    state: isError ? 'failed' : 'loading',
  };
}
