import type { FeatureFlag } from '@/api-client';
import { Badge } from '@/components/ui/badge';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { formatDate, formatNumber } from '@/lib/format-date';
import { useTranslation } from 'react-i18next';
import { flagLadder, type FlagServing } from '../rollout/logic/flag-serving';

const TEXT = 'Pages.FeatureFlags.Attention.ladder';
const utcDate = (date: string) =>
  formatDate(date, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });

export function FlagServingDisplay({
  serving,
  source = 'rule',
}: {
  serving: FlagServing;
  source?: 'rule' | 'default';
}) {
  const { t } = useTranslation();
  if (serving.kind === 'single')
    return (
      <span>
        {t(`${TEXT}.${source === 'default' ? 'defaultSingle' : 'ruleSingle'}`, {
          variant: serving.variant,
        })}
      </span>
    );
  const renderShare = ({
    variant,
    percent,
  }: {
    variant: string;
    percent: number;
  }) => (
    <Badge className="font-normal" key={variant} variant="outline">
      {t(`${TEXT}.share`, {
        variant,
        percent: formatNumber(percent, { maximumFractionDigits: 1 }),
      })}
    </Badge>
  );
  const state = serving.kind === 'dated' ? serving.state : null;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {state === 'running' && serving.kind === 'dated' ? (
        <span className="text-xs text-muted-foreground">
          {t(`${TEXT}.running`, {
            percent: formatNumber(
              serving.shares.find(
                (share) => share.variant === serving.rollout.end.variant,
              )?.percent ?? 0,
              {
                maximumFractionDigits: 1,
              },
            ),
            variant: serving.rollout.end.variant,
          })}
        </span>
      ) : null}
      {serving.kind === 'dated' && state !== 'running' ? (
        <span className="text-xs text-muted-foreground">
          {t(`${TEXT}.${state}`, {
            date: utcDate(
              state === 'scheduled'
                ? serving.rollout.start.date
                : serving.rollout.end.date,
            ),
          })}
        </span>
      ) : null}
      {serving.shares.length ? (
        serving.shares.map(renderShare)
      ) : (
        <span>
          {t(
            `${TEXT}.${source === 'default' ? 'noDefaultVariant' : 'skipped'}`,
          )}
        </span>
      )}
    </span>
  );
}

export function FlagRuleLadder({
  flag,
  now,
  expressions = false,
}: {
  flag: FeatureFlag;
  now: Date;
  expressions?: boolean;
}) {
  const { t } = useTranslation();
  const ladder = flagLadder(flag, now);
  const renderRule = (rung: (typeof ladder.rungs)[number]) => (
    <li className="space-y-1 border-l-2 border-border pl-2" key={rung.position}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <Tooltip>
          <TooltipTrigger
            render={<span className="text-xs font-medium" tabIndex={0} />}
          >
            {t(`${TEXT}.rule`, {
              position: rung.position,
              name: rung.rule.name,
            })}
          </TooltipTrigger>
          <TooltipContent className="max-w-sm break-words font-mono">
            {rung.rule.rule}
          </TooltipContent>
        </Tooltip>
        <span aria-hidden>→</span>
        <FlagServingDisplay serving={rung.serving} />
      </div>
      {expressions ? (
        <code className="block break-all text-xs text-muted-foreground">
          {rung.rule.rule}
        </code>
      ) : null}
    </li>
  );
  return (
    <section
      aria-label={t(`${TEXT}.label`, { name: flag.name })}
      className="min-w-0 space-y-2 text-sm"
      data-testid="flag-rule-ladder"
    >
      {!ladder.evaluated ? (
        <Badge variant="secondary">{t(`${TEXT}.disabled`)}</Badge>
      ) : null}
      {ladder.rungs.length ? (
        <ol className="space-y-2">{ladder.rungs.map(renderRule)}</ol>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 border-l-2 border-border pl-2">
        <span className="text-xs font-semibold">{t(`${TEXT}.otherwise`)}</span>
        <span aria-hidden>→</span>
        <FlagServingDisplay serving={ladder.fallback} source="default" />
      </div>
    </section>
  );
}
