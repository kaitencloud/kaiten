import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { DashboardInstanceReports } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { useInstancesBilling } from '@/domains/billing';
import { useDistanceFrom } from '@/domains/instance-signals';
import { type TrialRow, trialsEnding } from '../logic/trials-ending';
import { CardLoading } from './card-loading';

const ROWS = 5;

/**
 * The trials that run, the soonest to end first: who to call before the first
 * invoice. The dates come from the subscriptions, the names from the summary, which
 * lists every instance. A session that may not read the subscriptions has no card.
 */
export function TrialsCard({
  instances,
}: {
  instances: DashboardInstanceReports[];
}) {
  const { t } = useTranslation();
  const billing = useInstancesBilling();
  const [now] = useState(() => new Date(Date.now()));
  const distance = useDistanceFrom(now);

  if (!billing.available && !billing.failed) {
    return null;
  }

  const trials = trialsEnding(instances, billing.summaryOf, now);
  const more = trials.length - ROWS;

  function renderTrial({ instance, stops, trial }: TrialRow) {
    return (
      <li
        key={instance.instanceSlug}
        className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 py-2.5 first:pt-0 last:pb-0"
      >
        <div className="min-w-0">
          <Link
            to="/customers/instances/$instanceSlug/billing"
            params={{ instanceSlug: instance.instanceSlug }}
            aria-label={`${instance.customerName}, ${instance.instanceName}`}
            className="font-medium hover:underline"
          >
            {instance.customerName}
          </Link>
          <p className="text-xs text-muted-foreground sm:truncate">
            {instance.licenseName} · {instance.instanceName}
          </p>
        </div>
        <div className="flex items-center gap-2 text-sm tabular-nums text-muted-foreground">
          {stops ? (
            <Badge variant="outline">{t('Pages.Dashboard.trials.stops')}</Badge>
          ) : null}
          {trial.endsAt ? distance(trial.endsAt) : null}
        </div>
      </li>
    );
  }

  function renderBody() {
    if (billing.isPending) {
      return <CardLoading />;
    }
    if (trials.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {t(
            billing.failed
              ? 'Pages.Dashboard.trials.unavailable'
              : 'Pages.Dashboard.trials.empty',
          )}
        </p>
      );
    }
    return (
      <ul className="divide-y divide-border">
        {trials.slice(0, ROWS).map(renderTrial)}
      </ul>
    );
  }

  return (
    <Card data-testid="dashboard-trials">
      <CardHeader>
        <CardTitle>{t('Pages.Dashboard.trials.title')}</CardTitle>
        <CardDescription>
          {t('Pages.Dashboard.trials.description')}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {renderBody()}
        {more > 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            <Link
              to="/customers/instances"
              search={{ signal: 'trial' }}
              className="hover:underline"
            >
              {t('Pages.Dashboard.trials.more', { count: more })}
            </Link>
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
