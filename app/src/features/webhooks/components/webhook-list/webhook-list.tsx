import { Grid2X2, Table2 } from 'lucide-react';
import { GradientButton } from '@/components/gradient-button';
import { ViewSwitch } from '@/components/view-switch';
import { FilterTableLayout } from '@/functionals/table';
import { useWebhookEventMatrix } from '../../hooks/use-webhook-event-matrix';
import type { WebhooksPageSearch } from '../../schemas/webhook-matrix-search.schema';
import { WebhookDeliveriesDialog } from '../webhook-deliveries';
import { WebhookMatrix } from '../webhook-matrix/webhook-matrix';
import { WebhookMatrixToolbar } from '../webhook-matrix/webhook-matrix-toolbar';
import { useWebhookListController } from './webhook-list.controller';
import { WebhookListContent } from './webhook-list-content';

interface Props {
  search?: WebhooksPageSearch;
  onViewChange?: (view: 'table' | 'matrix') => void;
  onUnheardChange?: (onlyUnheard: boolean) => void;
}

export function WebhookList({
  search = {},
  onViewChange,
  onUnheardChange,
}: Props) {
  const {
    deliveriesDialog,
    filterController,
    filteredWebhooks,
    handleDeleteHook,
    t,
    webhooks,
  } = useWebhookListController();
  const view = search.view === 'matrix' ? 'matrix' : 'table';
  const onlyUnheard = search.unheard === true;
  const matrix = useWebhookEventMatrix(webhooks, onlyUnheard);

  return (
    <FilterTableLayout
      controller={filterController}
      className={view === 'matrix' ? 'pt-0 max-md:overflow-y-auto' : 'pt-0'}
    >
      <FilterTableLayout.Toolbar className="shrink-0">
        <FilterTableLayout.ToolbarRow className="grid min-w-0 grid-cols-1 items-start sm:grid-cols-[minmax(0,1fr)_auto] xl:flex xl:items-center">
          {view === 'matrix' ? (
            <WebhookMatrixToolbar
              query={matrix.query}
              onQueryChange={matrix.changeQuery}
              onlyUnheard={onlyUnheard}
              onUnheardChange={onUnheardChange}
              hasWebhooks={webhooks.length > 0}
            />
          ) : (
            <FilterTableLayout.Search
              filterId="query"
              inputClassName="w-full min-w-0 sm:w-[300px] sm:max-w-full"
            />
          )}
          <FilterTableLayout.Actions className="min-w-0 max-w-full flex-wrap gap-2">
            <ViewSwitch
              label={t('Pages.Integrations.Webhooks.Views.label')}
              onChange={(next) => onViewChange?.(next)}
              value={view}
              views={[
                { id: 'table', icon: Table2, label: t('Common.table') },
                {
                  id: 'matrix',
                  icon: Grid2X2,
                  label: t('Pages.Integrations.Webhooks.Views.matrix'),
                },
              ]}
            />
            <GradientButton
              to="/integrations/webhooks/new"
              label={t('Pages.Integrations.Webhooks.newButton')}
            />
          </FilterTableLayout.Actions>
        </FilterTableLayout.ToolbarRow>
        {view === 'table' ? <FilterTableLayout.Filters /> : null}
      </FilterTableLayout.Toolbar>

      <FilterTableLayout.Content
        className={view === 'matrix' ? 'max-md:flex-none' : undefined}
      >
        {view === 'matrix' && webhooks.length ? (
          <WebhookMatrix
            matrix={matrix.matrix}
            groups={matrix.groups}
            openGroups={matrix.openGroups}
            onToggle={matrix.toggleGroup}
            query={matrix.query}
            searching={matrix.searching}
            onlyUnheard={onlyUnheard}
          />
        ) : (
          <WebhookListContent
            filteredWebhooks={filteredWebhooks}
            onDelete={handleDeleteHook}
            onOpenDeliveries={deliveriesDialog.openDeliveries}
            webhooks={webhooks}
          />
        )}
      </FilterTableLayout.Content>

      <WebhookDeliveriesDialog
        onOpenChange={deliveriesDialog.setDeliveriesOpen}
        open={deliveriesDialog.deliveriesOpen}
        webhook={deliveriesDialog.deliveriesWebhook}
      />
    </FilterTableLayout>
  );
}
