import { useSuspenseQuery } from '@tanstack/react-query';
import type { PropsWithChildren } from 'react';
import { useFeatureWriteAccess } from '@/domains/feature-catalog';
import { DetailEntityLayout } from '@/functionals/detail-entity-layout';
import { useSaveFeatureFields } from '../../hooks/use-save-feature-fields';
import { featureQueryOptions } from '../../queries';
import type { FeatureDetailSearch } from '../../schemas';
import { FeatureEntitlementsCard } from '../links/feature-entitlements-card';
import { FeatureFlagsCard } from '../links/feature-flags-card';
import { FeatureReleasesCard } from '../links/feature-releases-card';
import { FeatureTimelineCard } from '../timeline/feature-timeline-card';
import { FeatureDetailHeader } from './feature-detail-header';
import { FeatureDetailsCard } from './feature-details-card';
import { FeatureLifecycleCard } from './feature-lifecycle-card';

type FeatureDetailPageProps = PropsWithChildren<{
  featureSlug: string;
  /** Changes some of what the address holds, and leaves the rest of it as it is. */
  onSearchChange: (change: FeatureDetailSearch) => void;
  /** What the address of the page holds: which cards show the links that ended. */
  search: FeatureDetailSearch;
}>;

/**
 * One Feature: its name, its stage and its description in the header, then its details and
 * its lifecycle side by side, its links and its timeline. The page has no tabs. The route loads the
 * Feature, which the page cannot be drawn without, and the timeline reads its own feed.
 *
 * Under them come the feature flags and the entitlements the Feature is linked to, the Releases
 * that carry it, and the timeline.
 *
 * The page is where a Feature is edited: its name in the header, its description, its tags
 * and its target where each is shown, one at a time (`editing-in-place.md`). A session that
 * may not write a Feature reads them as plain text. The stage changes by its own operation,
 * from the header's "Change stage".
 *
 * `children` is drawn after the page: the dialog a route opens over it.
 */
export function FeatureDetailPage({
  children,
  featureSlug,
  onSearchChange,
  search,
}: FeatureDetailPageProps) {
  const { data: feature } = useSuspenseQuery(featureQueryOptions(featureSlug));
  const onSaveFields = useSaveFeatureFields(feature);
  const access = useFeatureWriteAccess();
  const fieldProps = { disabled: !access.allowed, feature, onSaveFields };

  return (
    <DetailEntityLayout>
      <DetailEntityLayout.Top>
        <FeatureDetailHeader {...fieldProps} />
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
            <FeatureDetailsCard {...fieldProps} />
            <FeatureLifecycleCard {...fieldProps} />
          </div>
          {/* Each card starts again with another Feature: what it holds open belongs to the
              Feature it was drawn for. The three are siblings, so each key names its card. */}
          <FeatureFlagsCard
            featureSlug={featureSlug}
            key={`flags:${featureSlug}`}
            onShowEndedChange={(shown) =>
              onSearchChange({ endedFlags: shown || undefined })
            }
            showEnded={search.endedFlags === true}
          />
          <FeatureEntitlementsCard
            featureSlug={featureSlug}
            key={`entitlements:${featureSlug}`}
            onShowEndedChange={(shown) =>
              onSearchChange({ endedEntitlements: shown || undefined })
            }
            showEnded={search.endedEntitlements === true}
          />
          <FeatureReleasesCard
            featureSlug={featureSlug}
            key={`releases:${featureSlug}`}
            onShowEndedChange={(shown) =>
              onSearchChange({ endedReleases: shown || undefined })
            }
            showEnded={search.endedReleases === true}
          />
          <FeatureTimelineCard featureSlug={featureSlug} />
        </DetailEntityLayout.Content>
      </DetailEntityLayout.Body>
      {children}
    </DetailEntityLayout>
  );
}
