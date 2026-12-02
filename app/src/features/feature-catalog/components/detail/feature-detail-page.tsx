import { useSuspenseQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { DetailEntityLayout } from '@/functionals/detail-entity-layout';
import { featureQueryOptions } from '../../queries';
import { FeatureTimelineCard } from '../timeline/feature-timeline-card';
import { FeatureDetailHeader } from './feature-detail-header';
import { FeatureDetailsCard } from './feature-details-card';
import { FeatureLifecycleCard } from './feature-lifecycle-card';

type FeatureDetailPageProps = {
  /** What the route draws over the page, such as a dialog. */
  children?: ReactNode;
  featureSlug: string;
};

/**
 * One Feature: its name, its stage and its description in the header, then its details and
 * its lifecycle side by side, and its timeline. The page has no tabs. The route loads the
 * Feature, which the page cannot be drawn without, and the timeline reads its own feed.
 */
export function FeatureDetailPage({
  children,
  featureSlug,
}: FeatureDetailPageProps) {
  const { data: feature } = useSuspenseQuery(featureQueryOptions(featureSlug));

  return (
    <DetailEntityLayout>
      <DetailEntityLayout.Top>
        <FeatureDetailHeader feature={feature} />
      </DetailEntityLayout.Top>
      <DetailEntityLayout.Body>
        {/* The cards and the timeline scroll in this region, and a keyboard reaches a scrolled
            region only by focusing it: a Feature with no link or button in them has nothing
            else to focus. */}
        <DetailEntityLayout.Content
          aria-label={feature.name}
          className="space-y-4 pt-1 pb-6 lg:space-y-6"
          role="region"
          tabIndex={0}
        >
          <div className="grid grid-cols-1 items-start gap-4 *:min-w-0 lg:grid-cols-2 lg:gap-6">
            <FeatureDetailsCard feature={feature} />
            <FeatureLifecycleCard feature={feature} />
          </div>
          <FeatureTimelineCard featureSlug={featureSlug} />
        </DetailEntityLayout.Content>
      </DetailEntityLayout.Body>
      {children}
    </DetailEntityLayout>
  );
}
