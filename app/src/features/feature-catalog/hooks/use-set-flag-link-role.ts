import type { FeatureFlagLink } from '@/api-client';
import { roleBodyOf } from '../utils/feature-flag-links';
import { useLinkFeatureFlag } from './use-feature-links';

/**
 * Saves the role of a live link: a write of the link, with the role chosen, or with none for
 * "None". It reports nothing itself: the editor says the change was saved, offers to put it back
 * and shows the API's reason when it is refused. The write restates nothing else of the link,
 * which has only its role to say, so there is no fresh read behind it.
 */
export function useSetFlagLinkRole(featureSlug: string) {
  const { mutateAsync } = useLinkFeatureFlag();

  return async (link: FeatureFlagLink, option: string) => {
    await mutateAsync({
      body: roleBodyOf(option),
      path: { featureFlagSlug: link.flag.slug, featureSlug },
    });
  };
}
