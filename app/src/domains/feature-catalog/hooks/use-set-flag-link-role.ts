import type { FeatureFlagLink } from '@/api-client';
import { roleBodyOf } from '../logic/flag-link-role';
import { useLinkFeatureFlag } from './use-feature-links';
import { useLinkRefusalSentence } from './use-link-refusal-sentence';

/**
 * Saves the role of a live link: a write of the link, with the role chosen, or with none for
 * "None". It reports nothing itself: the editor says the change was saved, offers to put it back
 * and, when it is refused, shows the message of what this throws: the console's words for a
 * refusal of a link, or the refusal as it came. The write restates nothing else of the link,
 * which has only its role to say, so there is no fresh read behind it. `featureName` is for a
 * screen that is not the Feature's page, whose words for a refusal name the Feature.
 */
export function useSetFlagLinkRole(featureSlug: string, featureName?: string) {
  const { mutateAsync } = useLinkFeatureFlag();
  const sentenceOf = useLinkRefusalSentence();

  return async (link: FeatureFlagLink, option: string) => {
    try {
      await mutateAsync({
        body: roleBodyOf(option),
        path: { featureFlagSlug: link.flag.slug, featureSlug },
      });
    } catch (error) {
      const sentence = await sentenceOf(error, link.flag.slug, featureName);
      throw sentence === undefined
        ? error
        : new Error(sentence, { cause: error });
    }
  };
}
