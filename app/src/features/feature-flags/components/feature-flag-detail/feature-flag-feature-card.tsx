import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature, FeatureFlag } from '@/api-client';
import { Button } from '@/components/ui/button';
import {
  LinkedFeatures,
  UnlinkLinkButton,
  useFeatureWriteAccess,
  useLinkedFeatures,
} from '@/domains/feature-catalog';
import { DetailCard } from '@/functionals/detail-card';
import { useKeepFocus } from '@/hooks/use-keep-focus';
import { cn } from '@/lib/utils';
import { FeatureFlagFeatureRole } from './feature-flag-feature-role';
import { UnlinkFromFeatureDialog } from './unlink-from-feature-dialog';

type FeatureFlagFeatureCardProps = {
  featureFlag: FeatureFlag;
};

type CardProps = {
  flagId: string;
  flagSlug: string;
};

// Where the focus goes once a Feature is unlinked: to the link that offers another. That link is
// drawn only once the card has the answer that the flag serves no Feature, which can come after the
// confirmation has closed, so it takes the focus when it appears, unless the person has put it
// somewhere else meanwhile.
function useOpenerFocus() {
  const opener = useRef<HTMLElement | null>(null);
  const awaited = useRef(false);

  return {
    focusOpener: () => {
      awaited.current = opener.current === null;

      return opener.current;
    },
    // `Button` types its element as a button and draws an anchor.
    openerRef: (element: HTMLElement | null) => {
      opener.current = element;
      if (element && awaited.current) {
        awaited.current = false;
        if (document.activeElement === document.body) {
          element.focus();
        }
      }
    },
  };
}

function FeatureOfFlagCard({ flagId, flagSlug }: CardProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  // The read `LinkedFeatures` draws, under the same key: one request for both.
  const linked = useLinkedFeatures({ flag: flagSlug });
  const [unlinking, setUnlinking] = useState<Feature | null>(null);
  const { focusOpener, openerRef } = useOpenerFocus();
  // The row and its editor go away when the flag turns out to serve another Feature, or none, as
  // a refused role can show: the card's content takes the focus they held.
  const keepFocus = useKeepFocus<HTMLDivElement>();
  // A flag serves one Feature at a time, so there is nothing to offer while it serves one.
  const offersLink =
    access.allowed && linked.state === 'ready' && linked.features.length === 0;

  const unlinkAction = (feature: Feature) => (
    <UnlinkLinkButton
      ariaLabel={t('Pages.FeatureFlags.Detail.Overview.feature.unlinkAria', {
        name: feature.name,
      })}
      label={t('Pages.FeatureFlags.Detail.Overview.feature.unlink')}
      onUnlink={() => setUnlinking(feature)}
    />
  );

  return (
    <DetailCard>
      {/* The card is narrow on a phone and the action's words are long in some languages: the
          action goes under the text when the title leaves it no room. */}
      <DetailCard.Header className="flex flex-wrap items-start justify-between gap-3">
        <div className="w-min grow">
          <DetailCard.Title>
            {t('Pages.FeatureFlags.Detail.Overview.feature.title')}
          </DetailCard.Title>
          <DetailCard.Description>
            {t('Pages.FeatureFlags.Detail.Overview.feature.description')}
          </DetailCard.Description>
        </div>
        {offersLink ? (
          <DetailCard.Action>
            <Button
              nativeButton={false}
              ref={openerRef}
              render={
                <Link
                  params={{ featureFlagSlug: flagSlug }}
                  search={(previous) => previous}
                  to="/feature-flags/$featureFlagSlug/link-feature"
                />
              }
              role="link"
              size="sm"
            >
              <Plus aria-hidden className="size-4" />
              {t('Features.FeatureCatalog.linkToFeature.title')}
            </Button>
          </DetailCard.Action>
        ) : null}
      </DetailCard.Header>
      <DetailCard.Content>
        <div
          {...keepFocus}
          aria-label={t('Pages.FeatureFlags.Detail.Overview.feature.title')}
          // Below the width where the Overview has columns, the card is as wide as the page and holds
          // one row: its action stays close to the name.
          className={cn(
            'outline-none',
            linked.features.length > 0 && 'max-xl:max-w-md',
          )}
          role="group"
          tabIndex={-1}
        >
          <LinkedFeatures
            action={access.allowed ? unlinkAction : undefined}
            emptyText={t('Pages.FeatureFlags.Detail.Overview.feature.empty')}
            filter={{ flag: flagSlug }}
            needsScopeText={t(
              'Pages.FeatureFlags.Detail.Overview.feature.needsScope',
            )}
          >
            {(feature) => (
              <FeatureFlagFeatureRole
                feature={feature}
                flagId={flagId}
                readOnly={!access.allowed}
              />
            )}
          </LinkedFeatures>
        </div>
      </DetailCard.Content>
      {unlinking ? (
        <UnlinkFromFeatureDialog
          feature={unlinking}
          flagSlug={flagSlug}
          focusAfterUnlink={focusOpener}
          onClose={() => setUnlinking(null)}
        />
      ) : null}
    </DetailCard>
  );
}

/**
 * The Feature the flag serves, by its name and stage, with the role the Feature gives the flag. A
 * flag serves one Feature at a time, so there is one at most.
 *
 * A session that may write a Feature changes the role where it is shown and unlinks the Feature
 * after a confirmation, or, when the flag serves none, links one through a dialog with an address
 * of its own. A session that may only read sees the role as text. A session that may not list
 * Features is told so here, and a read that fails stays in this card.
 */
export function FeatureFlagFeatureCard({
  featureFlag,
}: FeatureFlagFeatureCardProps) {
  const { id, slug } = featureFlag;

  return slug ? <FeatureOfFlagCard flagId={id} flagSlug={slug} /> : null;
}
