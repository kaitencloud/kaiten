import {
  Check,
  CircleCheck,
  CircleHelp,
  Minus,
  TriangleAlert,
} from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import type { WebhookMatrixRow } from '../../utils/webhook-event-matrix';

export function WebhookReceptionMark({
  received,
  everyEvent = false,
}: {
  received: boolean;
  everyEvent?: boolean;
}) {
  const { t } = useTranslation();
  const Icon = received ? (everyEvent ? CircleCheck : Check) : Minus;
  return (
    <span className="flex items-center gap-1">
      <Icon
        aria-hidden="true"
        className={
          received
            ? 'size-4 text-primary-subtle-foreground'
            : 'size-4 text-muted-foreground'
        }
      />
      <span className="sr-only">
        {t(
          `Pages.Integrations.Webhooks.Matrix.${received ? (everyEvent ? 'receivedEveryEvent' : 'received') : 'notReceived'}`,
        )}
      </span>
    </span>
  );
}

export function WebhookUnofferedMark({ known = true }: { known?: boolean }) {
  const { t } = useTranslation();
  const reasonId = useId();
  const reason = t(
    `Pages.Integrations.Webhooks.Matrix.${known ? 'notOfferedReason' : 'unknownReason'}`,
  );
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger
          render={
            <button
              type="button"
              aria-describedby={reasonId}
              className="inline-flex cursor-help items-center gap-1 align-middle text-xs text-muted-foreground"
            />
          }
        >
          <CircleHelp aria-hidden="true" className="size-3.5 shrink-0" />
          {t(
            `Pages.Integrations.Webhooks.Matrix.${known ? 'notOffered' : 'unknownType'}`,
          )}
        </TooltipTrigger>
        <span className="sr-only" id={reasonId}>
          {reason}
        </span>
        <TooltipContent className="max-w-72">{reason}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function WebhookUnheardMark() {
  const { t } = useTranslation();
  return (
    <span className="flex items-center gap-1 text-xs text-warning-subtle-foreground">
      <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
      {t('Pages.Integrations.Webhooks.Matrix.noWebhook')}
    </span>
  );
}

export function WebhookEventSummary({ row }: { row: WebhookMatrixRow }) {
  const { t } = useTranslation();
  if (row.offered && !row.receivedBy.size) return <WebhookUnheardMark />;
  return (
    <span className="flex flex-wrap items-center gap-2 text-xs">
      {!row.offered ? <WebhookUnofferedMark known={row.known} /> : null}
      {row.receivedBy.size ? (
        <span>
          {t('Pages.Integrations.Webhooks.Matrix.receivers', {
            count: row.receivedBy.size,
          })}
        </span>
      ) : null}
    </span>
  );
}

export function WebhookGroupCoverage({ count }: { count: number }) {
  const { t } = useTranslation();
  return count ? (
    <span className="flex items-center gap-1 text-warning-subtle-foreground">
      <TriangleAlert aria-hidden="true" className="size-3.5 shrink-0" />
      {t('Pages.Integrations.Webhooks.Matrix.groupUnheard', { count })}
    </span>
  ) : (
    <span className="flex items-center gap-1">
      <Check aria-hidden="true" className="size-3.5 shrink-0" />
      {t('Pages.Integrations.Webhooks.Matrix.allReceived')}
    </span>
  );
}

export function WebhookMatrixLegend({
  everyEvent,
  unknownType,
}: {
  everyEvent: boolean;
  unknownType: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      role="group"
      aria-label={t('Pages.Integrations.Webhooks.Matrix.legend')}
      className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground [&>span]:shrink-0"
    >
      <span className="flex items-center gap-1">
        <span aria-hidden="true" className="inline-flex">
          <WebhookReceptionMark received />
        </span>
        {t('Pages.Integrations.Webhooks.Matrix.received')}
      </span>
      {everyEvent ? (
        <span className="flex items-center gap-1">
          <span aria-hidden="true" className="inline-flex">
            <WebhookReceptionMark received everyEvent />
          </span>
          {t('Pages.Integrations.Webhooks.Matrix.receivedEveryEvent')}
        </span>
      ) : null}
      <span className="flex items-center gap-1">
        <span aria-hidden="true" className="inline-flex">
          <WebhookReceptionMark received={false} />
        </span>
        {t('Pages.Integrations.Webhooks.Matrix.notReceived')}
      </span>
      <WebhookUnheardMark />
      <span className="inline-flex items-center">
        <WebhookUnofferedMark />
      </span>
      {unknownType ? (
        <span className="inline-flex items-center">
          <WebhookUnofferedMark known={false} />
        </span>
      ) : null}
    </div>
  );
}
