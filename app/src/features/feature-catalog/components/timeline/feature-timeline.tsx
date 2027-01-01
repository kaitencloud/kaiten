import { useTranslation } from 'react-i18next';
import type { FeatureHistoryEntry } from '@/api-client';
import { toTimelineRow } from '../../utils/feature-timeline-rows';
import { FeatureTimelineEntry } from './feature-timeline-entry';

type FeatureTimelineProps = {
  /** The entries as the API serves them, newest first. Never reordered: two may share an instant. */
  entries: readonly FeatureHistoryEntry[];
};

/** The entries of the history of a Feature as a vertical timeline, in the order they come. */
export function FeatureTimeline({ entries }: FeatureTimelineProps) {
  const { t } = useTranslation();

  function renderEntry(entry: FeatureHistoryEntry) {
    return <FeatureTimelineEntry key={entry.id} row={toTimelineRow(entry)} />;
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
