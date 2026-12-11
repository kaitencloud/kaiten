import {
  CalendarClock,
  CalendarX2,
  CircleAlert,
  Hourglass,
  type LucideIcon,
  MoonStar,
  TriangleAlert,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  countSignal,
  type InstanceSignals,
  type SignalInstance,
  type SignalKey,
} from '@/domains/instance-signals';
import { StatCard } from '@/functionals/stat-card';
import { cn } from '@/lib/utils';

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

const BUTTON =
  'text-left underline-offset-4 outline-none after:absolute after:inset-0 hover:underline focus-visible:underline disabled:pointer-events-none disabled:no-underline';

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
 * is not drawn; a count of zero leads nowhere.
 */
export function SignalCounts({
  active,
  instances,
  onChange,
  signals,
}: SignalCountsProps) {
  const { t } = useTranslation();
  const rows = instances.map(signals.rowOf);

  return (
    <section aria-label={t('Pages.Customers.Instances.Signals.label')}>
      <StatCard.Row columnsClassName={COLUMNS[signals.keys.length]} dense>
        {signals.keys.map((key) => {
          const count = countSignal(rows, key);
          const pressed = active === key;
          const Icon = ICONS[key];
          const tone = count > 0 ? TONES[key] : undefined;

          return (
            <StatCard
              className={cn(
                'relative transition-colors',
                (count > 0 || pressed) && 'hover:bg-muted/40',
                'has-[button:focus-visible]:ring-[3px] has-[button:focus-visible]:ring-ring/50',
                pressed && 'border-primary bg-primary-subtle/40',
              )}
              data-count={count}
              data-signal={key}
              data-testid={`instance-signal-${key}`}
              key={key}
            >
              <StatCard.Label>
                <button
                  aria-pressed={pressed}
                  className={BUTTON}
                  disabled={count === 0 && !pressed}
                  onClick={() => onChange(pressed ? undefined : key)}
                  type="button"
                >
                  {t(`Features.InstanceSignals.signals.${key}`, { count })}
                </button>
              </StatCard.Label>
              <StatCard.Icon className={tone}>
                <Icon aria-hidden />
              </StatCard.Icon>
              <StatCard.Value
                className={cn(count === 0 && 'text-muted-foreground', tone)}
              >
                {count}
              </StatCard.Value>
              {key === 'soon' ? (
                <StatCard.Helper>
                  {t('Features.InstanceSignals.signals.soonHelper')}
                </StatCard.Helper>
              ) : null}
            </StatCard>
          );
        })}
      </StatCard.Row>
    </section>
  );
}
