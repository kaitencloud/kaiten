import {
  Archive,
  CalendarClock,
  CalendarX2,
  CreditCard,
  Eye,
  Gauge,
  Hourglass,
  type LucideIcon,
  MapPinOff,
  OctagonAlert,
  TriangleAlert,
  VolumeX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Badge } from '@/components/ui/badge';
import {
  type CustomerSignal,
  WATCH_SIGNAL_TONE,
  type WatchSignalKind,
  type WatchTone,
} from '@/domains/instance-signals';
import { cn } from '@/lib/utils';

const ICONS = {
  archivedVersion: Archive,
  atLimit: Gauge,
  degraded: TriangleAlert,
  incident: OctagonAlert,
  noZone: MapPinOff,
  pastDue: CreditCard,
  silent: VolumeX,
  termExpired: CalendarX2,
  termSoon: CalendarClock,
  trial: Hourglass,
  watch: Eye,
} as const satisfies Record<WatchSignalKind, LucideIcon>;

const TONE_CLASS: Record<WatchTone, string> = {
  act: 'border-transparent bg-destructive-subtle text-destructive-subtle-foreground',
  look: 'border-transparent bg-warning-subtle text-warning-subtle-foreground',
};

const TONES: readonly WatchTone[] = ['act', 'look'];

/** One signal as a badge with its word, an icon and, for a customer, the instance or the number of instances behind it. */
function SignalBadge({
  kind,
  instanceNames,
}: {
  kind: WatchSignalKind;
  /** The instances that raise it, for a customer's row; none for an instance's own. */
  instanceNames?: string[];
}) {
  const { t } = useTranslation();
  const Icon = ICONS[kind];
  const tone = WATCH_SIGNAL_TONE[kind];
  const word = t(`Pages.Customers.Watch.signal.${kind}`);

  return (
    <Badge
      className={cn('gap-1 font-medium', TONE_CLASS[tone])}
      data-signal={kind}
      title={instanceNames?.join(', ')}
      variant="outline"
    >
      <Icon aria-hidden className="size-3 shrink-0" />
      <span className="whitespace-nowrap">{word}</span>
      {instanceNames ? (
        <span className="font-normal">
          {instanceNames.length === 1
            ? instanceNames[0]
            : t('Pages.Customers.Watch.instances', {
                count: instanceNames.length,
              })}
          {/* The names sit in the title for a pointer; here they are text for the rest. */}
          {instanceNames.length > 1 ? (
            <span className="sr-only">{`: ${instanceNames.join(', ')}`}</span>
          ) : null}
        </span>
      ) : null}
    </Badge>
  );
}

type SignalBadgesProps = {
  /** A read is missing: no signal raised is "no known signal", not "nothing to report". */
  complete: boolean;
} & (
  | { signals: CustomerSignal<{ name: string }>[]; kinds?: undefined }
  | { kinds: WatchSignalKind[]; signals?: undefined }
);

/**
 * The signals of a customer, in two groups behind a word each, "To act on" and "To
 * look at", so that the tone is said and never only coloured; or the signals one
 * instance raises itself. With none, the row says so in words, and says "no known
 * signal" while a read is missing.
 */
export function SignalBadges({ complete, kinds, signals }: SignalBadgesProps) {
  const { t } = useTranslation();

  if (kinds) {
    return kinds.length === 0 ? (
      <span className="text-muted-foreground" aria-hidden>
        —
      </span>
    ) : (
      <ul className="flex flex-wrap gap-1.5">
        {kinds.map((kind) => (
          <li key={kind}>
            <SignalBadge kind={kind} />
          </li>
        ))}
      </ul>
    );
  }
  if (signals.length === 0) {
    return (
      <span className="text-sm text-muted-foreground">
        {t(
          complete
            ? 'Pages.Customers.Watch.level.calm'
            : 'Pages.Customers.Watch.level.unknown',
        )}
      </span>
    );
  }

  return (
    // Wide enough for the badges to wrap in rows of two or three instead of one by one.
    <div className="flex min-w-96 flex-col gap-1">
      {TONES.map((tone) => {
        const group = signals.filter((signal) => signal.tone === tone);

        return group.length === 0 ? null : (
          <div className="flex items-start gap-1.5" data-tone={tone} key={tone}>
            <span className="w-16 shrink-0 pt-0.5 text-xs font-medium text-muted-foreground">
              {t(`Pages.Customers.Watch.level.${tone}`)}
            </span>
            <ul className="flex flex-wrap gap-1.5">
              {group.map((signal) => (
                <li key={signal.kind}>
                  <SignalBadge
                    instanceNames={signal.instances.map(
                      (instance) => instance.name,
                    )}
                    kind={signal.kind}
                  />
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
