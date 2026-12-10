import { Trash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Customer } from '@/api-client';
import { DestructiveActionButton } from '@/components/destructive-action-button';
import { useCanPerform } from '@/domains/billing';
import {
  EditableTitle,
  Page,
  PageActionsMenu,
  type PageMenuAction,
} from '@/functionals/page';
import { dataModelIcons } from '@/lib/data-model-icons';
import { useSaveCustomerFields } from '../../hooks/use-save-customer-fields';

type CustomerDetailHeaderProps = {
  customer: Customer;
  hasActiveInstances: boolean;
  isDeleting: boolean;
  isInstancesLoading: boolean;
  onDelete: () => void;
};

export const CustomerDetailHeader = ({
  customer,
  hasActiveInstances,
  isDeleting,
  isInstancesLoading,
  onDelete,
}: CustomerDetailHeaderProps) => {
  const { t } = useTranslation();
  const saveCustomerFields = useSaveCustomerFields(customer);
  const mayUpdate = useCanPerform('customers.update');
  const mayDelete = useCanPerform('customers.delete');
  const deleteDisabled = isDeleting || isInstancesLoading || hasActiveInstances;
  // The same explanation as the customers list's delete action.
  const deleteDisabledReason = hasActiveInstances
    ? t('Pages.Customers.Table.warningDelete')
    : undefined;
  // The fields of the customer are edited in place on its page. On a phone,
  // Delete sits in the top bar's menu instead of a button under the title.
  const phoneActions: PageMenuAction[] = mayDelete
    ? [
        {
          id: 'delete',
          label: t('Common.delete'),
          icon: Trash,
          destructive: true,
          disabled: deleteDisabled,
          hint: deleteDisabledReason,
          confirm: {
            title: t('Common.confirmDeleteTitle'),
            description: t('Common.confirmDeleteDescription', {
              name: customer.name,
            }),
            cancelLabel: t('Common.cancel'),
            confirmLabel: t('Common.confirm'),
          },
          onSelect: onDelete,
        },
      ]
    : [];

  const handleRename = (name: string) => saveCustomerFields({ name });

  return (
    <Page.Header>
      <Page.IconHeading
        icon={dataModelIcons.customer}
        title={
          <EditableTitle
            value={customer.name}
            onSave={handleRename}
            label={t('Pages.Customers.Detail.editName')}
            disabled={!mayUpdate}
          />
        }
        size="xl"
      />
      <PageActionsMenu actions={phoneActions} />

      <Page.Actions className="max-md:hidden">
        <div className="flex items-center gap-2">
          {mayDelete ? (
            <DestructiveActionButton
              label={t('Common.delete')}
              title={t('Common.confirmDeleteTitle')}
              description={t('Common.confirmDeleteDescription', {
                name: customer.name,
              })}
              cancelLabel={t('Common.cancel')}
              confirmLabel={t('Common.confirm')}
              onConfirm={onDelete}
              disabled={deleteDisabled}
              disabledReason={deleteDisabledReason}
            />
          ) : null}
        </div>
      </Page.Actions>
    </Page.Header>
  );
};
