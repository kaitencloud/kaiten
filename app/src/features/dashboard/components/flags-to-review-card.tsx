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
  FlagLink,
  type FlagReading,
  FlagSignalBadges,
} from '@/domains/flag-signals';

const ROWS = 5;

/** The flags with something to clean up or to fix, the first of the flags page's own order. */
export function FlagsToReviewCard({
  hasFlags,
  readings,
}: {
  hasFlags: boolean;
  readings: FlagReading[];
}) {
  const { t } = useTranslation();
  const more = readings.length - ROWS;

  function renderFlag({ flag, reasons, signals }: FlagReading) {
    return (
      <li key={flag.id} className="space-y-1.5 py-2.5 first:pt-0 last:pb-0">
        <FlagLink flag={flag} />
        <FlagSignalBadges signals={signals} reasons={reasons} />
        {/* A touch screen never opens the tooltips: the first reason is spelled out. */}
        <p className="text-xs text-muted-foreground">
          {t(`Pages.FeatureFlags.Attention.explanations.${signals[0]}`)}
        </p>
      </li>
    );
  }

  return (
    <Card data-testid="dashboard-flags-to-review">
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0">
          <CardTitle>{t('Pages.Dashboard.flagsToReview.title')}</CardTitle>
          <CardDescription>
            {t('Pages.Dashboard.flagsToReview.description')}
          </CardDescription>
        </div>
        <Link
          to="/feature-flags"
          className="inline-flex shrink-0 items-center gap-1 text-sm font-medium whitespace-nowrap text-primary-subtle-foreground"
        >
          {t('Pages.Dashboard.flags.viewAll')}
          <ArrowRight className="size-3.5" aria-hidden />
        </Link>
      </CardHeader>
      <CardContent>
        {readings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {t(
              hasFlags
                ? 'Pages.Dashboard.flagsToReview.empty'
                : 'Pages.Dashboard.flags.empty',
            )}
          </p>
        ) : (
          <ul className="divide-y divide-border">
            {readings.slice(0, ROWS).map(renderFlag)}
          </ul>
        )}
        {more > 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            <Link to="/feature-flags" className="hover:underline">
              {t('Pages.Dashboard.flagsToReview.more', { count: more })}
            </Link>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
