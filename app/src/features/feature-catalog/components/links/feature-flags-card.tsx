import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureFlagLink } from '@/api-client';
import { useFeatureWriteAccess } from '@/domains/feature-catalog';
import { TableCard } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useFeatureFlagLinks } from '../../hooks/use-feature-flag-links';
import { useOrganizationFlags } from '../../hooks/use-organization-flags';
import { flagLinkRows, linkableFlags } from '../../utils/feature-flag-links';
import { linkOffer } from '../../utils/feature-links';
import { FeatureFlagLinksTable } from './feature-flag-links-table';
import { LinkOfferNotice } from './shared/link-offer-notice';
import { LinksCardBody } from './shared/links-card-body';
import { LinksCardHeader } from './shared/links-card-header';
import { ShowEndedLinksSwitch } from './shared/show-ended-links-switch';
import { useLinksCardFocus } from './shared/use-links-card-focus';
import { UnlinkFeatureFlagDialog } from './unlink-feature-flag-dialog';

const FeatureFlagIcon = dataModelIcons.featureFlag;

type FeatureFlagsCardProps = {
  featureSlug: string;
  /** Turns the switch of the links that ended, which whoever draws the card holds. */
  onShowEndedChange: (showEnded: boolean) => void;
  /** Whether the links that ended follow the live ones. */
  showEnded: boolean;
};

/**
 * The feature flags a Feature is linked to, in a card of its page: each flag with its type, the
 * role the Feature gives it, the beta stage of the flag itself and since when it is linked. The
 * links come from the Feature; the beta stage comes from the flags themselves, which are read
 * only for a session that may read them, and a refusal of that read leaves dashes where the
 * stage would be and the rest of the card as it is.
 *
 * A session that may write a Feature changes the role where it is shown, links a flag through
 * the dialog the header leads to, a route of its own, and unlinks one from its row after a
 * confirmation; the confirmation is held here, not by the rows, so that a refusal that makes a
 * row go away is still read. The links that ended (unlinked, or the flag was deleted) follow the
 * live ones, muted, when the switch asks for them.
 */
export function FeatureFlagsCard({
  featureSlug,
  onShowEndedChange,
  showEnded,
}: FeatureFlagsCardProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  const focus = useLinksCardFocus();
  const [unlinking, setUnlinking] = useState<FeatureFlagLink | null>(null);
  const links = useFeatureFlagLinks(featureSlug, showEnded);
  const organization = useOrganizationFlags();
  const rows = useMemo(
    () => flagLinkRows(links.data ?? [], organization.flags),
    [links.data, organization.flags],
  );
  const linkable = useMemo(
    () => linkableFlags(organization.flags ?? [], links.data ?? []),
    [links.data, organization.flags],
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
        to="/catalog/features/$featureSlug/link-flag"
      />
    ) : null;

  return (
    <TableCard>
      <LinksCardHeader
        description={t('Pages.Features.Detail.Links.Flags.description')}
        Icon={FeatureFlagIcon}
        linkRef={focus.linkRef}
        linkLabel={t('Pages.Features.Detail.Links.Flags.Actions.link')}
        opener={opener}
        title={t('Pages.Features.Detail.Links.Flags.title')}
      />
      <TableCard.Toolbar>
        <LinkOfferNotice
          failedText={t('Pages.Features.Detail.Links.Flags.flagsFailed')}
          needsScopeText={t(
            'Pages.Features.Detail.Links.Flags.needsFlagsScope',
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
              'Pages.Features.Detail.Links.Flags.Empty.description',
            ),
            descriptionWriter: t(
              'Pages.Features.Detail.Links.Flags.Empty.descriptionWriter',
            ),
            Icon: FeatureFlagIcon,
            linkLabel: t('Pages.Features.Detail.Links.Flags.Actions.link'),
            testId: 'feature-flags-empty',
            title: t('Pages.Features.Detail.Links.Flags.Empty.title'),
          }}
          focusAfterRetry={focus.focusInCard}
          isEmpty={rows.length === 0}
          loadingLabel={t('Pages.Features.Detail.Links.Flags.loading')}
          onRetry={() => void links.refetch()}
          opener={opener}
          problem={{
            testId: 'feature-flags-error',
            titleKey: 'Pages.Features.Detail.Links.Flags.Problem.title',
          }}
          reading={{
            error: links.error,
            isError: links.isError && links.data === undefined,
            isPending: links.isPending,
            isPlaceholderData: links.isPlaceholderData,
          }}
        >
          <FeatureFlagLinksTable
            featureSlug={featureSlug}
            mayWrite={access.allowed}
            onUnlink={setUnlinking}
            rows={rows}
          />
        </LinksCardBody>
      </TableCard.Content>
      {unlinking ? (
        <UnlinkFeatureFlagDialog
          featureSlug={featureSlug}
          focusAfterUnlink={focus.focusInCard}
          link={unlinking}
          onClose={() => setUnlinking(null)}
        />
      ) : null}
    </TableCard>
  );
}
