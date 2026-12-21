import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureEntitlementLink } from '@/api-client';
import { useAiAccess } from '@/domains/ai-credits';
import { TableCard } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useFeatureEntitlementLinks } from '../../hooks/use-feature-entitlement-links';
import { useFeatureWriteAccess } from '../../hooks/use-feature-write-access';
import { useOrganizationEntitlements } from '../../hooks/use-organization-entitlements';
import {
  entitlementLinkRows,
  linkableEntitlements,
} from '../../utils/feature-entitlement-links';
import { linkOffer } from '../../utils/feature-links';
import { FeatureEntitlementLinksTable } from './feature-entitlement-links-table';
import { LinkFeatureEntitlementDialog } from './link-feature-entitlement-dialog';
import { LinkOfferNotice } from './shared/link-offer-notice';
import { LinksCardBody } from './shared/links-card-body';
import { LinksCardHeader } from './shared/links-card-header';
import { ShowEndedLinksSwitch } from './shared/show-ended-links-switch';
import { useLinksCardFocus } from './shared/use-links-card-focus';
import { UnlinkFeatureEntitlementDialog } from './unlink-feature-entitlement-dialog';

const EntitlementIcon = dataModelIcons.entitlement;

type FeatureEntitlementsCardProps = {
  featureSlug: string;
};

/**
 * The entitlements a Feature is linked to, in a card of its page: each entitlement with its type
 * and since when it is linked. The card is the twin of the one of the Feature's flags, without
 * the role and the beta stage, which an entitlement has none of.
 *
 * A session that may write a Feature links an entitlement from the header, among those of the
 * organization it can be linked to (not a combined one, which is never granted), and unlinks one
 * from its row after a confirmation; the dialogs are held here, not by the rows, so that a
 * refusal that makes a row go away is still read. The links that ended (unlinked, or the
 * entitlement was deleted) follow the live ones, muted, when the switch asks for them.
 */
export function FeatureEntitlementsCard({
  featureSlug,
}: FeatureEntitlementsCardProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  const ai = useAiAccess();
  const focus = useLinksCardFocus();
  const [showEnded, setShowEnded] = useState(false);
  const [linking, setLinking] = useState(false);
  const [unlinking, setUnlinking] = useState<FeatureEntitlementLink | null>(
    null,
  );
  const links = useFeatureEntitlementLinks(featureSlug, showEnded);
  const organization = useOrganizationEntitlements();
  const rows = useMemo(
    () => entitlementLinkRows(links.data ?? []),
    [links.data],
  );
  const linkable = useMemo(
    () =>
      linkableEntitlements(
        organization.entitlements ?? [],
        links.data ?? [],
        ai.available,
      ),
    [ai.available, links.data, organization.entitlements],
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
        description={t('Pages.Features.Detail.Links.Entitlements.description')}
        Icon={EntitlementIcon}
        linkButtonRef={focus.linkButton}
        linkLabel={t('Pages.Features.Detail.Links.Entitlements.Actions.link')}
        onLink={onLink}
        title={t('Pages.Features.Detail.Links.Entitlements.title')}
      />
      <TableCard.Toolbar>
        <LinkOfferNotice
          failedText={t(
            'Pages.Features.Detail.Links.Entitlements.entitlementsFailed',
          )}
          needsScopeText={t(
            'Pages.Features.Detail.Links.Entitlements.needsEntitlementsScope',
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
              'Pages.Features.Detail.Links.Entitlements.Empty.description',
            ),
            descriptionWriter: t(
              'Pages.Features.Detail.Links.Entitlements.Empty.descriptionWriter',
            ),
            Icon: EntitlementIcon,
            linkLabel: t(
              'Pages.Features.Detail.Links.Entitlements.Actions.link',
            ),
            testId: 'feature-entitlements-empty',
            title: t('Pages.Features.Detail.Links.Entitlements.Empty.title'),
          }}
          isEmpty={rows.length === 0}
          loadingLabel={t('Pages.Features.Detail.Links.Entitlements.loading')}
          onLink={onLink}
          onRetry={() => void links.refetch()}
          problem={{
            testId: 'feature-entitlements-error',
            titleKey: 'Pages.Features.Detail.Links.Entitlements.Problem.title',
          }}
          reading={{
            error: links.error,
            isError: links.isError && links.data === undefined,
            isPending: links.isPending,
          }}
        >
          <FeatureEntitlementLinksTable
            mayWrite={access.allowed}
            onUnlink={setUnlinking}
            rows={rows}
          />
        </LinksCardBody>
      </TableCard.Content>
      <LinkFeatureEntitlementDialog
        entitlements={linkable}
        featureSlug={featureSlug}
        finalFocus={focus.focusInCard}
        onOpenChange={setLinking}
        open={linking}
      />
      {unlinking ? (
        <UnlinkFeatureEntitlementDialog
          featureSlug={featureSlug}
          focusAfterUnlink={focus.focusInCard}
          link={unlinking}
          onClose={() => setUnlinking(null)}
        />
      ) : null}
    </TableCard>
  );
}
