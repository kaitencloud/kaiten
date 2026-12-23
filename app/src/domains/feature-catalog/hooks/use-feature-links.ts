import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  linkFeatureToEntitlementMutation,
  linkFeatureToFlagMutation,
  linkFeatureToReleaseMutation,
  unlinkFeatureFromEntitlementMutation,
  unlinkFeatureFromFlagMutation,
  unlinkFeatureFromReleaseMutation,
} from '@/api-client/@tanstack/react-query.gen';
import { getProblemCode } from '@/domains/billing';
import { isProblemCode, type ProblemCode } from '@/lib/errors';
import {
  invalidateEntitlementLink,
  invalidateFeatureQueries,
  invalidateFlagLink,
  invalidateReleaseChoices,
  invalidateReleaseLink,
} from '../queries';
import { linkRefusalOf } from '../logic/feature-link-refusals';

/** The refusal that says what the screen shows is out of date reads it again, and a Feature that is gone has its page read again too. */
function useRefreshOnRefusal() {
  const queryClient = useQueryClient();

  return async (
    error: unknown,
    featureSlug: string,
    refresh: () => Promise<unknown>,
  ) => {
    const refusal = linkRefusalOf(error);
    if (refusal === null) {
      return;
    }
    await Promise.all([
      refresh(),
      refusal === 'feature'
        ? invalidateFeatureQueries(queryClient, featureSlug)
        : undefined,
    ]);
  };
}

/*
 * The writes to the links of a Feature to the feature flags, the entitlements and the Releases of
 * the organization. Each refreshes what shows the link before it says it is done: the Feature's
 * links of that kind, its timeline, which has a new entry, and the Features narrowed by the
 * flag, the entitlement or the Release. The Feature's own page is left alone, for a link changes
 * nothing it shows. Nothing is optimistic, and none of them toasts: the control that asked says
 * the link was made, or why it was not.
 *
 * A refusal that says what the screen shows is out of date (the Feature, the flag or the Release is
 * gone, the flag is another Feature's, the pair is not linked) refreshes it as well, whether or not
 * the control shows the refusal. One thing is read again and not waited for: the Releases of the
 * organization, after a refusal that says a Release is gone.
 */

/** The link of a Feature to a flag: made, or its role changed; a body that leaves out the role leaves it none. */
export function useLinkFeatureFlag() {
  const queryClient = useQueryClient();
  const refreshOnRefusal = useRefreshOnRefusal();

  return useMutation({
    ...linkFeatureToFlagMutation(),
    onError: (error, { path }) =>
      refreshOnRefusal(error, path.featureSlug, () =>
        invalidateFlagLink(queryClient, path.featureSlug, path.featureFlagSlug),
      ),
    onSuccess: (_link, { path }) =>
      invalidateFlagLink(queryClient, path.featureSlug, path.featureFlagSlug),
  });
}

/** The end of the link of a Feature to a flag, which stays in its history. */
export function useUnlinkFeatureFlag() {
  const queryClient = useQueryClient();
  const refreshOnRefusal = useRefreshOnRefusal();

  return useMutation({
    ...unlinkFeatureFromFlagMutation(),
    onError: (error, { path }) =>
      refreshOnRefusal(error, path.featureSlug, () =>
        invalidateFlagLink(queryClient, path.featureSlug, path.featureFlagSlug),
      ),
    onSuccess: (_none, { path }) =>
      invalidateFlagLink(queryClient, path.featureSlug, path.featureFlagSlug),
  });
}

/** The link of a Feature to an entitlement. */
export function useLinkFeatureEntitlement() {
  const queryClient = useQueryClient();
  const refreshOnRefusal = useRefreshOnRefusal();

  return useMutation({
    ...linkFeatureToEntitlementMutation(),
    onError: (error, { path }) =>
      refreshOnRefusal(error, path.featureSlug, () =>
        invalidateEntitlementLink(
          queryClient,
          path.featureSlug,
          path.entitlementSlug,
        ),
      ),
    onSuccess: (_link, { path }) =>
      invalidateEntitlementLink(
        queryClient,
        path.featureSlug,
        path.entitlementSlug,
      ),
  });
}

/** The end of the link of a Feature to an entitlement, which stays in its history. */
export function useUnlinkFeatureEntitlement() {
  const queryClient = useQueryClient();
  const refreshOnRefusal = useRefreshOnRefusal();

  return useMutation({
    ...unlinkFeatureFromEntitlementMutation(),
    onError: (error, { path }) =>
      refreshOnRefusal(error, path.featureSlug, () =>
        invalidateEntitlementLink(
          queryClient,
          path.featureSlug,
          path.entitlementSlug,
        ),
      ),
    onSuccess: (_none, { path }) =>
      invalidateEntitlementLink(
        queryClient,
        path.featureSlug,
        path.entitlementSlug,
      ),
  });
}

/**
 * The refresh of a refused write to a link with a Release: what `invalidateReleaseLink` reads, and
 * the Releases too when the refusal, by `releaseGone`, says that one is gone. The refusal waits
 * for the first and not for the Releases: it says what it has to without them.
 */
function useRefreshReleaseLink() {
  const queryClient = useQueryClient();

  return (
    error: unknown,
    path: { featureSlug: string; releaseSlug: string },
    releaseGone: ProblemCode,
  ) => {
    if (isProblemCode(getProblemCode(error), releaseGone)) {
      void invalidateReleaseChoices(queryClient);
    }

    return invalidateReleaseLink(
      queryClient,
      path.featureSlug,
      path.releaseSlug,
    );
  };
}

/**
 * Names a Release as carrying a Feature. A refusal that says the Release is gone reads the
 * Releases of the organization again, without being held for them: the list a link is chosen
 * from would still hold it.
 */
export function useLinkFeatureRelease() {
  const queryClient = useQueryClient();
  const refreshOnRefusal = useRefreshOnRefusal();
  const refreshReleaseLink = useRefreshReleaseLink();

  return useMutation({
    ...linkFeatureToReleaseMutation(),
    onError: (error, { path }) =>
      refreshOnRefusal(error, path.featureSlug, () =>
        refreshReleaseLink(error, path, 'LinkFeatureToRelease.ReleaseNotFound'),
      ),
    onSuccess: (_link, { path }) =>
      invalidateReleaseLink(queryClient, path.featureSlug, path.releaseSlug),
  });
}

/** Withdraws a Release named for a Feature, which stays in its history; a refusal reads again as that of a link does. */
export function useUnlinkFeatureRelease() {
  const queryClient = useQueryClient();
  const refreshOnRefusal = useRefreshOnRefusal();
  const refreshReleaseLink = useRefreshReleaseLink();

  return useMutation({
    ...unlinkFeatureFromReleaseMutation(),
    onError: (error, { path }) =>
      refreshOnRefusal(error, path.featureSlug, () =>
        refreshReleaseLink(
          error,
          path,
          'UnlinkFeatureFromRelease.ReleaseNotFound',
        ),
      ),
    onSuccess: (_none, { path }) =>
      invalidateReleaseLink(queryClient, path.featureSlug, path.releaseSlug),
  });
}
