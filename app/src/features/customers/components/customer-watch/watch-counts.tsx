import { CircleCheck, Eye, Siren, type LucideIcon } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CUSTOMER_LEVELS,
  type CustomerLevel,
} from '@/domains/instance-signals';
import { StatCard, ToggleStatCard } from '@/functionals/stat-card';

const ICONS = {
  act: Siren,
  calm: CircleCheck,
  look: Eye,
} as const satisfies Record<CustomerLevel, LucideIcon>;

const TONES: Partial<Record<CustomerLevel, string>> = {
  act: 'text-destructive-subtle-foreground',
  look: 'text-warning-subtle-foreground',
};

type WatchCountsProps = {
  active: CustomerLevel | undefined;
  /** Whether every read is in: the third count then says "nothing to report", and else "no known signal". */
  complete: boolean;
  counts: Record<CustomerLevel, number>;
  onChange: (level: CustomerLevel | undefined) => void;
};

/**
 * Three counts above the table, over every customer whatever the search says:
 * those to act on, those to look at and the rest. Each is a toggle that narrows
 * the table to the customers of its level, through the level that counts them.
 */
export function WatchCounts({
  active,
  complete,
  counts,
  onChange,
}: WatchCountsProps) {
  const { t } = useTranslation();
  const scopeId = useId();

  return (
    <section
      aria-describedby={scopeId}
      aria-label={t('Pages.Customers.Watch.counts.label')}
    >
      <p className="sr-only" id={scopeId}>
        {t('Pages.Customers.Watch.counts.scope')}
      </p>
      <StatCard.Row columnsClassName="md:grid-cols-3 xl:grid-cols-3" dense>
        {CUSTOMER_LEVELS.map((level) => {
          const count = counts[level];
          const pressed = active === level;
          const Icon = ICONS[level];
          const word = level === 'calm' && !complete ? 'unknown' : level;

          return (
            <ToggleStatCard
              data-count={count}
              data-level={level}
              data-testid={`customer-level-${level}`}
              disabled={count === 0 && !pressed}
              icon={<Icon aria-hidden />}
              key={level}
              label={t(`Pages.Customers.Watch.counts.${word}`, { count })}
              onPress={() => onChange(pressed ? undefined : level)}
              pressed={pressed}
              tone={count > 0 ? TONES[level] : undefined}
              value={count}
            />
          );
        })}
      </StatCard.Row>
    </section>
  );
}
