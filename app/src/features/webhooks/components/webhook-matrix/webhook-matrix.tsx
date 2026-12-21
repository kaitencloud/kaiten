import { Link } from '@tanstack/react-router';
import { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { MatrixGrid, revealMatrixCell } from '@/functionals/matrix-grid';
import type {
  WebhookEventMatrix,
  WebhookMatrixColumn,
  WebhookMatrixGroup as Group,
} from '../../utils/webhook-event-matrix';
import { WEBHOOK_LIST_PAGE_LIMIT } from '../../utils/webhook-event-matrix';
import { WebhookMatrixGroup } from './webhook-matrix-group';
import { WebhookMatrixLegend } from './webhook-matrix-marks';

interface Props {
  matrix: WebhookEventMatrix;
  groups: Group[];
  openGroups: ReadonlySet<string>;
  onToggle: (id: string) => void;
  query: string;
  searching: boolean;
  onlyUnheard: boolean;
}

/** Only safe column summaries reach the DOM; no detail or delivery read is needed. */
export const WebhookMatrix = memo(function WebhookMatrix(props: Props) {
  const { t } = useTranslation();
  function renderHead(column: WebhookMatrixColumn) {
    const ambiguous =
      column.destination &&
      props.matrix.columns.some(
        (other) =>
          other.id !== column.id &&
          other.host === column.host &&
          other.destination === column.destination,
      );
    const destination = ambiguous
      ? `${column.destination} · ${column.id}`
      : column.destination;
    return (
      <MatrixGrid.ColumnHead
        className="w-44 max-w-52 align-top"
        key={column.id}
      >
        <Link
          aria-label={
            destination
              ? t('Pages.Integrations.Webhooks.Matrix.editDestination', {
                  host: column.host,
                  destination,
                })
              : t('Pages.Integrations.Webhooks.Table.edit', {
                  host: column.host,
                })
          }
          className="block truncate font-medium text-foreground underline decoration-border underline-offset-4 hover:decoration-foreground"
          params={{ webhookId: column.id }}
          preload={false}
          to="/integrations/webhooks/$webhookId/edit"
        >
          {column.host}
        </Link>
        {column.destination ? (
          <span className="mt-1 block truncate font-mono text-[11px] text-muted-foreground">
            {column.destination}
          </span>
        ) : null}
        <span className="mt-1 block text-xs font-normal text-muted-foreground">
          {column.everyEvent
            ? t('Pages.Integrations.Webhooks.Table.everyEvent')
            : t('Pages.Integrations.Webhooks.Matrix.events', {
                count: column.eventCount,
              })}
        </span>
      </MatrixGrid.ColumnHead>
    );
  }
  function renderGroup(group: Group) {
    return (
      <WebhookMatrixGroup
        columns={props.matrix.columns}
        group={group}
        key={group.id}
        onToggle={props.onToggle}
        open={props.openGroups.has(group.id)}
      />
    );
  }
  const empty = props.onlyUnheard
    ? props.searching
      ? t('Pages.Integrations.Webhooks.Matrix.noUnheardMatch', {
          query: props.query.trim(),
        })
      : t('Pages.Integrations.Webhooks.Matrix.noUnheard')
    : t('Pages.Integrations.Webhooks.Matrix.noMatch', {
        query: props.query.trim(),
      });
  return (
    <div
      className="flex h-auto min-h-0 min-w-0 flex-col gap-3 md:h-full"
      onFocusCapture={(event) => revealMatrixCell(event.target as HTMLElement)}
    >
      <MatrixGrid
        aria-label={t('Pages.Integrations.Webhooks.Matrix.region')}
        className="@container min-h-0 min-w-0 shrink max-md:max-h-[60dvh] md:max-h-full"
        columns={props.matrix.columns.length + 2}
      >
        <MatrixGrid.Head>
          {props.matrix.incomplete ? (
            <MatrixGrid.Row>
              <td
                colSpan={props.matrix.columns.length + 2}
                data-slot="webhook-matrix-caption"
                className="bg-card px-3 py-2 text-left text-xs text-muted-foreground"
              >
                <span className="sticky left-0 block max-w-[min(40rem,calc(100cqw-1.5rem))]">
                  {t('Pages.Integrations.Webhooks.Matrix.incomplete', {
                    count: WEBHOOK_LIST_PAGE_LIMIT,
                  })}
                </span>
              </td>
            </MatrixGrid.Row>
          ) : null}
          <MatrixGrid.Row>
            <MatrixGrid.Corner className="align-top">
              {t('Pages.Integrations.Webhooks.Matrix.event')}
            </MatrixGrid.Corner>
            <MatrixGrid.ColumnHead className="align-top">
              <span className="block">
                {t('Pages.Integrations.Webhooks.Matrix.coverage')}
              </span>
              <span
                role="status"
                className="mt-1 block whitespace-nowrap text-xs font-normal text-muted-foreground"
              >
                {props.matrix.unheardCount
                  ? t('Pages.Integrations.Webhooks.Matrix.status', {
                      count: props.matrix.unheardCount,
                      total: props.matrix.offeredCount,
                    })
                  : t('Pages.Integrations.Webhooks.Matrix.allReceived')}
              </span>
            </MatrixGrid.ColumnHead>
            {props.matrix.columns.map(renderHead)}
          </MatrixGrid.Row>
        </MatrixGrid.Head>
        <MatrixGrid.Body>
          {props.groups.length ? (
            props.groups.map(renderGroup)
          ) : (
            <MatrixGrid.Empty>{empty}</MatrixGrid.Empty>
          )}
        </MatrixGrid.Body>
      </MatrixGrid>
      <WebhookMatrixLegend
        everyEvent={props.matrix.columns.some((column) => column.everyEvent)}
        unknownType={props.matrix.groups.some((group) =>
          group.rows.some((row) => !row.known),
        )}
      />
    </div>
  );
});
