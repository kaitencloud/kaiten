import { Link } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import type { FeatureFlag } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import { EMPTY_VALUE, EMPTY_VALUE_CLASS_NAME } from '@/domains/feature-catalog';
import { BetaStageLabel } from '@/domains/flag-signals';
import type { FlagLinkRow } from '../../utils/feature-flag-links';

// Written out in full: no check reads a key built from a type or an ending at run time.
const TYPE_LABEL_KEYS = {
  boolean: 'Pages.FeatureFlags.Types.boolean',
  number: 'Pages.FeatureFlags.Types.number',
  object: 'Pages.FeatureFlags.Types.object',
  string: 'Pages.FeatureFlags.Types.string',
} as const satisfies Record<FeatureFlag['type'], string>;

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
      <p className="font-medium wrap-anywhere">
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
      <p className="font-mono text-xs wrap-anywhere text-muted-foreground">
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
