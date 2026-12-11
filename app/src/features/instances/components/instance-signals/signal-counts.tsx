import {
  CalendarClock,
  CalendarX2,
  CircleAlert,
  Hourglass,
  type LucideIcon,
  MoonStar,
  TriangleAlert,
} from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  countSignal,
  type InstanceSignals,
  type SignalInstance,
  type SignalKey,
} from '@/domains/instance-signals';
import { StatCard, ToggleStatCard } from '@/functionals/stat-card';

// A state, a date or a property keeps its own glyph: none of these is an entity.
const ICONS = {
  atLimit: CircleAlert,
  expired: CalendarX2,
  pastDue: TriangleAlert,
  silent: MoonStar,
  soon: CalendarClock,
  trial: Hourglass,
  watch: TriangleAlert,
} as const satisfies Record<SignalKey, LucideIcon>;

// A count stays neutral until it holds something that needs attention: a
// zero is not a success. What is over or refused reads as a failure, what is
// near as a warning.
const TONES: Partial<Record<SignalKey, string>> = {
  atLimit: 'text-destructive-subtle-foreground',
  expired: 'text-destructive-subtle-foreground',
  pastDue: 'text-destructive-subtle-foreground',
  soon: 'text-warning-subtle-foreground',
  watch: 'text-warning-subtle-foreground',
};

// One row for every card there can be: the counts that read only the instances,
// then those of billing, then those of the standing.
const COLUMNS: Record<number, string> = {
  2: 'md:grid-cols-2 xl:grid-cols-4',
  4: 'md:grid-cols-2 xl:grid-cols-4',
  5: 'md:grid-cols-3 xl:grid-cols-5',
  7: 'md:grid-cols-4 xl:grid-cols-7',
};

type SignalCountsProps = {
  /** The signal the list is narrowed to, if any. */
  active: SignalKey | undefined;
  instances: readonly SignalInstance[];
  /** Narrows the list to a signal, or takes the narrowing off when it is the active one. */
  onChange: (signal: SignalKey | undefined) => void;
  signals: InstanceSignals;
};

/**
 * The counts above the list, over every instance of the organization: terms over
 * or ending soon, trials running and subscriptions past due, instances at a limit,
 * to watch or silent. Each one is a toggle that narrows the list to the instances
 * it counts, through the predicate that counts them. A count whose read is missing
 * is not drawn; a count of zero leads nowhere. The counts read every instance, while
 * the pressed one narrows the rows that the other filters of the list left: a card can
 * read 7 above 2 rows. The section says so to assistive technology.
 */
export function SignalCounts({
  active,
  instances,
  onChange,
  signals,
}: SignalCountsProps) {
  const { t } = useTranslation();
  const rows = instances.map(signals.rowOf);
  const scopeId = useId();

  return (
    <section
      aria-describedby={scopeId}
      aria-label={t('Pages.Customers.Instances.Signals.label')}
    >
      <p className="sr-only" id={scopeId}>
        {t('Pages.Customers.Instances.Signals.scope')}
      </p>
      <StatCard.Row columnsClassName={COLUMNS[signals.keys.length]} dense>
        {signals.keys.map((key) => {
          const count = countSignal(rows, key);
          const pressed = active === key;
          const Icon = ICONS[key];

          return (
            <ToggleStatCard
              data-count={count}
              data-signal={key}
              data-testid={`instance-signal-${key}`}
              disabled={count === 0 && !pressed}
              helper={
                key === 'soon'
                  ? t('Features.InstanceSignals.signals.soonHelper')
                  : undefined
              }
              icon={<Icon aria-hidden />}
              key={key}
              label={t(`Features.InstanceSignals.signals.${key}`, { count })}
              onPress={() => onChange(pressed ? undefined : key)}
              pressed={pressed}
              tone={count > 0 ? TONES[key] : undefined}
              value={count}
            />
          );
        })}
      </StatCard.Row>
    </section>
  );
}
