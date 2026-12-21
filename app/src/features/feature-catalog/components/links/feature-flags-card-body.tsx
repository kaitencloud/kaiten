import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { FeatureFlagLink } from '@/api-client';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { ListEmptyState } from '@/domains/billing';
import { dataModelIcons } from '@/lib/data-model-icons';
import type { FlagLinkRow } from '../../utils/feature-flag-links';
import { ReadProblem } from '../shared/read-problem';
import { FeatureFlagLinksTable } from './feature-flag-links-table';

const FeatureFlagIcon = dataModelIcons.featureFlag;

type FeatureFlagsCardBodyProps = {
  featureSlug: string;
  /** Opens the dialog that links a flag, when the session may and there is a flag to link. */
  onLink: (() => void) | null;
  onRetry: () => void;
  onUnlink: (link: FeatureFlagLink) => void;
  mayWrite: boolean;
  /** The reading of the links: what the card has to say before it has rows. */
  reading: { error: unknown; isError: boolean; isPending: boolean };
  rows: FlagLinkRow[];
};

/**
 * What the card holds under its toolbar: a skeleton while the links are read, the refusal of the
 * read with a way to ask again, the empty state (which invites a session that may link to do
 * it), or the table.
 */
export function FeatureFlagsCardBody({
  featureSlug,
  mayWrite,
  onLink,
  onRetry,
  onUnlink,
  reading,
  rows,
}: FeatureFlagsCardBodyProps) {
  const { t } = useTranslation();
  let body: ReactNode;

  if (reading.isPending) {
    body = (
      <Skeleton
        aria-busy="true"
        aria-label={t('Pages.Features.Detail.Links.Flags.loading')}
        className="h-32 w-full"
        role="status"
      />
    );
  } else if (reading.isError) {
    body = (
      <ReadProblem
        error={reading.error}
        onRetry={onRetry}
        testId="feature-flags-error"
        titleKey="Pages.Features.Detail.Links.Flags.Problem.title"
      />
    );
  } else if (rows.length === 0) {
    body = (
      <ListEmptyState
        className="py-10"
        description={t(
          onLink
            ? 'Pages.Features.Detail.Links.Flags.Empty.descriptionWriter'
            : 'Pages.Features.Detail.Links.Flags.Empty.description',
        )}
        icon={FeatureFlagIcon}
        testId="feature-flags-empty"
        title={t('Pages.Features.Detail.Links.Flags.Empty.title')}
      >
        {onLink ? (
          <Button onClick={onLink} size="sm" type="button" variant="outline">
            {t('Pages.Features.Detail.Links.Flags.Actions.link')}
          </Button>
        ) : null}
      </ListEmptyState>
    );
  } else {
    return (
      <FeatureFlagLinksTable
        featureSlug={featureSlug}
        mayWrite={mayWrite}
        onUnlink={onUnlink}
        rows={rows}
      />
    );
  }

  // The skeleton, the refusal and the empty state sit in the card's margins, as a table's rows
  // sit edge to edge.
  return <div className="px-6 pb-2">{body}</div>;
}
