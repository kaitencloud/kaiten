import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { type ReactNode, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Entitlement, Feature } from '@/api-client';
import { Button } from '@/components/ui/button';
import {
  featureNameAmong,
  LinkedFeatures,
  UnlinkLinkButton,
  useFeatureWriteAccess,
  useLinkedFeatures,
} from '@/domains/feature-catalog';
import { DetailCard } from '@/functionals/detail-card';
import { useKeepFocus } from '@/hooks/use-keep-focus';
import { UnlinkFromFeatureDialog } from './unlink-from-feature-dialog';

// The Features that show before "Show n more", as the licenses above them.
const PREVIEW_SIZE = 5;

type EntitlementDetailFeaturesCardProps = {
  /** A combined entitlement is never granted, so no Feature is linked to it and none is asked for. */
  combined?: boolean;
  entitlement: Entitlement;
};

function FeaturesCardHeader({ action }: { action?: ReactNode }) {
  const { t } = useTranslation();

  // The card is narrow in the third column and on a phone, and the action's words are long in some
  // languages: the action goes under the text when the title leaves it no room.
  return (
    <DetailCard.Header className="flex flex-wrap items-start justify-between gap-3">
      <div className="w-min grow">
        <DetailCard.Title>
          {t('Pages.Entitlements.Detail.Overview.features.title')}
        </DetailCard.Title>
        <DetailCard.Description>
          {t('Pages.Entitlements.Detail.Overview.features.description')}
        </DetailCard.Description>
      </div>
      {action ? <DetailCard.Action>{action}</DetailCard.Action> : null}
    </DetailCard.Header>
  );
}

function CombinedFeaturesCard() {
  const { t } = useTranslation();

  return (
    <DetailCard>
      <FeaturesCardHeader />
      <DetailCard.Content>
        <p className="text-sm text-muted-foreground">
          {t('Pages.Entitlements.Detail.Overview.features.emptyCombined')}
        </p>
      </DetailCard.Content>
    </DetailCard>
  );
}

function LinkedFeaturesCard({ slug }: { slug: string }) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  // The read `LinkedFeatures` draws, under the same key: one request for both.
  const linked = useLinkedFeatures({ entitlement: slug });
  // The Feature being unlinked, by the name the confirmation was asked under.
  const [unlinking, setUnlinking] = useState<{
    feature: Feature;
    name: string;
  } | null>(null);
  // Two Features can carry the same name: their actions then tell them apart.
  const nameOf = featureNameAmong(linked.features);
  // `Button` types its element as a button and draws an anchor.
  const opener = useRef<HTMLButtonElement>(null);
  // A row can go away under the focus, as when the list read again no longer holds its Feature:
  // the card's content takes the focus it held.
  const keepFocus = useKeepFocus<HTMLDivElement>();
  // An entitlement may be linked to several Features, so another is always offered.
  const offersLink = access.allowed && linked.state === 'ready';

  // Drawn close under its Feature: with several listed, the action has to read as that row's.
  const unlinkAction = (feature: Feature) => (
    <div className="-mt-2">
      <UnlinkLinkButton
        ariaLabel={t('Pages.Entitlements.Detail.Overview.features.unlinkAria', {
          name: nameOf(feature),
        })}
        label={t('Pages.Entitlements.Detail.Overview.features.unlink')}
        onUnlink={() => setUnlinking({ feature, name: nameOf(feature) })}
      />
    </div>
  );

  return (
    <DetailCard>
      <FeaturesCardHeader
        action={
          offersLink ? (
            <Button
              nativeButton={false}
              ref={opener}
              render={
                <Link
                  params={{ entitlementSlug: slug }}
                  search={(previous) => previous}
                  to="/catalog/entitlements/$entitlementSlug/link-feature"
                />
              }
              role="link"
              size="sm"
            >
              <Plus aria-hidden className="size-4" />
              {t('Features.FeatureCatalog.linkToFeature.title')}
            </Button>
          ) : null
        }
      />
      <DetailCard.Content>
        <div
          {...keepFocus}
          aria-label={t('Pages.Entitlements.Detail.Overview.features.title')}
          className="flex flex-col gap-3 outline-none"
          role="group"
          tabIndex={-1}
        >
          <LinkedFeatures
            emptyText={t('Pages.Entitlements.Detail.Overview.features.empty')}
            filter={{ entitlement: slug }}
            needsScopeText={t(
              'Pages.Entitlements.Detail.Overview.features.needsScope',
            )}
            previewSize={PREVIEW_SIZE}
          >
            {access.allowed ? unlinkAction : undefined}
          </LinkedFeatures>
        </div>
      </DetailCard.Content>
      {unlinking ? (
        <UnlinkFromFeatureDialog
          entitlementSlug={slug}
          featureName={unlinking.name}
          featureSlug={unlinking.feature.slug}
          focusAfterUnlink={() => opener.current}
          onClose={() => setUnlinking(null)}
        />
      ) : null}
    </DetailCard>
  );
}

/**
 * The Features linked to the entitlement, each by its name and stage: what a customer who is granted
 * it has. A session that may write a Feature unlinks one after a confirmation, and links another
 * through a dialog with an address of its own. A session that may only read sees the list. A session
 * that may not list Features is told so here, and a read that fails stays in this card.
 */
export function EntitlementDetailFeaturesCard({
  combined = false,
  entitlement,
}: EntitlementDetailFeaturesCardProps) {
  const { slug } = entitlement;

  if (!slug) {
    return null;
  }

  return combined ? (
    <CombinedFeaturesCard />
  ) : (
    <LinkedFeaturesCard key={slug} slug={slug} />
  );
}
