import { useTranslation } from 'react-i18next';
import type { FeatureFlag, FeatureHistoryEntry } from '@/api-client';
import { toTimelineRow } from '../../utils/feature-timeline-rows';
import { FeatureTimelineEntry } from './feature-timeline-entry';

type FeatureTimelineProps = {
  /** The entries as the API serves them, newest first. Never reordered: two may share an instant. */
  entries: readonly FeatureHistoryEntry[];
  /** The flags of the organization, when they are read: a flag's page is at the slug it has now. */
  flags?: readonly FeatureFlag[];
};

/** The entries of the history of a Feature as a vertical timeline, in the order they come. */
export function FeatureTimeline({ entries, flags }: FeatureTimelineProps) {
  const { t } = useTranslation();

  function renderEntry(entry: FeatureHistoryEntry) {
    return (
      <FeatureTimelineEntry key={entry.id} row={toTimelineRow(entry, flags)} />
    );
  }

  return (
    <ol
      aria-label={t('Pages.Features.Detail.Timeline.title')}
      className="flex flex-col"
    >
      {entries.map(renderEntry)}
    </ol>
  );
}
