import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureReleaseLink } from '@/api-client';
import { useFeatureWriteAccess } from '@/domains/feature-catalog';
import { TableCard } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useFeatureReleaseLinks } from '../../hooks/use-feature-release-links';
import { useOrganizationReleases } from '../../hooks/use-organization-releases';
import { linkOffer } from '../../utils/feature-links';
import {
  linkableReleases,
  releaseLinkRows,
} from '../../utils/feature-release-links';
import { FeatureReleaseLinksTable } from './feature-release-links-table';
import { LinkOfferNotice } from './shared/link-offer-notice';
import { LinksCardBody } from './shared/links-card-body';
import { LinksCardHeader } from './shared/links-card-header';
import { ShowEndedLinksSwitch } from './shared/show-ended-links-switch';
import { useLinksCardFocus } from './shared/use-links-card-focus';
import { UnlinkFeatureReleaseDialog } from './unlink-feature-release-dialog';

const ReleaseIcon = dataModelIcons.release;

type FeatureReleasesCardProps = {
  featureSlug: string;
  /** Turns the switch of the links that ended, which whoever draws the card holds. */
  onShowEndedChange: (showEnded: boolean) => void;
  /** Whether the links that ended follow the live ones. */
  showEnded: boolean;
};

/**
 * The Releases that carry a Feature, in a card of its page: each by its version, with since when
 * it is linked. It lists the links a person made, so it says nothing of the other Releases.
 *
 * A session that may write a Feature links a Release through the dialog the header leads to, a
 * route of its own, when there is one left to link, and unlinks one from its row after a
 * confirmation; the confirmation is held here, not by the rows, so that a refusal that makes a
 * row go away is still read. The links that ended (unlinked, or the Release was deleted) follow
 * the live ones, muted, when the switch asks for them.
 */
export function FeatureReleasesCard({
  featureSlug,
  onShowEndedChange,
  showEnded,
}: FeatureReleasesCardProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  const focus = useLinksCardFocus();
  const [unlinking, setUnlinking] = useState<FeatureReleaseLink | null>(null);
  const links = useFeatureReleaseLinks(featureSlug, showEnded);
  // The Releases serve the link alone: a session that may not write has no use for them.
  const organization = useOrganizationReleases({ enabled: access.allowed });
  const rows = useMemo(() => releaseLinkRows(links.data ?? []), [links.data]);
  const linkable = useMemo(
    () => linkableReleases(organization.releases ?? [], links.data ?? []),
    [links.data, organization.releases],
  );
  const offer = linkOffer({
    linkableCount: linkable.length,
    linksReady: links.data !== undefined,
    mayWrite: access.allowed,
    readState: organization.state,
  });
  // Linking is a route over the page, which keeps the search of the address as it is.
  const opener =
    offer === 'available' ? (
      <Link
        params={{ featureSlug }}
        search={(previous) => previous}
        to="/catalog/features/$featureSlug/link-release"
      />
    ) : null;

  return (
    <TableCard>
      <LinksCardHeader
        description={t('Pages.Features.Detail.Links.Releases.description')}
        Icon={ReleaseIcon}
        linkRef={focus.linkRef}
        linkLabel={t('Pages.Features.Detail.Links.Releases.Actions.link')}
        opener={opener}
        title={t('Pages.Features.Detail.Links.Releases.title')}
      />
      <TableCard.Toolbar>
        <LinkOfferNotice
          failedText={t('Pages.Features.Detail.Links.Releases.releasesFailed')}
          needsScopeText={t(
            'Pages.Features.Detail.Links.Releases.needsReleasesScope',
          )}
          focusAfterRetry={focus.focusInCard}
          offer={offer}
          onRetry={organization.retry}
          reading={organization.state === 'loading'}
        />
        <ShowEndedLinksSwitch
          checked={showEnded}
          onCheckedChange={onShowEndedChange}
          switchRef={focus.endedSwitch}
        />
      </TableCard.Toolbar>
      <TableCard.Content>
        <LinksCardBody
          empty={{
            description: t(
              'Pages.Features.Detail.Links.Releases.Empty.description',
            ),
            descriptionWriter: t(
              'Pages.Features.Detail.Links.Releases.Empty.descriptionWriter',
            ),
            Icon: ReleaseIcon,
            linkLabel: t('Pages.Features.Detail.Links.Releases.Actions.link'),
            testId: 'feature-releases-empty',
            title: t('Pages.Features.Detail.Links.Releases.Empty.title'),
          }}
          focusAfterRetry={focus.focusInCard}
          isEmpty={rows.length === 0}
          loadingLabel={t('Pages.Features.Detail.Links.Releases.loading')}
          onRetry={() => void links.refetch()}
          opener={opener}
          problem={{
            testId: 'feature-releases-error',
            titleKey: 'Pages.Features.Detail.Links.Releases.Problem.title',
          }}
          reading={{
            error: links.error,
            isError: links.isError && links.data === undefined,
            isPending: links.isPending,
            isPlaceholderData: links.isPlaceholderData,
          }}
        >
          <FeatureReleaseLinksTable
            mayWrite={access.allowed}
            onUnlink={setUnlinking}
            rows={rows}
          />
        </LinksCardBody>
      </TableCard.Content>
      {unlinking ? (
        <UnlinkFeatureReleaseDialog
          featureSlug={featureSlug}
          focusAfterUnlink={focus.focusInCard}
          link={unlinking}
          onClose={() => setUnlinking(null)}
        />
      ) : null}
    </TableCard>
  );
}
