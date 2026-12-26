import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { NO_SUGGESTIONS } from '@/components/ui/tags-input';
import { featuresQueryOptions } from '../queries';
import { featureTagList } from '../utils/feature-list';

/**
 * The tags the Features already read carry, each once and in alphabetical order: what the
 * field of the tags offers while a tag is typed. Nothing waits on them. The page of the
 * list has read the Features already; a page of one Feature reads them behind its dialog,
 * and the field offers nothing until they are there, or if they cannot be read.
 */
export function useFeatureTagSuggestions(): readonly string[] {
  const { data } = useQuery({ ...featuresQueryOptions, retry: false });

  return useMemo(
    () => (data ? featureTagList(data.items) : NO_SUGGESTIONS),
    [data],
  );
}
