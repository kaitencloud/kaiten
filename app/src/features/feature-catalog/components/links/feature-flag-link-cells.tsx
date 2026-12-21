import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { FeatureFlag } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import { BetaStageLabel } from '@/domains/flag-signals';
import { formatDate } from '@/lib/detail';
import type { FlagLinkRow } from '../../utils/feature-flag-links';
import { EMPTY_VALUE, EMPTY_VALUE_CLASS_NAME } from '../shared/empty-value';

// Written out in full: no check reads a key built from a type or an ending at run time.
const TYPE_LABEL_KEYS = {
  boolean: 'Pages.FeatureFlags.Types.boolean',
  number: 'Pages.FeatureFlags.Types.number',
  object: 'Pages.FeatureFlags.Types.object',
  string: 'Pages.FeatureFlags.Types.string',
} as const satisfies Record<FeatureFlag['type'], string>;

const ENDED_KEYS = {
  DELETED: 'Pages.Features.Detail.Links.Flags.Ended.DELETED',
  UNLINKED: 'Pages.Features.Detail.Links.Flags.Ended.UNLINKED',
} as const;

const Dash = () => (
  <span className={EMPTY_VALUE_CLASS_NAME}>{EMPTY_VALUE}</span>
);

/**
 * The flag a link names: its name and its slug. While the flag exists the name is a link to its
 * page; once it is gone, the name the flag had is plain text.
 */
export function FlagCell({ row }: { row: FlagLinkRow }) {
  const { flag } = row.link;

  return (
    <div className="space-y-0.5 whitespace-normal">
      <p className="font-medium break-words">
        {row.pageSlug === null ? (
          flag.name
        ) : (
          <Link
            className="underline-offset-4 hover:underline"
            params={{ featureFlagSlug: row.pageSlug }}
            to="/feature-flags/$featureFlagSlug"
          >
            {flag.name}
          </Link>
        )}
      </p>
      <p className="font-mono text-xs break-all text-muted-foreground">
        {flag.slug}
      </p>
    </div>
  );
}

/** The value type of the flag, which a link that ended no longer knows. */
export function FlagTypeCell({ row }: { row: FlagLinkRow }) {
  const { t } = useTranslation();
  const { type } = row.link.flag;

  return type ? (
    <Badge variant="secondary">{t(TYPE_LABEL_KEYS[type])}</Badge>
  ) : (
    <Dash />
  );
}

/** The stage the flag's own metadata names, as the flag's page words it; a dash when there is none to show. */
export function FlagBetaStageCell({ row }: { row: FlagLinkRow }) {
  return row.betaStage === null ? (
    <Dash />
  ) : (
    <span>
      <BetaStageLabel stage={row.betaStage} />
    </span>
  );
}

/**
 * When the link was made and, once it has ended, when and why: a person unlinked it, or the flag
 * was deleted.
 */
export function FlagLinkedCell({ row }: { row: FlagLinkRow }) {
  const { i18n, t } = useTranslation();
  const locale = i18n.resolvedLanguage ?? 'en-US';
  const { endedAs, endedAt, linkedAt } = row.link;

  return (
    <div className="space-y-0.5 whitespace-normal">
      <p>{formatDate(linkedAt, locale)}</p>
      {endedAs && endedAt ? (
        <p className="text-xs">
          {t(ENDED_KEYS[endedAs], { date: formatDate(endedAt, locale) })}
        </p>
      ) : null}
    </div>
  );
}
