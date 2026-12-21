import { Fragment, memo } from 'react';
import { useTranslation } from 'react-i18next';
import { MatrixGrid } from '@/functionals/matrix-grid';
import type {
  WebhookMatrixColumn,
  WebhookMatrixGroup as Group,
  WebhookMatrixRow,
} from '../../utils/webhook-event-matrix';
import {
  getWebhookEventGroupLabel,
  getWebhookEventLabel,
} from '../../utils/webhook-events';
import {
  WebhookEventSummary,
  WebhookGroupCoverage,
  WebhookReceptionMark,
} from './webhook-matrix-marks';

interface Props {
  group: Group;
  columns: WebhookMatrixColumn[];
  open: boolean;
  onToggle: (id: string) => void;
}

export const WebhookMatrixGroup = memo(function WebhookMatrixGroup({
  group,
  columns,
  open,
  onToggle,
}: Props) {
  const { t } = useTranslation();
  function renderCount(column: WebhookMatrixColumn) {
    const count = group.receivedCounts.get(column.id) ?? 0;
    return (
      <MatrixGrid.GroupCell key={column.id}>
        <span className="sr-only">
          {t('Pages.Integrations.Webhooks.Matrix.groupReceived', {
            count,
            total: group.total,
          })}
        </span>
        <div aria-hidden="true" className="flex items-center">
          {count} / {group.total}
        </div>
      </MatrixGrid.GroupCell>
    );
  }
  function renderCell(row: WebhookMatrixRow, column: WebhookMatrixColumn) {
    return (
      <MatrixGrid.Cell
        className="px-3 py-2 text-left align-middle"
        key={column.id}
      >
        <WebhookReceptionMark
          received={row.receivedBy.has(column.id)}
          everyEvent={column.everyEvent}
        />
      </MatrixGrid.Cell>
    );
  }
  function renderRow(row: WebhookMatrixRow) {
    return (
      <MatrixGrid.Row key={row.type}>
        <MatrixGrid.RowHead>
          <span className="block text-xs font-medium text-foreground">
            {getWebhookEventLabel(row.type, t)}
          </span>
          <span className="mt-1 block break-all font-mono text-[10px] font-normal text-muted-foreground">
            {row.name}
          </span>
        </MatrixGrid.RowHead>
        <MatrixGrid.Cell className="px-3 py-2 align-middle">
          <WebhookEventSummary row={row} />
        </MatrixGrid.Cell>
        {columns.map((column) => renderCell(row, column))}
      </MatrixGrid.Row>
    );
  }
  const name = getWebhookEventGroupLabel(
    group.id === 'other' ? null : group.id,
    t,
  );
  return (
    <Fragment>
      <MatrixGrid.Row>
        <MatrixGrid.GroupToggle
          onToggle={() => onToggle(group.id)}
          open={open}
          span="column"
        >
          <span className="sr-only">
            {t('Pages.Integrations.Webhooks.Matrix.group', {
              name,
              count: group.total,
            })}
          </span>
          <span
            aria-hidden="true"
            className="flex w-[190px] min-w-0 items-center gap-2 text-left"
          >
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <span className="shrink-0 tabular-nums">{group.total}</span>
          </span>
        </MatrixGrid.GroupToggle>
        <MatrixGrid.GroupCell>
          {group.id !== 'other' ? (
            <WebhookGroupCoverage count={group.unheard} />
          ) : null}
        </MatrixGrid.GroupCell>
        {columns.map(renderCount)}
      </MatrixGrid.Row>
      {open ? group.rows.map(renderRow) : null}
    </Fragment>
  );
});
