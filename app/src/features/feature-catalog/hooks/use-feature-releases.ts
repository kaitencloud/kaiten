import { useMemo } from 'react';
import { useOrganizationReleases } from './use-organization-releases';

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
 * The Releases of the organization that a change of stage can name, read as
 * `useOrganizationReleases` reads them. Naming one is optional, so nothing waits on them.
 */
export function useFeatureReleases(): FeatureReleases {
  const { releases: read, retry, state } = useOrganizationReleases();
  const releases = useMemo(
    () => read?.map(({ slug, version }) => ({ slug, version })) ?? NO_RELEASES,
    [read],
  );

  if (state !== 'ready') {
    return { releases: NO_RELEASES, retry, state };
  }

  return { releases, retry, state: releases.length === 0 ? 'empty' : 'ready' };
}
