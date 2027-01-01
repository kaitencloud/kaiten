import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { getProblemCode } from '@/domains/billing';
import { isProblemCode } from '@/lib/errors';
import {
  FLAG_LINKED_ELSEWHERE,
  linkRefusalKeyOf,
  namedLinkRefusalKeyOf,
} from '../logic/feature-link-refusals';
import { featuresLinkedToFlagQueryOptions } from '../queries';

// How long a refusal waits for that name: a dialog is held meanwhile, and the refusal can be said
// without it.
const NAME_READ_TIMEOUT_MS = 10_000;

// The name of the Feature that has a flag. The refusal of the write has already marked this read
// stale, so what comes back is what is there now. Nothing when the read fails, as for a session
// that may not list Features, when it does not answer in time, in which case it is aborted, or
// when the flag has been freed meanwhile.
async function nameOfFeatureWith(queryClient: QueryClient, flagSlug: string) {
  const options = featuresLinkedToFlagQueryOptions(flagSlug);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const givenUp = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      // Resolved first: a cancelled read can answer with the name it held before the refusal.
      resolve(undefined);
      void queryClient.cancelQueries({
        exact: true,
        queryKey: options.queryKey,
      });
    }, NAME_READ_TIMEOUT_MS);
  });
  const read = queryClient.fetchQuery(options).then(
    ({ items }) => items[0]?.name,
    () => undefined,
  );

  try {
    return await Promise.race([read, givenUp]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What the console says of a refusal of a link, in the language it is read in: already translated,
 * since a field of a form and a toast take no values. A flag that another Feature serves names
 * that Feature, read with the Features the flag serves, and names none when that read gives none
 * or does not answer in ten seconds.
 * Undefined for a refusal the console has no words for, which is shown as any other error is.
 * `flagSlug` is the flag a write of its link was about. `featureName` is the Feature it was about,
 * for a screen that is not that Feature's page: a sentence that speaks of the Feature names it.
 */
export function useLinkRefusalSentence() {
  const queryClient = useQueryClient();
  const { t } = useTranslation();

  return async (
    error: unknown,
    flagSlug?: string,
    featureName?: string,
  ): Promise<string | undefined> => {
    if (isProblemCode(getProblemCode(error), FLAG_LINKED_ELSEWHERE)) {
      const name = flagSlug
        ? await nameOfFeatureWith(queryClient, flagSlug)
        : undefined;

      return name
        ? t('Features.FeatureCatalog.linkRefusals.flagLinkedElsewhere', {
            name,
          })
        : t('Features.FeatureCatalog.linkRefusals.flagLinkedElsewhereUnnamed');
    }
    const namedKey = featureName ? namedLinkRefusalKeyOf(error) : undefined;
    if (namedKey !== undefined) {
      return t(namedKey, { name: featureName });
    }
    const key = linkRefusalKeyOf(error);

    return key === undefined ? undefined : t(key);
  };
}
