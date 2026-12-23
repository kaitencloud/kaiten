import { Link } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureEntitlementLink } from '@/api-client';
import { useAiAccess } from '@/domains/ai-credits';
import { useFeatureWriteAccess } from '@/domains/feature-catalog';
import { TableCard } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useFeatureEntitlementLinks } from '../../hooks/use-feature-entitlement-links';
import { useOrganizationEntitlements } from '../../hooks/use-organization-entitlements';
import {
  entitlementLinkRows,
  linkableEntitlements,
} from '../../utils/feature-entitlement-links';
import { linkOffer } from '../../utils/feature-links';
import { FeatureEntitlementLinksTable } from './feature-entitlement-links-table';
import { LinkOfferNotice } from './shared/link-offer-notice';
import { LinksCardBody } from './shared/links-card-body';
import { LinksCardHeader } from './shared/links-card-header';
import { ShowEndedLinksSwitch } from './shared/show-ended-links-switch';
import { useLinksCardFocus } from './shared/use-links-card-focus';
import { UnlinkFeatureEntitlementDialog } from './unlink-feature-entitlement-dialog';

const EntitlementIcon = dataModelIcons.entitlement;

type FeatureEntitlementsCardProps = {
  featureSlug: string;
  /** Turns the switch of the links that ended, which whoever draws the card holds. */
  onShowEndedChange: (showEnded: boolean) => void;
  /** Whether the links that ended follow the live ones. */
  showEnded: boolean;
};

/**
 * The entitlements a Feature is linked to, in a card of its page: each entitlement with its type
 * and since when it is linked. The card is the twin of the one of the Feature's flags, without
 * the role and the beta stage, which an entitlement has none of.
 *
 * A session that may write a Feature links an entitlement through the dialog the header leads
 * to, a route of its own, when there is one to link (not a combined one, which is never
 * granted), and unlinks one from its row after a confirmation; the confirmation is held here, not
 * by the rows, so that a refusal that makes a row go away is still read. The links that ended
 * (unlinked, or the entitlement was deleted) follow the live ones, muted, when the switch asks
 * for them.
 */
export function FeatureEntitlementsCard({
  featureSlug,
  onShowEndedChange,
  showEnded,
}: FeatureEntitlementsCardProps) {
  const { t } = useTranslation();
  const access = useFeatureWriteAccess();
  const ai = useAiAccess();
  const focus = useLinksCardFocus();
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
  // Linking is a route over the page, which keeps the search of the address as it is.
  const opener =
    offer === 'available' ? (
      <Link
        params={{ featureSlug }}
        search={(previous) => previous}
        to="/catalog/features/$featureSlug/link-entitlement"
      />
    ) : null;

  return (
    <TableCard>
      <LinksCardHeader
        description={t('Pages.Features.Detail.Links.Entitlements.description')}
        Icon={EntitlementIcon}
        linkRef={focus.linkRef}
        linkLabel={t('Pages.Features.Detail.Links.Entitlements.Actions.link')}
        opener={opener}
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
          focusAfterRetry={focus.focusInCard}
          isEmpty={rows.length === 0}
          loadingLabel={t('Pages.Features.Detail.Links.Entitlements.loading')}
          onRetry={() => void links.refetch()}
          opener={opener}
          problem={{
            testId: 'feature-entitlements-error',
            titleKey: 'Pages.Features.Detail.Links.Entitlements.Problem.title',
          }}
          reading={{
            error: links.error,
            isError: links.isError && links.data === undefined,
            isPending: links.isPending,
            isPlaceholderData: links.isPlaceholderData,
          }}
        >
          <FeatureEntitlementLinksTable
            mayWrite={access.allowed}
            onUnlink={setUnlinking}
            rows={rows}
          />
        </LinksCardBody>
      </TableCard.Content>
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
