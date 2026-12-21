import { Plus } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureFlagLink } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { TableCard } from '@/functionals/table';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useFeatureFlagLinks } from '../../hooks/use-feature-flag-links';
import { useFeatureWriteAccess } from '../../hooks/use-feature-write-access';
import { useOrganizationFlags } from '../../hooks/use-organization-flags';
import {
  flagLinkOffer,
  flagLinkRows,
  linkableFlags,
} from '../../utils/feature-flag-links';
import { FeatureFlagsCardBody } from './feature-flags-card-body';
import { LinkFeatureFlagDialog } from './link-feature-flag-dialog';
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
  const switchId = useId();
  const access = useFeatureWriteAccess();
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
  const offer = flagLinkOffer({
    flagsState: organization.state,
    linkableCount: linkable.length,
    linksReady: links.data !== undefined,
    mayWrite: access.allowed,
  });
  const onLink = offer === 'available' ? () => setLinking(true) : null;

  return (
    <TableCard>
      <TableCard.Header>
        <TableCard.HeaderLeading>
          <TableCard.HeaderIcon>
            <FeatureFlagIcon />
          </TableCard.HeaderIcon>
          <TableCard.HeaderHeading>
            <TableCard.HeaderTitle>
              {t('Pages.Features.Detail.Links.Flags.title')}
            </TableCard.HeaderTitle>
            <TableCard.HeaderSubtitle>
              {t('Pages.Features.Detail.Links.Flags.description')}
            </TableCard.HeaderSubtitle>
          </TableCard.HeaderHeading>
        </TableCard.HeaderLeading>
        {onLink ? (
          <TableCard.HeaderActions>
            <Button onClick={onLink} size="sm" type="button">
              <Plus aria-hidden className="size-4" />
              {t('Pages.Features.Detail.Links.Flags.Actions.link')}
            </Button>
          </TableCard.HeaderActions>
        ) : null}
      </TableCard.Header>
      <TableCard.Toolbar>
        {offer === 'needsScope' ? (
          <p className="text-sm text-muted-foreground" role="status">
            {t('Pages.Features.Detail.Links.Flags.needsFlagsScope')}
          </p>
        ) : null}
        {offer === 'failed' ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-muted-foreground" role="status">
              {t('Pages.Features.Detail.Links.Flags.flagsFailed')}
            </p>
            <Button
              onClick={organization.retry}
              size="sm"
              type="button"
              variant="outline"
            >
              {t('Common.retry')}
            </Button>
          </div>
        ) : null}
        <label
          className="flex cursor-pointer items-center gap-2 text-sm md:ml-auto"
          htmlFor={switchId}
        >
          <Switch
            checked={showEnded}
            id={switchId}
            onCheckedChange={setShowEnded}
            size="sm"
          />
          {t('Pages.Features.Detail.Links.showEnded')}
        </label>
      </TableCard.Toolbar>
      <TableCard.Content>
        <FeatureFlagsCardBody
          featureSlug={featureSlug}
          mayWrite={access.allowed}
          onLink={onLink}
          onRetry={() => void links.refetch()}
          onUnlink={setUnlinking}
          reading={{
            error: links.error,
            isError: links.isError && links.data === undefined,
            isPending: links.isPending,
          }}
          rows={rows}
        />
      </TableCard.Content>
      <LinkFeatureFlagDialog
        featureSlug={featureSlug}
        flags={linkable}
        onOpenChange={setLinking}
        open={linking}
      />
      {unlinking ? (
        <UnlinkFeatureFlagDialog
          featureSlug={featureSlug}
          link={unlinking}
          onClose={() => setUnlinking(null)}
        />
      ) : null}
    </TableCard>
  );
}
