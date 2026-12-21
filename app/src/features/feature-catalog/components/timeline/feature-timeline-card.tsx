import { useInfiniteQuery } from '@tanstack/react-query';
import { History } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ListEmptyState,
  LoadMoreFooter,
  PagedListSkeleton,
} from '@/domains/billing';
import { DetailCard } from '@/functionals/detail-card';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useKeepFocus } from '../../hooks/use-keep-focus';
import { useMoreEntriesAnnouncement } from '../../hooks/use-more-entries-announcement';
import { useOrganizationFlags } from '../../hooks/use-organization-flags';
import { featureHistoryQueryOptions } from '../../queries';
import { FeatureTimeline } from './feature-timeline';
import { TimelineProblem, TimelineProblemAlert } from './timeline-problems';

type FeatureTimelineCardProps = {
  featureSlug: string;
};

/**
 * The history of a Feature in a card of its page: each change of stage, of target and of links, newest
 * first, a page at a time. The card reads its own feed, so a refusal of it leaves the rest of
 * the page as it is. It draws the four states of a feed: a skeleton while the first page is
 * on the way, the refusal with the API's words and a Retry, the empty state, and the entries
 * with "Load more" under them (a refusal of the next page shows under the entries read). The
 * pieces are the billing domain's, with the alert of a refusal worded for a Feature: the one
 * of the billing domain speaks of billing.
 *
 * A keyboard keeps its place. "Load more" keeps the focus while a page is read, and says in a
 * live region how many entries came; when the focus is lost because the control that held it
 * is gone (the last page was read, a Retry started the read again) the card takes it.
 */
export function FeatureTimelineCard({ featureSlug }: FeatureTimelineCardProps) {
  const { t } = useTranslation();
  const history = useInfiniteQuery(featureHistoryQueryOptions(featureSlug));
  // A flag can be renamed, so the link of an entry to it takes the slug the flag has now.
  const { flags } = useOrganizationFlags();
  const entries = history.data?.pages.flatMap((page) => page.items) ?? [];
  const announcement = useMoreEntriesAnnouncement(history.data?.pages ?? []);
  const keepFocus = useKeepFocus<HTMLDivElement>();
  const FeatureIcon = dataModelIcons.feature;

  function renderBody(): ReactNode {
    if (history.isPending) {
      return (
        <PagedListSkeleton
          label={t('Pages.Features.Detail.Timeline.loading')}
          rowClassName="h-14"
          rows={3}
        />
      );
    }
    if (history.isError && !history.data) {
      return (
        <TimelineProblem
          error={history.error}
          onRetry={() => void history.refetch()}
          testId="feature-timeline-error"
        />
      );
    }
    if (entries.length === 0) {
      return (
        <ListEmptyState
          className="py-10"
          description={t('Pages.Features.Detail.Timeline.Empty.description')}
          icon={FeatureIcon}
          testId="feature-timeline-empty"
          title={t('Pages.Features.Detail.Timeline.Empty.title')}
        />
      );
    }

    return (
      <>
        <FeatureTimeline entries={entries} flags={flags} />
        <LoadMoreFooter
          loadMoreLabel={t('Pages.Features.Detail.Timeline.loadMore')}
          problem={<TimelineProblemAlert error={history.error} />}
          query={history}
        />
      </>
    );
  }

  return (
    <DetailCard>
      <DetailCard.Header>
        <DetailCard.Title className="flex items-center gap-2">
          <History
            aria-hidden
            className="size-5 shrink-0 text-primary-subtle-foreground"
          />
          {t('Pages.Features.Detail.Timeline.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.Features.Detail.Timeline.description')}
        </DetailCard.Description>
      </DetailCard.Header>
      <DetailCard.Content>
        <div
          {...keepFocus}
          aria-label={t('Pages.Features.Detail.Timeline.title')}
          className="outline-none"
          role="group"
          tabIndex={-1}
        >
          {renderBody()}
        </div>
        <p className="sr-only" role="status">
          {announcement}
        </p>
      </DetailCard.Content>
    </DetailCard>
  );
}
