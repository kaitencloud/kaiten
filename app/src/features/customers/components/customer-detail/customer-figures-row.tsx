import {
  CalendarClock,
  CalendarX2,
  CircleAlert,
  Hourglass,
  MoonStar,
  TriangleAlert,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  type CustomerFigures,
  formatUtcDay,
  type SignalInstance,
  useDistanceText,
} from '@/domains/instance-signals';
import { StatCard } from '@/functionals/stat-card';
import { dataModelIcons } from '@/lib/data-model-icons';
import { cn } from '@/lib/utils';

const ATTENTION = {
  destructive: 'text-destructive-subtle-foreground',
  warning: 'text-warning-subtle-foreground',
} as const;

// Two figures always (the instances and the nearest term), two more where billing
// was read, three more where the standing was.
const COLUMNS: Record<number, string> = {
  2: 'md:grid-cols-2 xl:grid-cols-4',
  4: 'md:grid-cols-2 xl:grid-cols-4',
  5: 'md:grid-cols-3 xl:grid-cols-5',
  7: 'md:grid-cols-4 xl:grid-cols-7',
};

type CustomerFiguresRowProps<T extends SignalInstance & { name: string }> = {
  figures: CustomerFigures<T>;
};

/** A count that is a figure of the row: neutral at zero, coloured when it holds something that needs attention. */
function CountCard({
  count,
  label,
  tone,
  icon: Icon,
  helper,
  testId,
}: {
  count: number;
  helper?: string;
  icon: typeof CircleAlert;
  label: string;
  testId: string;
  tone?: keyof typeof ATTENTION;
}) {
  const colour = count > 0 && tone ? ATTENTION[tone] : undefined;

  return (
    <StatCard data-testid={testId}>
      <StatCard.Label>{label}</StatCard.Label>
      <StatCard.Icon className={colour}>
        <Icon aria-hidden />
      </StatCard.Icon>
      <StatCard.Value
        className={cn(count === 0 && 'text-muted-foreground', colour)}
      >
        {count}
      </StatCard.Value>
      {helper ? <StatCard.Helper>{helper}</StatCard.Helper> : null}
    </StatCard>
  );
}

/**
 * The figures of one customer over its instances, in a row under its header: how
 * many there are, how many are at a limit, to watch or silent, the nearest end of
 * a term (the most overdue one, when some is over), the trials running and the
 * subscriptions past due. They are cut out of what the console reads for every
 * instance of the organization, so nothing is read for the customer alone. A figure
 * whose read is missing is not drawn: the row has what the session may read.
 */
export function CustomerFiguresRow<
  T extends SignalInstance & { name: string },
>({ figures }: CustomerFiguresRowProps<T>) {
  const { t } = useTranslation();
  const distance = useDistanceText();
  const InstanceIcon = dataModelIcons.instance;
  const { nearestTerm, nextTrialEnd, standings } = figures;
  const word = (key: string, count: number) =>
    t(`Features.InstanceSignals.signals.${key}`, { count });
  const termTone: keyof typeof ATTENTION | undefined =
    nearestTerm?.term.kind === 'expired'
      ? 'destructive'
      : nearestTerm?.term.kind === 'future' && nearestTerm.term.soon
        ? 'warning'
        : undefined;
  const cards = [
    <StatCard data-testid="customer-figure-instances" key="instances">
      <StatCard.Label>
        {t('Pages.Customers.Detail.figures.instances')}
      </StatCard.Label>
      <StatCard.Icon>
        <InstanceIcon aria-hidden />
      </StatCard.Icon>
      <StatCard.Value>{figures.instances}</StatCard.Value>
    </StatCard>,
    ...(standings
      ? [
          <CountCard
            count={standings.atLimit}
            icon={CircleAlert}
            key="atLimit"
            label={word('atLimit', standings.atLimit)}
            testId="customer-figure-atLimit"
            tone="destructive"
          />,
          <CountCard
            count={standings.watch}
            icon={TriangleAlert}
            key="watch"
            label={word('watch', standings.watch)}
            testId="customer-figure-watch"
            tone="warning"
          />,
          <CountCard
            count={standings.silent}
            icon={MoonStar}
            key="silent"
            label={word('silent', standings.silent)}
            testId="customer-figure-silent"
          />,
        ]
      : []),
    <StatCard data-testid="customer-figure-nearestTerm" key="nearestTerm">
      <StatCard.Label>
        {t('Pages.Customers.Detail.figures.nearestTerm')}
      </StatCard.Label>
      <StatCard.Icon className={termTone && ATTENTION[termTone]}>
        {termTone === 'destructive' ? (
          <CalendarX2 aria-hidden />
        ) : (
          <CalendarClock aria-hidden />
        )}
      </StatCard.Icon>
      <StatCard.Value
        className={cn('text-xl md:text-2xl', termTone && ATTENTION[termTone])}
      >
        {nearestTerm
          ? formatUtcDay(nearestTerm.term.endsAt)
          : t('Pages.Customers.Detail.figures.noDate')}
      </StatCard.Value>
      {nearestTerm ? (
        <>
          <StatCard.Helper className="truncate">
            {nearestTerm.instance.name}
          </StatCard.Helper>
          <StatCard.Helper className="truncate">
            {distance(
              nearestTerm.term.days,
              nearestTerm.term.kind === 'expired',
            )}
          </StatCard.Helper>
        </>
      ) : null}
    </StatCard>,
    ...(figures.trials !== null && figures.pastDue !== null
      ? [
          <CountCard
            count={figures.trials}
            helper={
              nextTrialEnd
                ? t(
                    nextTrialEnd.over
                      ? 'Pages.Customers.Detail.figures.trialEnded'
                      : 'Pages.Customers.Detail.figures.trialNext',
                    { date: formatUtcDay(nextTrialEnd.endsAt) },
                  )
                : undefined
            }
            icon={Hourglass}
            key="trial"
            label={word('trial', figures.trials)}
            testId="customer-figure-trial"
          />,
          <CountCard
            count={figures.pastDue}
            icon={TriangleAlert}
            key="pastDue"
            label={word('pastDue', figures.pastDue)}
            testId="customer-figure-pastDue"
            tone="destructive"
          />,
        ]
      : []),
  ];

  return (
    <StatCard.Row columnsClassName={COLUMNS[cards.length]} dense>
      {cards}
    </StatCard.Row>
  );
}
