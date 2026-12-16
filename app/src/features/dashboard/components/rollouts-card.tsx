import { Link } from '@tanstack/react-router';
import { ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import {
  type CalendarRow,
  sourceName,
  standingText,
} from '@/domains/flag-signals';

const ROWS = 5;

/** The dated rollouts under way, with the share they reached, then the ones to come. */
export function RolloutsCard({ rollouts }: { rollouts: CalendarRow[] }) {
  const { t } = useTranslation();
  const more = rollouts.length - ROWS;

  function renderRollout(row: CalendarRow) {
    return (
      <li key={row.key} className="py-2.5 first:pt-0 last:pb-0">
        <Link
          to="/feature-flags/$featureFlagSlug"
          params={{ featureFlagSlug: row.flag.slug ?? row.flag.id ?? '' }}
          aria-label={`${row.flag.name}, ${sourceName(row, t)}`}
          className="font-medium hover:underline"
        >
          {row.flag.name}
        </Link>
        <p className="text-sm">{standingText(row, t)}</p>
        <p className="text-xs text-muted-foreground">{sourceName(row, t)}</p>
      </li>
    );
  }

  return (
    <Card data-testid="dashboard-rollouts">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle>{t('Pages.Dashboard.rollouts.title')}</CardTitle>
          <CardDescription>
            {t('Pages.Dashboard.rollouts.description')}
          </CardDescription>
        </div>
        <Link
          to="/feature-flags"
          search={{ view: 'calendar' }}
          className="inline-flex items-center gap-1 text-sm font-medium text-primary-subtle-foreground"
        >
          {t('Pages.Dashboard.rollouts.viewAll')}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        {rollouts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t('Pages.Dashboard.rollouts.empty')}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {rollouts.slice(0, ROWS).map(renderRollout)}
          </ul>
        )}
        {more > 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            <Link
              to="/feature-flags"
              search={{ view: 'calendar' }}
              className="hover:underline"
            >
              {t('Pages.Dashboard.rollouts.more', { count: more })}
            </Link>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
