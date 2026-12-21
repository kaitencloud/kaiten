import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureFlagLink } from '@/api-client';
import { TableCard } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useFeatureFlagLinks } from '../../hooks/use-feature-flag-links';
import { useFeatureWriteAccess } from '../../hooks/use-feature-write-access';
import { useOrganizationFlags } from '../../hooks/use-organization-flags';
import { flagLinkRows, linkableFlags } from '../../utils/feature-flag-links';
import { linkOffer } from '../../utils/feature-links';
import { FeatureFlagLinksTable } from './feature-flag-links-table';
import { LinkFeatureFlagDialog } from './link-feature-flag-dialog';
import { LinkOfferNotice } from './shared/link-offer-notice';
import { LinksCardBody } from './shared/links-card-body';
import { LinksCardHeader } from './shared/links-card-header';
import { ShowEndedLinksSwitch } from './shared/show-ended-links-switch';
import { useLinksCardFocus } from './shared/use-links-card-focus';
import { UnlinkFeatureFlagDialog } from './unlink-feature-flag-dialog';

const FeatureFlagIcon = dataModelIcons.featureFlag;

type FeatureFlagsCardProps = {
  featureSlug: string;
};

/**
 * The feature flags a Feature is linked to, in a card of its page: each flag with its type, the
 * role the Feature gives it, the beta stage of the flag itself and since when it is linked. The
 * links come from the Feature; the beta stage comes from the flags themselves, which are read
 * only for a session that may read them, and a refusal of that read leaves dashes where the
 * stage would be and the rest of the card as it is.
 *
 * A session that may write a Feature changes the role where it is shown, links a flag from the
 * header, and unlinks one from its row after a confirmation; the dialogs are held here, not by
 * the rows, so that a refusal that makes a row go away is still read. The links that ended
 * (unlinked, or the flag was deleted) follow the live ones, muted, when the switch asks for
 * them.
 */
export function FeatureFlagsCard({ featureSlug }: FeatureFlagsCardProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  const focus = useLinksCardFocus();
  const [showEnded, setShowEnded] = useState(false);
  const [linking, setLinking] = useState(false);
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
  const onLink = offer === 'available' ? () => setLinking(true) : null;

  return (
    <TableCard>
      <LinksCardHeader
        description={t('Pages.Features.Detail.Links.Flags.description')}
        Icon={FeatureFlagIcon}
        linkButtonRef={focus.linkButton}
        linkLabel={t('Pages.Features.Detail.Links.Flags.Actions.link')}
        onLink={onLink}
        title={t('Pages.Features.Detail.Links.Flags.title')}
      />
      <TableCard.Toolbar>
        <LinkOfferNotice
          failedText={t('Pages.Features.Detail.Links.Flags.flagsFailed')}
          needsScopeText={t(
            'Pages.Features.Detail.Links.Flags.needsFlagsScope',
          )}
          offer={offer}
          onRetry={organization.retry}
        />
        <ShowEndedLinksSwitch
          checked={showEnded}
          onCheckedChange={setShowEnded}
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
          isEmpty={rows.length === 0}
          loadingLabel={t('Pages.Features.Detail.Links.Flags.loading')}
          onLink={onLink}
          onRetry={() => void links.refetch()}
          problem={{
            testId: 'feature-flags-error',
            titleKey: 'Pages.Features.Detail.Links.Flags.Problem.title',
          }}
          reading={{
            error: links.error,
            isError: links.isError && links.data === undefined,
            isPending: links.isPending,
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
      <LinkFeatureFlagDialog
        featureSlug={featureSlug}
        flags={linkable}
        finalFocus={focus.focusInCard}
        onOpenChange={setLinking}
        open={linking}
      />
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
