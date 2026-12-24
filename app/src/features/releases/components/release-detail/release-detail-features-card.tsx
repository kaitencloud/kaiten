import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Feature } from '@/api-client';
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

// The Features that show before "Show n more".
const PREVIEW_SIZE = 5;

/**
 * The Features the Release is named as carrying, each by its name and stage. A session that may
 * write a Feature unlinks one after a confirmation, and links another through a dialog with an
 * address of its own: a Release can be named for several Features. A session that may only read
 * sees the list. A session that may not list Features is told so here, and a read that fails stays
 * in this card. A Feature that is not listed is not known to be absent from the Release, so no
 * text here says it is.
 */
export function ReleaseDetailFeaturesCard({
  releaseSlug,
}: {
  releaseSlug: string;
}) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  // The read `LinkedFeatures` draws, under the same key: one request for both.
  const linked = useLinkedFeatures({ release: releaseSlug });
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
  const offersLink = access.allowed && linked.state === 'ready';

  const unlinkAction = (feature: Feature) => (
    <UnlinkLinkButton
      ariaLabel={t('Pages.Releases.Detail.Overview.features.unlinkAria', {
        name: nameOf(feature),
      })}
      label={t('Pages.Releases.Detail.Overview.features.unlink')}
      onUnlink={() => setUnlinking({ feature, name: nameOf(feature) })}
    />
  );

  return (
    // Under the components table until the third column of the grid is wide enough for a row.
    <DetailCard className="lg:col-span-3 xl:col-span-1">
      {/* The card takes one column of the grid and the words of its action are long in some
          languages: the action goes under the text when the title leaves it no room. */}
      <DetailCard.Header className="flex flex-wrap items-start justify-between gap-3">
        <div className="w-min grow">
          <DetailCard.Title>
            {t('Pages.Releases.Detail.Overview.features.title')}
          </DetailCard.Title>
          <DetailCard.Description>
            {t('Pages.Releases.Detail.Overview.features.description')}
          </DetailCard.Description>
        </div>
        {offersLink ? (
          <DetailCard.Action>
            <Button
              nativeButton={false}
              ref={opener}
              render={
                <Link
                  params={{ releaseSlug }}
                  search={(previous) => previous}
                  to="/releases/$releaseSlug/link-feature"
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
          aria-label={t('Pages.Releases.Detail.Overview.features.title')}
          className="flex flex-col gap-3 outline-none"
          role="group"
          tabIndex={-1}
        >
          <LinkedFeatures
            action={access.allowed ? unlinkAction : undefined}
            emptyText={t('Pages.Releases.Detail.Overview.features.empty')}
            filter={{ release: releaseSlug }}
            needsScopeText={t(
              'Pages.Releases.Detail.Overview.features.needsScope',
            )}
            previewSize={PREVIEW_SIZE}
          />
        </div>
      </DetailCard.Content>
      {unlinking ? (
        <UnlinkFromFeatureDialog
          featureName={unlinking.name}
          featureSlug={unlinking.feature.slug}
          focusAfterUnlink={() => opener.current}
          onClose={() => setUnlinking(null)}
          releaseSlug={releaseSlug}
        />
      ) : null}
    </DetailCard>
  );
}
